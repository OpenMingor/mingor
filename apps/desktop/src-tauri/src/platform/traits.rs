use serde::{Deserialize, Serialize};
use thiserror::Error;

#[derive(Debug, Error)]
pub enum PlatformError {
    #[error("permission denied for {0}")]
    PermissionDenied(String),
    #[error("invalid normalized coordinate: ({0}, {1})")]
    InvalidCoordinate(f64, f64),
    #[error("input injection blocked by hardware kill switch")]
    KillSwitchEngaged,
    #[error("operation blocked: foreground app is privacy locked ({0})")]
    PrivacyLocked(String),
    #[error("manual user cursor movement detected; agent yielded control")]
    UserTakeoverDetected,
    #[error("platform error: {0}")]
    Internal(String),
}

pub type PlatformResult<T> = Result<T, PlatformError>;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DisplayBoundsInfo {
    pub display_id: String,
    pub origin_x: f64,
    pub origin_y: f64,
    pub width: f64,
    pub height: f64,
    pub is_main: bool,
}

/// Pure multi-monitor geometry helper: picks the display with the largest
/// overlap area with the given window rectangle, falling back to the nearest
/// display center and finally the main display.
pub fn select_display_for_rect(
    displays: &[DisplayBoundsInfo],
    x: f64,
    y: f64,
    w: f64,
    h: f64,
) -> Option<DisplayBoundsInfo> {
    if displays.is_empty() {
        return None;
    }
    let rx1 = x;
    let ry1 = y;
    let rx2 = x + w.max(0.0);
    let ry2 = y + h.max(0.0);

    let mut best_overlap: Option<(&DisplayBoundsInfo, f64)> = None;
    for d in displays {
        let dx1 = d.origin_x;
        let dy1 = d.origin_y;
        let dx2 = d.origin_x + d.width.max(0.0);
        let dy2 = d.origin_y + d.height.max(0.0);
        let ox = (rx2.min(dx2) - rx1.max(dx1)).max(0.0);
        let oy = (ry2.min(dy2) - ry1.max(dy1)).max(0.0);
        let area = ox * oy;
        if area > 0.0 && best_overlap.is_none_or(|(_, best)| area > best) {
            best_overlap = Some((d, area));
        }
    }
    if let Some((d, _)) = best_overlap {
        return Some(d.clone());
    }

    let cx = x + w.max(0.0) / 2.0;
    let cy = y + h.max(0.0) / 2.0;
    let mut nearest: Option<(&DisplayBoundsInfo, f64)> = None;
    for d in displays {
        let dcx = d.origin_x + d.width / 2.0;
        let dcy = d.origin_y + d.height / 2.0;
        let dist_sq = (cx - dcx).powi(2) + (cy - dcy).powi(2);
        if nearest.is_none_or(|(_, best)| dist_sq < best) {
            nearest = Some((d, dist_sq));
        }
    }
    nearest
        .map(|(d, _)| d.clone())
        .or_else(|| displays.iter().find(|d| d.is_main).cloned())
        .or_else(|| displays.first().cloned())
}

/// Validates and normalizes an external web URL for `ApplicationLauncher::open_url`.
/// Strictly permits only `http://` and `https://` to prevent protocol / shell injection.
pub fn validate_http_url(raw: &str) -> PlatformResult<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > 2048 {
        return Err(PlatformError::Internal(
            "URL must be non-empty and at most 2048 characters".into(),
        ));
    }
    if trimmed.chars().any(|c| c.is_control() || c.is_whitespace()) {
        return Err(PlatformError::Internal(
            "URL must not contain whitespace or control characters".into(),
        ));
    }
    let lower = trimmed.to_lowercase();
    let rest = if let Some(r) = lower.strip_prefix("https://") {
        r
    } else if let Some(r) = lower.strip_prefix("http://") {
        r
    } else {
        return Err(PlatformError::Internal(
            "Only http:// and https:// URLs are permitted".into(),
        ));
    };
    let host = rest.split(['/', '?', '#']).next().unwrap_or("");
    if host.is_empty() || host.starts_with('.') {
        return Err(PlatformError::Internal(
            "URL must contain a valid hostname".into(),
        ));
    }
    Ok(trimmed.to_string())
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DisplayNormalizedCoord {
    pub display_id: String,
    pub nx: f64,
    pub ny: f64,
}

impl DisplayNormalizedCoord {
    pub fn validate(&self) -> PlatformResult<()> {
        if !(0.0..=1.0).contains(&self.nx) || !(0.0..=1.0).contains(&self.ny) {
            return Err(PlatformError::InvalidCoordinate(self.nx, self.ny));
        }
        Ok(())
    }

    pub fn to_logical_pixels(
        &self,
        origin_x: f64,
        origin_y: f64,
        width: f64,
        height: f64,
    ) -> PlatformResult<(f64, f64)> {
        self.validate()?;
        Ok((origin_x + self.nx * width, origin_y + self.ny * height))
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExternalWindowRef {
    pub app_id: String,
    pub app_name: String,
    pub window_title: String,
    pub pid: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ForegroundAppInfo {
    pub app_id: String,
    pub app_name: String,
    pub window_title: String,
    pub is_mingor_self: bool,
    #[serde(default)]
    pub pid: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopWindowInfo {
    pub app_name: String,
    pub app_id: String,
    pub window_title: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pid: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopContextSnapshot {
    pub platform: &'static str,
    pub captured_at: u64,
    pub privacy_locked: bool,
    pub active_window: Option<DesktopWindowInfo>,
    pub visible_windows: Vec<DesktopWindowInfo>,
    pub permissions: PermissionStatus,
    pub screen_capture_attached: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub screen_capture_note: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CapturedScreenFrame {
    pub mime_type: String,
    pub base64_data: String,
    pub width: u32,
    pub height: u32,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub display_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SpeechTranscriptionResult {
    pub text: String,
    pub latency_ms: u64,
    pub engine: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PermissionStatus {
    pub microphone: bool,
    pub screen_recording: bool,
    pub accessibility: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemPermissionCheck {
    pub id: String,
    pub granted: bool,
    pub requires_os_grant: bool,
    pub can_open_settings: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UiTreeNode {
    pub id: String,
    pub role: String,
    pub label: String,
    pub bounds: DisplayNormalizedCoord,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UiTreeSnapshot {
    pub target_app: String,
    pub nodes: Vec<UiTreeNode>,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub web_text_excerpt: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub display_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstalledAppInfo {
    pub name: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub localized_name: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub bundle_id: String,
    pub path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OcrTextBlock {
    pub text: String,
    pub confidence: f32,
    pub bounds: DisplayNormalizedCoord,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OcrScreenResult {
    pub blocks: Vec<OcrTextBlock>,
    pub latency_ms: u64,
    pub engine: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub display_id: String,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum MediaAction {
    PlayPause,
    Next,
    Previous,
    VolumeUp,
    VolumeDown,
    Mute,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MouseButton {
    Left,
    Right,
    Middle,
}

pub trait FocusTracker: Send + Sync {
    /// Returns the last active external application window (excluding Mingor itself).
    fn get_last_external_target(&self) -> PlatformResult<ExternalWindowRef>;
    fn record_external_target(&self, target: ExternalWindowRef) -> PlatformResult<()>;
    fn restore_focus(&self, target: &ExternalWindowRef) -> PlatformResult<()>;
}

pub trait PrivacyMonitor: Send + Sync {
    fn get_foreground_app(&self) -> PlatformResult<ForegroundAppInfo>;
    fn is_privacy_locked(&self, blacklist: &[String]) -> PlatformResult<bool> {
        let fg = self.get_foreground_app()?;
        let lower_name = fg.app_name.to_lowercase();
        let lower_id = fg.app_id.to_lowercase();
        Ok(blacklist.iter().any(|rule| {
            let r = rule.to_lowercase();
            lower_name.contains(&r) || lower_id.contains(&r)
        }))
    }
}

pub trait PermissionManager: Send + Sync {
    fn check_permissions(&self) -> PermissionStatus;

    fn detailed_permissions(&self) -> Vec<SystemPermissionCheck> {
        let p = self.check_permissions();
        vec![
            SystemPermissionCheck {
                id: "microphone".into(),
                granted: p.microphone,
                requires_os_grant: true,
                can_open_settings: false,
            },
            SystemPermissionCheck {
                id: "screen_recording".into(),
                granted: p.screen_recording,
                requires_os_grant: true,
                can_open_settings: false,
            },
            SystemPermissionCheck {
                id: "accessibility".into(),
                granted: p.accessibility,
                requires_os_grant: true,
                can_open_settings: false,
            },
        ]
    }

    fn open_permission_settings(&self, _permission_id: &str) -> PlatformResult<()> {
        Ok(())
    }
}

pub trait AccessibilityProvider: Send + Sync {
    fn get_window_ui_tree(
        &self,
        target: &ExternalWindowRef,
        max_depth: u8,
    ) -> PlatformResult<UiTreeSnapshot>;
}

pub trait InputController: Send + Sync {
    fn click(
        &self,
        coord: &DisplayNormalizedCoord,
        button: MouseButton,
        count: u8,
    ) -> PlatformResult<()>;
    fn type_text(&self, text: &str) -> PlatformResult<()>;
    fn press_hotkey(&self, modifiers: &[String], key: &str) -> PlatformResult<()>;
    fn scroll(
        &self,
        coord: Option<&DisplayNormalizedCoord>,
        delta_x: i32,
        delta_y: i32,
    ) -> PlatformResult<()>;
    fn get_cursor_position(&self) -> PlatformResult<(f64, f64)>;

    /// Sends OS-native system media / volume key commands without relying on app UI skins.
    fn media_control(&self, action: MediaAction) -> PlatformResult<()>;

    /// Reads plain text from the active OS clipboard.
    fn read_clipboard(&self) -> PlatformResult<String>;

    /// Writes plain text to the active OS clipboard for fast, accurate long-text pasting.
    fn write_clipboard(&self, text: &str) -> PlatformResult<()>;
}

pub trait ApplicationLauncher: Send + Sync {
    /// Launches a local desktop application safely without invoking a shell interpreter.
    fn launch_app(&self, app_name: &str) -> PlatformResult<()>;

    /// Opens an `http://` or `https://` URL directly in the specified browser app
    /// (or the OS default browser when `app_name` is `None`), immune to multi-monitor
    /// focus shifts and IME composition issues.
    fn open_url(&self, url: &str, app_name: Option<&str>) -> PlatformResult<()>;

    /// Dynamically discovers installed desktop applications (including localized display names)
    /// so the agent never guesses hard-coded app names.
    fn list_installed_apps(&self) -> PlatformResult<Vec<InstalledAppInfo>>;
}

pub trait ScreenPerceptionProvider: Send + Sync {
    /// Returns visible top-level external windows ordered front-to-back (Z-order),
    /// strictly excluding Mingor's own windows.
    fn list_visible_windows(&self, max_count: usize) -> PlatformResult<Vec<DesktopWindowInfo>>;

    /// Lists all active display bounds in the OS virtual desktop coordinate space.
    fn list_displays(&self) -> Vec<DisplayBoundsInfo> {
        Vec::new()
    }

    /// Resolves the logical bounds of a display identifier (`"main"` or `"display:<id>"`).
    fn get_display_bounds(&self, display_id: &str) -> Option<DisplayBoundsInfo> {
        let displays = self.list_displays();
        if display_id.trim().is_empty() || display_id == "main" {
            return displays
                .iter()
                .find(|d| d.is_main)
                .cloned()
                .or_else(|| displays.into_iter().next());
        }
        displays
            .iter()
            .find(|d| d.display_id == display_id)
            .cloned()
            .or_else(|| displays.iter().find(|d| d.is_main).cloned())
    }

    /// Resolves which display currently hosts the given target window (or the active external window).
    fn resolve_display_for_target(&self, _target: Option<&ExternalWindowRef>) -> String {
        "main".into()
    }

    /// Captures a scaled JPEG snapshot of the active display on demand.
    /// Must fail cleanly with `PlatformError::PermissionDenied` when OS screen capture
    /// permission is not granted.
    fn capture_active_screen(&self, max_dimension_px: u32) -> PlatformResult<CapturedScreenFrame>;

    /// Captures a scaled JPEG snapshot of the specified display (or the active external window's display).
    fn capture_display_screen(
        &self,
        max_dimension_px: u32,
        _display_id: Option<&str>,
    ) -> PlatformResult<CapturedScreenFrame> {
        self.capture_active_screen(max_dimension_px)
    }

    /// Runs zero-Python OS-native OCR (macOS Vision.framework / Windows.Media.Ocr) over the
    /// active display, returning recognized text blocks with normalized (nx, ny) center coords
    /// so even text-only LLMs can accurately perceive and click any on-screen UI control.
    fn ocr_active_screen(&self, language: &str) -> PlatformResult<OcrScreenResult>;

    /// Runs zero-Python OS-native OCR over the specified display (or the active external window's display).
    fn ocr_display_screen(
        &self,
        language: &str,
        _display_id: Option<&str>,
    ) -> PlatformResult<OcrScreenResult> {
        self.ocr_active_screen(language)
    }
}

pub trait SpeechRecognizerProvider: Send + Sync {
    /// Transcribes a 16kHz mono PCM16 WAV buffer using the OS-native zero-config
    /// speech recognizer (macOS Speech.framework / Windows System.Speech), with zero
    /// Python runtime dependencies and no external API keys required.
    fn transcribe_wav_native(
        &self,
        wav_bytes: &[u8],
        language: &str,
    ) -> PlatformResult<SpeechTranscriptionResult>;
}

pub trait SecretProtectionProvider: Send + Sync {
    /// Encrypts secret bytes for at-rest storage in `credentials.vault` without
    /// triggering intrusive OS password dialogs.
    /// - Windows: native DPAPI (`CryptProtectData`, `CRYPTPROTECT_UI_FORBIDDEN`).
    /// - macOS: device-bound AES-256-GCM authenticated encryption + `0600` seed.
    fn protect_secret_bytes(&self, plaintext: &[u8]) -> PlatformResult<Vec<u8>>;

    /// Decrypts secret bytes previously protected by `protect_secret_bytes`.
    fn unprotect_secret_bytes(&self, ciphertext: &[u8]) -> PlatformResult<Vec<u8>>;

    /// Applies owner-only permissions (e.g. Unix `0600`) to local vault files.
    fn harden_secret_file_permissions(&self, path: &std::path::Path) -> PlatformResult<()>;
}

pub trait DesktopPlatform:
    FocusTracker
    + PrivacyMonitor
    + PermissionManager
    + AccessibilityProvider
    + InputController
    + ApplicationLauncher
    + ScreenPerceptionProvider
    + SpeechRecognizerProvider
    + SecretProtectionProvider
    + Send
    + Sync
{
    fn platform_name(&self) -> &'static str;
}
