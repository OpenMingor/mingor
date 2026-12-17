use ring::aead::{Aad, LessSafeKey, Nonce, UnboundKey, AES_256_GCM, NONCE_LEN};
use ring::rand::{SecureRandom, SystemRandom};
use std::sync::RwLock;

use super::traits::{
    validate_http_url, AccessibilityProvider, ApplicationLauncher, CapturedScreenFrame,
    DesktopPlatform, DesktopWindowInfo, DisplayBoundsInfo, DisplayNormalizedCoord,
    ExternalWindowRef, FocusTracker, ForegroundAppInfo, InputController, InstalledAppInfo,
    MediaAction, MouseButton, OcrScreenResult, OcrTextBlock, PermissionManager, PermissionStatus,
    PlatformError, PlatformResult, PrivacyMonitor, ScreenPerceptionProvider,
    SecretProtectionProvider, SpeechRecognizerProvider, SpeechTranscriptionResult, UiTreeSnapshot,
};

/// Headless cross-platform mock used in automated CI tests across macOS/Windows/Linux.
pub struct MockPlatform {
    foreground: RwLock<ForegroundAppInfo>,
    last_external: RwLock<Option<ExternalWindowRef>>,
    clipboard: RwLock<String>,
}

impl MockPlatform {
    pub fn new(foreground: ForegroundAppInfo) -> Self {
        Self {
            foreground: RwLock::new(foreground),
            last_external: RwLock::new(None),
            clipboard: RwLock::new(String::new()),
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
            web_text_excerpt: String::new(),
            display_id: "main".into(),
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

    fn media_control(&self, _action: MediaAction) -> PlatformResult<()> {
        Ok(())
    }

    fn read_clipboard(&self) -> PlatformResult<String> {
        self.clipboard
            .read()
            .map(|g| g.clone())
            .map_err(|e| PlatformError::Internal(e.to_string()))
    }

    fn write_clipboard(&self, text: &str) -> PlatformResult<()> {
        let mut g = self
            .clipboard
            .write()
            .map_err(|e| PlatformError::Internal(e.to_string()))?;
        *g = text.to_string();
        Ok(())
    }
}

impl ApplicationLauncher for MockPlatform {
    fn launch_app(&self, app_name: &str) -> PlatformResult<()> {
        if app_name.trim().is_empty() {
            return Err(PlatformError::Internal("empty app name".into()));
        }
        Ok(())
    }

    fn open_url(&self, url: &str, _app_name: Option<&str>) -> PlatformResult<()> {
        let _ = validate_http_url(url)?;
        Ok(())
    }

    fn list_installed_apps(&self) -> PlatformResult<Vec<InstalledAppInfo>> {
        Ok(vec![
            InstalledAppInfo {
                name: "NeteaseMusic".into(),
                localized_name: "网易云音乐".into(),
                bundle_id: "com.netease.163music".into(),
                path: "/Applications/NeteaseMusic.app".into(),
            },
            InstalledAppInfo {
                name: "Notes".into(),
                localized_name: "备忘录".into(),
                bundle_id: "com.apple.Notes".into(),
                path: "/System/Applications/Notes.app".into(),
            },
        ])
    }
}

impl ScreenPerceptionProvider for MockPlatform {
    fn list_displays(&self) -> Vec<DisplayBoundsInfo> {
        vec![
            DisplayBoundsInfo {
                display_id: "main".into(),
                origin_x: 0.0,
                origin_y: 0.0,
                width: 1920.0,
                height: 1080.0,
                is_main: true,
            },
            DisplayBoundsInfo {
                display_id: "display:2".into(),
                origin_x: 1920.0,
                origin_y: 0.0,
                width: 2560.0,
                height: 1440.0,
                is_main: false,
            },
        ]
    }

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

    fn ocr_active_screen(&self, _language: &str) -> PlatformResult<OcrScreenResult> {
        Ok(OcrScreenResult {
            blocks: vec![OcrTextBlock {
                text: "播放全部".into(),
                confidence: 0.99,
                bounds: DisplayNormalizedCoord {
                    display_id: "main".into(),
                    nx: 0.32,
                    ny: 0.42,
                },
            }],
            latency_ms: 4,
            engine: "mock_ocr".into(),
            display_id: "main".into(),
        })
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

const MOCK_VAULT_MAGIC: &[u8; 8] = b"MGRV1T\0\0";
const MOCK_AES_KEY: [u8; 32] = [0x42u8; 32];

impl SecretProtectionProvider for MockPlatform {
    fn protect_secret_bytes(&self, plaintext: &[u8]) -> PlatformResult<Vec<u8>> {
        let unbound = UnboundKey::new(&AES_256_GCM, &MOCK_AES_KEY)
            .map_err(|_| PlatformError::Internal("mock AES init failed".into()))?;
        let key = LessSafeKey::new(unbound);
        let rng = SystemRandom::new();
        let mut nonce_bytes = [0u8; NONCE_LEN];
        rng.fill(&mut nonce_bytes)
            .map_err(|_| PlatformError::Internal("mock CSPRNG failed".into()))?;
        let mut buf = plaintext.to_vec();
        key.seal_in_place_append_tag(
            Nonce::assume_unique_for_key(nonce_bytes),
            Aad::from(MOCK_VAULT_MAGIC),
            &mut buf,
        )
        .map_err(|_| PlatformError::Internal("mock AES seal failed".into()))?;
        let mut out = Vec::with_capacity(8 + NONCE_LEN + buf.len());
        out.extend_from_slice(MOCK_VAULT_MAGIC);
        out.extend_from_slice(&nonce_bytes);
        out.extend_from_slice(&buf);
        Ok(out)
    }

    fn unprotect_secret_bytes(&self, ciphertext: &[u8]) -> PlatformResult<Vec<u8>> {
        if ciphertext.len() < 8 + NONCE_LEN + 16 || &ciphertext[..8] != MOCK_VAULT_MAGIC {
            return Err(PlatformError::Internal("invalid mock vault blob".into()));
        }
        let unbound = UnboundKey::new(&AES_256_GCM, &MOCK_AES_KEY)
            .map_err(|_| PlatformError::Internal("mock AES init failed".into()))?;
        let key = LessSafeKey::new(unbound);
        let mut nonce_bytes = [0u8; NONCE_LEN];
        nonce_bytes.copy_from_slice(&ciphertext[8..8 + NONCE_LEN]);
        let mut buf = ciphertext[8 + NONCE_LEN..].to_vec();
        let plain = key
            .open_in_place(
                Nonce::assume_unique_for_key(nonce_bytes),
                Aad::from(MOCK_VAULT_MAGIC),
                &mut buf,
            )
            .map_err(|_| PlatformError::Internal("mock AES open failed".into()))?;
        Ok(plain.to_vec())
    }

    fn harden_secret_file_permissions(&self, _path: &std::path::Path) -> PlatformResult<()> {
        Ok(())
    }
}

impl DesktopPlatform for MockPlatform {
    fn platform_name(&self) -> &'static str {
        "mock"
    }
}
