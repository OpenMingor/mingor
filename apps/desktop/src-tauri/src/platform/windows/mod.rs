#[cfg(target_os = "windows")]
use std::ffi::c_void;
#[cfg(target_os = "windows")]
use std::fs;
#[cfg(target_os = "windows")]
use std::mem::size_of;
#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;
#[cfg(target_os = "windows")]
use std::path::PathBuf;
#[cfg(target_os = "windows")]
use std::process::Command;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;
#[cfg(target_os = "windows")]
use std::sync::atomic::{AtomicU64, Ordering as AtomicOrdering};
#[cfg(target_os = "windows")]
use std::sync::RwLock;
#[cfg(target_os = "windows")]
use std::thread;
#[cfg(target_os = "windows")]
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

#[cfg(target_os = "windows")]
use super::traits::{
    select_display_for_rect, validate_http_url, AccessibilityProvider, ApplicationLauncher,
    CapturedScreenFrame, DesktopPlatform, DesktopWindowInfo, DisplayBoundsInfo,
    DisplayNormalizedCoord, ExternalWindowRef, FocusTracker, ForegroundAppInfo, InputController,
    InstalledAppInfo, MediaAction, MouseButton, OcrScreenResult, OcrTextBlock, PermissionManager,
    PermissionStatus, PlatformError, PlatformResult, PrivacyMonitor, ScreenPerceptionProvider,
    SecretProtectionProvider, SpeechRecognizerProvider, SpeechTranscriptionResult,
    SystemPermissionCheck, UiTreeSnapshot,
};

#[cfg(target_os = "windows")]
mod native_win32 {
    use super::c_void;

    pub type Hwnd = *mut c_void;
    pub type Hmonitor = *mut c_void;
    pub type Hdc = *mut c_void;
    pub type Bool = i32;
    pub type Lparam = isize;
    pub type EnumWindowsProc = unsafe extern "system" fn(Hwnd, Lparam) -> Bool;
    pub type MonitorEnumProc = unsafe extern "system" fn(Hmonitor, Hdc, *mut Rect, Lparam) -> Bool;

    pub const SM_CXSCREEN: i32 = 0;
    pub const SM_CYSCREEN: i32 = 1;
    pub const MONITORINFOF_PRIMARY: u32 = 0x0000_0001;

    pub const INPUT_MOUSE: u32 = 0;
    pub const INPUT_KEYBOARD: u32 = 1;

    pub const MOUSEEVENTF_LEFTDOWN: u32 = 0x0002;
    pub const MOUSEEVENTF_LEFTUP: u32 = 0x0004;
    pub const MOUSEEVENTF_RIGHTDOWN: u32 = 0x0008;
    pub const MOUSEEVENTF_RIGHTUP: u32 = 0x0010;
    pub const MOUSEEVENTF_MIDDLEDOWN: u32 = 0x0020;
    pub const MOUSEEVENTF_MIDDLEUP: u32 = 0x0040;
    pub const MOUSEEVENTF_WHEEL: u32 = 0x0800;
    pub const MOUSEEVENTF_HWHEEL: u32 = 0x1000;

    pub const KEYEVENTF_KEYUP: u32 = 0x0002;
    pub const KEYEVENTF_UNICODE: u32 = 0x0004;
    pub const CRYPTPROTECT_UI_FORBIDDEN: u32 = 0x01;

    #[repr(C)]
    pub struct DataBlob {
        pub cb_data: u32,
        pub pb_data: *mut u8,
    }

    #[repr(C)]
    #[derive(Clone, Copy, Default)]
    pub struct Point {
        pub x: i32,
        pub y: i32,
    }

    #[repr(C)]
    #[derive(Clone, Copy, Default)]
    pub struct Rect {
        pub left: i32,
        pub top: i32,
        pub right: i32,
        pub bottom: i32,
    }

    #[repr(C)]
    #[derive(Clone, Copy)]
    pub struct MonitorInfo {
        pub cb_size: u32,
        pub rc_monitor: Rect,
        pub rc_work: Rect,
        pub dw_flags: u32,
    }

    #[repr(C)]
    #[derive(Clone, Copy)]
    pub struct MouseInput {
        pub dx: i32,
        pub dy: i32,
        pub mouse_data: u32,
        pub dw_flags: u32,
        pub time: u32,
        pub dw_extra_info: usize,
    }

    #[repr(C)]
    #[derive(Clone, Copy)]
    pub struct KeybdInput {
        pub w_vk: u16,
        pub w_scan: u16,
        pub dw_flags: u32,
        pub time: u32,
        pub dw_extra_info: usize,
    }

    #[repr(C)]
    #[derive(Clone, Copy)]
    pub union InputUnion {
        pub mi: MouseInput,
        pub ki: KeybdInput,
    }

    #[repr(C)]
    #[derive(Clone, Copy)]
    pub struct Input {
        pub r#type: u32,
        pub u: InputUnion,
    }

    #[link(name = "user32")]
    extern "system" {
        pub fn GetForegroundWindow() -> Hwnd;
        pub fn SetForegroundWindow(hwnd: Hwnd) -> Bool;
        pub fn GetWindowTextW(hwnd: Hwnd, lp_string: *mut u16, n_max_count: i32) -> i32;
        pub fn GetWindowTextLengthW(hwnd: Hwnd) -> i32;
        pub fn GetWindowThreadProcessId(hwnd: Hwnd, lpdw_process_id: *mut u32) -> u32;
        pub fn IsWindowVisible(hwnd: Hwnd) -> Bool;
        pub fn EnumWindows(lp_enum_func: EnumWindowsProc, l_param: Lparam) -> Bool;
        pub fn EnumDisplayMonitors(
            hdc: Hdc,
            lprc_clip: *const Rect,
            lpfn_enum: MonitorEnumProc,
            dw_data: Lparam,
        ) -> Bool;
        pub fn GetMonitorInfoW(h_monitor: Hmonitor, lpmi: *mut MonitorInfo) -> Bool;
        pub fn GetWindowRect(hwnd: Hwnd, lp_rect: *mut Rect) -> Bool;
        pub fn GetSystemMetrics(n_index: i32) -> i32;
        pub fn SetCursorPos(x: i32, y: i32) -> Bool;
        pub fn GetCursorPos(lp_point: *mut Point) -> Bool;
        pub fn SendInput(c_inputs: u32, p_inputs: *const Input, cb_size: i32) -> u32;
    }

    #[link(name = "crypt32")]
    extern "system" {
        pub fn CryptProtectData(
            p_data_in: *const DataBlob,
            sz_data_descr: *const u16,
            p_optional_entropy: *const DataBlob,
            pv_reserved: *mut c_void,
            p_prompt_struct: *mut c_void,
            dw_flags: u32,
            p_data_out: *mut DataBlob,
        ) -> Bool;

        pub fn CryptUnprotectData(
            p_data_in: *const DataBlob,
            ppsz_data_descr: *mut *mut u16,
            p_optional_entropy: *const DataBlob,
            pv_reserved: *mut c_void,
            p_prompt_struct: *mut c_void,
            dw_flags: u32,
            p_data_out: *mut DataBlob,
        ) -> Bool;
    }

    #[link(name = "kernel32")]
    extern "system" {
        pub fn LocalFree(h_mem: *mut c_void) -> *mut c_void;
    }

    pub fn window_title(hwnd: Hwnd) -> String {
        if hwnd.is_null() {
            return String::new();
        }
        let len = unsafe { GetWindowTextLengthW(hwnd) };
        if len <= 0 || len > 4096 {
            return String::new();
        }
        let mut buf = vec![0u16; (len as usize) + 1];
        let written = unsafe { GetWindowTextW(hwnd, buf.as_mut_ptr(), buf.len() as i32) };
        if written <= 0 {
            return String::new();
        }
        String::from_utf16_lossy(&buf[..written as usize])
            .trim()
            .to_string()
    }

    pub fn window_pid(hwnd: Hwnd) -> u32 {
        let mut pid = 0u32;
        if !hwnd.is_null() {
            unsafe {
                GetWindowThreadProcessId(hwnd, &mut pid as *mut u32);
            }
        }
        pid
    }
}

#[cfg(target_os = "windows")]
fn win32_vk_for_name(key: &str) -> Option<u16> {
    let lower = key.trim().to_lowercase();
    if lower.len() == 1 {
        let b = lower.as_bytes()[0];
        if b.is_ascii_lowercase() {
            return Some(u16::from(b.to_ascii_uppercase()));
        }
        if b.is_ascii_digit() {
            return Some(u16::from(b));
        }
    }
    match lower.as_str() {
        "return" | "enter" => Some(0x0D),
        "tab" => Some(0x09),
        "space" | " " => Some(0x20),
        "backspace" => Some(0x08),
        "delete" => Some(0x2E),
        "escape" | "esc" => Some(0x1B),
        "left" | "arrowleft" => Some(0x25),
        "up" | "arrowup" => Some(0x26),
        "right" | "arrowright" => Some(0x27),
        "down" | "arrowdown" => Some(0x28),
        "f1" => Some(0x70),
        "f2" => Some(0x71),
        "f3" => Some(0x72),
        "f4" => Some(0x73),
        "f5" => Some(0x74),
        "f6" => Some(0x75),
        "f7" => Some(0x76),
        "f8" => Some(0x77),
        "f9" => Some(0x78),
        "f10" => Some(0x79),
        "f11" => Some(0x7A),
        "f12" => Some(0x7B),
        _ => None,
    }
}

#[cfg(target_os = "windows")]
fn win32_modifier_vk(modifier: &str) -> Option<u16> {
    match modifier.trim().to_lowercase().as_str() {
        "ctrl" | "control" => Some(0x11),
        "alt" | "option" | "opt" => Some(0x12),
        "shift" => Some(0x10),
        "cmd" | "command" | "meta" | "win" | "super" => Some(0x5B),
        _ => None,
    }
}

#[cfg(target_os = "windows")]
struct EnumState {
    max_count: usize,
    self_pid: u32,
    windows: Vec<DesktopWindowInfo>,
}

#[cfg(target_os = "windows")]
unsafe extern "system" fn enum_windows_cb(
    hwnd: native_win32::Hwnd,
    lparam: native_win32::Lparam,
) -> native_win32::Bool {
    let state = &mut *(lparam as *mut EnumState);
    if state.windows.len() >= state.max_count {
        return 0;
    }
    if native_win32::IsWindowVisible(hwnd) == 0 {
        return 1;
    }
    let title = native_win32::window_title(hwnd);
    if title.is_empty() {
        return 1;
    }
    let pid = native_win32::window_pid(hwnd);
    if pid == state.self_pid || title.eq_ignore_ascii_case("Mingor") {
        return 1;
    }
    state.windows.push(DesktopWindowInfo {
        app_name: title.clone(),
        app_id: String::new(),
        window_title: title,
        pid: if pid > 0 { Some(pid) } else { None },
    });
    1
}

#[cfg(target_os = "windows")]
struct FocusSearchState {
    target_pid: u32,
    target_name_lower: String,
    found: native_win32::Hwnd,
}

#[cfg(target_os = "windows")]
unsafe extern "system" fn find_focus_hwnd_cb(
    hwnd: native_win32::Hwnd,
    lparam: native_win32::Lparam,
) -> native_win32::Bool {
    let st = &mut *(lparam as *mut FocusSearchState);
    if native_win32::IsWindowVisible(hwnd) == 0 {
        return 1;
    }
    let pid = native_win32::window_pid(hwnd);
    if st.target_pid > 0 && pid == st.target_pid {
        st.found = hwnd;
        return 0;
    }
    if !st.target_name_lower.is_empty() {
        let title = native_win32::window_title(hwnd).to_lowercase();
        if title.contains(&st.target_name_lower) {
            st.found = hwnd;
            return 0;
        }
    }
    1
}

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
        if target.app_id == "ai.mingor.desktop" || target.pid == std::process::id() {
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
        let mut state = FocusSearchState {
            target_pid: target.pid,
            target_name_lower: target.app_name.trim().to_lowercase(),
            found: std::ptr::null_mut(),
        };
        unsafe {
            native_win32::EnumWindows(
                find_focus_hwnd_cb,
                (&mut state as *mut FocusSearchState) as native_win32::Lparam,
            );
            if !state.found.is_null() {
                native_win32::SetForegroundWindow(state.found);
                thread::sleep(Duration::from_millis(60));
            }
        }
        Ok(())
    }
}

#[cfg(target_os = "windows")]
impl PrivacyMonitor for WindowsPlatform {
    fn get_foreground_app(&self) -> PlatformResult<ForegroundAppInfo> {
        let hwnd = unsafe { native_win32::GetForegroundWindow() };
        let pid = native_win32::window_pid(hwnd);
        let title = native_win32::window_title(hwnd);
        let is_self = pid == std::process::id() || title.eq_ignore_ascii_case("Mingor");
        if !title.is_empty() {
            return Ok(ForegroundAppInfo {
                app_id: if is_self {
                    "ai.mingor.desktop".into()
                } else {
                    String::new()
                },
                app_name: title.clone(),
                window_title: title,
                is_mingor_self: is_self,
                pid,
            });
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

#[cfg(target_os = "windows")]
fn check_windows_mic_permission() -> bool {
    // Query Windows 10/11 user microphone privacy consent store (no extra crates required).
    let output = Command::new("reg")
        .args([
            "query",
            r"HKCU\Software\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore\microphone",
            "/v",
            "Value",
        ])
        .output();
    if let Ok(out) = output {
        if out.status.success() {
            let text = String::from_utf8_lossy(&out.stdout).to_lowercase();
            if text.contains("deny") {
                return false;
            }
        }
    }
    true
}

#[cfg(target_os = "windows")]
impl PermissionManager for WindowsPlatform {
    fn check_permissions(&self) -> PermissionStatus {
        PermissionStatus {
            microphone: check_windows_mic_permission(),
            screen_recording: true,
            accessibility: true,
        }
    }

    fn detailed_permissions(&self) -> Vec<SystemPermissionCheck> {
        let mic_ok = check_windows_mic_permission();
        vec![
            SystemPermissionCheck {
                id: "microphone".into(),
                granted: mic_ok,
                requires_os_grant: true,
                can_open_settings: true,
            },
            SystemPermissionCheck {
                id: "speech_recognition".into(),
                granted: true,
                requires_os_grant: false,
                can_open_settings: true,
            },
            SystemPermissionCheck {
                id: "screen_recording".into(),
                granted: true,
                requires_os_grant: false,
                can_open_settings: false,
            },
            SystemPermissionCheck {
                id: "accessibility".into(),
                granted: true,
                requires_os_grant: false,
                can_open_settings: false,
            },
        ]
    }

    fn open_permission_settings(&self, permission_id: &str) -> PlatformResult<()> {
        let target_uri = match permission_id {
            "microphone" => Some("ms-settings:privacy-microphone"),
            "speech_recognition" => Some("ms-settings:speech"),
            _ => None,
        };
        if let Some(uri) = target_uri {
            let status = Command::new("cmd")
                .args(["/C", "start", "", uri])
                .creation_flags(CREATE_NO_WINDOW)
                .status()
                .map_err(|e| {
                    PlatformError::Internal(format!("failed opening Windows Privacy Settings: {e}"))
                })?;
            if status.success() {
                return Ok(());
            }
            return Err(PlatformError::Internal(format!("failed launching {uri}")));
        }
        Ok(())
    }
}

#[cfg(target_os = "windows")]
unsafe extern "system" fn enum_monitors_cb(
    h_monitor: native_win32::Hmonitor,
    _hdc: native_win32::Hdc,
    _rect: *mut native_win32::Rect,
    lparam: native_win32::Lparam,
) -> native_win32::Bool {
    let out = &mut *(lparam as *mut Vec<DisplayBoundsInfo>);
    let mut info = native_win32::MonitorInfo {
        cb_size: size_of::<native_win32::MonitorInfo>() as u32,
        rc_monitor: native_win32::Rect::default(),
        rc_work: native_win32::Rect::default(),
        dw_flags: 0,
    };
    if native_win32::GetMonitorInfoW(h_monitor, &mut info as *mut native_win32::MonitorInfo) != 0 {
        let is_main = (info.dw_flags & native_win32::MONITORINFOF_PRIMARY) != 0;
        let idx = out.len() + 1;
        out.push(DisplayBoundsInfo {
            display_id: if is_main {
                "main".into()
            } else {
                format!("display:{idx}")
            },
            origin_x: f64::from(info.rc_monitor.left),
            origin_y: f64::from(info.rc_monitor.top),
            width: f64::from((info.rc_monitor.right - info.rc_monitor.left).max(1)),
            height: f64::from((info.rc_monitor.bottom - info.rc_monitor.top).max(1)),
            is_main,
        });
    }
    1
}

#[cfg(target_os = "windows")]
fn win32_list_displays() -> Vec<DisplayBoundsInfo> {
    let mut out: Vec<DisplayBoundsInfo> = Vec::new();
    unsafe {
        native_win32::EnumDisplayMonitors(
            std::ptr::null_mut(),
            std::ptr::null(),
            enum_monitors_cb,
            (&mut out as *mut Vec<DisplayBoundsInfo>) as native_win32::Lparam,
        );
    }
    if out.is_empty() {
        let w = unsafe { native_win32::GetSystemMetrics(native_win32::SM_CXSCREEN) }.max(1) as f64;
        let h = unsafe { native_win32::GetSystemMetrics(native_win32::SM_CYSCREEN) }.max(1) as f64;
        out.push(DisplayBoundsInfo {
            display_id: "main".into(),
            origin_x: 0.0,
            origin_y: 0.0,
            width: w,
            height: h,
            is_main: true,
        });
    }
    out
}

#[cfg(target_os = "windows")]
fn win32_resolve_display(display_id: &str) -> DisplayBoundsInfo {
    let displays = win32_list_displays();
    let trimmed = display_id.trim();
    if trimmed.is_empty() || trimmed == "main" {
        return displays
            .iter()
            .find(|d| d.is_main)
            .cloned()
            .unwrap_or_else(|| displays[0].clone());
    }
    displays
        .iter()
        .find(|d| d.display_id == trimmed)
        .cloned()
        .or_else(|| displays.iter().find(|d| d.is_main).cloned())
        .unwrap_or_else(|| displays[0].clone())
}

#[cfg(target_os = "windows")]
impl AccessibilityProvider for WindowsPlatform {
    fn get_window_ui_tree(
        &self,
        target: &ExternalWindowRef,
        _max_depth: u8,
    ) -> PlatformResult<UiTreeSnapshot> {
        let display_id = self.resolve_display_for_target(Some(target));
        Ok(UiTreeSnapshot {
            target_app: target.app_name.clone(),
            nodes: Vec::new(),
            web_text_excerpt: String::new(),
            display_id,
        })
    }
}

#[cfg(target_os = "windows")]
impl InputController for WindowsPlatform {
    fn click(
        &self,
        coord: &DisplayNormalizedCoord,
        button: MouseButton,
        count: u8,
    ) -> PlatformResult<()> {
        use native_win32::*;
        coord.validate()?;
        let disp = win32_resolve_display(&coord.display_id);
        let (x, y) =
            coord.to_logical_pixels(disp.origin_x, disp.origin_y, disp.width, disp.height)?;

        unsafe {
            SetCursorPos(x.round() as i32, y.round() as i32);
        }
        thread::sleep(Duration::from_millis(16));

        let (down_flag, up_flag) = match button {
            MouseButton::Left => (MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP),
            MouseButton::Right => (MOUSEEVENTF_RIGHTDOWN, MOUSEEVENTF_RIGHTUP),
            MouseButton::Middle => (MOUSEEVENTF_MIDDLEDOWN, MOUSEEVENTF_MIDDLEUP),
        };

        for _ in 0..count.clamp(1, 3) {
            let inputs = [
                Input {
                    r#type: INPUT_MOUSE,
                    u: InputUnion {
                        mi: MouseInput {
                            dx: 0,
                            dy: 0,
                            mouse_data: 0,
                            dw_flags: down_flag,
                            time: 0,
                            dw_extra_info: 0,
                        },
                    },
                },
                Input {
                    r#type: INPUT_MOUSE,
                    u: InputUnion {
                        mi: MouseInput {
                            dx: 0,
                            dy: 0,
                            mouse_data: 0,
                            dw_flags: up_flag,
                            time: 0,
                            dw_extra_info: 0,
                        },
                    },
                },
            ];
            unsafe {
                SendInput(
                    inputs.len() as u32,
                    inputs.as_ptr(),
                    size_of::<Input>() as i32,
                );
            }
            thread::sleep(Duration::from_millis(24));
        }
        Ok(())
    }

    fn type_text(&self, text: &str) -> PlatformResult<()> {
        use native_win32::*;
        let mut inputs: Vec<Input> = Vec::new();
        let mut chars = text.chars().peekable();
        while let Some(ch) = chars.next() {
            if ch == '\r' || ch == '\n' {
                if ch == '\r' && chars.peek() == Some(&'\n') {
                    let _ = chars.next();
                }
                for flags in [0u32, KEYEVENTF_KEYUP] {
                    inputs.push(Input {
                        r#type: INPUT_KEYBOARD,
                        u: InputUnion {
                            ki: KeybdInput {
                                w_vk: 0x0D,
                                w_scan: 0,
                                dw_flags: flags,
                                time: 0,
                                dw_extra_info: 0,
                            },
                        },
                    });
                }
                continue;
            }
            if ch == '\t' {
                for flags in [0u32, KEYEVENTF_KEYUP] {
                    inputs.push(Input {
                        r#type: INPUT_KEYBOARD,
                        u: InputUnion {
                            ki: KeybdInput {
                                w_vk: 0x09,
                                w_scan: 0,
                                dw_flags: flags,
                                time: 0,
                                dw_extra_info: 0,
                            },
                        },
                    });
                }
                continue;
            }
            let mut buf = [0u16; 2];
            for &unit in ch.encode_utf16(&mut buf) {
                inputs.push(Input {
                    r#type: INPUT_KEYBOARD,
                    u: InputUnion {
                        ki: KeybdInput {
                            w_vk: 0,
                            w_scan: unit,
                            dw_flags: KEYEVENTF_UNICODE,
                            time: 0,
                            dw_extra_info: 0,
                        },
                    },
                });
                inputs.push(Input {
                    r#type: INPUT_KEYBOARD,
                    u: InputUnion {
                        ki: KeybdInput {
                            w_vk: 0,
                            w_scan: unit,
                            dw_flags: KEYEVENTF_UNICODE | KEYEVENTF_KEYUP,
                            time: 0,
                            dw_extra_info: 0,
                        },
                    },
                });
            }
        }
        if !inputs.is_empty() {
            unsafe {
                SendInput(
                    inputs.len() as u32,
                    inputs.as_ptr(),
                    size_of::<Input>() as i32,
                );
            }
        }
        Ok(())
    }

    fn press_hotkey(&self, modifiers: &[String], key: &str) -> PlatformResult<()> {
        use native_win32::*;
        let vk = win32_vk_for_name(key)
            .ok_or_else(|| PlatformError::Internal(format!("unsupported Windows key: {key}")))?;
        let mod_vks: Vec<u16> = modifiers
            .iter()
            .filter_map(|m| win32_modifier_vk(m))
            .collect();

        let mut inputs: Vec<Input> = Vec::new();
        for &m in &mod_vks {
            inputs.push(Input {
                r#type: INPUT_KEYBOARD,
                u: InputUnion {
                    ki: KeybdInput {
                        w_vk: m,
                        w_scan: 0,
                        dw_flags: 0,
                        time: 0,
                        dw_extra_info: 0,
                    },
                },
            });
        }
        inputs.push(Input {
            r#type: INPUT_KEYBOARD,
            u: InputUnion {
                ki: KeybdInput {
                    w_vk: vk,
                    w_scan: 0,
                    dw_flags: 0,
                    time: 0,
                    dw_extra_info: 0,
                },
            },
        });
        inputs.push(Input {
            r#type: INPUT_KEYBOARD,
            u: InputUnion {
                ki: KeybdInput {
                    w_vk: vk,
                    w_scan: 0,
                    dw_flags: KEYEVENTF_KEYUP,
                    time: 0,
                    dw_extra_info: 0,
                },
            },
        });
        for &m in mod_vks.iter().rev() {
            inputs.push(Input {
                r#type: INPUT_KEYBOARD,
                u: InputUnion {
                    ki: KeybdInput {
                        w_vk: m,
                        w_scan: 0,
                        dw_flags: KEYEVENTF_KEYUP,
                        time: 0,
                        dw_extra_info: 0,
                    },
                },
            });
        }
        unsafe {
            SendInput(
                inputs.len() as u32,
                inputs.as_ptr(),
                size_of::<Input>() as i32,
            );
        }
        Ok(())
    }

    fn scroll(
        &self,
        coord: Option<&DisplayNormalizedCoord>,
        delta_x: i32,
        delta_y: i32,
    ) -> PlatformResult<()> {
        use native_win32::*;
        if let Some(c) = coord {
            c.validate()?;
            let disp = win32_resolve_display(&c.display_id);
            let (x, y) =
                c.to_logical_pixels(disp.origin_x, disp.origin_y, disp.width, disp.height)?;
            unsafe {
                SetCursorPos(x.round() as i32, y.round() as i32);
            }
        }
        let mut inputs: Vec<Input> = Vec::new();
        if delta_y != 0 {
            inputs.push(Input {
                r#type: INPUT_MOUSE,
                u: InputUnion {
                    mi: MouseInput {
                        dx: 0,
                        dy: 0,
                        mouse_data: (delta_y.clamp(-20, 20) * 120) as u32,
                        dw_flags: MOUSEEVENTF_WHEEL,
                        time: 0,
                        dw_extra_info: 0,
                    },
                },
            });
        }
        if delta_x != 0 {
            inputs.push(Input {
                r#type: INPUT_MOUSE,
                u: InputUnion {
                    mi: MouseInput {
                        dx: 0,
                        dy: 0,
                        mouse_data: (delta_x.clamp(-20, 20) * 120) as u32,
                        dw_flags: MOUSEEVENTF_HWHEEL,
                        time: 0,
                        dw_extra_info: 0,
                    },
                },
            });
        }
        if !inputs.is_empty() {
            unsafe {
                SendInput(
                    inputs.len() as u32,
                    inputs.as_ptr(),
                    size_of::<Input>() as i32,
                );
            }
        }
        Ok(())
    }

    fn get_cursor_position(&self) -> PlatformResult<(f64, f64)> {
        let mut pt = native_win32::Point::default();
        let ok = unsafe { native_win32::GetCursorPos(&mut pt as *mut native_win32::Point) };
        if ok != 0 {
            Ok((f64::from(pt.x), f64::from(pt.y)))
        } else {
            Err(PlatformError::Internal(
                "failed querying Windows cursor position".into(),
            ))
        }
    }

    fn media_control(&self, action: MediaAction) -> PlatformResult<()> {
        use native_win32::*;
        let vk: u16 = match action {
            MediaAction::PlayPause => 0xB3,  // VK_MEDIA_PLAY_PAUSE
            MediaAction::Next => 0xB0,       // VK_MEDIA_NEXT_TRACK
            MediaAction::Previous => 0xB1,   // VK_MEDIA_PREV_TRACK
            MediaAction::VolumeUp => 0xAF,   // VK_VOLUME_UP
            MediaAction::VolumeDown => 0xAE, // VK_VOLUME_DOWN
            MediaAction::Mute => 0xAD,       // VK_VOLUME_MUTE
        };
        let inputs = [
            Input {
                r#type: INPUT_KEYBOARD,
                u: InputUnion {
                    ki: KeybdInput {
                        w_vk: vk,
                        w_scan: 0,
                        dw_flags: 0,
                        time: 0,
                        dw_extra_info: 0,
                    },
                },
            },
            Input {
                r#type: INPUT_KEYBOARD,
                u: InputUnion {
                    ki: KeybdInput {
                        w_vk: vk,
                        w_scan: 0,
                        dw_flags: KEYEVENTF_KEYUP,
                        time: 0,
                        dw_extra_info: 0,
                    },
                },
            },
        ];
        unsafe {
            SendInput(
                inputs.len() as u32,
                inputs.as_ptr(),
                size_of::<Input>() as i32,
            );
        }
        Ok(())
    }

    fn read_clipboard(&self) -> PlatformResult<String> {
        let out = Command::new("powershell.exe")
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-WindowStyle",
                "Hidden",
                "-Command",
                "[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; Get-Clipboard -Raw",
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .map_err(|e| PlatformError::Internal(format!("Windows Get-Clipboard failed: {e}")))?;
        Ok(String::from_utf8_lossy(&out.stdout).into_owned())
    }

    fn write_clipboard(&self, text: &str) -> PlatformResult<()> {
        let status = Command::new("powershell.exe")
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-WindowStyle",
                "Hidden",
                "-Command",
                "Set-Clipboard -Value $env:MINGOR_CLIP_TEXT",
            ])
            .env("MINGOR_CLIP_TEXT", text)
            .creation_flags(CREATE_NO_WINDOW)
            .status()
            .map_err(|e| PlatformError::Internal(format!("Windows Set-Clipboard failed: {e}")))?;
        if status.success() {
            Ok(())
        } else {
            Err(PlatformError::Internal(
                "Windows Set-Clipboard returned non-zero".into(),
            ))
        }
    }
}

#[cfg(target_os = "windows")]
impl ApplicationLauncher for WindowsPlatform {
    fn launch_app(&self, app_name: &str) -> PlatformResult<()> {
        let trimmed = app_name.trim();
        if trimmed.is_empty() || trimmed.len() > 64 || trimmed.contains([';', '&', '|', '`', '$']) {
            return Err(PlatformError::Internal("invalid application name".into()));
        }
        let lower = trimmed.to_lowercase();
        let exe = match lower.as_str() {
            "calculator" | "计算器" => "calc.exe",
            "notepad" | "记事本" | "备忘录" | "notes" => "notepad.exe",
            "terminal" | "终端" => "wt.exe",
            "explorer" | "资源管理器" | "访达" => "explorer.exe",
            "google chrome" | "chrome" | "谷歌浏览器" | "浏览器" => "chrome.exe",
            "edge" | "microsoft edge" => "msedge.exe",
            _ => trimmed,
        };
        if let Ok(apps) = self.list_installed_apps() {
            if let Some(hit) = apps.iter().find(|a| {
                a.name.to_lowercase() == lower
                    || a.name.to_lowercase().contains(&lower)
                    || (!a.localized_name.is_empty()
                        && a.localized_name.to_lowercase().contains(&lower))
            }) {
                if Command::new("cmd")
                    .args(["/C", "start", "", &hit.path])
                    .creation_flags(CREATE_NO_WINDOW)
                    .spawn()
                    .is_ok()
                {
                    return Ok(());
                }
            }
        }
        Command::new(exe).spawn().map(|_| ()).map_err(|e| {
            PlatformError::Internal(format!("failed to launch Windows app {exe}: {e}"))
        })
    }

    fn open_url(&self, url: &str, app_name: Option<&str>) -> PlatformResult<()> {
        let safe_url = validate_http_url(url)?;
        if let Some(raw_app) = app_name.map(str::trim).filter(|s| !s.is_empty()) {
            let lower = raw_app.to_lowercase();
            let browser_exe = match lower.as_str() {
                "google chrome" | "chrome" | "谷歌浏览器" | "浏览器" | "chrome浏览器" => {
                    Some("chrome.exe")
                }
                "edge" | "microsoft edge" => Some("msedge.exe"),
                "firefox" | "mozilla firefox" | "火狐浏览器" => Some("firefox.exe"),
                _ => None,
            };
            if let Some(exe) = browser_exe {
                if Command::new(exe).arg(&safe_url).spawn().is_ok() {
                    return Ok(());
                }
            }
        }
        Command::new("rundll32.exe")
            .args(["url.dll,FileProtocolHandler", &safe_url])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map(|_| ())
            .map_err(|e| PlatformError::Internal(format!("failed opening URL on Windows: {e}")))
    }

    fn list_installed_apps(&self) -> PlatformResult<Vec<InstalledAppInfo>> {
        let mut out: Vec<InstalledAppInfo> = Vec::new();
        let mut roots: Vec<PathBuf> = Vec::new();
        if let Ok(pd) = std::env::var("ProgramData") {
            roots.push(PathBuf::from(pd).join(r"Microsoft\Windows\Start Menu\Programs"));
        }
        if let Ok(ad) = std::env::var("APPDATA") {
            roots.push(PathBuf::from(ad).join(r"Microsoft\Windows\Start Menu\Programs"));
        }
        for root in roots {
            let mut stack = vec![root];
            while let Some(dir) = stack.pop() {
                if out.len() >= 200 {
                    break;
                }
                let Ok(entries) = fs::read_dir(&dir) else {
                    continue;
                };
                for entry in entries.flatten() {
                    let p = entry.path();
                    if p.is_dir() {
                        stack.push(p);
                    } else if p
                        .extension()
                        .and_then(|e| e.to_str())
                        .is_some_and(|e| e.eq_ignore_ascii_case("lnk"))
                    {
                        if let Some(stem) = p.file_stem().and_then(|s| s.to_str()) {
                            let name = stem.to_string();
                            out.push(InstalledAppInfo {
                                localized_name: name.clone(),
                                name,
                                bundle_id: String::new(),
                                path: p.to_string_lossy().into_owned(),
                            });
                        }
                    }
                }
            }
        }
        out.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
        out.dedup_by(|a, b| a.name.eq_ignore_ascii_case(&b.name));
        Ok(out)
    }
}

#[cfg(target_os = "windows")]
impl ScreenPerceptionProvider for WindowsPlatform {
    fn list_visible_windows(&self, max_count: usize) -> PlatformResult<Vec<DesktopWindowInfo>> {
        let mut state = EnumState {
            max_count: max_count.clamp(1, 16),
            self_pid: std::process::id(),
            windows: Vec::new(),
        };
        unsafe {
            native_win32::EnumWindows(
                enum_windows_cb,
                (&mut state as *mut EnumState) as native_win32::Lparam,
            );
        }
        Ok(state.windows)
    }

    fn list_displays(&self) -> Vec<DisplayBoundsInfo> {
        win32_list_displays()
    }

    fn resolve_display_for_target(&self, target: Option<&ExternalWindowRef>) -> String {
        let displays = win32_list_displays();
        let mut hwnd = std::ptr::null_mut();
        if let Some(t) = target {
            let mut state = FocusSearchState {
                target_pid: t.pid,
                target_name_lower: t.app_name.trim().to_lowercase(),
                found: std::ptr::null_mut(),
            };
            unsafe {
                native_win32::EnumWindows(
                    find_focus_hwnd_cb,
                    (&mut state as *mut FocusSearchState) as native_win32::Lparam,
                );
            }
            hwnd = state.found;
        }
        if hwnd.is_null() {
            hwnd = unsafe { native_win32::GetForegroundWindow() };
        }
        if !hwnd.is_null() {
            let mut rect = native_win32::Rect::default();
            if unsafe { native_win32::GetWindowRect(hwnd, &mut rect as *mut native_win32::Rect) }
                != 0
            {
                if let Some(hit) = select_display_for_rect(
                    &displays,
                    f64::from(rect.left),
                    f64::from(rect.top),
                    f64::from((rect.right - rect.left).max(1)),
                    f64::from((rect.bottom - rect.top).max(1)),
                ) {
                    return hit.display_id;
                }
            }
        }
        "main".into()
    }

    fn capture_active_screen(&self, _max_dimension_px: u32) -> PlatformResult<CapturedScreenFrame> {
        Err(PlatformError::PermissionDenied(
            "windows_screen_capture_not_enabled".into(),
        ))
    }

    fn ocr_active_screen(&self, language: &str) -> PlatformResult<OcrScreenResult> {
        self.ocr_display_screen(language, None)
    }

    fn ocr_display_screen(
        &self,
        _language: &str,
        display_id: Option<&str>,
    ) -> PlatformResult<OcrScreenResult> {
        let started = Instant::now();
        let target_did = display_id
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToOwned::to_owned)
            .unwrap_or_else(|| self.resolve_display_for_target(None));
        let disp = win32_resolve_display(&target_did);

        let script = r#"
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Windows.Forms
$ox = [int]$env:MINGOR_OCR_X
$oy = [int]$env:MINGOR_OCR_Y
$ow = [Math]::Max(1, [int]$env:MINGOR_OCR_W)
$oh = [Math]::Max(1, [int]$env:MINGOR_OCR_H)
$bmp = New-Object System.Drawing.Bitmap($ow, $oh)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.CopyFromScreen((New-Object System.Drawing.Point($ox, $oy)), [System.Drawing.Point]::Empty, (New-Object System.Drawing.Size($ow, $oh)))
$tmp = [System.IO.Path]::Combine([System.IO.Path]::GetTempPath(), "mingor-win-ocr-" + [guid]::NewGuid().ToString("N") + ".png")
$bmp.Save($tmp, [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose(); $bmp.Dispose()
try {
  Add-Type -AssemblyName System.Runtime.WindowsRuntime
  $asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
  function AwaitOp($op, $resType) {
    $t = $asTaskGeneric.MakeGenericMethod($resType).Invoke($null, @($op))
    $t.Wait(-1) | Out-Null
    return $t.Result
  }
  $file = AwaitOp ([Windows.Storage.StorageFile, Windows.Storage, ContentType=WindowsRuntime]::GetFileFromPathAsync($tmp)) ([Windows.Storage.StorageFile])
  $stream = AwaitOp ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
  $dec = AwaitOp ([Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType=WindowsRuntime]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
  $sbmp = AwaitOp ($dec.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
  $ocr = [Windows.Media.Ocr.OcrEngine, Windows.Media.Ocr, ContentType=WindowsRuntime]::TryCreateFromUserProfileLanguages()
  $res = AwaitOp ($ocr.RecognizeAsync($sbmp)) ([Windows.Media.Ocr.OcrResult])
  $items = @()
  foreach ($line in $res.Lines) {
    $w0 = $line.Words | Select-Object -First 1
    $w1 = $line.Words | Select-Object -Last 1
    if ($w0 -and $w1) {
      $cx = (($w0.BoundingRect.X + $w1.BoundingRect.X + $w1.BoundingRect.Width) / 2.0) / [Math]::Max(1, $ow)
      $cy = ($w0.BoundingRect.Y + $w0.BoundingRect.Height / 2.0) / [Math]::Max(1, $oh)
      $items += @{ text = $line.Text; confidence = 0.9; nx = [Math]::Round($cx, 4); ny = [Math]::Round($cy, 4) }
    }
  }
  [Console]::Out.Write(($items | Select-Object -First 140 | ConvertTo-Json -Compress))
} finally {
  Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue
}
"#;
        let out = Command::new("powershell.exe")
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-WindowStyle",
                "Hidden",
                "-Command",
                script,
            ])
            .env("MINGOR_OCR_X", (disp.origin_x.round() as i32).to_string())
            .env("MINGOR_OCR_Y", (disp.origin_y.round() as i32).to_string())
            .env(
                "MINGOR_OCR_W",
                (disp.width.round().max(1.0) as i32).to_string(),
            )
            .env(
                "MINGOR_OCR_H",
                (disp.height.round().max(1.0) as i32).to_string(),
            )
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .map_err(|e| PlatformError::Internal(format!("Windows OCR invocation failed: {e}")))?;
        if !out.status.success() {
            return Err(PlatformError::Internal(format!(
                "Windows native OCR error: {}",
                String::from_utf8_lossy(&out.stderr).trim()
            )));
        }
        #[derive(serde::Deserialize)]
        struct WinOcrRow {
            text: String,
            confidence: f32,
            nx: f64,
            ny: f64,
        }
        let stdout = String::from_utf8_lossy(&out.stdout);
        let trimmed = stdout.trim();
        let rows: Vec<WinOcrRow> = if trimmed.is_empty() || trimmed == "null" {
            Vec::new()
        } else if trimmed.starts_with('[') {
            serde_json::from_str(trimmed).unwrap_or_default()
        } else {
            serde_json::from_str::<WinOcrRow>(trimmed)
                .map(|r| vec![r])
                .unwrap_or_default()
        };
        Ok(OcrScreenResult {
            blocks: rows
                .into_iter()
                .map(|r| OcrTextBlock {
                    text: r.text,
                    confidence: r.confidence,
                    bounds: DisplayNormalizedCoord {
                        display_id: disp.display_id.clone(),
                        nx: r.nx.clamp(0.0, 1.0),
                        ny: r.ny.clamp(0.0, 1.0),
                    },
                })
                .collect(),
            latency_ms: started.elapsed().as_millis() as u64,
            engine: "windows_media_ocr".into(),
            display_id: disp.display_id,
        })
    }
}

#[cfg(target_os = "windows")]
struct WinTempFileGuard(PathBuf);

#[cfg(target_os = "windows")]
impl Drop for WinTempFileGuard {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.0);
    }
}

#[cfg(target_os = "windows")]
static WIN_STT_COUNTER: AtomicU64 = AtomicU64::new(1);

#[cfg(target_os = "windows")]
impl SpeechRecognizerProvider for WindowsPlatform {
    fn transcribe_wav_native(
        &self,
        wav_bytes: &[u8],
        language: &str,
    ) -> PlatformResult<SpeechTranscriptionResult> {
        if wav_bytes.len() < 44 || &wav_bytes[0..4] != b"RIFF" || &wav_bytes[8..12] != b"WAVE" {
            return Err(PlatformError::Internal(
                "invalid WAV audio payload for Windows speech recognition".into(),
            ));
        }

        let started = Instant::now();
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let seq = WIN_STT_COUNTER.fetch_add(1, AtomicOrdering::Relaxed);
        let pid = std::process::id();
        let wav_path = std::env::temp_dir().join(format!("mingor-stt-{pid}-{stamp}-{seq}.wav"));
        fs::write(&wav_path, wav_bytes)
            .map_err(|e| PlatformError::Internal(format!("failed staging WAV for STT: {e}")))?;
        let _cleanup = WinTempFileGuard(wav_path.clone());

        // Use Windows built-in System.Speech offline engine; pass file path and locale
        // exclusively via environment variables to avoid shell interpolation.
        let script = r#"
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Speech
$wav = $env:MINGOR_WAV_PATH
$want = $env:MINGOR_STT_LOCALE
$installed = [System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers()
if (-not $installed -or $installed.Count -eq 0) {
  throw 'NO_WINDOWS_SPEECH_PACK'
}
$picked = $installed | Where-Object { $_.Culture.Name -ieq $want } | Select-Object -First 1
if (-not $picked -and $want) {
  $prefix = ($want -split '-')[0]
  $picked = $installed | Where-Object { $_.Culture.TwoLetterISOLanguageName -ieq $prefix } | Select-Object -First 1
}
if (-not $picked) { $picked = $installed[0] }
$engine = New-Object System.Speech.Recognition.SpeechRecognitionEngine($picked.Id)
$engine.LoadGrammar((New-Object System.Speech.Recognition.DictationGrammar))
$engine.SetInputToWaveFile($wav)
$parts = New-Object System.Collections.Generic.List[string]
while ($true) {
  $res = $engine.Recognize()
  if ($null -eq $res) { break }
  if ($res.Text) { $parts.Add($res.Text) }
}
$engine.Dispose()
[Console]::Out.Write(($parts -join ' ').Trim())
"#;

        let output = Command::new("powershell.exe")
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-WindowStyle",
                "Hidden",
                "-Command",
                script,
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .env("MINGOR_WAV_PATH", &wav_path)
            .env("MINGOR_STT_LOCALE", language)
            .output()
            .map_err(|e| {
                PlatformError::Internal(format!("Windows System.Speech invocation failed: {e}"))
            })?;

        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr);
            if stderr.contains("NO_WINDOWS_SPEECH_PACK") {
                return Err(PlatformError::PermissionDenied(
                    "Windows 尚未安装离线语音识别包，请前往「设置 → 时间和语言 → 语音」添加中文/英文语音包，或在 Mingor 设置切换至云端 STT。".into(),
                ));
            }
            return Err(PlatformError::Internal(format!(
                "Windows native speech recognition error: {}",
                stderr.trim().chars().take(240).collect::<String>()
            )));
        }

        let text = String::from_utf8_lossy(&output.stdout).trim().to_string();
        Ok(SpeechTranscriptionResult {
            text,
            latency_ms: started.elapsed().as_millis() as u64,
            engine: "windows_system_speech".into(),
        })
    }
}

#[cfg(target_os = "windows")]
const WIN_VAULT_MAGIC: &[u8; 8] = b"MGRV1W\0\0";

#[cfg(target_os = "windows")]
const WIN_VAULT_ENTROPY: &[u8] = b"ai.mingor.desktop.vault.v1";

#[cfg(target_os = "windows")]
struct DpapiBlobGuard(native_win32::DataBlob);

#[cfg(target_os = "windows")]
impl Drop for DpapiBlobGuard {
    fn drop(&mut self) {
        if !self.0.pb_data.is_null() {
            unsafe {
                native_win32::LocalFree(self.0.pb_data.cast::<c_void>());
            }
            self.0.pb_data = std::ptr::null_mut();
        }
    }
}

#[cfg(target_os = "windows")]
impl SecretProtectionProvider for WindowsPlatform {
    fn protect_secret_bytes(&self, plaintext: &[u8]) -> PlatformResult<Vec<u8>> {
        let len_u32 = u32::try_from(plaintext.len()).map_err(|_| {
            PlatformError::Internal("secret payload exceeds DPAPI size limit".into())
        })?;
        let mut input_buf = plaintext.to_vec();
        let mut entropy_buf = WIN_VAULT_ENTROPY.to_vec();

        let in_blob = native_win32::DataBlob {
            cb_data: len_u32,
            pb_data: if input_buf.is_empty() {
                std::ptr::null_mut()
            } else {
                input_buf.as_mut_ptr()
            },
        };
        let entropy_blob = native_win32::DataBlob {
            cb_data: entropy_buf.len() as u32,
            pb_data: entropy_buf.as_mut_ptr(),
        };
        let mut out_guard = DpapiBlobGuard(native_win32::DataBlob {
            cb_data: 0,
            pb_data: std::ptr::null_mut(),
        });

        let ok = unsafe {
            native_win32::CryptProtectData(
                &in_blob,
                std::ptr::null(),
                &entropy_blob,
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                native_win32::CRYPTPROTECT_UI_FORBIDDEN,
                &mut out_guard.0,
            )
        };
        if ok == 0 || out_guard.0.pb_data.is_null() || out_guard.0.cb_data == 0 {
            return Err(PlatformError::Internal(
                "Windows DPAPI CryptProtectData failed".into(),
            ));
        }

        let protected = unsafe {
            std::slice::from_raw_parts(out_guard.0.pb_data, out_guard.0.cb_data as usize)
        };
        let mut out = Vec::with_capacity(WIN_VAULT_MAGIC.len() + protected.len());
        out.extend_from_slice(WIN_VAULT_MAGIC);
        out.extend_from_slice(protected);
        Ok(out)
    }

    fn unprotect_secret_bytes(&self, ciphertext: &[u8]) -> PlatformResult<Vec<u8>> {
        if ciphertext.len() <= WIN_VAULT_MAGIC.len() || &ciphertext[..8] != WIN_VAULT_MAGIC {
            return Err(PlatformError::Internal(
                "invalid or corrupted Windows DPAPI vault blob".into(),
            ));
        }
        let mut raw_cipher = ciphertext[8..].to_vec();
        let len_u32 = u32::try_from(raw_cipher.len())
            .map_err(|_| PlatformError::Internal("ciphertext exceeds DPAPI limit".into()))?;
        let mut entropy_buf = WIN_VAULT_ENTROPY.to_vec();

        let in_blob = native_win32::DataBlob {
            cb_data: len_u32,
            pb_data: raw_cipher.as_mut_ptr(),
        };
        let entropy_blob = native_win32::DataBlob {
            cb_data: entropy_buf.len() as u32,
            pb_data: entropy_buf.as_mut_ptr(),
        };
        let mut out_guard = DpapiBlobGuard(native_win32::DataBlob {
            cb_data: 0,
            pb_data: std::ptr::null_mut(),
        });

        let ok = unsafe {
            native_win32::CryptUnprotectData(
                &in_blob,
                std::ptr::null_mut(),
                &entropy_blob,
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                native_win32::CRYPTPROTECT_UI_FORBIDDEN,
                &mut out_guard.0,
            )
        };
        if ok == 0 || (out_guard.0.cb_data > 0 && out_guard.0.pb_data.is_null()) {
            return Err(PlatformError::Internal(
                "Windows DPAPI CryptUnprotectData failed".into(),
            ));
        }

        if out_guard.0.cb_data == 0 {
            return Ok(Vec::new());
        }

        let plain = unsafe {
            std::slice::from_raw_parts(out_guard.0.pb_data, out_guard.0.cb_data as usize)
        };
        Ok(plain.to_vec())
    }

    fn harden_secret_file_permissions(&self, _path: &std::path::Path) -> PlatformResult<()> {
        // `%APPDATA%` is protected by Windows user-profile NTFS ACLs and DPAPI binds
        // decryption strictly to the active Windows user account's kernel credentials.
        Ok(())
    }
}

#[cfg(target_os = "windows")]
impl DesktopPlatform for WindowsPlatform {
    fn platform_name(&self) -> &'static str {
        "windows"
    }
}
