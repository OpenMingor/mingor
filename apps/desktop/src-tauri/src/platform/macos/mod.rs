#[cfg(target_os = "macos")]
use std::process::Command;
#[cfg(target_os = "macos")]
use std::sync::RwLock;

#[cfg(target_os = "macos")]
use super::traits::{
    AccessibilityProvider, ApplicationLauncher, DesktopPlatform, DisplayNormalizedCoord,
    ExternalWindowRef, FocusTracker, ForegroundAppInfo, InputController, MouseButton,
    PermissionManager, PermissionStatus, PlatformError, PlatformResult, PrivacyMonitor,
    UiTreeSnapshot,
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
        // Query macOS LaunchServices (`lsappinfo`) without triggering Accessibility prompts
        if let Ok(out) = Command::new("lsappinfo").arg("front").output() {
            if out.status.success() {
                let asn = String::from_utf8_lossy(&out.stdout).trim().to_string();
                if !asn.is_empty() {
                    if let Ok(info_out) = Command::new("lsappinfo")
                        .args(["info", "-only", "name", "-only", "bundleid", &asn])
                        .output()
                    {
                        if info_out.status.success() {
                            let raw = String::from_utf8_lossy(&info_out.stdout);
                            let mut app_name = String::new();
                            let mut app_id = String::new();
                            for line in raw.lines() {
                                if let Some(val) = line.split('=').nth(1) {
                                    let cleaned = val.trim().trim_matches('"').to_string();
                                    if line.contains("CFBundleIdentifier") {
                                        app_id = cleaned;
                                    } else if line.contains("LSDisplayName") {
                                        app_name = cleaned;
                                    }
                                }
                            }
                            if !app_name.is_empty() || !app_id.is_empty() {
                                let is_self = app_id == "ai.mingor.desktop"
                                    || app_name.eq_ignore_ascii_case("Mingor");
                                return Ok(ForegroundAppInfo {
                                    app_id,
                                    app_name: app_name.clone(),
                                    window_title: app_name,
                                    is_mingor_self: is_self,
                                });
                            }
                        }
                    }
                }
            }
        }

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
impl ApplicationLauncher for MacOsPlatform {
    fn launch_app(&self, app_name: &str) -> PlatformResult<()> {
        let trimmed = app_name.trim();
        if trimmed.is_empty() || trimmed.len() > 64 || trimmed.contains([';', '&', '|', '`', '$']) {
            return Err(PlatformError::Internal("invalid application name".into()));
        }
        let status = Command::new("open")
            .arg("-a")
            .arg(trimmed)
            .status()
            .map_err(|e| PlatformError::Internal(e.to_string()))?;
        if status.success() {
            Ok(())
        } else {
            Err(PlatformError::Internal(format!(
                "failed to launch macOS application: {trimmed}"
            )))
        }
    }
}

#[cfg(target_os = "macos")]
impl DesktopPlatform for MacOsPlatform {
    fn platform_name(&self) -> &'static str {
        "macos"
    }
}
