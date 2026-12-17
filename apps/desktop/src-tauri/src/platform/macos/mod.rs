#[cfg(target_os = "macos")]
use base64::Engine as _;
#[cfg(target_os = "macos")]
use ring::aead::{Aad, LessSafeKey, Nonce, UnboundKey, AES_256_GCM, NONCE_LEN};
#[cfg(target_os = "macos")]
use ring::digest::{Context as Sha256Context, SHA256};
#[cfg(target_os = "macos")]
use ring::rand::{SecureRandom, SystemRandom};
#[cfg(target_os = "macos")]
use std::collections::{HashSet, VecDeque};
#[cfg(target_os = "macos")]
use std::ffi::{c_char, c_void, CStr, CString};
#[cfg(target_os = "macos")]
use std::fs;
#[cfg(target_os = "macos")]
use std::io::Write as _;
#[cfg(target_os = "macos")]
use std::os::unix::fs::PermissionsExt;
#[cfg(target_os = "macos")]
use std::path::{Path, PathBuf};
#[cfg(target_os = "macos")]
use std::process::{Command, Stdio};
#[cfg(target_os = "macos")]
use std::sync::atomic::{AtomicU64, Ordering as AtomicOrdering};
#[cfg(target_os = "macos")]
use std::sync::{OnceLock, RwLock};
#[cfg(target_os = "macos")]
use std::thread;
#[cfg(target_os = "macos")]
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

#[cfg(target_os = "macos")]
use super::traits::{
    select_display_for_rect, validate_http_url, AccessibilityProvider, ApplicationLauncher,
    CapturedScreenFrame, DesktopPlatform, DesktopWindowInfo, DisplayBoundsInfo,
    DisplayNormalizedCoord, ExternalWindowRef, FocusTracker, ForegroundAppInfo, InputController,
    InstalledAppInfo, MediaAction, MouseButton, OcrScreenResult, OcrTextBlock, PermissionManager,
    PermissionStatus, PlatformError, PlatformResult, PrivacyMonitor, ScreenPerceptionProvider,
    SecretProtectionProvider, SpeechRecognizerProvider, SpeechTranscriptionResult,
    SystemPermissionCheck, UiTreeNode, UiTreeSnapshot,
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

    pub const K_CG_HID_EVENT_TAP: u32 = 0;
    pub const K_CG_EVENT_SOURCE_STATE_PRIVATE: i32 = -1;
    pub const K_CG_EVENT_LEFT_MOUSE_DOWN: u32 = 1;
    pub const K_CG_EVENT_LEFT_MOUSE_UP: u32 = 2;
    pub const K_CG_EVENT_RIGHT_MOUSE_DOWN: u32 = 3;
    pub const K_CG_EVENT_RIGHT_MOUSE_UP: u32 = 4;
    pub const K_CG_EVENT_MOUSE_MOVED: u32 = 5;
    pub const K_CG_EVENT_OTHER_MOUSE_DOWN: u32 = 25;
    pub const K_CG_EVENT_OTHER_MOUSE_UP: u32 = 26;

    pub const K_CG_MOUSE_BUTTON_LEFT: u32 = 0;
    pub const K_CG_MOUSE_BUTTON_RIGHT: u32 = 1;
    pub const K_CG_MOUSE_BUTTON_CENTER: u32 = 2;
    pub const K_CG_MOUSE_EVENT_CLICK_STATE: u32 = 1;
    pub const K_CG_SCROLL_EVENT_UNIT_LINE: u32 = 1;

    pub const K_CG_EVENT_FLAG_MASK_SHIFT: u64 = 0x0002_0000;
    pub const K_CG_EVENT_FLAG_MASK_CONTROL: u64 = 0x0004_0000;
    pub const K_CG_EVENT_FLAG_MASK_ALTERNATE: u64 = 0x0008_0000;
    pub const K_CG_EVENT_FLAG_MASK_COMMAND: u64 = 0x0010_0000;

    pub const K_AX_ERROR_SUCCESS: i32 = 0;
    pub const K_AX_VALUE_TYPE_CGPOINT: i32 = 1;
    pub const K_AX_VALUE_TYPE_CGSIZE: i32 = 2;

    #[repr(C)]
    #[derive(Debug, Clone, Copy, Default)]
    pub struct CGPoint {
        pub x: f64,
        pub y: f64,
    }

    #[repr(C)]
    #[derive(Debug, Clone, Copy, Default)]
    pub struct CGSize {
        pub width: f64,
        pub height: f64,
    }

    #[repr(C)]
    #[derive(Debug, Clone, Copy, Default)]
    pub struct CGRect {
        pub origin: CGPoint,
        pub size: CGSize,
    }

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
        pub fn CFGetTypeID(cf: *const c_void) -> usize;
        pub fn CFStringGetTypeID() -> usize;
        pub fn CFArrayGetTypeID() -> usize;
        pub fn CFURLGetTypeID() -> usize;
        pub fn CFURLGetString(an_url: *const c_void) -> *const c_void;
        pub fn CFDictionaryCreate(
            allocator: *const c_void,
            keys: *const *const c_void,
            values: *const *const c_void,
            num_values: isize,
            key_callbacks: *const c_void,
            value_callbacks: *const c_void,
        ) -> *const c_void;
        pub static kCFTypeDictionaryKeyCallBacks: c_void;
        pub static kCFTypeDictionaryValueCallBacks: c_void;
        pub static kCFBooleanTrue: *const c_void;
        pub static kCFBooleanFalse: *const c_void;
        pub fn CFRetain(cf: *const c_void) -> *const c_void;
        pub fn CFRelease(cf: *const c_void);
    }

    #[link(name = "CoreGraphics", kind = "framework")]
    extern "C" {
        pub fn CGPreflightScreenCaptureAccess() -> bool;
        pub fn CGRequestScreenCaptureAccess() -> bool;
        pub fn CGWindowListCopyWindowInfo(option: u32, relative_to_window: u32) -> *const c_void;
        pub fn CGMainDisplayID() -> u32;
        pub fn CGGetActiveDisplayList(
            max_displays: u32,
            active_displays: *mut u32,
            display_count: *mut u32,
        ) -> i32;
        pub fn CGDisplayBounds(display: u32) -> CGRect;
        pub fn CGEventSourceCreate(state_id: i32) -> *const c_void;
        pub fn CGEventCreate(source: *const c_void) -> *const c_void;
        pub fn CGEventGetLocation(event: *const c_void) -> CGPoint;
        pub fn CGEventCreateMouseEvent(
            source: *const c_void,
            mouse_type: u32,
            mouse_cursor_position: CGPoint,
            mouse_button: u32,
        ) -> *const c_void;
        pub fn CGEventCreateKeyboardEvent(
            source: *const c_void,
            virtual_key: u16,
            key_down: bool,
        ) -> *const c_void;
        pub fn CGEventKeyboardSetUnicodeString(
            event: *const c_void,
            string_length: usize,
            unicode_string: *const u16,
        );
        pub fn CGEventSetFlags(event: *const c_void, flags: u64);
        pub fn CGEventSetIntegerValueField(event: *const c_void, field: u32, value: i64);
        pub fn CGEventCreateScrollWheelEvent(
            source: *const c_void,
            units: u32,
            wheel_count: u32,
            wheel1: i32,
            ...
        ) -> *const c_void;
        pub fn CGEventPost(tap: u32, event: *const c_void);
    }

    #[link(name = "ApplicationServices", kind = "framework")]
    extern "C" {
        pub fn AXIsProcessTrusted() -> bool;
        pub fn AXIsProcessTrustedWithOptions(options: *const c_void) -> bool;
        pub static kAXTrustedCheckOptionPrompt: *const c_void;
        pub fn AXUIElementCreateApplication(pid: i32) -> *const c_void;
        pub fn AXUIElementCopyAttributeValue(
            element: *const c_void,
            attribute: *const c_void,
            value: *mut *const c_void,
        ) -> i32;
        pub fn AXUIElementSetAttributeValue(
            element: *const c_void,
            attribute: *const c_void,
            value: *const c_void,
        ) -> i32;
        pub fn AXValueGetValue(value: *const c_void, the_type: i32, value_ptr: *mut c_void)
            -> bool;
        pub fn AXUIElementGetTypeID() -> usize;
        pub fn AXValueGetTypeID() -> usize;
    }

    #[link(name = "AVFoundation", kind = "framework")]
    extern "C" {}

    #[link(name = "objc", kind = "dylib")]
    extern "C" {
        fn objc_getClass(name: *const c_char) -> *const c_void;
        fn sel_registerName(name: *const c_char) -> *const c_void;
        fn objc_msgSend();
    }

    pub fn has_microphone_permission() -> bool {
        // Query AVFoundation `[AVCaptureDevice authorizationStatusForMediaType:@"soun"]`
        // (3 == AVAuthorizationStatusAuthorized). CFString is toll-free bridged to NSString.
        let Some(media_type) = cf_str("soun") else {
            return false;
        };
        unsafe {
            let cls = objc_getClass(c"AVCaptureDevice".as_ptr());
            if cls.is_null() {
                return true;
            }
            let sel = sel_registerName(c"authorizationStatusForMediaType:".as_ptr());
            if sel.is_null() {
                return true;
            }
            let send: unsafe extern "C" fn(*const c_void, *const c_void, *const c_void) -> isize =
                std::mem::transmute(objc_msgSend as *const ());
            let status = send(cls, sel, media_type.as_ptr());
            status == 3
        }
    }

    pub fn request_screen_capture_registration() {
        unsafe {
            let _ = CGRequestScreenCaptureAccess();
        }
    }

    pub fn check_accessibility_with_options(prompt: bool) -> bool {
        unsafe {
            let keys = [kAXTrustedCheckOptionPrompt];
            let values = [if prompt {
                kCFBooleanTrue
            } else {
                kCFBooleanFalse
            }];
            let key_cbs = &raw const kCFTypeDictionaryKeyCallBacks;
            let val_cbs = &raw const kCFTypeDictionaryValueCallBacks;
            if let Some(opts) = OwnedCf::from_raw(CFDictionaryCreate(
                std::ptr::null(),
                keys.as_ptr(),
                values.as_ptr(),
                1,
                key_cbs,
                val_cbs,
            )) {
                AXIsProcessTrustedWithOptions(opts.as_ptr())
            } else {
                AXIsProcessTrusted()
            }
        }
    }

    pub fn request_accessibility_prompt() {
        let _ = check_accessibility_with_options(true);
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

        pub fn retain_borrowed(ptr: *const c_void) -> Option<Self> {
            if ptr.is_null() {
                None
            } else {
                unsafe { CFRetain(ptr) };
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
            if CFGetTypeID(ptr) != CFStringGetTypeID() {
                return None;
            }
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

    pub fn main_display_bounds() -> CGRect {
        unsafe {
            let id = CGMainDisplayID();
            CGDisplayBounds(id)
        }
    }

    pub fn create_private_event_source() -> Option<OwnedCf> {
        OwnedCf::from_raw(unsafe { CGEventSourceCreate(K_CG_EVENT_SOURCE_STATE_PRIVATE) })
    }

    pub fn list_active_displays() -> Vec<(u32, usize, super::DisplayBoundsInfo)> {
        let main_id = unsafe { CGMainDisplayID() };
        let mut ids = [0u32; 16];
        let mut count: u32 = 0;
        let err = unsafe { CGGetActiveDisplayList(ids.len() as u32, ids.as_mut_ptr(), &mut count) };
        let valid_count = if err == 0 && count > 0 {
            (count as usize).min(ids.len())
        } else {
            0
        };
        if valid_count == 0 {
            let b = unsafe { CGDisplayBounds(main_id) };
            return vec![(
                main_id,
                1,
                super::DisplayBoundsInfo {
                    display_id: "main".into(),
                    origin_x: b.origin.x,
                    origin_y: b.origin.y,
                    width: b.size.width.max(1.0),
                    height: b.size.height.max(1.0),
                    is_main: true,
                },
            )];
        }
        let mut out = Vec::with_capacity(valid_count);
        for (idx, &cg_id) in ids[..valid_count].iter().enumerate() {
            let b = unsafe { CGDisplayBounds(cg_id) };
            let is_main = cg_id == main_id;
            out.push((
                cg_id,
                idx + 1,
                super::DisplayBoundsInfo {
                    display_id: if is_main {
                        "main".into()
                    } else {
                        format!("display:{cg_id}")
                    },
                    origin_x: b.origin.x,
                    origin_y: b.origin.y,
                    width: b.size.width.max(1.0),
                    height: b.size.height.max(1.0),
                    is_main,
                },
            ));
        }
        out
    }

    pub fn resolve_display_by_id(display_id: &str) -> (u32, usize, super::DisplayBoundsInfo) {
        let displays = list_active_displays();
        let trimmed = display_id.trim();
        if trimmed.is_empty() || trimmed == "main" {
            if let Some(m) = displays.iter().find(|(_, _, info)| info.is_main) {
                return m.clone();
            }
            return displays[0].clone();
        }
        if let Some(hit) = displays
            .iter()
            .find(|(cg_id, _, info)| info.display_id == trimmed || cg_id.to_string() == trimmed)
        {
            return hit.clone();
        }
        if let Some(raw_num) = trimmed.strip_prefix("display:") {
            if let Ok(parsed) = raw_num.parse::<u32>() {
                if let Some(hit) = displays.iter().find(|(cg_id, _, _)| *cg_id == parsed) {
                    return hit.clone();
                }
            }
        }
        displays
            .iter()
            .find(|(_, _, info)| info.is_main)
            .cloned()
            .unwrap_or_else(|| displays[0].clone())
    }

    pub fn find_window_bounds_cg(pid: u32, app_name: &str) -> Option<CGRect> {
        let list = OwnedCf::from_raw(unsafe {
            CGWindowListCopyWindowInfo(
                K_CG_WINDOW_LIST_OPTION_ON_SCREEN_ONLY | K_CG_WINDOW_LIST_EXCLUDE_DESKTOP_ELEMENTS,
                0,
            )
        })?;
        let (Some(k_layer), Some(k_owner), Some(k_pid), Some(k_alpha), Some(k_bounds)) = (
            cf_str("kCGWindowLayer"),
            cf_str("kCGWindowOwnerName"),
            cf_str("kCGWindowOwnerPID"),
            cf_str("kCGWindowAlpha"),
            cf_str("kCGWindowBounds"),
        ) else {
            return None;
        };
        let (Some(k_x), Some(k_y), Some(k_width), Some(k_height)) =
            (cf_str("X"), cf_str("Y"), cf_str("Width"), cf_str("Height"))
        else {
            return None;
        };

        let target_lower = app_name.trim().to_lowercase();
        let target_canon = super::canonicalize_macos_app_name(app_name).to_lowercase();
        let count = unsafe { CFArrayGetCount(list.as_ptr()) };

        for idx in 0..count {
            let dict = unsafe { CFArrayGetValueAtIndex(list.as_ptr(), idx) };
            if dict.is_null() {
                continue;
            }
            if dict_get_i64(dict, &k_layer).unwrap_or(-1) != 0 {
                continue;
            }
            if dict_get_f64(dict, &k_alpha).unwrap_or(1.0) <= 0.01 {
                continue;
            }
            let bounds_dict = unsafe { CFDictionaryGetValue(dict, k_bounds.as_ptr()) };
            if bounds_dict.is_null() {
                continue;
            }
            let w = dict_get_f64(bounds_dict, &k_width).unwrap_or(0.0);
            let h = dict_get_f64(bounds_dict, &k_height).unwrap_or(0.0);
            if w < 80.0 || h < 50.0 {
                continue;
            }
            let win_pid = dict_get_i64(dict, &k_pid)
                .and_then(|v| u32::try_from(v).ok())
                .unwrap_or(0);
            let owner = dict_get_string(dict, &k_owner).unwrap_or_default();
            if super::is_mingor_process(&owner, "", win_pid)
                || super::is_system_chrome_owner(&owner)
            {
                continue;
            }

            let pid_hit = pid > 0 && win_pid == pid;
            let owner_lower = owner.to_lowercase();
            let owner_canon = super::canonicalize_macos_app_name(&owner).to_lowercase();
            let name_hit = !target_lower.is_empty()
                && (owner_lower == target_lower
                    || owner_lower == target_canon
                    || owner_canon == target_lower
                    || owner_canon == target_canon
                    || owner_lower.contains(&target_lower)
                    || owner_lower.contains(&target_canon)
                    || owner_canon.contains(&target_canon)
                    || target_lower.contains(&owner_lower));
            if pid_hit || name_hit {
                let x = dict_get_f64(bounds_dict, &k_x).unwrap_or(0.0);
                let y = dict_get_f64(bounds_dict, &k_y).unwrap_or(0.0);
                return Some(CGRect {
                    origin: CGPoint { x, y },
                    size: CGSize {
                        width: w,
                        height: h,
                    },
                });
            }
        }
        None
    }

    pub fn ax_copy_attr(elem: *const c_void, attr_name: &str) -> Option<OwnedCf> {
        let key = cf_str(attr_name)?;
        let mut out: *const c_void = std::ptr::null();
        let err = unsafe { AXUIElementCopyAttributeValue(elem, key.as_ptr(), &mut out) };
        if err == K_AX_ERROR_SUCCESS {
            OwnedCf::from_raw(out)
        } else {
            None
        }
    }

    pub fn ax_get_string(elem: *const c_void, attr_name: &str) -> Option<String> {
        let val = ax_copy_attr(elem, attr_name)?;
        cf_string_to_rust(val.as_ptr())
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
    }

    pub fn ax_get_url(elem: *const c_void, attr_name: &str) -> Option<String> {
        let val = ax_copy_attr(elem, attr_name)?;
        unsafe {
            let tid = CFGetTypeID(val.as_ptr());
            if tid == CFStringGetTypeID() {
                return cf_string_to_rust(val.as_ptr())
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty());
            }
            if tid == CFURLGetTypeID() {
                let cf_s = CFURLGetString(val.as_ptr());
                return cf_string_to_rust(cf_s)
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty());
            }
        }
        None
    }

    pub fn ax_get_point(elem: *const c_void, attr_name: &str) -> Option<CGPoint> {
        let val = ax_copy_attr(elem, attr_name)?;
        unsafe {
            if CFGetTypeID(val.as_ptr()) != AXValueGetTypeID() {
                return None;
            }
            let mut pt = CGPoint::default();
            if AXValueGetValue(
                val.as_ptr(),
                K_AX_VALUE_TYPE_CGPOINT,
                (&mut pt as *mut CGPoint) as *mut c_void,
            ) {
                Some(pt)
            } else {
                None
            }
        }
    }

    pub fn ax_get_size(elem: *const c_void, attr_name: &str) -> Option<CGSize> {
        let val = ax_copy_attr(elem, attr_name)?;
        unsafe {
            if CFGetTypeID(val.as_ptr()) != AXValueGetTypeID() {
                return None;
            }
            let mut sz = CGSize::default();
            if AXValueGetValue(
                val.as_ptr(),
                K_AX_VALUE_TYPE_CGSIZE,
                (&mut sz as *mut CGSize) as *mut c_void,
            ) {
                Some(sz)
            } else {
                None
            }
        }
    }
}

#[cfg(target_os = "macos")]
fn macos_keycode_for_name(key: &str) -> Option<u16> {
    match key.trim().to_lowercase().as_str() {
        "a" => Some(0x00),
        "s" => Some(0x01),
        "d" => Some(0x02),
        "f" => Some(0x03),
        "h" => Some(0x04),
        "g" => Some(0x05),
        "z" => Some(0x06),
        "x" => Some(0x07),
        "c" => Some(0x08),
        "v" => Some(0x09),
        "b" => Some(0x0B),
        "q" => Some(0x0C),
        "w" => Some(0x0D),
        "e" => Some(0x0E),
        "r" => Some(0x0F),
        "y" => Some(0x10),
        "t" => Some(0x11),
        "1" => Some(0x12),
        "2" => Some(0x13),
        "3" => Some(0x14),
        "4" => Some(0x15),
        "6" => Some(0x16),
        "5" => Some(0x17),
        "=" | "equal" => Some(0x18),
        "9" => Some(0x19),
        "7" => Some(0x1A),
        "-" | "minus" => Some(0x1B),
        "8" => Some(0x1C),
        "0" => Some(0x1D),
        "]" => Some(0x1E),
        "o" => Some(0x1F),
        "u" => Some(0x20),
        "[" => Some(0x21),
        "i" => Some(0x22),
        "p" => Some(0x23),
        "return" | "enter" => Some(0x24),
        "l" => Some(0x25),
        "j" => Some(0x26),
        "'" => Some(0x27),
        "k" => Some(0x28),
        ";" => Some(0x29),
        "\\" => Some(0x2A),
        "," | "comma" => Some(0x2B),
        "/" | "slash" => Some(0x2C),
        "n" => Some(0x2D),
        "m" => Some(0x2E),
        "." | "period" => Some(0x2F),
        "tab" => Some(0x30),
        "space" | " " => Some(0x31),
        "`" => Some(0x32),
        "backspace" | "delete" => Some(0x33),
        "escape" | "esc" => Some(0x35),
        "f1" => Some(0x7A),
        "f2" => Some(0x78),
        "f3" => Some(0x63),
        "f4" => Some(0x76),
        "f5" => Some(0x60),
        "f6" => Some(0x61),
        "f7" => Some(0x62),
        "f8" => Some(0x64),
        "f9" => Some(0x65),
        "f10" => Some(0x6D),
        "f11" => Some(0x67),
        "f12" => Some(0x6F),
        "left" | "arrowleft" => Some(0x7B),
        "right" | "arrowright" => Some(0x7C),
        "down" | "arrowdown" => Some(0x7D),
        "up" | "arrowup" => Some(0x7E),
        _ => None,
    }
}

#[cfg(target_os = "macos")]
fn macos_modifier_flags(modifiers: &[String]) -> u64 {
    use native_cg::*;
    let mut flags = 0u64;
    for m in modifiers {
        match m.trim().to_lowercase().as_str() {
            "cmd" | "command" | "meta" | "super" => flags |= K_CG_EVENT_FLAG_MASK_COMMAND,
            "ctrl" | "control" => flags |= K_CG_EVENT_FLAG_MASK_CONTROL,
            "alt" | "option" | "opt" => flags |= K_CG_EVENT_FLAG_MASK_ALTERNATE,
            "shift" => flags |= K_CG_EVENT_FLAG_MASK_SHIFT,
            _ => {}
        }
    }
    flags
}

#[cfg(target_os = "macos")]
fn is_useful_ax_role(role: &str) -> bool {
    matches!(
        role,
        "AXButton"
            | "AXLink"
            | "AXTextField"
            | "AXTextArea"
            | "AXSearchField"
            | "AXCheckBox"
            | "AXRadioButton"
            | "AXPopUpButton"
            | "AXMenuButton"
            | "AXMenuItem"
            | "AXTab"
            | "AXSlider"
            | "AXComboBox"
            | "AXDisclosureTriangle"
            | "AXStaticText"
            | "AXHeading"
            | "AXCell"
            | "AXRow"
    )
}

#[cfg(target_os = "macos")]
fn is_layout_passthrough_ax_role(role: &str) -> bool {
    matches!(
        role,
        "AXWindow"
            | "AXGroup"
            | "AXScrollArea"
            | "AXSplitGroup"
            | "AXTabGroup"
            | "AXToolbar"
            | "AXBrowser"
            | "AXSheet"
            | "AXUnknown"
            | "AXLayoutArea"
            | "AXLayoutItem"
            | "AXGenericElement"
            | "AXWebArea"
            | "AXList"
            | "AXOutline"
            | "AXTable"
            | "AXLandmarkMain"
            | "AXLandmarkNavigation"
            | "AXLandmarkBanner"
            | "AXLandmarkContentInfo"
            | "AXLandmarkSearch"
            | "AXLandmarkRegion"
            | "AXSection"
    )
}

#[cfg(target_os = "macos")]
fn is_likely_browser_app(app_name: &str) -> bool {
    let lower = canonicalize_macos_app_name(app_name).to_lowercase();
    lower.contains("chrome")
        || lower.contains("safari")
        || lower.contains("edge")
        || lower.contains("firefox")
        || lower.contains("arc")
        || lower.contains("brave")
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
fn sanitize_app_arg(raw: &str) -> PlatformResult<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > 80 || trimmed.contains([';', '&', '|', '`', '$', '\n'])
    {
        return Err(PlatformError::Internal(
            "invalid application identifier".into(),
        ));
    }
    Ok(trimmed.to_string())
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

    fn restore_focus(&self, target: &ExternalWindowRef) -> PlatformResult<()> {
        if is_mingor_process(&target.app_name, &target.app_id, target.pid) {
            return Ok(());
        }

        // Prefer bundle identifier (`open -b`), falling back to display name (`open -a`)
        if !target.app_id.trim().is_empty() {
            let bundle_id = sanitize_app_arg(&target.app_id)?;
            if let Ok(status) = Command::new("/usr/bin/open")
                .args(["-b", &bundle_id])
                .status()
            {
                if status.success() {
                    thread::sleep(Duration::from_millis(90));
                    return Ok(());
                }
            }
        }

        if !target.app_name.trim().is_empty() {
            let canonical = canonicalize_macos_app_name(&target.app_name);
            let name = sanitize_app_arg(&canonical)?;
            let status = Command::new("/usr/bin/open")
                .args(["-a", &name])
                .status()
                .map_err(|e| PlatformError::Internal(e.to_string()))?;
            if status.success() {
                thread::sleep(Duration::from_millis(90));
                return Ok(());
            }
        }

        Err(PlatformError::Internal(format!(
            "failed to focus application: {}",
            target.app_name
        )))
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
        // CGPreflightScreenCaptureAccess can stay cached within the current process
        // even after granting; also probe live WindowServer titles as a fresh fallback.
        let screen_ok = native_cg::has_screen_recording_permission()
            || query_visible_cg_windows(6)
                .iter()
                .any(|w| !w.window_title.is_empty());
        PermissionStatus {
            microphone: native_cg::has_microphone_permission(),
            screen_recording: screen_ok,
            accessibility: native_cg::has_accessibility_permission(),
        }
    }

    fn detailed_permissions(&self) -> Vec<SystemPermissionCheck> {
        let p = self.check_permissions();
        let speech_ok = native_speech::speech_auth_status() == 3;
        vec![
            SystemPermissionCheck {
                id: "microphone".into(),
                granted: p.microphone,
                requires_os_grant: true,
                can_open_settings: true,
            },
            SystemPermissionCheck {
                id: "speech_recognition".into(),
                granted: speech_ok,
                requires_os_grant: true,
                can_open_settings: true,
            },
            SystemPermissionCheck {
                id: "screen_recording".into(),
                granted: p.screen_recording,
                requires_os_grant: true,
                can_open_settings: true,
            },
            SystemPermissionCheck {
                id: "accessibility".into(),
                granted: p.accessibility,
                requires_os_grant: true,
                can_open_settings: true,
            },
        ]
    }

    fn open_permission_settings(&self, permission_id: &str) -> PlatformResult<()> {
        let uri = match permission_id {
            "microphone" => {
                "x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone"
            }
            "speech_recognition" => {
                native_speech::trigger_speech_auth_async();
                "x-apple.systempreferences:com.apple.preference.security?Privacy_SpeechRecognition"
            }
            "screen_recording" => {
                if !native_cg::has_screen_recording_permission() {
                    native_cg::request_screen_capture_registration();
                }
                "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture"
            }
            "accessibility" => {
                if !native_cg::has_accessibility_permission() {
                    native_cg::request_accessibility_prompt();
                }
                "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility"
            }
            other => {
                return Err(PlatformError::Internal(format!(
                    "unknown macOS permission id: {other}"
                )));
            }
        };
        let status = Command::new("/usr/bin/open")
            .arg(uri)
            .status()
            .map_err(|e| PlatformError::Internal(format!("failed opening System Settings: {e}")))?;
        if status.success() {
            Ok(())
        } else {
            Err(PlatformError::Internal(format!(
                "System Settings did not accept URI: {uri}"
            )))
        }
    }
}

#[cfg(target_os = "macos")]
impl AccessibilityProvider for MacOsPlatform {
    fn get_window_ui_tree(
        &self,
        target: &ExternalWindowRef,
        max_depth: u8,
    ) -> PlatformResult<UiTreeSnapshot> {
        use native_cg::*;

        if !has_accessibility_permission() {
            return Err(PlatformError::PermissionDenied("accessibility".into()));
        }

        let pid = if target.pid > 0 {
            target.pid
        } else {
            let want_lower = target.app_name.trim().to_lowercase();
            let want_canon = canonicalize_macos_app_name(&target.app_name).to_lowercase();
            query_visible_cg_windows(16)
                .into_iter()
                .find(|w| {
                    let wl = w.app_name.to_lowercase();
                    let wc = canonicalize_macos_app_name(&w.app_name).to_lowercase();
                    wl == want_lower
                        || wl == want_canon
                        || wc == want_lower
                        || wc == want_canon
                        || wl.contains(&want_lower)
                        || wc.contains(&want_canon)
                })
                .and_then(|w| w.pid)
                .unwrap_or(0)
        };

        if pid == 0 {
            return Ok(UiTreeSnapshot {
                target_app: target.app_name.clone(),
                nodes: Vec::new(),
                web_text_excerpt: String::new(),
                display_id: "main".into(),
            });
        }

        let Some(app_elem) = OwnedCf::from_raw(unsafe { AXUIElementCreateApplication(pid as i32) })
        else {
            return Ok(UiTreeSnapshot {
                target_app: target.app_name.clone(),
                nodes: Vec::new(),
                web_text_excerpt: String::new(),
                display_id: "main".into(),
            });
        };

        // Unlock hidden Chromium / Electron / Chrome internal accessibility trees
        for attr in ["AXManualAccessibility", "AXEnhancedUserInterface"] {
            if let Some(attr_cf) = cf_str(attr) {
                unsafe {
                    let _ = AXUIElementSetAttributeValue(
                        app_elem.as_ptr(),
                        attr_cf.as_ptr(),
                        kCFBooleanTrue,
                    );
                }
            }
        }

        let root_window = ax_copy_attr(app_elem.as_ptr(), "AXFocusedWindow").or_else(|| {
            let wins = ax_copy_attr(app_elem.as_ptr(), "AXWindows")?;
            unsafe {
                if CFGetTypeID(wins.as_ptr()) != CFArrayGetTypeID()
                    || CFArrayGetCount(wins.as_ptr()) <= 0
                {
                    return None;
                }
                let first = CFArrayGetValueAtIndex(wins.as_ptr(), 0);
                OwnedCf::retain_borrowed(first)
            }
        });

        let Some(root) = root_window else {
            return Ok(UiTreeSnapshot {
                target_app: target.app_name.clone(),
                nodes: Vec::new(),
                web_text_excerpt: String::new(),
                display_id: "main".into(),
            });
        };

        // Resolve the actual display hosting this window (crucial for multi-monitor setups
        // where Chrome/apps sit on a secondary display with negative or offset global coords).
        let active_displays: Vec<DisplayBoundsInfo> = list_active_displays()
            .into_iter()
            .map(|(_, _, info)| info)
            .collect();
        let win_rect = match (
            ax_get_point(root.as_ptr(), "AXPosition"),
            ax_get_size(root.as_ptr(), "AXSize"),
        ) {
            (Some(p), Some(s)) if s.width >= 40.0 && s.height >= 40.0 => {
                Some(CGRect { origin: p, size: s })
            }
            _ => find_window_bounds_cg(pid, &target.app_name),
        };
        let target_display = win_rect
            .and_then(|r| {
                select_display_for_rect(
                    &active_displays,
                    r.origin.x,
                    r.origin.y,
                    r.size.width,
                    r.size.height,
                )
            })
            .or_else(|| active_displays.iter().find(|d| d.is_main).cloned())
            .unwrap_or_else(|| {
                let b = main_display_bounds();
                DisplayBoundsInfo {
                    display_id: "main".into(),
                    origin_x: b.origin.x,
                    origin_y: b.origin.y,
                    width: b.size.width.max(1.0),
                    height: b.size.height.max(1.0),
                    is_main: true,
                }
            });
        let disp_w = target_display.width.max(1.0);
        let disp_h = target_display.height.max(1.0);
        let target_display_id = target_display.display_id.clone();

        let depth_cap = max_depth.clamp(1, 20);
        let is_browser = is_likely_browser_app(&target.app_name);

        // Two-stage extraction:
        // 1) Chrome / native app shell BFS (capped at 70 shell controls when a web area
        //    is present so tab strips & bookmark bars never starve webpage controls).
        // 2) Dedicated document-order DFS inside `AXWebArea` so webpage URL, title,
        //    readable body text (deduplicated against repeated nav labels), and clickable
        //    in-page links/inputs are captured cleanly.
        const MAX_SHELL_VISITED: usize = 900;
        const MAX_WEB_VISITED: usize = 2600;
        const MAX_SHELL_NODES_BROWSER: usize = 55;
        const MAX_TOTAL_NODES: usize = 120;
        const MAX_WEB_TEXT_CHARS: usize = 4200;

        let read_node_label = |elem_ptr: *const c_void, role: &str| -> String {
            let base = ax_get_string(elem_ptr, "AXTitle")
                .or_else(|| ax_get_string(elem_ptr, "AXDescription"))
                .or_else(|| ax_get_string(elem_ptr, "AXPlaceholderValue"))
                .or_else(|| ax_get_string(elem_ptr, "AXValue"))
                .unwrap_or_default()
                .trim()
                .to_string();

            let is_input_role = matches!(
                role,
                "AXTextField" | "AXTextArea" | "AXSearchField" | "AXComboBox"
            );
            if is_input_role {
                let subrole = ax_get_string(elem_ptr, "AXSubrole").unwrap_or_default();
                if subrole != "AXSecureTextField" {
                    if let Some(val) = ax_get_string(elem_ptr, "AXValue") {
                        let clean_val: String = val.trim().chars().take(120).collect();
                        if !clean_val.is_empty() && clean_val != base && !base.contains(&clean_val)
                        {
                            if base.is_empty() {
                                return clean_val;
                            }
                            return format!("{base} [value: {clean_val}]");
                        }
                    }
                }
            }
            base
        };

        let try_push_node =
            |nodes: &mut Vec<UiTreeNode>, elem_ptr: *const c_void, role: &str, label: &str| {
                if nodes.len() >= MAX_TOTAL_NODES {
                    return;
                }
                let compact_label: String = label.chars().take(100).collect();
                let is_input_role = matches!(
                    role,
                    "AXTextField" | "AXTextArea" | "AXSearchField" | "AXComboBox"
                );
                if compact_label.is_empty() && !is_input_role {
                    return;
                }
                if let (Some(pos), Some(sz)) = (
                    ax_get_point(elem_ptr, "AXPosition"),
                    ax_get_size(elem_ptr, "AXSize"),
                ) {
                    if sz.width >= 4.0 && sz.height >= 4.0 {
                        let cx = pos.x + sz.width / 2.0;
                        let cy = pos.y + sz.height / 2.0;
                        let nx = (cx - target_display.origin_x) / disp_w;
                        let ny = (cy - target_display.origin_y) / disp_h;
                        if (-0.02..=1.02).contains(&nx) && (-0.02..=1.02).contains(&ny) {
                            nodes.push(UiTreeNode {
                                id: format!("ax-{}", nodes.len() + 1),
                                role: role.to_string(),
                                label: compact_label,
                                bounds: DisplayNormalizedCoord {
                                    display_id: target_display_id.clone(),
                                    nx: nx.clamp(0.0, 1.0),
                                    ny: ny.clamp(0.0, 1.0),
                                },
                            });
                        }
                    }
                }
            };

        let mut shell_nodes: Vec<UiTreeNode> = Vec::new();
        let mut web_areas: Vec<OwnedCf> = Vec::new();
        let shell_node_cap = if is_browser {
            MAX_SHELL_NODES_BROWSER
        } else {
            MAX_TOTAL_NODES
        };

        let scan_shell = |root_cf: OwnedCf,
                          shell_nodes: &mut Vec<UiTreeNode>,
                          web_areas: &mut Vec<OwnedCf>| {
            let mut queue: VecDeque<(OwnedCf, u8)> = VecDeque::new();
            queue.push_back((root_cf, 0));
            let mut visited = 0usize;

            while let Some((elem, depth)) = queue.pop_front() {
                if visited >= MAX_SHELL_VISITED {
                    break;
                }
                visited += 1;

                let role = ax_get_string(elem.as_ptr(), "AXRole").unwrap_or_default();
                if role == "AXWebArea" {
                    web_areas.push(elem);
                    continue;
                }

                if is_useful_ax_role(&role) && shell_nodes.len() < shell_node_cap {
                    let label = read_node_label(elem.as_ptr(), &role);
                    try_push_node(shell_nodes, elem.as_ptr(), &role, &label);
                }

                let next_depth = if is_layout_passthrough_ax_role(&role) {
                    depth
                } else {
                    depth.saturating_add(1)
                };

                if depth < depth_cap {
                    if let Some(children) = ax_copy_attr(elem.as_ptr(), "AXChildren") {
                        unsafe {
                            if CFGetTypeID(children.as_ptr()) == CFArrayGetTypeID() {
                                let count = CFArrayGetCount(children.as_ptr()).min(80);
                                let ax_type = AXUIElementGetTypeID();
                                for idx in 0..count {
                                    let child = CFArrayGetValueAtIndex(children.as_ptr(), idx);
                                    if !child.is_null() && CFGetTypeID(child) == ax_type {
                                        if let Some(retained) = OwnedCf::retain_borrowed(child) {
                                            queue.push_back((retained, next_depth));
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        };

        // Keep a retained handle to `root` in case Chromium needs a brief warm-up retry
        // right after enabling `AXManualAccessibility`.
        let root_retry = if is_browser {
            OwnedCf::retain_borrowed(root.as_ptr())
        } else {
            None
        };
        scan_shell(root, &mut shell_nodes, &mut web_areas);

        if is_browser && web_areas.is_empty() {
            if let Some(retry_root) = root_retry {
                thread::sleep(Duration::from_millis(75));
                shell_nodes.clear();
                scan_shell(retry_root, &mut shell_nodes, &mut web_areas);
            }
        }

        let mut nodes = shell_nodes;
        let mut web_text_parts: Vec<String> = Vec::new();
        let mut web_text_chars: usize = 0;
        let mut seen_short_snippets: HashSet<String> = HashSet::new();

        // Stage 2: Document-order DFS traversal of each discovered `AXWebArea`
        for area in web_areas.into_iter().take(2) {
            if let Some(page_title) = ax_get_string(area.as_ptr(), "AXTitle") {
                let line = format!(
                    "Page Title: {}",
                    page_title.chars().take(180).collect::<String>()
                );
                web_text_chars += line.chars().count();
                web_text_parts.push(line);
            }
            if let Some(page_url) = ax_get_url(area.as_ptr(), "AXURL") {
                let line = format!(
                    "Page URL: {}",
                    page_url.chars().take(260).collect::<String>()
                );
                web_text_chars += line.chars().count();
                web_text_parts.push(line);
            }

            let mut stack: Vec<(OwnedCf, u8)> = vec![(area, 0)];
            let mut web_visited = 0usize;

            while let Some((elem, depth)) = stack.pop() {
                if web_visited >= MAX_WEB_VISITED
                    || (nodes.len() >= MAX_TOTAL_NODES && web_text_chars >= MAX_WEB_TEXT_CHARS)
                {
                    break;
                }
                web_visited += 1;

                let role = ax_get_string(elem.as_ptr(), "AXRole").unwrap_or_default();
                if is_useful_ax_role(&role) {
                    let label = read_node_label(elem.as_ptr(), &role);

                    // Collect clean, deduplicated readable text in natural top-to-bottom order
                    if web_text_chars < MAX_WEB_TEXT_CHARS
                        && matches!(role.as_str(), "AXStaticText" | "AXHeading" | "AXLink")
                        && label.chars().count() >= 2
                    {
                        let snippet: String = label
                            .split_whitespace()
                            .collect::<Vec<_>>()
                            .join(" ")
                            .chars()
                            .take(280)
                            .collect();
                        let dedup_ok = if snippet.chars().count() <= 36 {
                            seen_short_snippets.insert(snippet.clone())
                        } else {
                            web_text_parts.last().map(String::as_str) != Some(snippet.as_str())
                        };
                        if !snippet.is_empty() && dedup_ok {
                            web_text_chars += snippet.chars().count();
                            web_text_parts.push(snippet);
                        }
                    }

                    // Prioritize interactive controls inside the webpage (links, buttons, inputs)
                    let is_interactive_web_role = matches!(
                        role.as_str(),
                        "AXLink"
                            | "AXButton"
                            | "AXTextField"
                            | "AXTextArea"
                            | "AXSearchField"
                            | "AXComboBox"
                            | "AXCheckBox"
                            | "AXRadioButton"
                            | "AXPopUpButton"
                            | "AXTab"
                    );
                    if is_interactive_web_role {
                        try_push_node(&mut nodes, elem.as_ptr(), &role, &label);
                    }
                }

                let next_depth = if is_layout_passthrough_ax_role(&role) {
                    depth
                } else {
                    depth.saturating_add(1)
                };

                if depth < depth_cap {
                    if let Some(children) = ax_copy_attr(elem.as_ptr(), "AXChildren") {
                        unsafe {
                            if CFGetTypeID(children.as_ptr()) == CFArrayGetTypeID() {
                                let count = CFArrayGetCount(children.as_ptr()).min(96);
                                let ax_type = AXUIElementGetTypeID();
                                // Push in reverse so `stack.pop()` visits in natural document order
                                for idx in (0..count).rev() {
                                    let child = CFArrayGetValueAtIndex(children.as_ptr(), idx);
                                    if !child.is_null() && CFGetTypeID(child) == ax_type {
                                        if let Some(retained) = OwnedCf::retain_borrowed(child) {
                                            stack.push((retained, next_depth));
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        Ok(UiTreeSnapshot {
            target_app: target.app_name.clone(),
            nodes,
            web_text_excerpt: web_text_parts.join("\n"),
            display_id: target_display_id,
        })
    }
}

#[cfg(target_os = "macos")]
impl InputController for MacOsPlatform {
    fn click(
        &self,
        coord: &DisplayNormalizedCoord,
        button: MouseButton,
        count: u8,
    ) -> PlatformResult<()> {
        use native_cg::*;

        coord.validate()?;
        if !has_accessibility_permission() {
            return Err(PlatformError::PermissionDenied("accessibility".into()));
        }

        let (_, _, disp) = resolve_display_by_id(&coord.display_id);
        let (x, y) =
            coord.to_logical_pixels(disp.origin_x, disp.origin_y, disp.width, disp.height)?;
        let pt = CGPoint { x, y };
        let src = create_private_event_source();
        let src_ptr = src.as_ref().map_or(std::ptr::null(), OwnedCf::as_ptr);

        let (down_type, up_type, cg_btn) = match button {
            MouseButton::Left => (
                K_CG_EVENT_LEFT_MOUSE_DOWN,
                K_CG_EVENT_LEFT_MOUSE_UP,
                K_CG_MOUSE_BUTTON_LEFT,
            ),
            MouseButton::Right => (
                K_CG_EVENT_RIGHT_MOUSE_DOWN,
                K_CG_EVENT_RIGHT_MOUSE_UP,
                K_CG_MOUSE_BUTTON_RIGHT,
            ),
            MouseButton::Middle => (
                K_CG_EVENT_OTHER_MOUSE_DOWN,
                K_CG_EVENT_OTHER_MOUSE_UP,
                K_CG_MOUSE_BUTTON_CENTER,
            ),
        };

        if let Some(mv) = OwnedCf::from_raw(unsafe {
            CGEventCreateMouseEvent(src_ptr, K_CG_EVENT_MOUSE_MOVED, pt, cg_btn)
        }) {
            unsafe { CGEventPost(K_CG_HID_EVENT_TAP, mv.as_ptr()) };
        }
        thread::sleep(Duration::from_millis(18));

        let clicks = count.clamp(1, 3);
        for click_state in 1..=clicks {
            let down = OwnedCf::from_raw(unsafe {
                CGEventCreateMouseEvent(src_ptr, down_type, pt, cg_btn)
            })
            .ok_or_else(|| PlatformError::Internal("failed creating CGEvent mouse down".into()))?;
            let up =
                OwnedCf::from_raw(unsafe { CGEventCreateMouseEvent(src_ptr, up_type, pt, cg_btn) })
                    .ok_or_else(|| {
                        PlatformError::Internal("failed creating CGEvent mouse up".into())
                    })?;

            unsafe {
                CGEventSetIntegerValueField(
                    down.as_ptr(),
                    K_CG_MOUSE_EVENT_CLICK_STATE,
                    i64::from(click_state),
                );
                CGEventSetIntegerValueField(
                    up.as_ptr(),
                    K_CG_MOUSE_EVENT_CLICK_STATE,
                    i64::from(click_state),
                );
                CGEventPost(K_CG_HID_EVENT_TAP, down.as_ptr());
                thread::sleep(Duration::from_millis(16));
                CGEventPost(K_CG_HID_EVENT_TAP, up.as_ptr());
            }
            if click_state < clicks {
                thread::sleep(Duration::from_millis(32));
            }
        }
        Ok(())
    }

    fn type_text(&self, text: &str) -> PlatformResult<()> {
        use native_cg::*;

        if !has_accessibility_permission() {
            return Err(PlatformError::PermissionDenied("accessibility".into()));
        }
        if text.is_empty() {
            return Ok(());
        }

        // Use a private CGEventSource and explicitly zero modifier flags so leftover
        // Cmd/Ctrl state from a preceding shortcut (e.g. Cmd+T / Cmd+L) never corrupts
        // text entry. Emit one Unicode scalar at a time without duplicating the string on
        // keyUp, which Chromium/Electron Omnibox and Chinese IMEs drop or double-insert.
        let src = create_private_event_source();
        let src_ptr = src.as_ref().map_or(std::ptr::null(), OwnedCf::as_ptr);

        let mut chars = text.chars().peekable();
        while let Some(ch) = chars.next() {
            if ch == '\r' || ch == '\n' {
                if ch == '\r' && chars.peek() == Some(&'\n') {
                    let _ = chars.next();
                }
                let down = OwnedCf::from_raw(unsafe {
                    CGEventCreateKeyboardEvent(src_ptr, 0x24, true)
                })
                .ok_or_else(|| PlatformError::Internal("failed creating Return down".into()))?;
                let up =
                    OwnedCf::from_raw(unsafe { CGEventCreateKeyboardEvent(src_ptr, 0x24, false) })
                        .ok_or_else(|| {
                            PlatformError::Internal("failed creating Return up".into())
                        })?;
                unsafe {
                    CGEventSetFlags(down.as_ptr(), 0);
                    CGEventSetFlags(up.as_ptr(), 0);
                    CGEventPost(K_CG_HID_EVENT_TAP, down.as_ptr());
                    thread::sleep(Duration::from_millis(10));
                    CGEventPost(K_CG_HID_EVENT_TAP, up.as_ptr());
                }
                thread::sleep(Duration::from_millis(18));
                continue;
            }
            if ch == '\t' {
                let down =
                    OwnedCf::from_raw(unsafe { CGEventCreateKeyboardEvent(src_ptr, 0x30, true) })
                        .ok_or_else(|| PlatformError::Internal("failed creating Tab down".into()))?;
                let up =
                    OwnedCf::from_raw(unsafe { CGEventCreateKeyboardEvent(src_ptr, 0x30, false) })
                        .ok_or_else(|| PlatformError::Internal("failed creating Tab up".into()))?;
                unsafe {
                    CGEventSetFlags(down.as_ptr(), 0);
                    CGEventSetFlags(up.as_ptr(), 0);
                    CGEventPost(K_CG_HID_EVENT_TAP, down.as_ptr());
                    thread::sleep(Duration::from_millis(6));
                    CGEventPost(K_CG_HID_EVENT_TAP, up.as_ptr());
                }
                thread::sleep(Duration::from_millis(8));
                continue;
            }

            let mut utf16_buf = [0u16; 2];
            let utf16_slice = ch.encode_utf16(&mut utf16_buf);
            let down = OwnedCf::from_raw(unsafe { CGEventCreateKeyboardEvent(src_ptr, 0, true) })
                .ok_or_else(|| {
                PlatformError::Internal("failed creating CGEvent key down".into())
            })?;
            let up = OwnedCf::from_raw(unsafe { CGEventCreateKeyboardEvent(src_ptr, 0, false) })
                .ok_or_else(|| PlatformError::Internal("failed creating CGEvent key up".into()))?;

            unsafe {
                CGEventSetFlags(down.as_ptr(), 0);
                CGEventSetFlags(up.as_ptr(), 0);
                CGEventKeyboardSetUnicodeString(
                    down.as_ptr(),
                    utf16_slice.len(),
                    utf16_slice.as_ptr(),
                );
                CGEventPost(K_CG_HID_EVENT_TAP, down.as_ptr());
                thread::sleep(Duration::from_millis(3));
                CGEventPost(K_CG_HID_EVENT_TAP, up.as_ptr());
            }
            thread::sleep(Duration::from_millis(5));
        }
        Ok(())
    }

    fn press_hotkey(&self, modifiers: &[String], key: &str) -> PlatformResult<()> {
        use native_cg::*;

        if !has_accessibility_permission() {
            return Err(PlatformError::PermissionDenied("accessibility".into()));
        }
        let keycode = macos_keycode_for_name(key)
            .ok_or_else(|| PlatformError::Internal(format!("unsupported macOS key: {key}")))?;
        let flags = macos_modifier_flags(modifiers);
        let src = create_private_event_source();
        let src_ptr = src.as_ref().map_or(std::ptr::null(), OwnedCf::as_ptr);

        let down = OwnedCf::from_raw(unsafe { CGEventCreateKeyboardEvent(src_ptr, keycode, true) })
            .ok_or_else(|| PlatformError::Internal("failed creating hotkey down".into()))?;
        let up = OwnedCf::from_raw(unsafe { CGEventCreateKeyboardEvent(src_ptr, keycode, false) })
            .ok_or_else(|| PlatformError::Internal("failed creating hotkey up".into()))?;

        unsafe {
            CGEventSetFlags(down.as_ptr(), flags);
            CGEventSetFlags(up.as_ptr(), flags);
            CGEventPost(K_CG_HID_EVENT_TAP, down.as_ptr());
            thread::sleep(Duration::from_millis(18));
            CGEventPost(K_CG_HID_EVENT_TAP, up.as_ptr());
        }
        Ok(())
    }

    fn scroll(
        &self,
        coord: Option<&DisplayNormalizedCoord>,
        delta_x: i32,
        delta_y: i32,
    ) -> PlatformResult<()> {
        use native_cg::*;

        if !has_accessibility_permission() {
            return Err(PlatformError::PermissionDenied("accessibility".into()));
        }

        let src = create_private_event_source();
        let src_ptr = src.as_ref().map_or(std::ptr::null(), OwnedCf::as_ptr);

        if let Some(c) = coord {
            c.validate()?;
            let (_, _, disp) = resolve_display_by_id(&c.display_id);
            let (x, y) =
                c.to_logical_pixels(disp.origin_x, disp.origin_y, disp.width, disp.height)?;
            if let Some(mv) = OwnedCf::from_raw(unsafe {
                CGEventCreateMouseEvent(
                    src_ptr,
                    K_CG_EVENT_MOUSE_MOVED,
                    CGPoint { x, y },
                    K_CG_MOUSE_BUTTON_LEFT,
                )
            }) {
                unsafe { CGEventPost(K_CG_HID_EVENT_TAP, mv.as_ptr()) };
            }
            thread::sleep(Duration::from_millis(15));
        }

        let dy = delta_y.clamp(-40, 40);
        let dx = delta_x.clamp(-40, 40);
        let scroll_evt = OwnedCf::from_raw(unsafe {
            CGEventCreateScrollWheelEvent(src_ptr, K_CG_SCROLL_EVENT_UNIT_LINE, 2, dy, dx)
        })
        .ok_or_else(|| PlatformError::Internal("failed creating scroll wheel event".into()))?;

        unsafe { CGEventPost(K_CG_HID_EVENT_TAP, scroll_evt.as_ptr()) };
        Ok(())
    }

    fn get_cursor_position(&self) -> PlatformResult<(f64, f64)> {
        use native_cg::*;

        let evt = OwnedCf::from_raw(unsafe { CGEventCreate(std::ptr::null()) })
            .ok_or_else(|| PlatformError::Internal("failed querying cursor position".into()))?;
        let pt = unsafe { CGEventGetLocation(evt.as_ptr()) };
        Ok((pt.x, pt.y))
    }

    fn media_control(&self, action: MediaAction) -> PlatformResult<()> {
        if !native_cg::has_accessibility_permission() {
            return Err(PlatformError::PermissionDenied("accessibility".into()));
        }
        let nx_key = match action {
            MediaAction::PlayPause => 16,
            MediaAction::Next => 17,
            MediaAction::Previous => 18,
            MediaAction::VolumeUp => 0,
            MediaAction::VolumeDown => 1,
            MediaAction::Mute => 7,
        };
        native_vision::post_media_key(nx_key)
    }

    fn read_clipboard(&self) -> PlatformResult<String> {
        let out = Command::new("/usr/bin/pbpaste")
            .output()
            .map_err(|e| PlatformError::Internal(format!("pbpaste failed: {e}")))?;
        if !out.status.success() {
            return Err(PlatformError::Internal("pbpaste returned non-zero".into()));
        }
        Ok(String::from_utf8_lossy(&out.stdout).into_owned())
    }

    fn write_clipboard(&self, text: &str) -> PlatformResult<()> {
        let mut child = Command::new("/usr/bin/pbcopy")
            .stdin(Stdio::piped())
            .spawn()
            .map_err(|e| PlatformError::Internal(format!("pbcopy failed: {e}")))?;
        if let Some(mut stdin) = child.stdin.take() {
            stdin
                .write_all(text.as_bytes())
                .map_err(|e| PlatformError::Internal(format!("pbcopy write failed: {e}")))?;
        }
        let status = child
            .wait()
            .map_err(|e| PlatformError::Internal(format!("pbcopy wait failed: {e}")))?;
        if status.success() {
            Ok(())
        } else {
            Err(PlatformError::Internal("pbcopy returned non-zero".into()))
        }
    }
}

#[cfg(target_os = "macos")]
mod native_vision {
    use super::{
        c_char, CStr, CString, DisplayNormalizedCoord, InstalledAppInfo, OcrTextBlock, Path,
        PlatformError, PlatformResult,
    };

    extern "C" {
        fn mingor_macos_ocr_image_file(
            image_path: *const c_char,
            locale_id: *const c_char,
            out_json: *mut *mut c_char,
            out_error: *mut *mut c_char,
        ) -> i32;
        fn mingor_macos_list_installed_apps(out_json: *mut *mut c_char) -> i32;
        fn mingor_macos_post_media_key(nx_key_type: i32) -> i32;
        fn mingor_macos_vision_free_cstr(ptr: *mut c_char);
    }

    struct OwnedVisionStr(*mut c_char);

    impl OwnedVisionStr {
        fn into_string(self) -> String {
            if self.0.is_null() {
                return String::new();
            }
            unsafe { CStr::from_ptr(self.0).to_string_lossy().into_owned() }
        }
    }

    impl Drop for OwnedVisionStr {
        fn drop(&mut self) {
            if !self.0.is_null() {
                unsafe { mingor_macos_vision_free_cstr(self.0) };
            }
        }
    }

    #[derive(serde::Deserialize)]
    struct RawOcrItem {
        text: String,
        confidence: f32,
        nx: f64,
        ny: f64,
    }

    pub fn ocr_image_file(
        image_path: &Path,
        locale: &str,
        display_id: &str,
    ) -> PlatformResult<Vec<OcrTextBlock>> {
        let path_str = image_path
            .to_str()
            .ok_or_else(|| PlatformError::Internal("invalid OCR image path".into()))?;
        let c_path = CString::new(path_str)
            .map_err(|_| PlatformError::Internal("OCR image path contains NUL".into()))?;
        let c_locale = CString::new(if locale.trim().is_empty() {
            "zh-Hans"
        } else {
            locale.trim()
        })
        .map_err(|_| PlatformError::Internal("OCR locale contains NUL".into()))?;

        let mut raw_json: *mut c_char = std::ptr::null_mut();
        let mut raw_err: *mut c_char = std::ptr::null_mut();
        let code = unsafe {
            mingor_macos_ocr_image_file(
                c_path.as_ptr(),
                c_locale.as_ptr(),
                &mut raw_json,
                &mut raw_err,
            )
        };
        let owned_json = OwnedVisionStr(raw_json);
        let owned_err = OwnedVisionStr(raw_err);

        if code != 0 {
            let msg = owned_err.into_string();
            return Err(PlatformError::Internal(if msg.is_empty() {
                "macOS Vision OCR failed".into()
            } else {
                msg
            }));
        }

        let json_str = owned_json.into_string();
        let items: Vec<RawOcrItem> = serde_json::from_str(&json_str)
            .map_err(|e| PlatformError::Internal(format!("invalid Vision OCR JSON: {e}")))?;

        let target_display = if display_id.trim().is_empty() {
            "main".to_string()
        } else {
            display_id.to_string()
        };

        Ok(items
            .into_iter()
            .map(|it| OcrTextBlock {
                text: it.text,
                confidence: it.confidence,
                bounds: DisplayNormalizedCoord {
                    display_id: target_display.clone(),
                    nx: it.nx.clamp(0.0, 1.0),
                    ny: it.ny.clamp(0.0, 1.0),
                },
            })
            .collect())
    }

    pub fn list_installed_apps() -> Vec<InstalledAppInfo> {
        let mut raw_json: *mut c_char = std::ptr::null_mut();
        let code = unsafe { mingor_macos_list_installed_apps(&mut raw_json) };
        let owned = OwnedVisionStr(raw_json);
        if code != 0 {
            return Vec::new();
        }
        serde_json::from_str::<Vec<InstalledAppInfo>>(&owned.into_string()).unwrap_or_default()
    }

    pub fn post_media_key(nx_key_type: i32) -> PlatformResult<()> {
        let code = unsafe { mingor_macos_post_media_key(nx_key_type) };
        if code == 0 {
            Ok(())
        } else {
            Err(PlatformError::Internal(format!(
                "failed posting macOS media key ({nx_key_type})"
            )))
        }
    }
}

#[cfg(target_os = "macos")]
fn canonicalize_macos_app_name(raw: &str) -> String {
    let trimmed = raw.trim();
    match trimmed.to_lowercase().as_str() {
        "备忘录" | "notes" | "apple notes" => "Notes".into(),
        "计算器" | "calculator" => "Calculator".into(),
        "日历" | "calendar" => "Calendar".into(),
        "提醒" | "提醒事项" | "reminders" => "Reminders".into(),
        "邮件" | "mail" => "Mail".into(),
        "访达" | "finder" => "Finder".into(),
        "终端" | "terminal" => "Terminal".into(),
        "微信" | "wechat" => "WeChat".into(),
        "网易云音乐" | "网易云" | "netease music" | "netease cloud music" | "neteasemusic" => {
            "NeteaseMusic".into()
        }
        "qq音乐" | "qq music" | "qqmusic" => "QQMusic".into(),
        "微信读书" => "微信读书".into(),
        "反重力" | "antigravity" => "Antigravity".into(),
        "浏览器" | "谷歌浏览器" | "google chrome" | "chrome" | "chrome浏览器" => {
            "Google Chrome".into()
        }
        "safari" | "safari浏览器" => "Safari".into(),
        "系统设置" | "设置" | "system settings" | "system preferences" => {
            "System Settings".into()
        }
        "音乐" | "music" => "Music".into(),
        "飞书" | "lark" => "Lark".into(),
        "钉钉" | "dingtalk" => "DingTalk".into(),
        "企业微信" | "wecom" => "WeCom".into(),
        "vs code" | "vscode" => "Visual Studio Code".into(),
        _ => trimmed.to_string(),
    }
}

#[cfg(target_os = "macos")]
fn resolve_installed_macos_app(query: &str) -> Option<InstalledAppInfo> {
    let q_raw = query.trim();
    if q_raw.is_empty() {
        return None;
    }
    let q_canon = canonicalize_macos_app_name(q_raw);
    let q1 = q_raw.to_lowercase();
    let q2 = q_canon.to_lowercase();
    let apps = native_vision::list_installed_apps();

    // Pass 1: exact match on canonical name, localized display name, or bundleId
    if let Some(hit) = apps.iter().find(|a| {
        let n = a.name.to_lowercase();
        let l = a.localized_name.to_lowercase();
        let b = a.bundle_id.to_lowercase();
        n == q1 || l == q1 || b == q1 || n == q2 || l == q2 || b == q2
    }) {
        return Some(hit.clone());
    }

    // Pass 2: substring fuzzy match (handles e.g. "网易云" -> "网易云音乐", "Chrome" -> "Google Chrome")
    apps.into_iter().find(|a| {
        let n = a.name.to_lowercase();
        let l = a.localized_name.to_lowercase();
        n.contains(&q1)
            || l.contains(&q1)
            || n.contains(&q2)
            || l.contains(&q2)
            || (q1.chars().count() >= 2 && (q1.contains(&n) || (!l.is_empty() && q1.contains(&l))))
    })
}

#[cfg(target_os = "macos")]
impl ApplicationLauncher for MacOsPlatform {
    fn launch_app(&self, app_name: &str) -> PlatformResult<()> {
        if let Some(matched) = resolve_installed_macos_app(app_name) {
            let status = Command::new("/usr/bin/open")
                .arg(&matched.path)
                .status()
                .map_err(|e| PlatformError::Internal(e.to_string()))?;
            if status.success() {
                return Ok(());
            }
        }

        let canonical = canonicalize_macos_app_name(app_name);
        let trimmed = sanitize_app_arg(&canonical)?;
        let status = Command::new("/usr/bin/open")
            .arg("-a")
            .arg(&trimmed)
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

    fn open_url(&self, url: &str, app_name: Option<&str>) -> PlatformResult<()> {
        let safe_url = validate_http_url(url)?;
        if let Some(raw_app) = app_name.map(str::trim).filter(|s| !s.is_empty()) {
            if let Some(matched) = resolve_installed_macos_app(raw_app) {
                let status = Command::new("/usr/bin/open")
                    .arg("-a")
                    .arg(&matched.path)
                    .arg(&safe_url)
                    .status()
                    .map_err(|e| PlatformError::Internal(e.to_string()))?;
                if status.success() {
                    return Ok(());
                }
            }
            let canonical = canonicalize_macos_app_name(raw_app);
            let trimmed = sanitize_app_arg(&canonical)?;
            let status = Command::new("/usr/bin/open")
                .arg("-a")
                .arg(&trimmed)
                .arg(&safe_url)
                .status()
                .map_err(|e| PlatformError::Internal(e.to_string()))?;
            if status.success() {
                return Ok(());
            }
            return Err(PlatformError::Internal(format!(
                "failed to open URL in macOS application '{trimmed}'"
            )));
        }

        let status = Command::new("/usr/bin/open")
            .arg(&safe_url)
            .status()
            .map_err(|e| PlatformError::Internal(e.to_string()))?;
        if status.success() {
            Ok(())
        } else {
            Err(PlatformError::Internal(
                "failed to open URL in default macOS browser".into(),
            ))
        }
    }

    fn list_installed_apps(&self) -> PlatformResult<Vec<InstalledAppInfo>> {
        Ok(native_vision::list_installed_apps())
    }
}

#[cfg(target_os = "macos")]
impl MacOsPlatform {
    fn resolve_target_display_info(
        &self,
        target: Option<&ExternalWindowRef>,
    ) -> (u32, usize, DisplayBoundsInfo) {
        let all = native_cg::list_active_displays();
        let infos: Vec<DisplayBoundsInfo> = all.iter().map(|(_, _, info)| info.clone()).collect();

        // 1. Explicit target window
        if let Some(t) = target {
            if let Some(rect) = native_cg::find_window_bounds_cg(t.pid, &t.app_name) {
                if let Some(hit) = select_display_for_rect(
                    &infos,
                    rect.origin.x,
                    rect.origin.y,
                    rect.size.width,
                    rect.size.height,
                ) {
                    return native_cg::resolve_display_by_id(&hit.display_id);
                }
            }
        }

        // 2. Current foreground external app (when user is not focused on Mingor)
        if let Ok(fg) = self.get_foreground_app() {
            if !fg.is_mingor_self && !fg.app_name.is_empty() {
                if let Some(rect) = native_cg::find_window_bounds_cg(fg.pid, &fg.app_name) {
                    if let Some(hit) = select_display_for_rect(
                        &infos,
                        rect.origin.x,
                        rect.origin.y,
                        rect.size.width,
                        rect.size.height,
                    ) {
                        return native_cg::resolve_display_by_id(&hit.display_id);
                    }
                }
            }
        }

        // 3. Last recorded external target (e.g. Chrome on a secondary monitor)
        if let Ok(last) = self.get_last_external_target() {
            if let Some(rect) = native_cg::find_window_bounds_cg(last.pid, &last.app_name) {
                if let Some(hit) = select_display_for_rect(
                    &infos,
                    rect.origin.x,
                    rect.origin.y,
                    rect.size.width,
                    rect.size.height,
                ) {
                    return native_cg::resolve_display_by_id(&hit.display_id);
                }
            }
        }

        // 4. Cursor location display fallback
        if let Ok((cx, cy)) = self.get_cursor_position() {
            if let Some(hit) = select_display_for_rect(&infos, cx, cy, 1.0, 1.0) {
                return native_cg::resolve_display_by_id(&hit.display_id);
            }
        }

        native_cg::resolve_display_by_id("main")
    }

    fn capture_display_to_file(
        &self,
        requested_display_id: Option<&str>,
        format: &str,
        out_path: &Path,
    ) -> PlatformResult<DisplayBoundsInfo> {
        let (_cg_id, disp_index, disp_info) = match requested_display_id
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            Some(did) => native_cg::resolve_display_by_id(did),
            None => self.resolve_target_display_info(None),
        };

        // Primary capture strategy: exact virtual-desktop rect (`-R{x},{y},{w},{h}` glued
        // without space so negative origins on left-hand secondary monitors are never parsed
        // as CLI flags). Works uniformly on both primary and any secondary monitor.
        let rect_flag = format!(
            "-R{},{},{},{}",
            disp_info.origin_x.round() as i64,
            disp_info.origin_y.round() as i64,
            disp_info.width.round().max(1.0) as i64,
            disp_info.height.round().max(1.0) as i64,
        );
        let rect_ok = Command::new("/usr/sbin/screencapture")
            .args(["-x", &rect_flag, "-t", format])
            .arg(out_path)
            .status()
            .map(|s| s.success() && out_path.exists())
            .unwrap_or(false);
        if rect_ok {
            return Ok(disp_info);
        }

        // Secondary strategy: 1-based display index (`-D <index>`)
        let idx_str = disp_index.to_string();
        let disp_ok = Command::new("/usr/sbin/screencapture")
            .args(["-x", "-D", &idx_str, "-t", format])
            .arg(out_path)
            .status()
            .map(|s| s.success() && out_path.exists())
            .unwrap_or(false);
        if disp_ok {
            return Ok(disp_info);
        }

        // Final fallback: main display (`-m`)
        let main_ok = Command::new("/usr/sbin/screencapture")
            .args(["-x", "-m", "-t", format])
            .arg(out_path)
            .status()
            .map(|s| s.success() && out_path.exists())
            .unwrap_or(false);
        if main_ok {
            let (_, _, main_info) = native_cg::resolve_display_by_id("main");
            return Ok(main_info);
        }

        let _ = fs::remove_file(out_path);
        Err(PlatformError::Internal(
            "screencapture did not produce an image".into(),
        ))
    }
}

#[cfg(target_os = "macos")]
impl ScreenPerceptionProvider for MacOsPlatform {
    fn list_visible_windows(&self, max_count: usize) -> PlatformResult<Vec<DesktopWindowInfo>> {
        Ok(query_visible_cg_windows(max_count.clamp(1, 16)))
    }

    fn list_displays(&self) -> Vec<DisplayBoundsInfo> {
        native_cg::list_active_displays()
            .into_iter()
            .map(|(_, _, info)| info)
            .collect()
    }

    fn resolve_display_for_target(&self, target: Option<&ExternalWindowRef>) -> String {
        self.resolve_target_display_info(target).2.display_id
    }

    fn capture_active_screen(&self, max_dimension_px: u32) -> PlatformResult<CapturedScreenFrame> {
        self.capture_display_screen(max_dimension_px, None)
    }

    fn capture_display_screen(
        &self,
        max_dimension_px: u32,
        display_id: Option<&str>,
    ) -> PlatformResult<CapturedScreenFrame> {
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

        let captured_disp = self.capture_display_to_file(display_id, "jpg", &raw_path)?;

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
            display_id: captured_disp.display_id,
        })
    }

    fn ocr_active_screen(&self, language: &str) -> PlatformResult<OcrScreenResult> {
        self.ocr_display_screen(language, None)
    }

    fn ocr_display_screen(
        &self,
        language: &str,
        display_id: Option<&str>,
    ) -> PlatformResult<OcrScreenResult> {
        if !native_cg::has_screen_recording_permission() {
            return Err(PlatformError::PermissionDenied("screen_recording".into()));
        }

        let started = Instant::now();
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let pid = std::process::id();
        let img_path = std::env::temp_dir().join(format!("mingor-ocr-{pid}-{stamp}.png"));

        let captured_disp = self.capture_display_to_file(display_id, "png", &img_path)?;

        let blocks_res =
            native_vision::ocr_image_file(&img_path, language, &captured_disp.display_id);
        let _ = fs::remove_file(&img_path);
        let blocks = blocks_res?;

        Ok(OcrScreenResult {
            blocks,
            latency_ms: started.elapsed().as_millis() as u64,
            engine: "macos_vision_framework".into(),
            display_id: captured_disp.display_id,
        })
    }
}

#[cfg(target_os = "macos")]
mod native_speech {
    use super::{c_char, CStr, CString, Path, PlatformError, PlatformResult};

    extern "C" {
        fn mingor_macos_speech_auth_status() -> i32;
        fn mingor_macos_trigger_speech_auth_async();
        fn mingor_macos_transcribe_wav(
            wav_path: *const c_char,
            locale_id: *const c_char,
            out_text: *mut *mut c_char,
            out_error: *mut *mut c_char,
            out_used_on_device: *mut i32,
        ) -> i32;
        fn mingor_macos_free_cstr(ptr: *mut c_char);
    }

    struct OwnedBridgeStr(*mut c_char);

    impl OwnedBridgeStr {
        fn into_string(self) -> String {
            if self.0.is_null() {
                return String::new();
            }
            unsafe { CStr::from_ptr(self.0).to_string_lossy().into_owned() }
        }
    }

    impl Drop for OwnedBridgeStr {
        fn drop(&mut self) {
            if !self.0.is_null() {
                unsafe { mingor_macos_free_cstr(self.0) };
            }
        }
    }

    pub fn speech_auth_status() -> i32 {
        unsafe { mingor_macos_speech_auth_status() }
    }

    pub fn trigger_speech_auth_async() {
        unsafe { mingor_macos_trigger_speech_auth_async() };
    }

    pub fn transcribe_file(wav_path: &Path, locale_id: &str) -> PlatformResult<(String, bool)> {
        let path_str = wav_path
            .to_str()
            .ok_or_else(|| PlatformError::Internal("invalid temp WAV path".into()))?;
        let c_path = CString::new(path_str)
            .map_err(|_| PlatformError::Internal("WAV path contains interior NUL".into()))?;
        let c_locale = CString::new(if locale_id.trim().is_empty() {
            "zh-CN"
        } else {
            locale_id.trim()
        })
        .map_err(|_| PlatformError::Internal("locale contains interior NUL".into()))?;

        let mut raw_text: *mut c_char = std::ptr::null_mut();
        let mut raw_err: *mut c_char = std::ptr::null_mut();
        let mut used_on_device: i32 = 0;

        let code = unsafe {
            mingor_macos_transcribe_wav(
                c_path.as_ptr(),
                c_locale.as_ptr(),
                &mut raw_text,
                &mut raw_err,
                &mut used_on_device,
            )
        };

        let owned_text = OwnedBridgeStr(raw_text);
        let owned_err = OwnedBridgeStr(raw_err);

        match code {
            0 => Ok((
                owned_text.into_string().trim().to_string(),
                used_on_device != 0,
            )),
            1 => Err(PlatformError::PermissionDenied(owned_err.into_string())),
            _ => {
                let msg = owned_err.into_string();
                Err(PlatformError::Internal(if msg.is_empty() {
                    "macOS native speech recognition failed".into()
                } else {
                    msg
                }))
            }
        }
    }
}

#[cfg(target_os = "macos")]
struct TempFileGuard(PathBuf);

#[cfg(target_os = "macos")]
impl Drop for TempFileGuard {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.0);
    }
}

#[cfg(target_os = "macos")]
static TEMP_STT_COUNTER: AtomicU64 = AtomicU64::new(1);

#[cfg(target_os = "macos")]
impl SpeechRecognizerProvider for MacOsPlatform {
    fn transcribe_wav_native(
        &self,
        wav_bytes: &[u8],
        language: &str,
    ) -> PlatformResult<SpeechTranscriptionResult> {
        if wav_bytes.len() < 44 || &wav_bytes[0..4] != b"RIFF" || &wav_bytes[8..12] != b"WAVE" {
            return Err(PlatformError::Internal(
                "invalid WAV audio payload for native speech recognition".into(),
            ));
        }

        let started = Instant::now();
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let seq = TEMP_STT_COUNTER.fetch_add(1, AtomicOrdering::Relaxed);
        let pid = std::process::id();
        let wav_path = std::env::temp_dir().join(format!("mingor-stt-{pid}-{stamp}-{seq}.wav"));
        fs::write(&wav_path, wav_bytes)
            .map_err(|e| PlatformError::Internal(format!("failed staging WAV for STT: {e}")))?;
        let _cleanup = TempFileGuard(wav_path.clone());

        let (text, on_device) = native_speech::transcribe_file(&wav_path, language)?;
        Ok(SpeechTranscriptionResult {
            text,
            latency_ms: started.elapsed().as_millis() as u64,
            engine: if on_device {
                "macos_speech_on_device".into()
            } else {
                "macos_speech_system".into()
            },
        })
    }
}

#[cfg(target_os = "macos")]
const MACOS_VAULT_MAGIC: &[u8; 8] = b"MGRV1M\0\0";

#[cfg(target_os = "macos")]
static MACOS_HW_BINDING: OnceLock<String> = OnceLock::new();

#[cfg(target_os = "macos")]
fn macos_device_binding() -> &'static str {
    MACOS_HW_BINDING
        .get_or_init(|| {
            let uuid = Command::new("/usr/sbin/ioreg")
                .args(["-rd1", "-c", "IOPlatformExpertDevice"])
                .output()
                .ok()
                .and_then(|out| String::from_utf8(out.stdout).ok())
                .and_then(|txt| {
                    txt.lines().find_map(|line| {
                        if line.contains("IOPlatformUUID") {
                            line.split('"').nth(3).map(ToOwned::to_owned)
                        } else {
                            None
                        }
                    })
                })
                .unwrap_or_default();
            let user = std::env::var("USER").unwrap_or_default();
            let home = std::env::var("HOME").unwrap_or_default();
            format!("{uuid}|{user}|{home}")
        })
        .as_str()
}

#[cfg(target_os = "macos")]
fn load_or_create_macos_vault_seed() -> PlatformResult<[u8; 32]> {
    let base = dirs::config_dir()
        .or_else(dirs::home_dir)
        .ok_or_else(|| PlatformError::Internal("unable to locate macOS config dir".into()))?;
    let dir = base.join("mingor");
    fs::create_dir_all(&dir)
        .map_err(|e| PlatformError::Internal(format!("failed creating vault dir: {e}")))?;
    let seed_path = dir.join(".vault.key");

    if let Ok(raw) = fs::read(&seed_path) {
        if raw.len() == 32 {
            let mut seed = [0u8; 32];
            seed.copy_from_slice(&raw);
            let _ = fs::set_permissions(&seed_path, fs::Permissions::from_mode(0o600));
            return Ok(seed);
        }
    }

    let rng = SystemRandom::new();
    let mut seed = [0u8; 32];
    rng.fill(&mut seed)
        .map_err(|_| PlatformError::Internal("CSPRNG failed generating vault seed".into()))?;
    fs::write(&seed_path, seed)
        .map_err(|e| PlatformError::Internal(format!("failed writing vault seed: {e}")))?;
    fs::set_permissions(&seed_path, fs::Permissions::from_mode(0o600))
        .map_err(|e| PlatformError::Internal(format!("failed locking vault seed perms: {e}")))?;
    Ok(seed)
}

#[cfg(target_os = "macos")]
fn derive_macos_aes_key() -> PlatformResult<LessSafeKey> {
    let seed = load_or_create_macos_vault_seed()?;
    let mut ctx = Sha256Context::new(&SHA256);
    ctx.update(&seed);
    ctx.update(b"ai.mingor.desktop.vault.v1");
    ctx.update(macos_device_binding().as_bytes());
    let digest = ctx.finish();
    let unbound = UnboundKey::new(&AES_256_GCM, digest.as_ref())
        .map_err(|_| PlatformError::Internal("failed initializing AES-256-GCM key".into()))?;
    Ok(LessSafeKey::new(unbound))
}

#[cfg(target_os = "macos")]
impl SecretProtectionProvider for MacOsPlatform {
    fn protect_secret_bytes(&self, plaintext: &[u8]) -> PlatformResult<Vec<u8>> {
        let key = derive_macos_aes_key()?;
        let rng = SystemRandom::new();
        let mut nonce_bytes = [0u8; NONCE_LEN];
        rng.fill(&mut nonce_bytes).map_err(|_| {
            PlatformError::Internal("CSPRNG failed generating AES-GCM nonce".into())
        })?;
        let nonce = Nonce::assume_unique_for_key(nonce_bytes);

        let mut in_out = plaintext.to_vec();
        key.seal_in_place_append_tag(nonce, Aad::from(MACOS_VAULT_MAGIC), &mut in_out)
            .map_err(|_| PlatformError::Internal("AES-256-GCM encryption failed".into()))?;

        let mut out = Vec::with_capacity(MACOS_VAULT_MAGIC.len() + NONCE_LEN + in_out.len());
        out.extend_from_slice(MACOS_VAULT_MAGIC);
        out.extend_from_slice(&nonce_bytes);
        out.extend_from_slice(&in_out);
        Ok(out)
    }

    fn unprotect_secret_bytes(&self, ciphertext: &[u8]) -> PlatformResult<Vec<u8>> {
        let header_len = MACOS_VAULT_MAGIC.len() + NONCE_LEN;
        if ciphertext.len() < header_len + 16 || &ciphertext[..8] != MACOS_VAULT_MAGIC {
            return Err(PlatformError::Internal(
                "invalid or corrupted macOS encrypted vault blob".into(),
            ));
        }
        let key = derive_macos_aes_key()?;
        let mut nonce_bytes = [0u8; NONCE_LEN];
        nonce_bytes.copy_from_slice(&ciphertext[8..header_len]);
        let nonce = Nonce::assume_unique_for_key(nonce_bytes);

        let mut buf = ciphertext[header_len..].to_vec();
        let plain = key
            .open_in_place(nonce, Aad::from(MACOS_VAULT_MAGIC), &mut buf)
            .map_err(|_| {
                PlatformError::Internal("AES-256-GCM decryption or authentication failed".into())
            })?;
        Ok(plain.to_vec())
    }

    fn harden_secret_file_permissions(&self, path: &Path) -> PlatformResult<()> {
        fs::set_permissions(path, fs::Permissions::from_mode(0o600))
            .map_err(|e| PlatformError::Internal(format!("failed setting 0600 on vault: {e}")))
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
    fn macos_can_query_permissions_cursor_and_visible_windows() {
        let platform = MacOsPlatform::new();
        let detailed = platform.detailed_permissions();
        assert_eq!(detailed.len(), 4);
        assert!(detailed
            .iter()
            .all(|p| p.requires_os_grant && p.can_open_settings));

        // Verify macOS Speech bridge safely checks Info.plist without TCC abort in test binary
        let speech_status = native_speech::speech_auth_status();
        assert!((-1..=3).contains(&speech_status));
        assert!(platform
            .transcribe_wav_native(b"not-a-wav", "zh-CN")
            .is_err());

        // Verify CFDictionaryCreate + AXIsProcessTrustedWithOptions FFI path never crashes
        let ax_direct = native_cg::has_accessibility_permission();
        let ax_opts = native_cg::check_accessibility_with_options(false);
        assert_eq!(ax_direct, ax_opts);

        let (cx, cy) = platform
            .get_cursor_position()
            .expect("query real cursor position");
        assert!(cx.is_finite() && cy.is_finite());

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

    #[test]
    fn macos_keycode_and_modifier_mapping_covers_common_shortcuts() {
        assert_eq!(macos_keycode_for_name("c"), Some(0x08));
        assert_eq!(macos_keycode_for_name("return"), Some(0x24));
        assert_eq!(macos_keycode_for_name("escape"), Some(0x35));
        assert!(macos_modifier_flags(&["cmd".into(), "shift".into()]) != 0);
    }

    #[test]
    fn macos_local_vault_crypto_round_trips_without_plaintext_or_keychain() {
        let platform = MacOsPlatform::new();
        let secret = br#"{"deepseek":"sk-macos-aes-gcm-secret-9988"}"#;
        let cipher_a = platform
            .protect_secret_bytes(secret)
            .expect("encrypt with macOS AES-256-GCM");
        let cipher_b = platform
            .protect_secret_bytes(secret)
            .expect("encrypt second time with fresh CSPRNG nonce");

        assert_ne!(
            cipher_a, cipher_b,
            "random nonce must produce distinct ciphertext"
        );
        assert!(
            !cipher_a
                .windows(b"sk-macos-aes-gcm-secret-9988".len())
                .any(|w| w == b"sk-macos-aes-gcm-secret-9988"),
            "ciphertext must never expose raw API key bytes"
        );

        let restored = platform
            .unprotect_secret_bytes(&cipher_a)
            .expect("decrypt macOS AES-256-GCM blob");
        assert_eq!(restored, secret);

        let mut tampered = cipher_a.clone();
        let last = tampered.len() - 1;
        tampered[last] ^= 0x5A;
        assert!(
            platform.unprotect_secret_bytes(&tampered).is_err(),
            "AES-256-GCM tag must reject tampered vault ciphertext"
        );
    }

    #[test]
    fn macos_dynamic_app_discovery_finds_system_and_localized_apps() {
        let platform = MacOsPlatform::new();
        let apps = platform
            .list_installed_apps()
            .expect("list installed macOS apps");
        assert!(
            !apps.is_empty(),
            "should discover installed macOS applications"
        );
        assert!(
            apps.iter()
                .any(|a| a.name.eq_ignore_ascii_case("Safari")
                    || a.name.eq_ignore_ascii_case("Notes")),
            "should include standard macOS applications"
        );
    }

    #[test]
    #[ignore = "live local diagnostic inspecting connected displays and running Chrome window"]
    fn macos_live_multimonitor_and_browser_read_diagnostic() {
        let platform = MacOsPlatform::new();
        let perms = platform.check_permissions();
        println!("PERMISSIONS: {:?}", perms);

        let displays = platform.list_displays();
        println!("DISPLAYS ({}):", displays.len());
        for d in &displays {
            println!("  - {:?}", d);
        }

        let wins = platform.list_visible_windows(16).unwrap_or_default();
        println!("VISIBLE WINDOWS ({}):", wins.len());
        for w in &wins {
            let ext = ExternalWindowRef {
                app_id: w.app_id.clone(),
                app_name: w.app_name.clone(),
                window_title: w.window_title.clone(),
                pid: w.pid.unwrap_or(0),
            };
            let disp = platform.resolve_display_for_target(Some(&ext));
            let bounds = native_cg::find_window_bounds_cg(ext.pid, &ext.app_name);
            println!(
                "  - app={} pid={:?} disp={} bounds={:?} title_len={}",
                w.app_name,
                w.pid,
                disp,
                bounds,
                w.window_title.chars().count()
            );
        }

        if let Some(chrome) = wins
            .iter()
            .find(|w| w.app_name.to_lowercase().contains("chrome"))
        {
            let target = ExternalWindowRef {
                app_id: chrome.app_id.clone(),
                app_name: chrome.app_name.clone(),
                window_title: chrome.window_title.clone(),
                pid: chrome.pid.unwrap_or(0),
            };
            let chrome_disp = platform.resolve_display_for_target(Some(&target));
            println!("CHROME TARGET DISPLAY: {chrome_disp}");

            // Also verify Chinese alias resolution ("谷歌浏览器" -> Google Chrome) with pid=0
            let zh_alias_target = ExternalWindowRef {
                app_id: String::new(),
                app_name: "谷歌浏览器".into(),
                window_title: String::new(),
                pid: 0,
            };
            match platform.get_window_ui_tree(&zh_alias_target, 16) {
                Ok(tree) => {
                    let web_node_count = tree
                        .nodes
                        .iter()
                        .filter(|n| {
                            matches!(
                                n.role.as_str(),
                                "AXLink" | "AXButton" | "AXTextField" | "AXSearchField"
                            )
                        })
                        .count();
                    let has_title = tree.web_text_excerpt.contains("Page Title:");
                    let has_url = tree.web_text_excerpt.contains("Page URL:");
                    println!(
                        "CHROME UI TREE (via zh alias 谷歌浏览器): display_id={} nodes={} interactive={} web_text_chars={} has_title={} has_url={}",
                        tree.display_id,
                        tree.nodes.len(),
                        web_node_count,
                        tree.web_text_excerpt.chars().count(),
                        has_title,
                        has_url
                    );
                    assert_eq!(tree.display_id, chrome_disp);
                    assert!(!tree.nodes.is_empty());
                }
                Err(e) => panic!("CHROME UI TREE (zh alias) ERR: {e}"),
            }

            match platform.ocr_display_screen("zh-Hans", Some(&chrome_disp)) {
                Ok(ocr) => {
                    println!(
                        "CHROME DISPLAY OCR: display_id={} blocks={} latency={}ms",
                        ocr.display_id,
                        ocr.blocks.len(),
                        ocr.latency_ms
                    );
                }
                Err(e) => println!("CHROME DISPLAY OCR ERR: {e}"),
            }

            match platform.capture_display_screen(1024, Some(&chrome_disp)) {
                Ok(cap) => {
                    println!(
                        "CHROME DISPLAY SCREENSHOT: display_id={} {}x{} base64_len={}",
                        cap.display_id,
                        cap.width,
                        cap.height,
                        cap.base64_data.len()
                    );
                }
                Err(e) => println!("CHROME DISPLAY SCREENSHOT ERR: {e}"),
            }
        } else {
            println!("No visible Google Chrome window found in CGWindowList.");
        }
    }
}
