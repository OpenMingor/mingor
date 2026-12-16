#[cfg(target_os = "macos")]
use std::sync::RwLock;

#[cfg(target_os = "macos")]
use super::traits::{
    AccessibilityProvider, DesktopPlatform, DisplayNormalizedCoord, ExternalWindowRef,
    FocusTracker, ForegroundAppInfo, InputController, MouseButton, PermissionManager,
    PermissionStatus, PlatformError, PlatformResult, PrivacyMonitor, UiTreeSnapshot,
};

#[cfg(target_os = "macos")]
pub struct MacOsPlatform {
    last_external: RwLock<Option<ExternalWindowRef>>,
}

#[cfg(target_os = "macos")]
impl MacOsPlatform {
    pub fn new() -> Self {
        Self {
            last_external: RwLock::new(None),
        }
    }
}

#[cfg(target_os = "macos")]
impl Default for MacOsPlatform {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(target_os = "macos")]
impl FocusTracker for MacOsPlatform {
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
        // Phase 2 (T2.5): Bind NSRunningApplication::activateWithOptions via objc2
        Ok(())
    }
}

#[cfg(target_os = "macos")]
impl PrivacyMonitor for MacOsPlatform {
    fn get_foreground_app(&self) -> PlatformResult<ForegroundAppInfo> {
        // Phase 2 (T2.3): Query NSWorkspace.sharedWorkspace.frontmostApplication
        Ok(ForegroundAppInfo {
            app_id: "ai.mingor.desktop".into(),
            app_name: "Mingor".into(),
            window_title: "Mingor".into(),
            is_mingor_self: true,
        })
    }
}

#[cfg(target_os = "macos")]
impl PermissionManager for MacOsPlatform {
    fn check_permissions(&self) -> PermissionStatus {
        // Phase 2 (T2.5): Query AXIsProcessTrusted & CGPreflightScreenCaptureAccess
        PermissionStatus {
            microphone: true,
            screen_recording: false,
            accessibility: false,
        }
    }
}

#[cfg(target_os = "macos")]
impl AccessibilityProvider for MacOsPlatform {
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

#[cfg(target_os = "macos")]
impl InputController for MacOsPlatform {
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

#[cfg(target_os = "macos")]
impl DesktopPlatform for MacOsPlatform {
    fn platform_name(&self) -> &'static str {
        "macos"
    }
}
