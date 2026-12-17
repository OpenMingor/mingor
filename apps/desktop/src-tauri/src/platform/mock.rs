use std::sync::RwLock;

use super::traits::{
    AccessibilityProvider, ApplicationLauncher, CapturedScreenFrame, DesktopPlatform,
    DesktopWindowInfo, DisplayNormalizedCoord, ExternalWindowRef, FocusTracker, ForegroundAppInfo,
    InputController, MouseButton, PermissionManager, PermissionStatus, PlatformError,
    PlatformResult, PrivacyMonitor, ScreenPerceptionProvider, SpeechRecognizerProvider,
    SpeechTranscriptionResult, UiTreeSnapshot,
};

/// Headless cross-platform mock used in automated CI tests across macOS/Windows/Linux.
pub struct MockPlatform {
    foreground: RwLock<ForegroundAppInfo>,
    last_external: RwLock<Option<ExternalWindowRef>>,
}

impl MockPlatform {
    pub fn new(foreground: ForegroundAppInfo) -> Self {
        Self {
            foreground: RwLock::new(foreground),
            last_external: RwLock::new(None),
        }
    }

    pub fn set_foreground(&self, info: ForegroundAppInfo) {
        if let Ok(mut guard) = self.foreground.write() {
            *guard = info;
        }
    }
}

impl FocusTracker for MockPlatform {
    fn get_last_external_target(&self) -> PlatformResult<ExternalWindowRef> {
        let guard = self
            .last_external
            .read()
            .map_err(|e| PlatformError::Internal(e.to_string()))?;
        guard
            .clone()
            .ok_or_else(|| PlatformError::Internal("no external target recorded".into()))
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
        Ok(())
    }
}

impl PrivacyMonitor for MockPlatform {
    fn get_foreground_app(&self) -> PlatformResult<ForegroundAppInfo> {
        self.foreground
            .read()
            .map(|g| g.clone())
            .map_err(|e| PlatformError::Internal(e.to_string()))
    }
}

impl PermissionManager for MockPlatform {
    fn check_permissions(&self) -> PermissionStatus {
        PermissionStatus {
            microphone: true,
            screen_recording: true,
            accessibility: true,
        }
    }
}

impl AccessibilityProvider for MockPlatform {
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

impl InputController for MockPlatform {
    fn click(
        &self,
        coord: &DisplayNormalizedCoord,
        _button: MouseButton,
        _count: u8,
    ) -> PlatformResult<()> {
        coord.validate()
    }

    fn type_text(&self, _text: &str) -> PlatformResult<()> {
        Ok(())
    }

    fn press_hotkey(&self, _modifiers: &[String], key: &str) -> PlatformResult<()> {
        if key.trim().is_empty() {
            return Err(PlatformError::Internal("empty hotkey".into()));
        }
        Ok(())
    }

    fn scroll(
        &self,
        coord: Option<&DisplayNormalizedCoord>,
        _delta_x: i32,
        _delta_y: i32,
    ) -> PlatformResult<()> {
        if let Some(c) = coord {
            c.validate()?;
        }
        Ok(())
    }

    fn get_cursor_position(&self) -> PlatformResult<(f64, f64)> {
        Ok((640.0, 400.0))
    }
}

impl ApplicationLauncher for MockPlatform {
    fn launch_app(&self, app_name: &str) -> PlatformResult<()> {
        if app_name.trim().is_empty() {
            return Err(PlatformError::Internal("empty app name".into()));
        }
        Ok(())
    }
}

impl ScreenPerceptionProvider for MockPlatform {
    fn list_visible_windows(&self, max_count: usize) -> PlatformResult<Vec<DesktopWindowInfo>> {
        let fg = self
            .foreground
            .read()
            .map_err(|e| PlatformError::Internal(e.to_string()))?;
        if fg.is_mingor_self || max_count == 0 {
            return Ok(Vec::new());
        }
        Ok(vec![DesktopWindowInfo {
            app_name: fg.app_name.clone(),
            app_id: fg.app_id.clone(),
            window_title: fg.window_title.clone(),
            pid: if fg.pid > 0 { Some(fg.pid) } else { None },
        }])
    }

    fn capture_active_screen(&self, _max_dimension_px: u32) -> PlatformResult<CapturedScreenFrame> {
        Err(PlatformError::PermissionDenied("mock_headless".into()))
    }
}

impl SpeechRecognizerProvider for MockPlatform {
    fn transcribe_wav_native(
        &self,
        wav_bytes: &[u8],
        language: &str,
    ) -> PlatformResult<SpeechTranscriptionResult> {
        if wav_bytes.len() < 44 || &wav_bytes[0..4] != b"RIFF" || &wav_bytes[8..12] != b"WAVE" {
            return Err(PlatformError::Internal("invalid WAV payload".into()));
        }
        Ok(SpeechTranscriptionResult {
            text: format!("mock transcript ({language})"),
            latency_ms: 5,
            engine: "mock_native_stt".into(),
        })
    }
}

impl DesktopPlatform for MockPlatform {
    fn platform_name(&self) -> &'static str {
        "mock"
    }
}
