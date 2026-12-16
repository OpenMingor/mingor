#[cfg(target_os = "windows")]
use std::ffi::c_void;
#[cfg(target_os = "windows")]
use std::process::Command;
#[cfg(target_os = "windows")]
use std::sync::RwLock;

#[cfg(target_os = "windows")]
use super::traits::{
    AccessibilityProvider, ApplicationLauncher, CapturedScreenFrame, DesktopPlatform,
    DesktopWindowInfo, DisplayNormalizedCoord, ExternalWindowRef, FocusTracker, ForegroundAppInfo,
    InputController, MouseButton, PermissionManager, PermissionStatus, PlatformError,
    PlatformResult, PrivacyMonitor, ScreenPerceptionProvider, UiTreeSnapshot,
};

#[cfg(target_os = "windows")]
mod native_win32 {
    use super::c_void;

    pub type Hwnd = *mut c_void;
    pub type Bool = i32;
    pub type Lparam = isize;
    pub type EnumWindowsProc = unsafe extern "system" fn(Hwnd, Lparam) -> Bool;

    #[link(name = "user32")]
    extern "system" {
        pub fn GetForegroundWindow() -> Hwnd;
        pub fn GetWindowTextW(hwnd: Hwnd, lp_string: *mut u16, n_max_count: i32) -> i32;
        pub fn GetWindowTextLengthW(hwnd: Hwnd) -> i32;
        pub fn GetWindowThreadProcessId(hwnd: Hwnd, lpdw_process_id: *mut u32) -> u32;
        pub fn IsWindowVisible(hwnd: Hwnd) -> Bool;
        pub fn EnumWindows(lp_enum_func: EnumWindowsProc, l_param: Lparam) -> Bool;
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

    fn restore_focus(&self, _target: &ExternalWindowRef) -> PlatformResult<()> {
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

    fn capture_active_screen(&self, _max_dimension_px: u32) -> PlatformResult<CapturedScreenFrame> {
        Err(PlatformError::PermissionDenied(
            "windows_screen_capture_not_enabled".into(),
        ))
    }
}

#[cfg(target_os = "windows")]
impl DesktopPlatform for WindowsPlatform {
    fn platform_name(&self) -> &'static str {
        "windows"
    }
}
