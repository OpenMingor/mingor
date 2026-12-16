pub mod platform;
pub mod security;

use serde::Serialize;
use std::sync::Arc;
use tauri::State;

use platform::traits::{DesktopPlatform, PermissionStatus};
use security::kill_switch::KillSwitch;
use security::session_token::generate_session_token;

pub struct AppRuntimeState {
    pub platform: Arc<dyn DesktopPlatform>,
    pub kill_switch: Arc<KillSwitch>,
    pub session_token: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RuntimeBootstrapInfo {
    pub app_name: &'static str,
    pub org: &'static str,
    pub platform_name: &'static str,
    pub permissions: PermissionStatus,
    pub kill_switch_locked: bool,
    pub sidecar_token_ready: bool,
}

#[tauri::command]
fn get_runtime_bootstrap(state: State<'_, AppRuntimeState>) -> RuntimeBootstrapInfo {
    RuntimeBootstrapInfo {
        app_name: "Mingor",
        org: "OpenMingor",
        platform_name: state.platform.platform_name(),
        permissions: state.platform.check_permissions(),
        kill_switch_locked: state.kill_switch.is_locked(),
        sidecar_token_ready: state.session_token.len() == 64,
    }
}

#[tauri::command]
fn trigger_emergency_stop(state: State<'_, AppRuntimeState>) -> bool {
    state.kill_switch.trigger_emergency_stop();
    state.kill_switch.is_locked()
}

#[tauri::command]
fn save_provider_secret(provider_id: String, secret: String) -> Result<(), String> {
    if provider_id.trim().is_empty() || secret.trim().is_empty() {
        return Err("provider_id and secret must not be empty".into());
    }
    security::secret_store::store_api_key(&provider_id, &secret)
}

#[tauri::command]
fn has_provider_secret(provider_id: String) -> Result<bool, String> {
    security::secret_store::load_api_key(&provider_id).map(|opt| opt.is_some())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let runtime = AppRuntimeState {
        platform: platform::create_desktop_platform(),
        kill_switch: Arc::new(KillSwitch::new()),
        session_token: generate_session_token(),
    };

    tauri::Builder::default()
        .manage(runtime)
        .invoke_handler(tauri::generate_handler![
            get_runtime_bootstrap,
            trigger_emergency_stop,
            save_provider_secret,
            has_provider_secret,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Mingor desktop shell");
}
