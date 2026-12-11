//! In-memory live credentials for the one-click cockpit.
//!
//! The key lives in process RAM only: never written to disk, never logged and
//! never returned by any HTTP handler. Clearing the session drops it entirely.

use std::sync::{OnceLock, RwLock};

/// Session-scoped provider settings. `Debug` is deliberately not derived so a
/// stray `{:?}` can never print the key.
#[derive(Clone)]
pub struct RuntimeLiveKey {
    pub api_key: String,
    pub provider: String,
    pub base_url: Option<String>,
    pub model: Option<String>,
}

#[cfg(test)]
pub(crate) static TEST_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

static CELL: OnceLock<RwLock<Option<RuntimeLiveKey>>> = OnceLock::new();

fn cell() -> &'static RwLock<Option<RuntimeLiveKey>> {
    CELL.get_or_init(|| RwLock::new(None))
}

pub(crate) fn set_runtime_key(key: RuntimeLiveKey) {
    let mut slot = cell().write().unwrap_or_else(|poison| poison.into_inner());
    *slot = Some(key);
}

pub(crate) fn clear_runtime_key() {
    let mut slot = cell().write().unwrap_or_else(|poison| poison.into_inner());
    *slot = None;
}

pub(crate) fn get_runtime_key() -> Option<RuntimeLiveKey> {
    cell()
        .read()
        .unwrap_or_else(|poison| poison.into_inner())
        .clone()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample() -> RuntimeLiveKey {
        RuntimeLiveKey {
            api_key: "sk-session-test".to_string(),
            provider: "openui-gateway".to_string(),
            base_url: None,
            model: None,
        }
    }

    #[test]
    fn set_get_and_clear_round_trip() {
        let _guard = TEST_LOCK.lock().unwrap_or_else(|poison| poison.into_inner());
        clear_runtime_key();
        assert!(get_runtime_key().is_none());
        set_runtime_key(sample());
        let stored = get_runtime_key().expect("key is stored");
        assert_eq!(stored.api_key, "sk-session-test");
        assert_eq!(stored.provider, "openui-gateway");
        clear_runtime_key();
        assert!(get_runtime_key().is_none());
    }
}
