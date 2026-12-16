#[cfg(target_os = "windows")]
use std::process::Command;
#[cfg(target_os = "windows")]
use std::sync::RwLock;

#[cfg(target_os = "windows")]
use super::traits::{
    AccessibilityProvider, ApplicationLauncher, DesktopPlatform, DisplayNormalizedCoord,
    ExternalWindowRef, FocusTracker, ForegroundAppInfo, InputController, MouseButton,
    PermissionManager, PermissionStatus, PlatformError, PlatformResult, PrivacyMonitor,
    UiTreeSnapshot,
};

#[cfg(target_os = "windows")]
pub struct WindowsPlatform {
    last_external: RwLock<Option<ExternalWindowRef>>,
}

#[cfg(target_os = "windows")]
impl WindowsPlatform {
    pub fn new() -> Self {
        Self {
            last_external: RwLock::new(None),
        }
    }
}

#[cfg(target_os = "windows")]
impl Default for WindowsPlatform {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(target_os = "windows")]
impl FocusTracker for WindowsPlatform {
    fn get_last_external_target(&self) -> PlatformResult<ExternalWindowRef> {
        let guard = self
            .last_external
            .read()
            .map_err(|e| PlatformError::Internal(e.to_string()))?;
        guard
            .clone()
            .ok_or_else(|| PlatformError::Internal("no external target recorded yet".into()))
    }

    fn record_external_target(&self, target: ExternalWindowRef) -> PlatformResult<()> {
        if target.app_id == "ai.mingor.desktop" {
            return Ok(());
        }
        let mut guard = self
            .last_external
            .write()
            .map_err(|e| PlatformError::Internal(e.to_string()))?;
        *guard = Some(target);
        Ok(())
    }

    fn restore_focus(&self, _target: &ExternalWindowRef) -> PlatformResult<()> {
        // Phase 2 (T2.5): Bind SetForegroundWindow via windows-rs
        Ok(())
    }
}

#[cfg(target_os = "windows")]
impl PrivacyMonitor for WindowsPlatform {
    fn get_foreground_app(&self) -> PlatformResult<ForegroundAppInfo> {
        // Phase 2 (T2.3): Query GetForegroundWindow + QueryFullProcessImageNameW
        Ok(ForegroundAppInfo {
            app_id: "ai.mingor.desktop".into(),
            app_name: "Mingor".into(),
            window_title: "Mingor".into(),
            is_mingor_self: true,
        })
    }
}

#[cfg(target_os = "windows")]
impl PermissionManager for WindowsPlatform {
    fn check_permissions(&self) -> PermissionStatus {
        PermissionStatus {
            microphone: true,
            screen_recording: true,
            accessibility: true,
        }
    }
}

#[cfg(target_os = "windows")]
impl AccessibilityProvider for WindowsPlatform {
    fn get_window_ui_tree(
        &self,
        target: &ExternalWindowRef,
        _max_depth: u8,
    ) -> PlatformResult<UiTreeSnapshot> {
        Ok(UiTreeSnapshot {
            target_app: target.app_name.clone(),
            nodes: Vec::new(),
        })
    }
}

#[cfg(target_os = "windows")]
impl InputController for WindowsPlatform {
    fn click(
        &self,
        coord: &DisplayNormalizedCoord,
        _button: MouseButton,
        _count: u8,
    ) -> PlatformResult<()> {
        coord.validate()?;
        Ok(())
    }

    fn type_text(&self, _text: &str) -> PlatformResult<()> {
        Ok(())
    }
}

#[cfg(target_os = "windows")]
impl ApplicationLauncher for WindowsPlatform {
    fn launch_app(&self, app_name: &str) -> PlatformResult<()> {
        let trimmed = app_name.trim();
        if trimmed.is_empty() || trimmed.len() > 64 || trimmed.contains([';', '&', '|', '`', '$']) {
            return Err(PlatformError::Internal("invalid application name".into()));
        }
        let exe = match trimmed.to_lowercase().as_str() {
            "calculator" => "calc.exe",
            "notepad" => "notepad.exe",
            "terminal" => "wt.exe",
            _ => trimmed,
        };
        Command::new(exe).spawn().map(|_| ()).map_err(|e| {
            PlatformError::Internal(format!("failed to launch Windows app {exe}: {e}"))
        })
    }
}

#[cfg(target_os = "windows")]
impl DesktopPlatform for WindowsPlatform {
    fn platform_name(&self) -> &'static str {
        "windows"
    }
}
