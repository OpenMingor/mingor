use keyring::Entry;

const KEYRING_SERVICE: &str = "ai.mingor.desktop";

pub fn store_api_key(provider_id: &str, secret: &str) -> Result<(), String> {
    let entry = Entry::new(KEYRING_SERVICE, provider_id).map_err(|e| e.to_string())?;
    entry.set_password(secret).map_err(|e| e.to_string())
}

pub fn load_api_key(provider_id: &str) -> Result<Option<String>, String> {
    let entry = Entry::new(KEYRING_SERVICE, provider_id).map_err(|e| e.to_string())?;
    match entry.get_password() {
        Ok(val) => Ok(Some(val)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

pub fn delete_api_key(provider_id: &str) -> Result<(), String> {
    let entry = Entry::new(KEYRING_SERVICE, provider_id).map_err(|e| e.to_string())?;
    match entry.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}

#[cfg(test)]
mod tests {
    use super::{delete_api_key, load_api_key, store_api_key};

    #[test]
    fn os_keychain_round_trip_persists_across_entries() {
        // Headless CI runners may have a locked or unavailable login keychain
        if std::env::var_os("CI").is_some() {
            return;
        }
        let slot = "__mingor_unit_test_slot__";
        let _ = delete_api_key(slot);

        store_api_key(slot, "sk-first-secret-123").expect("store first secret");
        assert_eq!(
            load_api_key(slot).expect("load first secret").as_deref(),
            Some("sk-first-secret-123")
        );

        // Overwrite existing entry to verify update path works cleanly
        store_api_key(slot, "sk-updated-secret-456").expect("overwrite secret");
        assert_eq!(
            load_api_key(slot).expect("load updated secret").as_deref(),
            Some("sk-updated-secret-456")
        );

        delete_api_key(slot).expect("delete test secret");
        assert_eq!(load_api_key(slot).expect("load after delete"), None);
    }
}
