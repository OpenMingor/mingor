use keyring::Entry;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::PathBuf;
use std::sync::{OnceLock, RwLock};

const KEYRING_SERVICE: &str = "ai.mingor.desktop";
const VAULT_ACCOUNT: &str = "mingor_vault_v1";

static VAULT_CACHE: OnceLock<RwLock<Option<HashMap<String, String>>>> = OnceLock::new();
static LEGACY_PROBED: OnceLock<RwLock<HashSet<String>>> = OnceLock::new();

fn vault_cache() -> &'static RwLock<Option<HashMap<String, String>>> {
    VAULT_CACHE.get_or_init(|| RwLock::new(None))
}

fn legacy_probed() -> &'static RwLock<HashSet<String>> {
    LEGACY_PROBED.get_or_init(|| RwLock::new(HashSet::new()))
}

fn configured_index_path() -> Option<PathBuf> {
    let base = dirs::config_dir().or_else(dirs::home_dir)?;
    Some(base.join("mingor").join("configured_providers.json"))
}

/// Reads the non-sensitive list of configured provider IDs (NEVER stores secrets).
/// This allows the Settings UI to render configured badges with ZERO OS Keychain reads.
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

fn ensure_vault_loaded() -> Result<HashMap<String, String>, String> {
    {
        let guard = vault_cache().read().map_err(|e| e.to_string())?;
        if let Some(map) = guard.as_ref() {
            return Ok(map.clone());
        }
    }

    let loaded = read_vault_from_keyring(VAULT_ACCOUNT)?;
    {
        let mut guard = vault_cache().write().map_err(|e| e.to_string())?;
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

pub fn store_api_key(provider_id: &str, secret: &str) -> Result<(), String> {
    let key = provider_id.trim().to_string();
    let val = secret.trim().to_string();
    if key.is_empty() || val.is_empty() {
        return Err("provider_id and secret must not be empty".into());
    }

    let mut map = ensure_vault_loaded().unwrap_or_default();
    map.insert(key.clone(), val);
    write_vault_to_keyring(VAULT_ACCOUNT, &map)?;

    if let Ok(mut guard) = vault_cache().write() {
        *guard = Some(map);
    }
    let mut idx = read_configured_index();
    idx.insert(key);
    write_configured_index(&idx);
    Ok(())
}

pub fn load_api_key(provider_id: &str) -> Result<Option<String>, String> {
    let key = provider_id.trim();
    if key.is_empty() {
        return Ok(None);
    }

    let mut map = ensure_vault_loaded()?;
    if let Some(found) = map.get(key) {
        return Ok(Some(found.clone()));
    }

    // One-time lazy migration from legacy per-provider Keychain slot so existing
    // users never lose saved keys, while avoiding repeated prompts on missing slots.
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
            if let Ok(mut guard) = vault_cache().write() {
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

pub fn delete_api_key(provider_id: &str) -> Result<(), String> {
    let key = provider_id.trim();
    if key.is_empty() {
        return Ok(());
    }

    let mut map = ensure_vault_loaded().unwrap_or_default();
    if map.remove(key).is_some() {
        write_vault_to_keyring(VAULT_ACCOUNT, &map)?;
    }
    if let Ok(mut guard) = vault_cache().write() {
        *guard = Some(map);
    }

    // Also clean up any legacy per-provider entry if present
    if let Ok(legacy_entry) = Entry::new(KEYRING_SERVICE, key) {
        let _ = legacy_entry.delete_credential();
    }

    let mut idx = read_configured_index();
    if idx.remove(key) {
        write_configured_index(&idx);
    }
    Ok(())
}

/// Returns provider IDs known to have keys configured WITHOUT hitting OS Keychain.
/// Eliminates macOS Keychain password prompts when merely opening Settings.
pub fn list_configured_provider_ids() -> Vec<String> {
    let mut ids = read_configured_index();
    ids.insert("ollama".to_string());
    if let Ok(guard) = vault_cache().read() {
        if let Some(map) = guard.as_ref() {
            for k in map.keys() {
                ids.insert(k.clone());
            }
        }
    }
    let mut out: Vec<String> = ids.into_iter().collect();
    out.sort();
    out
}

#[cfg(test)]
mod tests {
    use super::{read_vault_from_keyring, write_vault_to_keyring};
    use std::collections::HashMap;

    #[test]
    fn os_keychain_round_trip_persists_across_entries() {
        // Headless CI runners may have a locked or unavailable login keychain
        if std::env::var_os("CI").is_some() {
            return;
        }
        let test_account = "__mingor_unit_test_vault__";
        let _ = write_vault_to_keyring(test_account, &HashMap::new());

        let mut map = HashMap::new();
        map.insert("deepseek".into(), "sk-first-secret-123".into());
        write_vault_to_keyring(test_account, &map).expect("store first secret");
        assert_eq!(
            read_vault_from_keyring(test_account)
                .expect("load first secret")
                .get("deepseek")
                .map(String::as_str),
            Some("sk-first-secret-123")
        );

        // Overwrite existing entry to verify update path works cleanly
        map.insert("deepseek".into(), "sk-updated-secret-456".into());
        map.insert("custom_openai".into(), "sk-custom-789".into());
        write_vault_to_keyring(test_account, &map).expect("overwrite secret");
        let loaded = read_vault_from_keyring(test_account).expect("load updated");
        assert_eq!(
            loaded.get("deepseek").map(String::as_str),
            Some("sk-updated-secret-456")
        );
        assert_eq!(
            loaded.get("custom_openai").map(String::as_str),
            Some("sk-custom-789")
        );

        write_vault_to_keyring(test_account, &HashMap::new()).expect("delete test vault");
        assert!(read_vault_from_keyring(test_account)
            .expect("load after delete")
            .is_empty());
    }
}
