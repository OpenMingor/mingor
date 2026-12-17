use keyring::Entry;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{OnceLock, RwLock};

use crate::platform::traits::DesktopPlatform;

const KEYRING_SERVICE: &str = "ai.mingor.desktop";
const VAULT_ACCOUNT: &str = "mingor_vault_v1";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SecretStorageMode {
    LocalEncrypted,
    SystemKeychain,
}

impl SecretStorageMode {
    pub fn from_config_str(raw: &str) -> Self {
        if raw.trim().eq_ignore_ascii_case("system_keychain") {
            Self::SystemKeychain
        } else {
            Self::LocalEncrypted
        }
    }
}

static LOCAL_VAULT_CACHE: OnceLock<RwLock<Option<HashMap<String, String>>>> = OnceLock::new();
static KEYCHAIN_VAULT_CACHE: OnceLock<RwLock<Option<HashMap<String, String>>>> = OnceLock::new();
static LEGACY_PROBED: OnceLock<RwLock<HashSet<String>>> = OnceLock::new();

fn local_vault_cache() -> &'static RwLock<Option<HashMap<String, String>>> {
    LOCAL_VAULT_CACHE.get_or_init(|| RwLock::new(None))
}

fn keychain_vault_cache() -> &'static RwLock<Option<HashMap<String, String>>> {
    KEYCHAIN_VAULT_CACHE.get_or_init(|| RwLock::new(None))
}

fn legacy_probed() -> &'static RwLock<HashSet<String>> {
    LEGACY_PROBED.get_or_init(|| RwLock::new(HashSet::new()))
}

fn vault_file_path() -> Result<PathBuf, String> {
    let base = dirs::config_dir()
        .or_else(dirs::home_dir)
        .ok_or_else(|| "Unable to locate user config directory for encrypted vault".to_string())?;
    Ok(base.join("mingor").join("credentials.vault"))
}

fn configured_index_path() -> Option<PathBuf> {
    let base = dirs::config_dir().or_else(dirs::home_dir)?;
    Some(base.join("mingor").join("configured_providers.json"))
}

fn read_configured_index() -> HashSet<String> {
    let Some(path) = configured_index_path() else {
        return HashSet::new();
    };
    let Ok(raw) = fs::read_to_string(path) else {
        return HashSet::new();
    };
    serde_json::from_str::<Vec<String>>(&raw)
        .unwrap_or_default()
        .into_iter()
        .collect()
}

fn write_configured_index(ids: &HashSet<String>) {
    let Some(path) = configured_index_path() else {
        return;
    };
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let mut sorted: Vec<String> = ids.iter().cloned().collect();
    sorted.sort();
    if let Ok(json) = serde_json::to_string_pretty(&sorted) {
        let _ = fs::write(path, json);
    }
}

fn read_local_vault_from_path(
    platform: &dyn DesktopPlatform,
    path: &Path,
) -> Result<HashMap<String, String>, String> {
    if !path.exists() {
        return Ok(HashMap::new());
    }
    let ciphertext =
        fs::read(path).map_err(|e| format!("Failed reading encrypted vault file: {e}"))?;
    if ciphertext.is_empty() {
        return Ok(HashMap::new());
    }
    let plaintext = platform
        .unprotect_secret_bytes(&ciphertext)
        .map_err(|e| format!("Failed decrypting local credential vault: {e}"))?;
    serde_json::from_slice::<HashMap<String, String>>(&plaintext)
        .map_err(|e| format!("Corrupted local credential vault payload: {e}"))
}

fn write_local_vault_to_path(
    platform: &dyn DesktopPlatform,
    path: &Path,
    map: &HashMap<String, String>,
) -> Result<(), String> {
    if map.is_empty() {
        if path.exists() {
            let _ = fs::remove_file(path);
        }
        return Ok(());
    }

    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Failed creating vault directory: {e}"))?;
    }

    let plaintext =
        serde_json::to_vec(map).map_err(|e| format!("Failed serializing credential vault: {e}"))?;
    let ciphertext = platform
        .protect_secret_bytes(&plaintext)
        .map_err(|e| format!("Failed encrypting credential vault: {e}"))?;

    // Atomic write via temporary sibling file with hardened owner-only permissions
    let tmp_path = path.with_extension("vault.tmp");
    fs::write(&tmp_path, &ciphertext)
        .map_err(|e| format!("Failed writing temporary vault file: {e}"))?;
    platform
        .harden_secret_file_permissions(&tmp_path)
        .map_err(|e| e.to_string())?;
    fs::rename(&tmp_path, path)
        .map_err(|e| format!("Failed atomically committing encrypted vault: {e}"))?;
    let _ = platform.harden_secret_file_permissions(path);
    Ok(())
}

fn ensure_local_vault_loaded(
    platform: &dyn DesktopPlatform,
) -> Result<HashMap<String, String>, String> {
    {
        let guard = local_vault_cache().read().map_err(|e| e.to_string())?;
        if let Some(map) = guard.as_ref() {
            return Ok(map.clone());
        }
    }

    let path = vault_file_path()?;
    let loaded = read_local_vault_from_path(platform, &path)?;
    {
        let mut guard = local_vault_cache().write().map_err(|e| e.to_string())?;
        *guard = Some(loaded.clone());
    }
    Ok(loaded)
}

fn read_vault_from_keyring(account: &str) -> Result<HashMap<String, String>, String> {
    let entry = Entry::new(KEYRING_SERVICE, account).map_err(|e| e.to_string())?;
    match entry.get_password() {
        Ok(raw) => {
            if raw.trim().is_empty() {
                return Ok(HashMap::new());
            }
            serde_json::from_str::<HashMap<String, String>>(&raw).or_else(|_| Ok(HashMap::new()))
        }
        Err(keyring::Error::NoEntry) => Ok(HashMap::new()),
        Err(e) => Err(e.to_string()),
    }
}

fn write_vault_to_keyring(account: &str, map: &HashMap<String, String>) -> Result<(), String> {
    let entry = Entry::new(KEYRING_SERVICE, account).map_err(|e| e.to_string())?;
    if map.is_empty() {
        match entry.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => return Ok(()),
            Err(e) => return Err(e.to_string()),
        }
    }
    let payload = serde_json::to_string(map).map_err(|e| e.to_string())?;
    entry.set_password(&payload).map_err(|e| e.to_string())
}

fn ensure_keychain_vault_loaded() -> Result<HashMap<String, String>, String> {
    {
        let guard = keychain_vault_cache().read().map_err(|e| e.to_string())?;
        if let Some(map) = guard.as_ref() {
            return Ok(map.clone());
        }
    }

    let loaded = read_vault_from_keyring(VAULT_ACCOUNT)?;
    {
        let mut guard = keychain_vault_cache().write().map_err(|e| e.to_string())?;
        *guard = Some(loaded.clone());
    }
    if !loaded.is_empty() {
        let mut idx = read_configured_index();
        for k in loaded.keys() {
            idx.insert(k.clone());
        }
        write_configured_index(&idx);
    }
    Ok(loaded)
}

pub fn store_api_key(
    platform: &dyn DesktopPlatform,
    mode: SecretStorageMode,
    provider_id: &str,
    secret: &str,
) -> Result<(), String> {
    let key = provider_id.trim().to_string();
    let val = secret.trim().to_string();
    if key.is_empty() || val.is_empty() {
        return Err("provider_id and secret must not be empty".into());
    }

    match mode {
        SecretStorageMode::LocalEncrypted => {
            let mut map = ensure_local_vault_loaded(platform).unwrap_or_default();
            map.insert(key, val);
            let path = vault_file_path()?;
            write_local_vault_to_path(platform, &path, &map)?;
            if let Ok(mut guard) = local_vault_cache().write() {
                *guard = Some(map);
            }
            Ok(())
        }
        SecretStorageMode::SystemKeychain => {
            let mut map = ensure_keychain_vault_loaded().unwrap_or_default();
            map.insert(key.clone(), val);
            write_vault_to_keyring(VAULT_ACCOUNT, &map)?;
            if let Ok(mut guard) = keychain_vault_cache().write() {
                *guard = Some(map);
            }
            let mut idx = read_configured_index();
            idx.insert(key);
            write_configured_index(&idx);
            Ok(())
        }
    }
}

pub fn load_api_key(
    platform: &dyn DesktopPlatform,
    mode: SecretStorageMode,
    provider_id: &str,
) -> Result<Option<String>, String> {
    let key = provider_id.trim();
    if key.is_empty() {
        return Ok(None);
    }

    match mode {
        SecretStorageMode::LocalEncrypted => {
            let map = ensure_local_vault_loaded(platform)?;
            Ok(map.get(key).cloned())
        }
        SecretStorageMode::SystemKeychain => {
            let mut map = ensure_keychain_vault_loaded()?;
            if let Some(found) = map.get(key) {
                return Ok(Some(found.clone()));
            }

            let already_probed = legacy_probed()
                .read()
                .map(|g| g.contains(key))
                .unwrap_or(false);
            if already_probed {
                return Ok(None);
            }
            if let Ok(mut g) = legacy_probed().write() {
                g.insert(key.to_string());
            }

            let legacy_entry = Entry::new(KEYRING_SERVICE, key).map_err(|e| e.to_string())?;
            match legacy_entry.get_password() {
                Ok(val) if !val.trim().is_empty() => {
                    let trimmed = val.trim().to_string();
                    map.insert(key.to_string(), trimmed.clone());
                    let _ = write_vault_to_keyring(VAULT_ACCOUNT, &map);
                    if let Ok(mut guard) = keychain_vault_cache().write() {
                        *guard = Some(map);
                    }
                    let mut idx = read_configured_index();
                    idx.insert(key.to_string());
                    write_configured_index(&idx);
                    Ok(Some(trimmed))
                }
                Ok(_) | Err(keyring::Error::NoEntry) => Ok(None),
                Err(e) => Err(e.to_string()),
            }
        }
    }
}

pub fn delete_api_key(
    platform: &dyn DesktopPlatform,
    mode: SecretStorageMode,
    provider_id: &str,
) -> Result<(), String> {
    let key = provider_id.trim();
    if key.is_empty() {
        return Ok(());
    }

    match mode {
        SecretStorageMode::LocalEncrypted => {
            let mut map = ensure_local_vault_loaded(platform).unwrap_or_default();
            if map.remove(key).is_some() {
                let path = vault_file_path()?;
                write_local_vault_to_path(platform, &path, &map)?;
            }
            if let Ok(mut guard) = local_vault_cache().write() {
                *guard = Some(map);
            }
            Ok(())
        }
        SecretStorageMode::SystemKeychain => {
            let mut map = ensure_keychain_vault_loaded().unwrap_or_default();
            if map.remove(key).is_some() {
                write_vault_to_keyring(VAULT_ACCOUNT, &map)?;
            }
            if let Ok(mut guard) = keychain_vault_cache().write() {
                *guard = Some(map);
            }
            if let Ok(legacy_entry) = Entry::new(KEYRING_SERVICE, key) {
                let _ = legacy_entry.delete_credential();
            }
            let mut idx = read_configured_index();
            if idx.remove(key) {
                write_configured_index(&idx);
            }
            Ok(())
        }
    }
}

/// Returns provider IDs with configured keys without ever triggering OS Keychain prompts.
pub fn list_configured_provider_ids(
    platform: &dyn DesktopPlatform,
    mode: SecretStorageMode,
) -> Vec<String> {
    let mut ids: HashSet<String> = HashSet::new();
    ids.insert("ollama".to_string());

    match mode {
        SecretStorageMode::LocalEncrypted => {
            if let Ok(map) = ensure_local_vault_loaded(platform) {
                for k in map.keys() {
                    ids.insert(k.clone());
                }
            }
        }
        SecretStorageMode::SystemKeychain => {
            for k in read_configured_index() {
                ids.insert(k);
            }
            if let Ok(guard) = keychain_vault_cache().read() {
                if let Some(map) = guard.as_ref() {
                    for k in map.keys() {
                        ids.insert(k.clone());
                    }
                }
            }
        }
    }

    let mut out: Vec<String> = ids.into_iter().collect();
    out.sort();
    out
}

/// Smoothly copies existing stored secrets when the user switches storage modes in Settings.
pub fn migrate_storage_mode(
    platform: &dyn DesktopPlatform,
    from: SecretStorageMode,
    to: SecretStorageMode,
) -> Result<(), String> {
    if from == to {
        return Ok(());
    }
    let existing = match from {
        SecretStorageMode::LocalEncrypted => {
            ensure_local_vault_loaded(platform).unwrap_or_default()
        }
        SecretStorageMode::SystemKeychain => ensure_keychain_vault_loaded().unwrap_or_default(),
    };
    if existing.is_empty() {
        return Ok(());
    }
    for (k, v) in existing {
        store_api_key(platform, to, &k, &v)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{read_local_vault_from_path, write_local_vault_to_path};
    use crate::platform::mock::MockPlatform;
    use crate::platform::traits::ForegroundAppInfo;
    use std::collections::HashMap;
    use std::fs;
    use std::time::{SystemTime, UNIX_EPOCH};

    #[test]
    fn encrypted_local_vault_round_trips_with_zero_plaintext_and_tamper_detection() {
        let platform = MockPlatform::new(ForegroundAppInfo {
            app_id: "com.apple.Notes".into(),
            app_name: "Notes".into(),
            window_title: "Test".into(),
            is_mingor_self: false,
            pid: 99,
        });

        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let test_path = std::env::temp_dir().join(format!("mingor-test-vault-{stamp}.vault"));

        let secret_val = "sk-zero-plaintext-verification-999888";
        let mut map = HashMap::new();
        map.insert("deepseek".into(), secret_val.into());
        map.insert("voice_tts".into(), "sk-tts-secret-456".into());

        write_local_vault_to_path(&platform, &test_path, &map).expect("write encrypted vault");

        // Enforce Red Line 5: raw bytes on disk must NEVER contain plaintext secret
        let raw_on_disk = fs::read(&test_path).expect("read raw vault bytes");
        assert!(!raw_on_disk
            .windows(secret_val.len())
            .any(|w| w == secret_val.as_bytes()));

        let loaded = read_local_vault_from_path(&platform, &test_path).expect("decrypt vault");
        assert_eq!(loaded.get("deepseek").map(String::as_str), Some(secret_val));
        assert_eq!(
            loaded.get("voice_tts").map(String::as_str),
            Some("sk-tts-secret-456")
        );

        // Tamper 1 byte -> authenticated decryption must reject
        let mut tampered = raw_on_disk;
        let last = tampered.len() - 1;
        tampered[last] ^= 0xFF;
        fs::write(&test_path, tampered).expect("write tampered");
        assert!(read_local_vault_from_path(&platform, &test_path).is_err());

        // Clean empty write removes vault file cleanly
        write_local_vault_to_path(&platform, &test_path, &HashMap::new())
            .expect("delete empty vault");
        assert!(!test_path.exists());
    }
}
