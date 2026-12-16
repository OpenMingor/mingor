#[cfg(target_os = "macos")]
use base64::Engine as _;
#[cfg(target_os = "macos")]
use std::ffi::{c_char, c_void};
#[cfg(target_os = "macos")]
use std::fs;
#[cfg(target_os = "macos")]
use std::process::Command;
#[cfg(target_os = "macos")]
use std::sync::RwLock;
#[cfg(target_os = "macos")]
use std::time::{SystemTime, UNIX_EPOCH};

#[cfg(target_os = "macos")]
use super::traits::{
    AccessibilityProvider, ApplicationLauncher, CapturedScreenFrame, DesktopPlatform,
    DesktopWindowInfo, DisplayNormalizedCoord, ExternalWindowRef, FocusTracker, ForegroundAppInfo,
    InputController, MouseButton, PermissionManager, PermissionStatus, PlatformError,
    PlatformResult, PrivacyMonitor, ScreenPerceptionProvider, UiTreeSnapshot,
};

#[cfg(target_os = "macos")]
mod native_cg {
    use super::{c_char, c_void};

    pub const K_CF_STRING_ENCODING_UTF8: u32 = 0x0800_0100;
    pub const K_CF_NUMBER_SINT32_TYPE: isize = 3;
    pub const K_CF_NUMBER_SINT64_TYPE: isize = 4;
    pub const K_CF_NUMBER_FLOAT64_TYPE: isize = 6;
    pub const K_CG_WINDOW_LIST_OPTION_ON_SCREEN_ONLY: u32 = 1 << 0;
    pub const K_CG_WINDOW_LIST_EXCLUDE_DESKTOP_ELEMENTS: u32 = 1 << 4;

    #[link(name = "CoreFoundation", kind = "framework")]
    extern "C" {
        pub fn CFArrayGetCount(the_array: *const c_void) -> isize;
        pub fn CFArrayGetValueAtIndex(the_array: *const c_void, idx: isize) -> *const c_void;
        pub fn CFDictionaryGetValue(the_dict: *const c_void, key: *const c_void) -> *const c_void;
        pub fn CFStringCreateWithBytes(
            alloc: *const c_void,
            bytes: *const u8,
            num_bytes: isize,
            encoding: u32,
            is_external_representation: u8,
        ) -> *const c_void;
        pub fn CFStringGetLength(the_string: *const c_void) -> isize;
        pub fn CFStringGetMaximumSizeForEncoding(length: isize, encoding: u32) -> isize;
        pub fn CFStringGetCString(
            the_string: *const c_void,
            buffer: *mut c_char,
            buffer_size: isize,
            encoding: u32,
        ) -> u8;
        pub fn CFNumberGetValue(
            number: *const c_void,
            the_type: isize,
            value_ptr: *mut c_void,
        ) -> u8;
        pub fn CFRelease(cf: *const c_void);
    }

    #[link(name = "CoreGraphics", kind = "framework")]
    extern "C" {
        pub fn CGPreflightScreenCaptureAccess() -> bool;
        pub fn CGWindowListCopyWindowInfo(option: u32, relative_to_window: u32) -> *const c_void;
    }

    #[link(name = "ApplicationServices", kind = "framework")]
    extern "C" {
        pub fn AXIsProcessTrusted() -> bool;
    }

    pub struct OwnedCf(*const c_void);

    impl OwnedCf {
        pub fn from_raw(ptr: *const c_void) -> Option<Self> {
            if ptr.is_null() {
                None
            } else {
                Some(Self(ptr))
            }
        }

        pub fn as_ptr(&self) -> *const c_void {
            self.0
        }
    }

    impl Drop for OwnedCf {
        fn drop(&mut self) {
            if !self.0.is_null() {
                unsafe { CFRelease(self.0) };
            }
        }
    }

    pub fn cf_str(s: &str) -> Option<OwnedCf> {
        let ptr = unsafe {
            CFStringCreateWithBytes(
                std::ptr::null(),
                s.as_ptr(),
                s.len() as isize,
                K_CF_STRING_ENCODING_UTF8,
                0,
            )
        };
        OwnedCf::from_raw(ptr)
    }

    pub fn cf_string_to_rust(ptr: *const c_void) -> Option<String> {
        if ptr.is_null() {
            return None;
        }
        unsafe {
            let len = CFStringGetLength(ptr);
            if len <= 0 {
                return Some(String::new());
            }
            let max_size = CFStringGetMaximumSizeForEncoding(len, K_CF_STRING_ENCODING_UTF8) + 1;
            if max_size <= 1 || max_size > 65_536 {
                return None;
            }
            let mut buf = vec![0u8; max_size as usize];
            let ok = CFStringGetCString(
                ptr,
                buf.as_mut_ptr() as *mut c_char,
                max_size,
                K_CF_STRING_ENCODING_UTF8,
            );
            if ok == 0 {
                return None;
            }
            let nul_pos = buf.iter().position(|&b| b == 0).unwrap_or(buf.len());
            Some(String::from_utf8_lossy(&buf[..nul_pos]).into_owned())
        }
    }

    pub fn dict_get_i64(dict: *const c_void, key: &OwnedCf) -> Option<i64> {
        let val = unsafe { CFDictionaryGetValue(dict, key.as_ptr()) };
        if val.is_null() {
            return None;
        }
        let mut out: i64 = 0;
        let ok = unsafe {
            CFNumberGetValue(
                val,
                K_CF_NUMBER_SINT64_TYPE,
                (&mut out as *mut i64) as *mut c_void,
            )
        };
        if ok != 0 {
            return Some(out);
        }
        let mut out32: i32 = 0;
        let ok32 = unsafe {
            CFNumberGetValue(
                val,
                K_CF_NUMBER_SINT32_TYPE,
                (&mut out32 as *mut i32) as *mut c_void,
            )
        };
        if ok32 != 0 {
            Some(i64::from(out32))
        } else {
            None
        }
    }

    pub fn dict_get_f64(dict: *const c_void, key: &OwnedCf) -> Option<f64> {
        let val = unsafe { CFDictionaryGetValue(dict, key.as_ptr()) };
        if val.is_null() {
            return None;
        }
        let mut out: f64 = 0.0;
        let ok = unsafe {
            CFNumberGetValue(
                val,
                K_CF_NUMBER_FLOAT64_TYPE,
                (&mut out as *mut f64) as *mut c_void,
            )
        };
        if ok != 0 {
            Some(out)
        } else {
            None
        }
    }

    pub fn dict_get_string(dict: *const c_void, key: &OwnedCf) -> Option<String> {
        let val = unsafe { CFDictionaryGetValue(dict, key.as_ptr()) };
        cf_string_to_rust(val)
    }

    pub fn has_screen_recording_permission() -> bool {
        unsafe { CGPreflightScreenCaptureAccess() }
    }

    pub fn has_accessibility_permission() -> bool {
        unsafe { AXIsProcessTrusted() }
    }
}

#[cfg(target_os = "macos")]
fn is_mingor_process(app_name: &str, app_id: &str, pid: u32) -> bool {
    if pid != 0 && pid == std::process::id() {
        return true;
    }
    let lower_name = app_name.to_lowercase();
    let lower_id = app_id.to_lowercase();
    lower_id == "ai.mingor.desktop"
        || lower_name == "mingor"
        || lower_name == "mingor-desktop"
        || lower_name == "mingor_desktop"
}

#[cfg(target_os = "macos")]
fn is_system_chrome_owner(owner_name: &str) -> bool {
    matches!(
        owner_name,
        "Window Server"
            | "Dock"
            | "Control Center"
            | "Notification Center"
            | "SystemUIServer"
            | "Spotlight"
            | "Wallpaper"
    )
}

#[cfg(target_os = "macos")]
fn query_visible_cg_windows(max_count: usize) -> Vec<DesktopWindowInfo> {
    use native_cg::*;

    let mut result = Vec::new();
    let Some(list) = OwnedCf::from_raw(unsafe {
        CGWindowListCopyWindowInfo(
            K_CG_WINDOW_LIST_OPTION_ON_SCREEN_ONLY | K_CG_WINDOW_LIST_EXCLUDE_DESKTOP_ELEMENTS,
            0,
        )
    }) else {
        return result;
    };

    let (Some(k_layer), Some(k_owner), Some(k_pid), Some(k_name), Some(k_alpha), Some(k_bounds)) = (
        cf_str("kCGWindowLayer"),
        cf_str("kCGWindowOwnerName"),
        cf_str("kCGWindowOwnerPID"),
        cf_str("kCGWindowName"),
        cf_str("kCGWindowAlpha"),
        cf_str("kCGWindowBounds"),
    ) else {
        return result;
    };
    let (Some(k_width), Some(k_height)) = (cf_str("Width"), cf_str("Height")) else {
        return result;
    };

    let count = unsafe { CFArrayGetCount(list.as_ptr()) };
    for idx in 0..count {
        if result.len() >= max_count {
            break;
        }
        let dict = unsafe { CFArrayGetValueAtIndex(list.as_ptr(), idx) };
        if dict.is_null() {
            continue;
        }

        // Only normal application windows (layer 0) that are visible on screen
        if dict_get_i64(dict, &k_layer).unwrap_or(-1) != 0 {
            continue;
        }
        if dict_get_f64(dict, &k_alpha).unwrap_or(1.0) <= 0.01 {
            continue;
        }

        let bounds_dict = unsafe { CFDictionaryGetValue(dict, k_bounds.as_ptr()) };
        if !bounds_dict.is_null() {
            let w = dict_get_f64(bounds_dict, &k_width).unwrap_or(0.0);
            let h = dict_get_f64(bounds_dict, &k_height).unwrap_or(0.0);
            if w < 80.0 || h < 50.0 {
                continue;
            }
        }

        let owner = dict_get_string(dict, &k_owner)
            .unwrap_or_default()
            .trim()
            .to_string();
        if owner.is_empty() || is_system_chrome_owner(&owner) {
            continue;
        }

        let pid = dict_get_i64(dict, &k_pid)
            .and_then(|v| u32::try_from(v).ok())
            .unwrap_or(0);
        if is_mingor_process(&owner, "", pid) {
            continue;
        }

        let title = dict_get_string(dict, &k_name)
            .unwrap_or_default()
            .trim()
            .to_string();

        // Deduplicate identical (owner, title) entries caused by helper child layers
        let already_seen = result.iter().any(|w: &DesktopWindowInfo| {
            w.app_name == owner && w.window_title == title && w.pid == Some(pid)
        });
        if already_seen {
            continue;
        }

        result.push(DesktopWindowInfo {
            app_name: owner,
            app_id: String::new(),
            window_title: title,
            pid: if pid > 0 { Some(pid) } else { None },
        });
    }

    result
}

#[cfg(target_os = "macos")]
fn parse_sips_dimensions(output: &str) -> (u32, u32) {
    let mut width = 1280u32;
    let mut height = 720u32;
    for line in output.lines() {
        let trimmed = line.trim();
        if let Some(val) = trimmed.strip_prefix("pixelWidth:") {
            if let Ok(parsed) = val.trim().parse::<u32>() {
                if parsed > 0 {
                    width = parsed;
                }
            }
        } else if let Some(val) = trimmed.strip_prefix("pixelHeight:") {
            if let Ok(parsed) = val.trim().parse::<u32>() {
                if parsed > 0 {
                    height = parsed;
                }
            }
        }
    }
    (width, height)
}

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
        if is_mingor_process(&target.app_name, &target.app_id, target.pid) {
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
                        .args([
                            "info", "-only", "name", "-only", "bundleid", "-only", "pid", &asn,
                        ])
                        .output()
                    {
                        if info_out.status.success() {
                            let raw = String::from_utf8_lossy(&info_out.stdout);
                            let mut app_name = String::new();
                            let mut app_id = String::new();
                            let mut pid = 0u32;
                            for line in raw.lines() {
                                if let Some(val) = line.split('=').nth(1) {
                                    let cleaned = val.trim().trim_matches('"').to_string();
                                    if line.contains("CFBundleIdentifier") {
                                        app_id = cleaned;
                                    } else if line.contains("LSDisplayName") {
                                        app_name = cleaned;
                                    } else if line.contains("\"pid\"") {
                                        pid = cleaned.parse::<u32>().unwrap_or(0);
                                    }
                                }
                            }
                            if !app_name.is_empty() || !app_id.is_empty() {
                                let is_self = is_mingor_process(&app_name, &app_id, pid);
                                let mut window_title = String::new();
                                if !is_self {
                                    let windows = query_visible_cg_windows(12);
                                    if let Some(matched) = windows.iter().find(|w| {
                                        (pid > 0 && w.pid == Some(pid))
                                            || w.app_name.eq_ignore_ascii_case(&app_name)
                                    }) {
                                        window_title = matched.window_title.clone();
                                    }
                                }
                                return Ok(ForegroundAppInfo {
                                    app_id,
                                    app_name,
                                    window_title,
                                    is_mingor_self: is_self,
                                    pid,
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
            pid: std::process::id(),
        })
    }
}

#[cfg(target_os = "macos")]
impl PermissionManager for MacOsPlatform {
    fn check_permissions(&self) -> PermissionStatus {
        PermissionStatus {
            microphone: true,
            screen_recording: native_cg::has_screen_recording_permission(),
            accessibility: native_cg::has_accessibility_permission(),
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
impl ScreenPerceptionProvider for MacOsPlatform {
    fn list_visible_windows(&self, max_count: usize) -> PlatformResult<Vec<DesktopWindowInfo>> {
        Ok(query_visible_cg_windows(max_count.clamp(1, 16)))
    }

    fn capture_active_screen(&self, max_dimension_px: u32) -> PlatformResult<CapturedScreenFrame> {
        if !native_cg::has_screen_recording_permission() {
            return Err(PlatformError::PermissionDenied("screen_recording".into()));
        }

        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let pid = std::process::id();
        let raw_path = std::env::temp_dir().join(format!("mingor-cap-{pid}-{stamp}.jpg"));
        let scaled_path = std::env::temp_dir().join(format!("mingor-cap-{pid}-{stamp}-s.jpg"));

        let capture_status = Command::new("/usr/sbin/screencapture")
            .args(["-x", "-m", "-t", "jpg"])
            .arg(&raw_path)
            .status()
            .map_err(|e| PlatformError::Internal(format!("screencapture failed: {e}")))?;

        if !capture_status.success() || !raw_path.exists() {
            let _ = fs::remove_file(&raw_path);
            return Err(PlatformError::Internal(
                "screencapture did not produce an image".into(),
            ));
        }

        let max_dim = max_dimension_px.clamp(640, 1600);
        let scale_ok = Command::new("/usr/bin/sips")
            .args([
                "-Z",
                &max_dim.to_string(),
                "-s",
                "format",
                "jpeg",
                "-s",
                "formatOptions",
                "72",
            ])
            .arg(&raw_path)
            .arg("--out")
            .arg(&scaled_path)
            .output()
            .map(|o| o.status.success() && scaled_path.exists())
            .unwrap_or(false);

        let final_path = if scale_ok { &scaled_path } else { &raw_path };
        let dims_out = Command::new("/usr/bin/sips")
            .args(["-g", "pixelWidth", "-g", "pixelHeight"])
            .arg(final_path)
            .output()
            .ok()
            .map(|o| String::from_utf8_lossy(&o.stdout).into_owned())
            .unwrap_or_default();
        let (width, height) = parse_sips_dimensions(&dims_out);

        let bytes = fs::read(final_path)
            .map_err(|e| PlatformError::Internal(format!("failed reading screenshot: {e}")));
        let _ = fs::remove_file(&raw_path);
        let _ = fs::remove_file(&scaled_path);
        let bytes = bytes?;

        if bytes.is_empty() {
            return Err(PlatformError::Internal(
                "captured screenshot is empty".into(),
            ));
        }

        Ok(CapturedScreenFrame {
            mime_type: "image/jpeg".into(),
            base64_data: base64::engine::general_purpose::STANDARD.encode(bytes),
            width,
            height,
        })
    }
}

#[cfg(target_os = "macos")]
impl DesktopPlatform for MacOsPlatform {
    fn platform_name(&self) -> &'static str {
        "macos"
    }
}

#[cfg(all(test, target_os = "macos"))]
mod tests {
    use super::*;

    #[test]
    fn macos_can_query_permissions_and_visible_windows() {
        let platform = MacOsPlatform::new();
        let perms = platform.check_permissions();
        assert!(perms.microphone);

        let fg = platform.get_foreground_app().expect("foreground app query");
        assert!(!fg.app_name.is_empty());

        let windows = platform
            .list_visible_windows(8)
            .expect("visible windows query");
        for win in &windows {
            assert!(!win.app_name.is_empty());
            assert!(!is_mingor_process(
                &win.app_name,
                &win.app_id,
                win.pid.unwrap_or(0)
            ));
        }
    }
}
