pub mod audio;
pub mod config;
pub mod host_bridge;
pub mod platform;
pub mod security;
pub mod sidecar;

use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex as StdMutex, RwLock};
use tauri::{
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, PhysicalPosition, PhysicalSize,
    Position, Size, State, WindowEvent,
};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

use audio::{NativeAudioEngine, NativeRecordingResult};
use config::{
    config_file_path, load_config_from_path, save_config_to_path, MingorConfig, ModelProfile,
};
use host_bridge::{
    next_overlay_id, now_unix_ms, spawn_host_bridge, ActionOverlayEvent, HostBridgeContext,
    TakeoverGuard,
};
use platform::traits::{
    DesktopContextSnapshot, DesktopPlatform, DesktopWindowInfo, ExternalWindowRef,
    PermissionStatus, PlatformError, SystemPermissionCheck,
};
use security::kill_switch::KillSwitch;
use security::secret_store::SecretStorageMode;
use security::session_token::generate_session_token;
use sidecar::SidecarManager;

const ORB_POPOVER_EXTRA_H: f64 = 236.0;

fn compute_orb_compact_dims(orb_size_px: u32) -> (f64, f64) {
    let clamped = (orb_size_px as f64).clamp(44.0, 128.0);
    let canvas_px = (clamped * 2.1).clamp(112.0, 268.0);
    let w = canvas_px.max(196.0) + 24.0;
    let h = canvas_px + 58.0;
    (w, h)
}

#[derive(Debug, Clone)]
pub struct OrbWindowLayoutState {
    pub expanded: bool,
    pub placement: String,
    pub orb_size_px: u32,
}

impl Default for OrbWindowLayoutState {
    fn default() -> Self {
        Self {
            expanded: false,
            placement: "above".into(),
            orb_size_px: 76,
        }
    }
}

pub struct AppRuntimeState {
    pub platform: Arc<dyn DesktopPlatform>,
    pub kill_switch: Arc<KillSwitch>,
    pub audio: Arc<NativeAudioEngine>,
    pub session_token: String,
    pub sidecar: Arc<SidecarManager>,
    pub config: Arc<RwLock<MingorConfig>>,
    pub http: reqwest::Client,
    pub pip_stream_active: Arc<AtomicBool>,
    pub orb_layout: StdMutex<OrbWindowLayoutState>,
    pub chat_history: RwLock<Vec<HistoryItem>>,
    pub takeover: Arc<TakeoverGuard>,
    pub host_bridge_url: RwLock<Option<String>>,
    pub overlay_hide_gen: Arc<AtomicU64>,
    pub active_turn_gen: Arc<AtomicU64>,
}

fn find_tauri_monitor_for_display_id(
    app: &AppHandle,
    win: &tauri::WebviewWindow,
    display_id: Option<&str>,
) -> Option<tauri::Monitor> {
    let target_id = display_id.map(str::trim).filter(|s| !s.is_empty());
    if let Some(did) = target_id {
        if did != "main" {
            let state = app.state::<AppRuntimeState>();
            if let Some(bounds) = state.platform.get_display_bounds(did) {
                if let Ok(monitors) = win.available_monitors() {
                    let mut best: Option<(tauri::Monitor, f64)> = None;
                    for m in monitors {
                        let sf = m.scale_factor().max(0.5);
                        let mx = m.position().x as f64 / sf;
                        let my = m.position().y as f64 / sf;
                        let mw = m.size().width as f64 / sf;
                        let mh = m.size().height as f64 / sf;
                        let dist = (mx - bounds.origin_x).hypot(my - bounds.origin_y)
                            + ((mw - bounds.width).abs() + (mh - bounds.height).abs()) * 0.25;
                        if best.as_ref().is_none_or(|(_, b)| dist < *b) {
                            best = Some((m, dist));
                        }
                    }
                    if let Some((matched, _)) = best {
                        return Some(matched);
                    }
                }
            }
        }
    }
    win.primary_monitor().ok().flatten()
}

fn dispatch_action_overlay(app: &AppHandle, hide_gen: &Arc<AtomicU64>, event: ActionOverlayEvent) {
    if event.kind == "clear" {
        hide_action_overlay(app, hide_gen);
        return;
    }

    let my_gen = hide_gen.fetch_add(1, Ordering::SeqCst) + 1;
    let hide_after_ms = u64::from(event.duration_ms.clamp(300, 5000)) + 420;
    let app_main = app.clone();
    let evt_for_main = event.clone();
    let _ = app.run_on_main_thread(move || {
        let Some(win) = app_main.get_webview_window("action-overlay") else {
            return;
        };
        // Align strictly to the target display's physical bounds (supports both primary
        // and secondary monitors in multi-display setups) so DisplayNormalizedCoord maps 1:1.
        if let Some(mon) =
            find_tauri_monitor_for_display_id(&app_main, &win, evt_for_main.display_id.as_deref())
        {
            let pos = mon.position();
            let sz = mon.size();
            let _ = win.set_position(Position::Physical(PhysicalPosition::new(pos.x, pos.y)));
            let _ = win.set_size(Size::Physical(PhysicalSize::new(sz.width, sz.height)));
        }
        let _ = win.set_focusable(false);
        let _ = win.set_ignore_cursor_events(true);
        let _ = win.set_visible_on_all_workspaces(true);
        let _ = win.show();
        // Re-assert click-through AFTER show() on macOS AppKit so NSWindow never intercepts clicks
        let _ = win.set_ignore_cursor_events(true);
        let _ = win.emit("mingor://action-overlay", &evt_for_main);
    });

    let app_clone = app.clone();
    let gen_clone = hide_gen.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_millis(hide_after_ms)).await;
        if gen_clone.load(Ordering::SeqCst) == my_gen {
            let app_hide = app_clone.clone();
            let _ = app_clone.run_on_main_thread(move || {
                if let Some(w) = app_hide.get_webview_window("action-overlay") {
                    let _ = w.hide();
                }
            });
        }
    });
}

fn hide_action_overlay(app: &AppHandle, hide_gen: &Arc<AtomicU64>) {
    hide_gen.fetch_add(1, Ordering::SeqCst);
    let app_main = app.clone();
    let _ = app.run_on_main_thread(move || {
        if let Some(win) = app_main.get_webview_window("action-overlay") {
            let clear_evt = ActionOverlayEvent {
                id: next_overlay_id("clear"),
                kind: "clear".into(),
                display_id: None,
                nx: None,
                ny: None,
                label: String::new(),
                detail: None,
                button: None,
                count: None,
                delta_x: None,
                delta_y: None,
                duration_ms: 200,
                timestamp: now_unix_ms(),
            };
            let _ = win.emit("mingor://action-overlay", clear_evt);
            let _ = win.hide();
        }
    });
}

const AMBIENT_STAGE_DEFAULT_W: f64 = 780.0;
const AMBIENT_STAGE_DEFAULT_H: f64 = 440.0;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct AmbientStagePlacement {
    #[serde(default = "default_stage_pos")]
    position: String,
    nx: Option<f64>,
    ny: Option<f64>,
    width_px: Option<f64>,
    height_px: Option<f64>,
    #[serde(default)]
    focus: bool,
    #[serde(default)]
    click_through: bool,
}

fn default_stage_pos() -> String {
    "center".into()
}

fn show_ambient_stage_window(
    app: &AppHandle,
    placement: AmbientStagePlacement,
    only_if_visible: bool,
) {
    let app_main = app.clone();
    let _ = app.run_on_main_thread(move || {
        let Some(win) = app_main.get_webview_window("ambient-stage") else {
            return;
        };
        if only_if_visible && !win.is_visible().unwrap_or(false) {
            return;
        }
        // Follow the monitor where the user's floating Orb lives (falls back to primary monitor)
        // and use that monitor's own scale factor for accurate mixed-DPI multi-monitor placement.
        let target_mon = app_main
            .get_webview_window("orb")
            .and_then(|orb| orb.current_monitor().ok().flatten())
            .or_else(|| win.primary_monitor().ok().flatten());
        let (mon_x, mon_y, mon_w, mon_h) = if let Some(mon) = target_mon {
            let scale = mon.scale_factor().max(0.5);
            let p = mon.position();
            let s = mon.size();
            (
                p.x as f64 / scale,
                p.y as f64 / scale,
                s.width as f64 / scale,
                s.height as f64 / scale,
            )
        } else {
            (0.0, 0.0, 1440.0, 900.0)
        };

        let is_full_canvas = placement.position == "full_canvas";
        // Hard safety invariant: a full-screen transparent overlay MUST ALWAYS be
        // 100% click-through so it can NEVER lock the user out of desktop buttons.
        let effective_click_through = if is_full_canvas {
            true
        } else {
            placement.click_through
        };

        let (stage_w, stage_h, target_x, target_y) = if is_full_canvas {
            (mon_w, mon_h, mon_x, mon_y)
        } else {
            let max_w = (mon_w - 48.0).max(360.0);
            let max_h = (mon_h - 96.0).max(200.0);
            let w = placement
                .width_px
                .unwrap_or(AMBIENT_STAGE_DEFAULT_W)
                .clamp(220.0, max_w);
            let h = placement
                .height_px
                .unwrap_or(AMBIENT_STAGE_DEFAULT_H)
                .clamp(56.0, max_h);
            let pad_x = 44.0;
            let pad_top = 56.0;
            let pad_bottom = 52.0;

            let (tx, ty) = match placement.position.as_str() {
                "top" => (mon_x + (mon_w - w) / 2.0, mon_y + pad_top),
                "bottom" => (mon_x + (mon_w - w) / 2.0, mon_y + mon_h - h - pad_bottom),
                "top_left" => (mon_x + pad_x, mon_y + pad_top),
                "top_right" => (mon_x + mon_w - w - pad_x, mon_y + pad_top),
                "bottom_left" => (mon_x + pad_x, mon_y + mon_h - h - pad_bottom),
                "bottom_right" => (mon_x + mon_w - w - pad_x, mon_y + mon_h - h - pad_bottom),
                "custom" => {
                    let nx = placement.nx.unwrap_or(0.5).clamp(0.05, 0.95);
                    let ny = placement.ny.unwrap_or(0.5).clamp(0.05, 0.95);
                    (mon_x + mon_w * nx - w / 2.0, mon_y + mon_h * ny - h / 2.0)
                }
                _ => (mon_x + (mon_w - w) / 2.0, mon_y + (mon_h - h) / 2.0),
            };
            let clamped_x = tx.clamp(mon_x + 16.0, (mon_x + mon_w - w - 16.0).max(mon_x + 16.0));
            let clamped_y = ty.clamp(mon_y + 36.0, (mon_y + mon_h - h - 24.0).max(mon_y + 36.0));
            (w, h, clamped_x, clamped_y)
        };

        let _ = win.set_shadow(false);
        let _ = win.set_ignore_cursor_events(effective_click_through);
        let _ = win.set_focusable(!effective_click_through);
        let _ = win.set_size(Size::Logical(LogicalSize::new(stage_w, stage_h)));
        let _ = win.set_position(Position::Logical(LogicalPosition::new(target_x, target_y)));
        let _ = win.set_visible_on_all_workspaces(true);
        if !only_if_visible {
            let _ = win.show();
        }
        // Re-assert cursor pass-through after show/resize on macOS
        let _ = win.set_ignore_cursor_events(effective_click_through);
        if !only_if_visible && placement.focus && !effective_click_through {
            let _ = win.set_focus();
        }
    });
}

fn hide_ambient_stage_window(app: &AppHandle) {
    let app_main = app.clone();
    let _ = app.run_on_main_thread(move || {
        if let Some(win) = app_main.get_webview_window("ambient-stage") {
            let _ = win.set_ignore_cursor_events(true);
            let _ = win.set_focusable(false);
            let _ = win.hide();
        }
    });
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RuntimeBootstrapInfo {
    pub app_name: &'static str,
    pub org: &'static str,
    pub platform_name: &'static str,
    pub permissions: PermissionStatus,
    pub kill_switch_locked: bool,
    pub sidecar_token_ready: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageAttachmentPayload {
    pub id: String,
    pub mime_type: String,
    pub base64_data: String,
    pub width: u32,
    pub height: u32,
    pub source: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UserTurnPayload {
    pub turn_id: String,
    pub input_channel: String,
    pub text: String,
    #[serde(default)]
    pub attachments: Vec<ImageAttachmentPayload>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub override_execution_mode: Option<String>,
    pub timestamp: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryItem {
    pub role: String,
    pub content: String,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectionTestResponse {
    pub ok: bool,
    pub latency_ms: u64,
    pub provider_id: String,
    pub model: String,
    pub message: String,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelListResponse {
    pub ok: bool,
    pub latency_ms: u64,
    pub models: Vec<String>,
    pub message: String,
}

fn capture_external_focus_now(platform: &dyn DesktopPlatform) {
    if let Ok(fg) = platform.get_foreground_app() {
        if !fg.is_mingor_self && !fg.app_name.is_empty() {
            let _ = platform.record_external_target(ExternalWindowRef {
                app_id: fg.app_id,
                app_name: fg.app_name,
                window_title: fg.window_title,
                pid: fg.pid,
            });
        }
    }
}

fn intent_requests_screen_vision(text: &str) -> bool {
    let lower = text.trim().to_lowercase();
    if lower.is_empty() {
        return false;
    }
    const VISUAL_CUES: &[&str] = &[
        "屏幕",
        "画面",
        "截屏",
        "截图",
        "看下",
        "看看",
        "看一下",
        "看到",
        "能看到",
        "看得见",
        "界面",
        "页面",
        "当前窗口",
        "操作的窗口",
        "正在看",
        "显示什么",
        "显示的什么",
        "桌面上",
        "报错",
        "错误弹窗",
        "screen",
        "screenshot",
        "what's on my",
        "what is on my",
        "see my",
        "current window",
        "active window",
        "look at",
        "on screen",
    ];
    VISUAL_CUES.iter().any(|cue| lower.contains(cue))
}

fn is_window_blacklisted(win: &DesktopWindowInfo, blacklist: &[String]) -> bool {
    let lower_name = win.app_name.to_lowercase();
    let lower_id = win.app_id.to_lowercase();
    let lower_title = win.window_title.to_lowercase();
    blacklist.iter().any(|rule| {
        let r = rule.trim().to_lowercase();
        !r.is_empty()
            && (lower_name.contains(&r) || lower_id.contains(&r) || lower_title.contains(&r))
    })
}

fn collect_desktop_context_and_optional_screen(
    platform: &dyn DesktopPlatform,
    cfg: &MingorConfig,
    turn: &mut UserTurnPayload,
) -> DesktopContextSnapshot {
    let captured_at = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);

    capture_external_focus_now(platform);
    let permissions = platform.check_permissions();
    let mut visible_windows = platform.list_visible_windows(8).unwrap_or_default();

    let mut active_window: Option<DesktopWindowInfo> = None;
    if let Ok(fg) = platform.get_foreground_app() {
        if !fg.is_mingor_self && !fg.app_name.is_empty() {
            active_window = Some(DesktopWindowInfo {
                app_name: fg.app_name,
                app_id: fg.app_id,
                window_title: fg.window_title,
                pid: if fg.pid > 0 { Some(fg.pid) } else { None },
            });
        }
    }

    if active_window.is_none() {
        if let Ok(last) = platform.get_last_external_target() {
            let refreshed_title = visible_windows
                .iter()
                .find(|w| {
                    (last.pid > 0 && w.pid == Some(last.pid))
                        || w.app_name.eq_ignore_ascii_case(&last.app_name)
                })
                .map(|w| w.window_title.clone())
                .filter(|t| !t.is_empty())
                .unwrap_or(last.window_title);
            active_window = Some(DesktopWindowInfo {
                app_name: last.app_name,
                app_id: last.app_id,
                window_title: refreshed_title,
                pid: if last.pid > 0 { Some(last.pid) } else { None },
            });
        } else if let Some(top) = visible_windows.first().cloned() {
            active_window = Some(top);
        }
    }

    // Strict privacy blacklist protection: redact titles/windows and never capture screen
    let fg_locked = platform
        .is_privacy_locked(&cfg.privacy_blacklist_apps)
        .unwrap_or(false);
    let active_locked = active_window
        .as_ref()
        .map(|w| is_window_blacklisted(w, &cfg.privacy_blacklist_apps))
        .unwrap_or(false);
    if fg_locked || active_locked {
        return DesktopContextSnapshot {
            platform: platform.platform_name(),
            captured_at,
            privacy_locked: true,
            active_window: None,
            visible_windows: Vec::new(),
            permissions,
            screen_capture_attached: false,
            screen_capture_note: Some(
                "Privacy blacklist app is active; desktop metadata and screen capture are redacted."
                    .into(),
            ),
        };
    }

    // Strip any blacklisted background windows from the visible list too
    visible_windows.retain(|w| !is_window_blacklisted(w, &cfg.privacy_blacklist_apps));

    let effective_mode = turn
        .override_execution_mode
        .as_deref()
        .unwrap_or(cfg.execution_mode.as_str());
    let mut screen_capture_attached = false;
    let mut screen_capture_note: Option<String> = None;

    if turn.attachments.is_empty()
        && effective_mode != "virtual_stage"
        && intent_requests_screen_vision(&turn.text)
    {
        let max_dim = cfg.cost_policy.max_image_dimension_px.clamp(640, 1280);
        match platform.capture_active_screen(max_dim) {
            Ok(frame) => {
                turn.attachments.push(ImageAttachmentPayload {
                    id: format!("screen-{captured_at}"),
                    mime_type: frame.mime_type,
                    base64_data: frame.base64_data,
                    width: frame.width,
                    height: frame.height,
                    source: "screen_frame".into(),
                });
                screen_capture_attached = true;
            }
            Err(PlatformError::PermissionDenied(_)) => {
                screen_capture_note = Some(
                    "Screen Recording permission is not granted yet. Active app name and window ordering are visible, while full window titles and visual screenshots require enabling Screen Recording in System Settings -> Privacy & Security -> Screen Recording.".into(),
                );
            }
            Err(err) => {
                screen_capture_note = Some(format!("On-demand screen capture unavailable: {err}"));
            }
        }
    }

    DesktopContextSnapshot {
        platform: platform.platform_name(),
        captured_at,
        privacy_locked: false,
        active_window,
        visible_windows,
        permissions,
        screen_capture_attached,
        screen_capture_note,
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ActiveTargetAppInfo {
    pub app_name: String,
    pub window_title: String,
    pub privacy_locked: bool,
}

fn resolve_active_target_info(state: &AppRuntimeState) -> ActiveTargetAppInfo {
    capture_external_focus_now(&*state.platform);
    let blacklist = state
        .config
        .read()
        .map(|c| c.privacy_blacklist_apps.clone())
        .unwrap_or_default();
    if state
        .platform
        .is_privacy_locked(&blacklist)
        .unwrap_or(false)
    {
        return ActiveTargetAppInfo {
            app_name: String::new(),
            window_title: String::new(),
            privacy_locked: true,
        };
    }

    if let Ok(last) = state.platform.get_last_external_target() {
        let win = DesktopWindowInfo {
            app_name: last.app_name.clone(),
            app_id: last.app_id.clone(),
            window_title: last.window_title.clone(),
            pid: if last.pid > 0 { Some(last.pid) } else { None },
        };
        if !is_window_blacklisted(&win, &blacklist) && !last.app_name.is_empty() {
            return ActiveTargetAppInfo {
                app_name: last.app_name,
                window_title: last.window_title,
                privacy_locked: false,
            };
        }
    }

    if let Ok(wins) = state.platform.list_visible_windows(6) {
        if let Some(first) = wins
            .into_iter()
            .find(|w| !w.app_name.is_empty() && !is_window_blacklisted(w, &blacklist))
        {
            return ActiveTargetAppInfo {
                app_name: first.app_name,
                window_title: first.window_title,
                privacy_locked: false,
            };
        }
    }

    ActiveTargetAppInfo {
        app_name: String::new(),
        window_title: String::new(),
        privacy_locked: false,
    }
}

fn toggle_window_visibility(app: &AppHandle, label: &str) -> Result<bool, String> {
    let win = app
        .get_webview_window(label)
        .ok_or_else(|| format!("Window not found: {label}"))?;
    let visible = win.is_visible().map_err(|e| e.to_string())?;
    if visible {
        win.hide().map_err(|e| e.to_string())?;
        Ok(false)
    } else {
        if label == "command-bar" {
            let state = app.state::<AppRuntimeState>();
            let target_info = resolve_active_target_info(&state);
            let _ = app.emit("mingor://target-app", &target_info);
            let _ = app.emit("mingor://cancel-voice", ());
        }
        let _ = win.center();
        win.show().map_err(|e| e.to_string())?;
        let _ = win.set_focus();
        Ok(true)
    }
}

#[tauri::command]
fn get_active_target_app(state: State<'_, AppRuntimeState>) -> ActiveTargetAppInfo {
    resolve_active_target_info(&state)
}

#[tauri::command]
fn open_settings_tab(app: AppHandle, tab: String) -> Result<(), String> {
    let win = app
        .get_webview_window("settings")
        .ok_or_else(|| "Settings window not found".to_string())?;
    win.show().map_err(|e| e.to_string())?;
    let _ = win.set_focus();
    let _ = app.emit("mingor://settings-tab", tab);
    Ok(())
}

#[tauri::command]
fn get_runtime_bootstrap(state: State<'_, AppRuntimeState>) -> RuntimeBootstrapInfo {
    RuntimeBootstrapInfo {
        app_name: "Mingor",
        org: "OpenMingor",
        platform_name: state.platform.platform_name(),
        permissions: state.platform.check_permissions(),
        kill_switch_locked: state.kill_switch.is_locked(),
        sidecar_token_ready: state.session_token.len() == 64,
    }
}

#[tauri::command]
fn get_system_permissions(state: State<'_, AppRuntimeState>) -> Vec<SystemPermissionCheck> {
    state.platform.detailed_permissions()
}

#[tauri::command]
async fn open_permission_settings(
    state: State<'_, AppRuntimeState>,
    permission_id: String,
) -> Result<(), String> {
    let platform = state.platform.clone();
    let id = permission_id.trim().to_string();
    tokio::task::spawn_blocking(move || platform.open_permission_settings(&id))
        .await
        .map_err(|e| format!("Permission settings worker panicked: {e}"))?
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn load_config(state: State<'_, AppRuntimeState>) -> Result<MingorConfig, String> {
    state
        .config
        .read()
        .map(|g| g.clone())
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn save_config(
    app: AppHandle,
    state: State<'_, AppRuntimeState>,
    new_config: MingorConfig,
) -> Result<MingorConfig, String> {
    let prev_mode = state
        .config
        .read()
        .map(|g| SecretStorageMode::from_config_str(&g.secret_storage_mode))
        .unwrap_or(SecretStorageMode::LocalEncrypted);
    let next_mode = SecretStorageMode::from_config_str(&new_config.secret_storage_mode);

    let path = config_file_path()?;
    save_config_to_path(&path, &new_config)?;
    {
        let mut guard = state.config.write().map_err(|e| e.to_string())?;
        *guard = new_config.clone();
    }
    if prev_mode != next_mode {
        let _ =
            security::secret_store::migrate_storage_mode(&*state.platform, prev_mode, next_mode);
    }
    if !new_config.show_action_overlay {
        hide_action_overlay(&app, &state.overlay_hide_gen);
    }
    let _ = app.emit("mingor://config-updated", &new_config);
    Ok(new_config)
}

#[tauri::command]
async fn preview_action_overlay(
    app: AppHandle,
    state: State<'_, AppRuntimeState>,
) -> Result<(), String> {
    let gen = state.overlay_hide_gen.clone();
    let app_clone = app.clone();
    tauri::async_runtime::spawn(async move {
        dispatch_action_overlay(
            &app_clone,
            &gen,
            ActionOverlayEvent {
                id: next_overlay_id("demo-inspect"),
                kind: "inspect".into(),
                display_id: None,
                nx: None,
                ny: None,
                label: "Mingor Visual Overlay".into(),
                detail: Some("Click-through active".into()),
                button: None,
                count: None,
                delta_x: None,
                delta_y: None,
                duration_ms: 1400,
                timestamp: now_unix_ms(),
            },
        );
        tokio::time::sleep(std::time::Duration::from_millis(320)).await;
        dispatch_action_overlay(
            &app_clone,
            &gen,
            ActionOverlayEvent {
                id: next_overlay_id("demo-click"),
                kind: "click".into(),
                display_id: None,
                nx: Some(0.52),
                ny: Some(0.46),
                label: "Click".into(),
                detail: Some("Preview Target".into()),
                button: Some("left".into()),
                count: Some(1),
                delta_x: None,
                delta_y: None,
                duration_ms: 1650,
                timestamp: now_unix_ms(),
            },
        );
        tokio::time::sleep(std::time::Duration::from_millis(520)).await;
        dispatch_action_overlay(
            &app_clone,
            &gen,
            ActionOverlayEvent {
                id: next_overlay_id("demo-hotkey"),
                kind: "hotkey".into(),
                display_id: None,
                nx: None,
                ny: None,
                label: "⌘ + N".into(),
                detail: Some("Preview Hotkey".into()),
                button: None,
                count: None,
                delta_x: None,
                delta_y: None,
                duration_ms: 1550,
                timestamp: now_unix_ms(),
            },
        );
    });
    Ok(())
}

#[tauri::command]
fn sync_orb_window_layout(
    app: AppHandle,
    state: State<'_, AppRuntimeState>,
    expanded: bool,
    orb_size_px: Option<u32>,
) -> Result<String, String> {
    let mut layout = state.orb_layout.lock().map_err(|e| e.to_string())?;
    let next_size = orb_size_px.unwrap_or(layout.orb_size_px).clamp(44, 128);
    if layout.expanded == expanded && layout.orb_size_px == next_size {
        return Ok(layout.placement.clone());
    }

    let win = app
        .get_webview_window("orb")
        .ok_or_else(|| "Orb window not found".to_string())?;
    let scale = win.scale_factor().unwrap_or(1.0);
    let pos = win.outer_position().map_err(|e| e.to_string())?;
    let lx = pos.x as f64 / scale;
    let ly = pos.y as f64 / scale;

    let (mon_left, mon_top, mon_right, mon_bottom) = match win.current_monitor() {
        Ok(Some(m)) => {
            let ms = m.scale_factor();
            let mp = m.position();
            let msz = m.size();
            let left = mp.x as f64 / ms;
            let top = mp.y as f64 / ms;
            (
                left,
                top,
                left + msz.width as f64 / ms,
                top + msz.height as f64 / ms,
            )
        }
        _ => (0.0, 0.0, 1920.0, 1080.0),
    };

    let (prev_cw, prev_ch) = compute_orb_compact_dims(layout.orb_size_px);
    let prev_ew = prev_cw.max(340.0);
    let prev_eh = prev_ch + ORB_POPOVER_EXTRA_H;

    let (next_cw, next_ch) = compute_orb_compact_dims(next_size);
    let next_ew = next_cw.max(340.0);
    let next_eh = next_ch + ORB_POPOVER_EXTRA_H;

    // Anchor around the visual center of the companion so resizing or expanding
    // never jumps the floating sprite unexpectedly.
    let (prev_w, prev_h) = if layout.expanded {
        (prev_ew, prev_eh)
    } else {
        (prev_cw, prev_ch)
    };
    let anchor_cx = lx + prev_w / 2.0;
    let anchor_sprite_top = if layout.expanded && layout.placement == "above" {
        ly + (prev_h - prev_ch)
    } else {
        ly
    };

    if expanded {
        let can_expand_above = anchor_sprite_top - ORB_POPOVER_EXTRA_H >= mon_top + 28.0;
        let (placement, raw_y) = if can_expand_above {
            ("above".to_string(), anchor_sprite_top - ORB_POPOVER_EXTRA_H)
        } else {
            ("below".to_string(), anchor_sprite_top)
        };
        let max_x = (mon_right - next_ew - 6.0).max(mon_left + 6.0);
        let max_y = (mon_bottom - next_eh - 6.0).max(mon_top + 28.0);
        let new_x = (anchor_cx - next_ew / 2.0).clamp(mon_left + 6.0, max_x);
        let new_y = raw_y.clamp(mon_top + 28.0, max_y);

        let _ = win.set_size(Size::Logical(LogicalSize::new(next_ew, next_eh)));
        let _ = win.set_position(Position::Logical(LogicalPosition::new(new_x, new_y)));
        let _ = win.set_shadow(false);

        layout.expanded = true;
        layout.placement = placement.clone();
        layout.orb_size_px = next_size;
        Ok(placement)
    } else {
        let max_x = (mon_right - next_cw - 6.0).max(mon_left + 6.0);
        let max_y = (mon_bottom - next_ch - 6.0).max(mon_top + 28.0);
        let new_x = (anchor_cx - next_cw / 2.0).clamp(mon_left + 6.0, max_x);
        let new_y = anchor_sprite_top.clamp(mon_top + 28.0, max_y);

        let _ = win.set_size(Size::Logical(LogicalSize::new(next_cw, next_ch)));
        let _ = win.set_position(Position::Logical(LogicalPosition::new(new_x, new_y)));
        let _ = win.set_shadow(false);

        layout.expanded = false;
        layout.placement = "above".into();
        layout.orb_size_px = next_size;
        Ok("above".into())
    }
}

#[tauri::command]
fn open_window(app: AppHandle, label: String) -> Result<(), String> {
    let win = app
        .get_webview_window(&label)
        .ok_or_else(|| format!("Window not found: {label}"))?;
    win.show().map_err(|e| e.to_string())?;
    let _ = win.set_focus();
    Ok(())
}

#[tauri::command]
fn hide_window(app: AppHandle, label: String) -> Result<(), String> {
    let win = app
        .get_webview_window(&label)
        .ok_or_else(|| format!("Window not found: {label}"))?;
    win.hide().map_err(|e| e.to_string())
}

#[tauri::command]
fn toggle_command_bar(app: AppHandle) -> Result<bool, String> {
    toggle_window_visibility(&app, "command-bar")
}

#[tauri::command]
fn trigger_voice_from_ui(app: AppHandle) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("command-bar") {
        let _ = win.hide();
    }
    let _ = app.emit("mingor://start-voice", ());
    Ok(())
}

#[tauri::command]
fn show_ambient_stage(app: AppHandle, placement: AmbientStagePlacement) -> Result<(), String> {
    show_ambient_stage_window(&app, placement, false);
    Ok(())
}

#[tauri::command]
fn resize_ambient_stage(app: AppHandle, placement: AmbientStagePlacement) -> Result<(), String> {
    show_ambient_stage_window(&app, placement, true);
    Ok(())
}

#[tauri::command]
fn hide_ambient_stage(app: AppHandle) -> Result<(), String> {
    hide_ambient_stage_window(&app);
    Ok(())
}

#[tauri::command]
fn emit_ambient_voice_subtitle(app: AppHandle, text: String, active: bool) -> Result<(), String> {
    // Voice transcripts stay exclusively inside the Orb's own top capsule;
    // keep this event for listeners without waking the spatial output stage.
    let _ = app.emit(
        "mingor://ambient-voice-subtitle",
        serde_json::json!({ "text": text, "active": active }),
    );
    Ok(())
}

#[tauri::command]
async fn trigger_emergency_stop(
    app: AppHandle,
    state: State<'_, AppRuntimeState>,
) -> Result<bool, String> {
    state.kill_switch.trigger_emergency_stop();
    state.takeover.reset();
    hide_action_overlay(&app, &state.overlay_hide_gen);
    hide_ambient_stage_window(&app);
    state.sidecar.emergency_stop().await;
    let _ = app.emit("mingor://orb-state", "idle");
    let _ = app.emit(
        "mingor://hud-notice",
        "已触发硬件级急停（Kill Switch），所有操控与在途流式任务已熔断。",
    );
    Ok(state.kill_switch.is_locked())
}

fn active_secret_mode(state: &AppRuntimeState) -> SecretStorageMode {
    state
        .config
        .read()
        .map(|c| SecretStorageMode::from_config_str(&c.secret_storage_mode))
        .unwrap_or(SecretStorageMode::LocalEncrypted)
}

#[tauri::command]
fn save_provider_secret(
    state: State<'_, AppRuntimeState>,
    provider_id: String,
    secret: String,
) -> Result<(), String> {
    if provider_id.trim().is_empty() || secret.trim().is_empty() {
        return Err("provider_id and secret must not be empty".into());
    }
    let mode = active_secret_mode(&state);
    security::secret_store::store_api_key(&*state.platform, mode, provider_id.trim(), secret.trim())
}

#[tauri::command]
fn delete_provider_secret(
    state: State<'_, AppRuntimeState>,
    provider_id: String,
) -> Result<(), String> {
    let mode = active_secret_mode(&state);
    security::secret_store::delete_api_key(&*state.platform, mode, provider_id.trim())
}

#[tauri::command]
fn list_configured_providers(state: State<'_, AppRuntimeState>) -> Vec<String> {
    let mode = active_secret_mode(&state);
    security::secret_store::list_configured_provider_ids(&*state.platform, mode)
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VoiceTranscribeResponse {
    pub text: String,
    pub latency_ms: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub engine: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VoiceSynthesizeResponse {
    pub audio_base64: String,
    pub mime_type: String,
    pub latency_ms: u64,
}

fn is_loopback_url(url: Option<&str>) -> bool {
    let Some(u) = url else {
        return false;
    };
    let lower = u.trim().to_lowercase();
    lower.starts_with("http://127.0.0.1")
        || lower.starts_with("http://localhost")
        || lower.starts_with("http://[::1]")
}

fn load_voice_key_or_default(
    platform: &dyn DesktopPlatform,
    mode: SecretStorageMode,
    dedicated_slot: &str,
    default_provider: &str,
    service_url: Option<&str>,
) -> Result<Option<String>, String> {
    if let Some(key) = security::secret_store::load_api_key(platform, mode, dedicated_slot)? {
        return Ok(Some(key));
    }
    if is_loopback_url(service_url) || default_provider == "ollama" {
        return Ok(None);
    }
    security::secret_store::load_api_key(platform, mode, default_provider)
}

#[tauri::command]
fn start_native_mic(app: AppHandle, state: State<'_, AppRuntimeState>) -> Result<(), String> {
    let threshold = state
        .config
        .read()
        .map(|c| c.voice_engine.vad_energy_threshold as f32)
        .unwrap_or(0.035);
    state.audio.start_recording(app, threshold)
}

#[tauri::command]
fn stop_native_mic(state: State<'_, AppRuntimeState>) -> Result<NativeRecordingResult, String> {
    state.audio.stop_recording()
}

#[tauri::command]
async fn transcribe_voice(
    state: State<'_, AppRuntimeState>,
    audio_base64: String,
    mime_type: String,
) -> Result<VoiceTranscribeResponse, String> {
    let cfg = state.config.read().map_err(|e| e.to_string())?.clone();

    // Zero-config OS-native speech recognition (macOS Speech.framework / Windows System.Speech)
    if cfg.voice_engine.stt_mode == "system_browser" {
        use base64::Engine as _;
        let wav_bytes = base64::engine::general_purpose::STANDARD
            .decode(audio_base64.trim())
            .map_err(|e| format!("Invalid WAV base64 payload: {e}"))?;
        let platform = state.platform.clone();
        let lang = cfg.voice_engine.stt_language.clone();
        let res =
            tokio::task::spawn_blocking(move || platform.transcribe_wav_native(&wav_bytes, &lang))
                .await
                .map_err(|e| format!("Native speech worker panicked: {e}"))?
                .map_err(|e| e.to_string())?;
        return Ok(VoiceTranscribeResponse {
            text: res.text,
            latency_ms: res.latency_ms,
            engine: Some(res.engine),
        });
    }

    let secret_mode = SecretStorageMode::from_config_str(&cfg.secret_storage_mode);
    let api_key = load_voice_key_or_default(
        &*state.platform,
        secret_mode,
        "voice_stt",
        &cfg.model_routing.default_profile.provider_id,
        cfg.voice_engine.stt_base_url.as_deref(),
    )?;
    let endpoint = state.sidecar.get_or_spawn().await?;

    let res = state
        .http
        .post(format!("{}/v1/voice/transcribe", endpoint.base_url()))
        .header(
            "Authorization",
            format!("Bearer {}", state.sidecar.session_token()),
        )
        .json(&serde_json::json!({
            "audioBase64": audio_base64,
            "mimeType": mime_type,
            "voiceConfig": cfg.voice_engine,
            "apiKey": api_key,
        }))
        .send()
        .await
        .map_err(|e| format!("Sidecar STT request error: {e}"))?;

    if !res.status().is_success() {
        let body = res.text().await.unwrap_or_default();
        return Err(format!("STT failed: {body}"));
    }

    let mut out = res
        .json::<VoiceTranscribeResponse>()
        .await
        .map_err(|e| format!("Invalid STT payload: {e}"))?;
    if out.engine.is_none() {
        out.engine = Some("openai_compatible".into());
    }
    Ok(out)
}

#[tauri::command]
async fn synthesize_voice(
    state: State<'_, AppRuntimeState>,
    text: String,
) -> Result<VoiceSynthesizeResponse, String> {
    let cfg = state.config.read().map_err(|e| e.to_string())?.clone();
    let secret_mode = SecretStorageMode::from_config_str(&cfg.secret_storage_mode);
    let api_key = load_voice_key_or_default(
        &*state.platform,
        secret_mode,
        "voice_tts",
        &cfg.model_routing.default_profile.provider_id,
        cfg.voice_engine.tts_base_url.as_deref(),
    )?;
    let endpoint = state.sidecar.get_or_spawn().await?;

    let res = state
        .http
        .post(format!("{}/v1/voice/synthesize", endpoint.base_url()))
        .header(
            "Authorization",
            format!("Bearer {}", state.sidecar.session_token()),
        )
        .json(&serde_json::json!({
            "text": text,
            "voiceConfig": cfg.voice_engine,
            "apiKey": api_key,
        }))
        .send()
        .await
        .map_err(|e| format!("Sidecar TTS request error: {e}"))?;

    if !res.status().is_success() {
        let body = res.text().await.unwrap_or_default();
        return Err(format!("TTS failed: {body}"));
    }

    res.json::<VoiceSynthesizeResponse>()
        .await
        .map_err(|e| format!("Invalid TTS payload: {e}"))
}

#[tauri::command]
async fn fetch_provider_models(
    state: State<'_, AppRuntimeState>,
    profile: ModelProfile,
) -> Result<ModelListResponse, String> {
    let mode = active_secret_mode(&state);
    let api_key = if profile.provider_id == "ollama" {
        None
    } else {
        security::secret_store::load_api_key(&*state.platform, mode, &profile.provider_id)?
    };

    let endpoint = state.sidecar.get_or_spawn().await?;
    let res = state
        .http
        .post(format!("{}/v1/models/list", endpoint.base_url()))
        .header(
            "Authorization",
            format!("Bearer {}", state.sidecar.session_token()),
        )
        .json(&serde_json::json!({
            "profile": profile,
            "apiKey": api_key,
        }))
        .send()
        .await
        .map_err(|e| format!("Sidecar request error: {e}"))?;

    res.json::<ModelListResponse>()
        .await
        .map_err(|e| format!("Invalid model-list payload: {e}"))
}

#[tauri::command]
async fn test_provider_connection(
    state: State<'_, AppRuntimeState>,
    profile: ModelProfile,
) -> Result<ConnectionTestResponse, String> {
    let mode = active_secret_mode(&state);
    let api_key = if profile.provider_id == "ollama" {
        None
    } else {
        security::secret_store::load_api_key(&*state.platform, mode, &profile.provider_id)?
    };

    let endpoint = state.sidecar.get_or_spawn().await?;
    let res = state
        .http
        .post(format!("{}/v1/test-connection", endpoint.base_url()))
        .header(
            "Authorization",
            format!("Bearer {}", state.sidecar.session_token()),
        )
        .json(&serde_json::json!({
            "profile": profile,
            "apiKey": api_key,
        }))
        .send()
        .await
        .map_err(|e| format!("Sidecar request error: {e}"))?;

    res.json::<ConnectionTestResponse>()
        .await
        .map_err(|e| format!("Invalid test-connection payload: {e}"))
}

#[tauri::command]
fn launch_local_app(state: State<'_, AppRuntimeState>, app_name: String) -> Result<(), String> {
    state
        .platform
        .launch_app(&app_name)
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn resolve_tool_approval(
    state: State<'_, AppRuntimeState>,
    action_id: String,
    approved: bool,
) -> Result<bool, String> {
    if approved {
        // User moved the mouse to click "Approve" on Mingor's own popover; reset
        // cursor baseline so the approved action is not mistaken for manual takeover.
        state.takeover.reset();
    }
    let endpoint = state.sidecar.get_or_spawn().await?;
    let res = state
        .http
        .post(format!("{}/v1/approvals/resolve", endpoint.base_url()))
        .header(
            "Authorization",
            format!("Bearer {}", state.sidecar.session_token()),
        )
        .json(&serde_json::json!({
            "actionId": action_id,
            "approved": approved,
        }))
        .send()
        .await
        .map_err(|e| format!("Sidecar approval resolution error: {e}"))?;

    let payload = res
        .json::<serde_json::Value>()
        .await
        .map_err(|e| format!("Invalid approval response: {e}"))?;
    Ok(payload
        .get("resolved")
        .and_then(|v| v.as_bool())
        .unwrap_or(false))
}

#[tauri::command]
async fn execute_guarded_tool(
    app: AppHandle,
    state: State<'_, AppRuntimeState>,
    turn_id: String,
    tool_name: String,
    params: serde_json::Value,
) -> Result<(), String> {
    let endpoint = state.sidecar.get_or_spawn().await?;
    let _ = app.emit("mingor://orb-state", "acting");

    let response = state
        .http
        .post(format!("{}/v1/tools/execute", endpoint.base_url()))
        .header(
            "Authorization",
            format!("Bearer {}", state.sidecar.session_token()),
        )
        .json(&serde_json::json!({
            "turnId": turn_id,
            "toolName": tool_name,
            "params": params,
        }))
        .send()
        .await
        .map_err(|e| format!("Sidecar tool execution error: {e}"))?;

    let mut stream = response.bytes_stream();
    let mut buffer = String::new();

    while let Some(chunk_res) = stream.next().await {
        let bytes = chunk_res.map_err(|e| format!("Tool stream read failed: {e}"))?;
        buffer.push_str(&String::from_utf8_lossy(&bytes));
        while let Some(pos) = buffer.find('\n') {
            let line = buffer[..pos].trim_end_matches('\r').to_string();
            buffer.drain(..=pos);
            if let Some(payload) = line.strip_prefix("data:") {
                if let Ok(json_val) = serde_json::from_str::<serde_json::Value>(payload.trim()) {
                    if json_val.get("type").and_then(|v| v.as_str()) == Some("approval_required") {
                        let _ = app.emit("mingor://orb-state", "waiting_approval");
                    }
                    let _ = app.emit("mingor://chat-stream", json_val);
                }
            }
        }
    }

    let _ = app.emit("mingor://orb-state", "idle");
    Ok(())
}

#[tauri::command]
async fn get_audit_timeline(
    state: State<'_, AppRuntimeState>,
) -> Result<serde_json::Value, String> {
    let endpoint = state.sidecar.get_or_spawn().await?;
    let res = state
        .http
        .get(format!("{}/v1/audit", endpoint.base_url()))
        .header(
            "Authorization",
            format!("Bearer {}", state.sidecar.session_token()),
        )
        .send()
        .await
        .map_err(|e| format!("Failed reading audit timeline: {e}"))?;
    res.json::<serde_json::Value>()
        .await
        .map_err(|e| format!("Invalid audit payload: {e}"))
}

fn ensure_pip_stream_pump(app: AppHandle, base_url: String, token: String, flag: Arc<AtomicBool>) {
    if flag.swap(true, Ordering::SeqCst) {
        return;
    }
    tauri::async_runtime::spawn(async move {
        let client = reqwest::Client::new();
        let req_res = client
            .get(format!("{base_url}/v1/pip/stream"))
            .header("Authorization", format!("Bearer {token}"))
            .send()
            .await;

        if let Ok(response) = req_res {
            let mut stream = response.bytes_stream();
            let mut buffer = String::new();
            while let Some(Ok(bytes)) = stream.next().await {
                buffer.push_str(&String::from_utf8_lossy(&bytes));
                while let Some(pos) = buffer.find('\n') {
                    let line = buffer[..pos].trim_end_matches('\r').to_string();
                    buffer.drain(..=pos);
                    if let Some(payload) = line.strip_prefix("data:") {
                        if let Ok(json_val) =
                            serde_json::from_str::<serde_json::Value>(payload.trim())
                        {
                            let _ = app.emit("mingor://pip-frame", json_val);
                        }
                    }
                }
            }
        }
        flag.store(false, Ordering::SeqCst);
    });
}

#[tauri::command]
async fn pip_start(
    app: AppHandle,
    state: State<'_, AppRuntimeState>,
    initial_url: Option<String>,
) -> Result<serde_json::Value, String> {
    let endpoint = state.sidecar.get_or_spawn().await?;
    ensure_pip_stream_pump(
        app.clone(),
        endpoint.base_url(),
        state.sidecar.session_token().to_string(),
        state.pip_stream_active.clone(),
    );

    let res = state
        .http
        .post(format!("{}/v1/pip/start", endpoint.base_url()))
        .header(
            "Authorization",
            format!("Bearer {}", state.sidecar.session_token()),
        )
        .json(&serde_json::json!({ "initialUrl": initial_url }))
        .send()
        .await
        .map_err(|e| format!("Failed starting Browser PiP: {e}"))?;

    let payload = res
        .json::<serde_json::Value>()
        .await
        .map_err(|e| format!("Invalid PiP start response: {e}"))?;

    if let Some(win) = app.get_webview_window("pip-stage") {
        let _ = win.show();
    }
    Ok(payload)
}

#[tauri::command]
async fn pip_navigate(
    state: State<'_, AppRuntimeState>,
    url: String,
) -> Result<serde_json::Value, String> {
    let endpoint = state.sidecar.get_or_spawn().await?;
    let res = state
        .http
        .post(format!("{}/v1/pip/navigate", endpoint.base_url()))
        .header(
            "Authorization",
            format!("Bearer {}", state.sidecar.session_token()),
        )
        .json(&serde_json::json!({ "url": url }))
        .send()
        .await
        .map_err(|e| format!("Failed navigating Browser PiP: {e}"))?;
    res.json::<serde_json::Value>()
        .await
        .map_err(|e| format!("Invalid PiP navigate payload: {e}"))
}

#[tauri::command]
async fn pip_set_takeover(
    state: State<'_, AppRuntimeState>,
    enabled: bool,
) -> Result<serde_json::Value, String> {
    let endpoint = state.sidecar.get_or_spawn().await?;
    let res = state
        .http
        .post(format!("{}/v1/pip/takeover", endpoint.base_url()))
        .header(
            "Authorization",
            format!("Bearer {}", state.sidecar.session_token()),
        )
        .json(&serde_json::json!({ "enabled": enabled }))
        .send()
        .await
        .map_err(|e| format!("Failed toggling PiP takeover: {e}"))?;
    res.json::<serde_json::Value>()
        .await
        .map_err(|e| format!("Invalid PiP takeover payload: {e}"))
}

#[tauri::command]
async fn pip_send_input(
    state: State<'_, AppRuntimeState>,
    input: serde_json::Value,
) -> Result<bool, String> {
    let endpoint = state.sidecar.get_or_spawn().await?;
    let res = state
        .http
        .post(format!("{}/v1/pip/input", endpoint.base_url()))
        .header(
            "Authorization",
            format!("Bearer {}", state.sidecar.session_token()),
        )
        .json(&input)
        .send()
        .await
        .map_err(|e| format!("Failed dispatching PiP input: {e}"))?;
    Ok(res.status().is_success())
}

#[tauri::command]
async fn pip_snapshot(state: State<'_, AppRuntimeState>) -> Result<serde_json::Value, String> {
    let endpoint = state.sidecar.get_or_spawn().await?;
    let res = state
        .http
        .get(format!("{}/v1/pip/snapshot", endpoint.base_url()))
        .header(
            "Authorization",
            format!("Bearer {}", state.sidecar.session_token()),
        )
        .send()
        .await
        .map_err(|e| format!("Failed capturing PiP DOM snapshot: {e}"))?;
    res.json::<serde_json::Value>()
        .await
        .map_err(|e| format!("Invalid PiP snapshot payload: {e}"))
}

#[tauri::command]
async fn pip_stop(app: AppHandle, state: State<'_, AppRuntimeState>) -> Result<bool, String> {
    let endpoint = state.sidecar.get_or_spawn().await?;
    let res = state
        .http
        .post(format!("{}/v1/pip/stop", endpoint.base_url()))
        .header(
            "Authorization",
            format!("Bearer {}", state.sidecar.session_token()),
        )
        .send()
        .await
        .map_err(|e| format!("Failed stopping Browser PiP: {e}"))?;
    if let Some(win) = app.get_webview_window("pip-stage") {
        let _ = win.hide();
    }
    Ok(res.status().is_success())
}

#[tauri::command]
async fn list_skills(state: State<'_, AppRuntimeState>) -> Result<serde_json::Value, String> {
    let endpoint = state.sidecar.get_or_spawn().await?;
    let res = state
        .http
        .get(format!("{}/v1/skills", endpoint.base_url()))
        .header(
            "Authorization",
            format!("Bearer {}", state.sidecar.session_token()),
        )
        .send()
        .await
        .map_err(|e| format!("Failed listing skills: {e}"))?;
    res.json::<serde_json::Value>()
        .await
        .map_err(|e| format!("Invalid skills payload: {e}"))
}

#[tauri::command]
async fn save_skill(
    state: State<'_, AppRuntimeState>,
    skill: serde_json::Value,
) -> Result<serde_json::Value, String> {
    let endpoint = state.sidecar.get_or_spawn().await?;
    let res = state
        .http
        .post(format!("{}/v1/skills", endpoint.base_url()))
        .header(
            "Authorization",
            format!("Bearer {}", state.sidecar.session_token()),
        )
        .json(&skill)
        .send()
        .await
        .map_err(|e| format!("Failed saving skill: {e}"))?;
    res.json::<serde_json::Value>()
        .await
        .map_err(|e| format!("Invalid save skill payload: {e}"))
}

#[tauri::command]
async fn delete_skill(state: State<'_, AppRuntimeState>, id: String) -> Result<bool, String> {
    let endpoint = state.sidecar.get_or_spawn().await?;
    let res = state
        .http
        .delete(format!("{}/v1/skills", endpoint.base_url()))
        .header(
            "Authorization",
            format!("Bearer {}", state.sidecar.session_token()),
        )
        .json(&serde_json::json!({ "id": id }))
        .send()
        .await
        .map_err(|e| format!("Failed deleting skill: {e}"))?;
    Ok(res.status().is_success())
}

#[tauri::command]
async fn replay_skill(
    app: AppHandle,
    state: State<'_, AppRuntimeState>,
    id: String,
) -> Result<serde_json::Value, String> {
    let endpoint = state.sidecar.get_or_spawn().await?;
    ensure_pip_stream_pump(
        app.clone(),
        endpoint.base_url(),
        state.sidecar.session_token().to_string(),
        state.pip_stream_active.clone(),
    );
    let res = state
        .http
        .post(format!("{}/v1/skills/replay", endpoint.base_url()))
        .header(
            "Authorization",
            format!("Bearer {}", state.sidecar.session_token()),
        )
        .json(&serde_json::json!({ "id": id }))
        .send()
        .await
        .map_err(|e| format!("Failed replaying skill: {e}"))?;
    res.json::<serde_json::Value>()
        .await
        .map_err(|e| format!("Invalid skill replay response: {e}"))
}

#[tauri::command]
async fn clear_audit_timeline(state: State<'_, AppRuntimeState>) -> Result<bool, String> {
    let endpoint = state.sidecar.get_or_spawn().await?;
    let res = state
        .http
        .delete(format!("{}/v1/audit", endpoint.base_url()))
        .header(
            "Authorization",
            format!("Bearer {}", state.sidecar.session_token()),
        )
        .send()
        .await
        .map_err(|e| format!("Failed clearing audit timeline: {e}"))?;
    Ok(res.status().is_success())
}

fn append_chat_history(state: &AppRuntimeState, user_text: &str, assistant_text: &str) {
    let u = user_text.trim();
    let a = assistant_text.trim();
    if u.is_empty() || a.is_empty() {
        return;
    }
    if let Ok(mut guard) = state.chat_history.write() {
        guard.push(HistoryItem {
            role: "user".into(),
            content: u.chars().take(1500).collect(),
        });
        guard.push(HistoryItem {
            role: "assistant".into(),
            content: a.chars().take(1500).collect(),
        });
        if guard.len() > 10 {
            let drop_count = guard.len() - 10;
            guard.drain(..drop_count);
        }
    }
}

fn handle_stream_side_effects(
    app: &AppHandle,
    state: &AppRuntimeState,
    endpoint_base: &str,
    json_val: &serde_json::Value,
    assistant_acc: &mut String,
) {
    let use_ambient_canvas = state
        .config
        .read()
        .map(|c| c.hud_display_mode == "ambient_canvas")
        .unwrap_or(true);
    let evt_type = json_val.get("type").and_then(|v| v.as_str()).unwrap_or("");
    match evt_type {
        "approval_required" => {
            let _ = app.emit("mingor://orb-state", "waiting_approval");
            let hard_confirm = json_val
                .get("hardConfirm")
                .and_then(|v| v.as_bool())
                .unwrap_or(false);
            if use_ambient_canvas || hard_confirm {
                show_ambient_stage_window(
                    app,
                    AmbientStagePlacement {
                        position: "center".into(),
                        nx: None,
                        ny: None,
                        width_px: Some(680.0),
                        height_px: Some(340.0),
                        focus: true,
                        click_through: false,
                    },
                    false,
                );
            }
        }
        "stage_narration" => {
            // Execution status & live narration stay inside the floating Orb capsule;
            // only final outputs project onto the spatial canvas.
        }
        "stage_present" => {
            if use_ambient_canvas {
                let pres = json_val.get("presentation");
                let style = pres
                    .and_then(|p| p.get("style"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("canvas_text");
                let pos = pres
                    .and_then(|p| p.get("position"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("center")
                    .to_string();
                let nx = pres.and_then(|p| p.get("nx")).and_then(|v| v.as_f64());
                let ny = pres.and_then(|p| p.get("ny")).and_then(|v| v.as_f64());
                let max_w = pres
                    .and_then(|p| p.get("maxWidthPx"))
                    .and_then(|v| v.as_f64())
                    .map(|w| w + 24.0);
                let backdrop_dim = pres
                    .and_then(|p| p.get("backdropDim"))
                    .and_then(|v| v.as_f64())
                    .unwrap_or(0.0);
                let effective_pos = if backdrop_dim > 0.01 {
                    "full_canvas".into()
                } else {
                    pos
                };
                // Pure floating typography / pills / full-canvas overlays are ALWAYS 100%
                // click-through so they NEVER block desktop buttons underneath. Only compact
                // editorial reading sheets capture pointer hover/clicks strictly within bounds.
                let click_through = effective_pos == "full_canvas"
                    || matches!(style, "pill" | "canvas_text" | "subtitle" | "toast");
                show_ambient_stage_window(
                    app,
                    AmbientStagePlacement {
                        position: effective_pos,
                        nx,
                        ny,
                        width_px: max_w.or(Some(if style == "pill" { 560.0 } else { 740.0 })),
                        height_px: Some(if style == "pill" { 84.0 } else { 220.0 }),
                        focus: false,
                        click_through,
                    },
                    false,
                );
            }
        }
        "error" => {
            if use_ambient_canvas {
                show_ambient_stage_window(
                    app,
                    AmbientStagePlacement {
                        position: "top".into(),
                        nx: None,
                        ny: None,
                        width_px: Some(620.0),
                        height_px: Some(170.0),
                        focus: false,
                        click_through: false,
                    },
                    false,
                );
            }
        }
        "tool_call" => {
            let _ = app.emit("mingor://orb-state", "acting");
            let tool_name = json_val
                .get("toolName")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            if use_ambient_canvas && tool_name != "hud.present" {
                // Hide any previous final-output canvas while executing new desktop/browser actions
                hide_ambient_stage_window(app);
            }
            if tool_name.starts_with("browser.") {
                ensure_pip_stream_pump(
                    app.clone(),
                    endpoint_base.to_string(),
                    state.sidecar.session_token().to_string(),
                    state.pip_stream_active.clone(),
                );
                if let Some(win) = app.get_webview_window("pip-stage") {
                    let _ = win.show();
                }
            }
        }
        "route" => {
            if json_val.get("target").and_then(|v| v.as_str()) == Some("virtual_browser") {
                ensure_pip_stream_pump(
                    app.clone(),
                    endpoint_base.to_string(),
                    state.sidecar.session_token().to_string(),
                    state.pip_stream_active.clone(),
                );
            }
        }
        "delta" => {
            if let Some(txt) = json_val.get("text").and_then(|v| v.as_str()) {
                assistant_acc.push_str(txt);
            }
        }
        _ => {}
    }
}

#[tauri::command]
fn clear_chat_history(state: State<'_, AppRuntimeState>) -> Result<(), String> {
    let mut guard = state.chat_history.write().map_err(|e| e.to_string())?;
    guard.clear();
    Ok(())
}

fn format_secret_store_error(provider_id: &str, raw: &str) -> String {
    let lower = raw.to_lowercase();
    if lower.contains("user canceled")
        || lower.contains("interaction is not allowed")
        || lower.contains("errsecauthfailed")
        || lower.contains("secure storage")
    {
        return format!(
            "读取系统钥匙串中的「{provider_id}」密钥失败（开发态重编译后 macOS 可能会拦截旧钥匙串授权）。\n请打开「设置 → 模型与路由」重新点击一次「保存」即可恢复。"
        );
    }
    format!("读取密钥失败 ({provider_id}): {raw}")
}

fn emit_turn_error_and_reset(
    app: &AppHandle,
    state: &AppRuntimeState,
    turn_id: &str,
    my_turn_gen: u64,
    message: &str,
) {
    let _ = app.emit(
        "mingor://chat-stream",
        serde_json::json!({
            "type": "error",
            "turnId": turn_id,
            "message": message
        }),
    );
    if state.active_turn_gen.load(Ordering::SeqCst) == my_turn_gen {
        state.kill_switch.disarm_when_idle();
        let _ = app.emit("mingor://orb-state", "idle");
    }
}

#[tauri::command]
async fn run_autonomous_agent(
    app: AppHandle,
    state: State<'_, AppRuntimeState>,
    turn: UserTurnPayload,
) -> Result<(), String> {
    let my_turn_gen = state.active_turn_gen.fetch_add(1, Ordering::SeqCst) + 1;
    let turn_id = turn.turn_id.clone();
    if turn.input_channel == "text" {
        let _ = app.emit("mingor://cancel-voice", ());
    }
    let _ = app.emit("mingor://turn-channel", &turn.input_channel);
    let _ = app.emit("mingor://orb-state", "thinking");

    match run_autonomous_agent_inner(&app, &state, turn, my_turn_gen).await {
        Ok(()) => Ok(()),
        Err(err) => {
            emit_turn_error_and_reset(&app, &state, &turn_id, my_turn_gen, &err);
            Err(err)
        }
    }
}

async fn run_autonomous_agent_inner(
    app: &AppHandle,
    state: &AppRuntimeState,
    mut turn: UserTurnPayload,
    my_turn_gen: u64,
) -> Result<(), String> {
    let cfg = state.config.read().map_err(|e| e.to_string())?.clone();
    let provider_id = cfg.model_routing.default_profile.provider_id.clone();
    let secret_mode = SecretStorageMode::from_config_str(&cfg.secret_storage_mode);
    let api_key = if provider_id == "ollama" {
        None
    } else {
        let pid_clone = provider_id.clone();
        let platform_clone = state.platform.clone();
        tokio::task::spawn_blocking(move || {
            security::secret_store::load_api_key(&*platform_clone, secret_mode, &pid_clone)
        })
        .await
        .map_err(|e| format!("Keychain worker panicked: {e}"))?
        .map_err(|e| format_secret_store_error(&provider_id, &e))?
    };

    if provider_id != "ollama" && provider_id != "custom_openai" && api_key.is_none() {
        return submit_user_turn_inner(app, state, turn, Vec::new(), my_turn_gen).await;
    }

    let prior_history = state
        .chat_history
        .read()
        .map(|g| g.clone())
        .unwrap_or_default();
    let user_text_snapshot = turn.text.clone();

    state.takeover.reset();
    state.kill_switch.arm_for_acting();

    let desktop_context =
        collect_desktop_context_and_optional_screen(&*state.platform, &cfg, &mut turn);

    let host_bridge_url = state.host_bridge_url.read().ok().and_then(|g| g.clone());

    let endpoint = state.sidecar.get_or_spawn().await?;
    let endpoint_base = endpoint.base_url();
    let _ = app.emit("mingor://orb-state", "acting");

    let response = state
        .http
        .post(format!("{endpoint_base}/v1/agent/run"))
        .header(
            "Authorization",
            format!("Bearer {}", state.sidecar.session_token()),
        )
        .json(&serde_json::json!({
            "turn": turn,
            "config": cfg,
            "apiKey": api_key,
            "history": prior_history,
            "desktopContext": desktop_context,
            "hostBridgeUrl": host_bridge_url,
        }))
        .send()
        .await
        .map_err(|e| format!("Failed connecting to autonomous agent loop: {e}"))?;

    if !response.status().is_success() {
        let status = response.status();
        let body = response.text().await.unwrap_or_default();
        return Err(format!("Autonomous agent rejected turn ({status}): {body}"));
    }

    let mut stream = response.bytes_stream();
    let mut buffer = String::new();
    let mut assistant_acc = String::new();

    while let Some(chunk_res) = stream.next().await {
        let bytes = chunk_res.map_err(|e| format!("Agent stream read failed: {e}"))?;
        buffer.push_str(&String::from_utf8_lossy(&bytes));
        while let Some(pos) = buffer.find('\n') {
            let line = buffer[..pos].trim_end_matches('\r').to_string();
            buffer.drain(..=pos);
            if let Some(payload) = line.strip_prefix("data:") {
                if let Ok(json_val) = serde_json::from_str::<serde_json::Value>(payload.trim()) {
                    handle_stream_side_effects(
                        app,
                        state,
                        &endpoint_base,
                        &json_val,
                        &mut assistant_acc,
                    );
                    let _ = app.emit("mingor://chat-stream", json_val);
                }
            }
        }
    }

    append_chat_history(state, &user_text_snapshot, &assistant_acc);
    if state.active_turn_gen.load(Ordering::SeqCst) == my_turn_gen {
        state.kill_switch.disarm_when_idle();
        let _ = app.emit("mingor://orb-state", "idle");
    }
    Ok(())
}

#[tauri::command]
async fn steer_autonomous_agent(
    app: AppHandle,
    state: State<'_, AppRuntimeState>,
    disposition: String,
    turn: UserTurnPayload,
) -> Result<serde_json::Value, String> {
    let _ = app.emit("mingor://turn-channel", &turn.input_channel);
    let endpoint = state.sidecar.get_or_spawn().await?;
    let res = state
        .http
        .post(format!("{}/v1/agent/steer", endpoint.base_url()))
        .header(
            "Authorization",
            format!("Bearer {}", state.sidecar.session_token()),
        )
        .json(&serde_json::json!({
            "disposition": disposition,
            "turn": turn,
        }))
        .send()
        .await
        .map_err(|e| format!("Failed sending steering signal: {e}"))?;

    if !res.status().is_success() {
        let body = res.text().await.unwrap_or_default();
        return Err(format!("Steering rejected: {body}"));
    }
    res.json::<serde_json::Value>()
        .await
        .map_err(|e| format!("Invalid steering response: {e}"))
}

#[tauri::command]
async fn submit_user_turn(
    app: AppHandle,
    state: State<'_, AppRuntimeState>,
    turn: UserTurnPayload,
    history: Vec<HistoryItem>,
) -> Result<(), String> {
    let my_turn_gen = state.active_turn_gen.fetch_add(1, Ordering::SeqCst) + 1;
    let turn_id = turn.turn_id.clone();
    if turn.input_channel == "text" {
        let _ = app.emit("mingor://cancel-voice", ());
    }
    let _ = app.emit("mingor://orb-state", "thinking");
    let _ = app.emit("mingor://turn-channel", &turn.input_channel);

    match submit_user_turn_inner(&app, &state, turn, history, my_turn_gen).await {
        Ok(()) => Ok(()),
        Err(err) => {
            emit_turn_error_and_reset(&app, &state, &turn_id, my_turn_gen, &err);
            Err(err)
        }
    }
}

async fn submit_user_turn_inner(
    app: &AppHandle,
    state: &AppRuntimeState,
    mut turn: UserTurnPayload,
    history: Vec<HistoryItem>,
    my_turn_gen: u64,
) -> Result<(), String> {
    let cfg = state.config.read().map_err(|e| e.to_string())?.clone();

    let provider_id = cfg.model_routing.default_profile.provider_id.clone();
    let secret_mode = SecretStorageMode::from_config_str(&cfg.secret_storage_mode);
    let api_key = if provider_id == "ollama" {
        None
    } else {
        let pid_clone = provider_id.clone();
        let platform_clone = state.platform.clone();
        tokio::task::spawn_blocking(move || {
            security::secret_store::load_api_key(&*platform_clone, secret_mode, &pid_clone)
        })
        .await
        .map_err(|e| format!("Keychain worker panicked: {e}"))?
        .map_err(|e| format_secret_store_error(&provider_id, &e))?
    };

    // Allow Tier 0 deterministic local commands to run even in 0-Key mode
    let maybe_tier0 = cfg.cost_policy.enable_local_tier0_rules
        && turn.attachments.is_empty()
        && turn.text.trim().chars().count() <= 48;

    // 0-Key first-minute sandbox: never block users who haven't added an API key yet
    if provider_id != "ollama"
        && provider_id != "custom_openai"
        && api_key.is_none()
        && !maybe_tier0
    {
        let guidance = format!(
            "【0-Key 体验沙盒】已收到指令「{}」（附带 {} 张图，当前执行模式: {}）。\n\n点击悬浮球下方「设置」填入任意国内外模型 API Key（DeepSeek / 通义千问 / 智谱 / Kimi / OpenAI / Claude / Gemini，或切换本地免费 Ollama），即可立刻激活真实流式对话！",
            if turn.text.is_empty() { "图片指令" } else { &turn.text },
            turn.attachments.len(),
            cfg.execution_mode
        );
        let _ = app.emit(
            "mingor://chat-stream",
            serde_json::json!({
                "type": "delta",
                "turnId": turn.turn_id,
                "text": guidance
            }),
        );
        let _ = app.emit(
            "mingor://chat-stream",
            serde_json::json!({ "type": "done", "turnId": turn.turn_id }),
        );
        if state.active_turn_gen.load(Ordering::SeqCst) == my_turn_gen {
            let _ = app.emit("mingor://orb-state", "idle");
        }
        return Ok(());
    }

    let effective_history = if history.is_empty() {
        state
            .chat_history
            .read()
            .map(|g| g.clone())
            .unwrap_or_default()
    } else {
        history
    };
    let user_text_snapshot = turn.text.clone();

    state.takeover.reset();
    state.kill_switch.arm_for_acting();

    let desktop_context =
        collect_desktop_context_and_optional_screen(&*state.platform, &cfg, &mut turn);

    let decision_plane_api_key = if cfg.model_routing.decision_plane_mode == "disabled" {
        None
    } else if provider_id == "gemini" {
        api_key.clone()
    } else if secret_mode == SecretStorageMode::LocalEncrypted {
        let platform_clone = state.platform.clone();
        tokio::task::spawn_blocking(move || {
            security::secret_store::load_api_key(&*platform_clone, secret_mode, "gemini")
        })
        .await
        .ok()
        .and_then(|res| res.ok())
        .flatten()
    } else {
        None
    };

    let host_bridge_url = state.host_bridge_url.read().ok().and_then(|g| g.clone());

    let endpoint = state.sidecar.get_or_spawn().await?;
    let endpoint_base = endpoint.base_url();
    let response = state
        .http
        .post(format!("{endpoint_base}/v1/chat/stream"))
        .header(
            "Authorization",
            format!("Bearer {}", state.sidecar.session_token()),
        )
        .json(&serde_json::json!({
            "turn": turn,
            "config": cfg,
            "apiKey": api_key,
            "decisionPlaneApiKey": decision_plane_api_key,
            "history": effective_history,
            "desktopContext": desktop_context,
            "hostBridgeUrl": host_bridge_url,
        }))
        .send()
        .await
        .map_err(|e| format!("Failed connecting to Agent Core sidecar: {e}"))?;

    if !response.status().is_success() {
        let status = response.status();
        let body = response.text().await.unwrap_or_default();
        return Err(format!("Sidecar rejected turn ({status}): {body}"));
    }

    let mut stream = response.bytes_stream();
    let mut buffer = String::new();
    let mut assistant_acc = String::new();

    while let Some(chunk_res) = stream.next().await {
        let bytes = chunk_res.map_err(|e| format!("Stream read failed: {e}"))?;
        buffer.push_str(&String::from_utf8_lossy(&bytes));

        while let Some(pos) = buffer.find('\n') {
            let line = buffer[..pos].trim_end_matches('\r').to_string();
            buffer.drain(..=pos);
            if let Some(payload) = line.strip_prefix("data:") {
                let trimmed = payload.trim();
                if let Ok(json_val) = serde_json::from_str::<serde_json::Value>(trimmed) {
                    handle_stream_side_effects(
                        app,
                        state,
                        &endpoint_base,
                        &json_val,
                        &mut assistant_acc,
                    );
                    let _ = app.emit("mingor://chat-stream", json_val);
                }
            }
        }
    }

    append_chat_history(state, &user_text_snapshot, &assistant_acc);
    if state.active_turn_gen.load(Ordering::SeqCst) == my_turn_gen {
        state.kill_switch.disarm_when_idle();
        let _ = app.emit("mingor://orb-state", "idle");
    }
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let session_token = generate_session_token();
    let initial_cfg = config_file_path()
        .map(|p| load_config_from_path(&p))
        .unwrap_or_default();

    let platform = platform::create_desktop_platform();
    let kill_switch = Arc::new(KillSwitch::new());
    let shared_config = Arc::new(RwLock::new(initial_cfg));
    let takeover = Arc::new(TakeoverGuard::new());
    let overlay_hide_gen = Arc::new(AtomicU64::new(0));

    let bridge_platform = platform.clone();
    let bridge_kill_switch = kill_switch.clone();
    let bridge_config = shared_config.clone();
    let bridge_token = session_token.clone();
    let bridge_takeover = takeover.clone();
    let bridge_overlay_gen = overlay_hide_gen.clone();

    let runtime = AppRuntimeState {
        platform,
        kill_switch,
        audio: Arc::new(NativeAudioEngine::new()),
        sidecar: Arc::new(SidecarManager::new(session_token.clone())),
        session_token,
        config: shared_config,
        http: reqwest::Client::builder()
            .connect_timeout(std::time::Duration::from_secs(12))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new()),
        pip_stream_active: Arc::new(AtomicBool::new(false)),
        orb_layout: StdMutex::new(OrbWindowLayoutState::default()),
        chat_history: RwLock::new(Vec::new()),
        takeover,
        host_bridge_url: RwLock::new(None),
        overlay_hide_gen,
        active_turn_gen: Arc::new(AtomicU64::new(0)),
    };

    let cmd_bar_shortcut: Option<Shortcut> = "CommandOrControl+Shift+Space".parse().ok();
    let voice_shortcut: Option<Shortcut> = "Alt+Space".parse().ok();
    let handler_cmd = cmd_bar_shortcut;
    let handler_voice = voice_shortcut;

    tauri::Builder::default()
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(move |app, shortcut, event| {
                    if handler_cmd.as_ref() == Some(shortcut)
                        && event.state() == ShortcutState::Pressed
                    {
                        let _ = toggle_window_visibility(app, "command-bar");
                    } else if handler_voice.as_ref() == Some(shortcut) {
                        let phase = match event.state() {
                            ShortcutState::Pressed => "pressed",
                            ShortcutState::Released => "released",
                        };
                        let _ = app.emit(
                            "mingor://voice-hotkey",
                            serde_json::json!({ "phase": phase }),
                        );
                    }
                })
                .build(),
        )
        .on_window_event(|window, event| match event {
            // Keep secondary windows reusable by hiding instead of destroying on close
            WindowEvent::CloseRequested { api, .. } => {
                let label = window.label();
                if label == "settings"
                    || label == "command-bar"
                    || label == "pip-stage"
                    || label == "action-overlay"
                    || label == "ambient-stage"
                {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
            // Stream real OS drag position updates to the floating companion so it
            // sways, tilts, and trails its tails with genuine inertia during native drags.
            WindowEvent::Moved(pos) if window.label() == "orb" => {
                let scale = window.scale_factor().unwrap_or(1.0);
                let _ = window.emit(
                    "mingor://orb-moved",
                    serde_json::json!({
                        "x": pos.x as f64 / scale,
                        "y": pos.y as f64 / scale,
                    }),
                );
            }
            _ => {}
        })
        .setup(move |app| {
            // Register standard OS-safe global shortcuts (never WH_KEYBOARD_LL)
            if let Some(sc) = cmd_bar_shortcut {
                let _ = app.global_shortcut().register(sc);
            }
            if let Some(vsc) = voice_shortcut {
                let _ = app.global_shortcut().register(vsc);
            }

            // Ensure every transparent frameless window has zero native OS shadow backing
            for label in [
                "orb",
                "command-bar",
                "pip-stage",
                "action-overlay",
                "ambient-stage",
            ] {
                if let Some(w) = app.get_webview_window(label) {
                    let _ = w.set_shadow(false);
                }
            }

            if let Some(stage) = app.get_webview_window("ambient-stage") {
                let _ = stage.set_ignore_cursor_events(true);
                let _ = stage.set_focusable(false);
                let _ = stage.set_visible_on_all_workspaces(true);
                let _ = stage.hide();
            }

            // Harden fullscreen action-overlay window: strictly click-through & non-focusable
            if let Some(ov) = app.get_webview_window("action-overlay") {
                let _ = ov.set_ignore_cursor_events(true);
                let _ = ov.set_focusable(false);
                let _ = ov.set_visible_on_all_workspaces(true);
                let _ = ov.hide();
            }

            // Spawn loopback-only authenticated Rust Host Desktop Bridge
            let bridge_app_handle = app.handle().clone();
            let overlay_app_handle = app.handle().clone();
            let overlay_gen_cb = bridge_overlay_gen.clone();
            let bridge_ctx_clone = Arc::new(HostBridgeContext {
                platform: bridge_platform,
                kill_switch: bridge_kill_switch,
                config: bridge_config,
                session_token: bridge_token,
                takeover: bridge_takeover,
                on_overlay_event: Some(Arc::new(move |evt| {
                    dispatch_action_overlay(&overlay_app_handle, &overlay_gen_cb, evt);
                })),
                last_perceived_display_id: RwLock::new("main".into()),
            });
            tauri::async_runtime::spawn(async move {
                if let Ok(url) = spawn_host_bridge(bridge_ctx_clone).await {
                    let state = bridge_app_handle.state::<AppRuntimeState>();
                    if let Ok(mut g) = state.host_bridge_url.write() {
                        *g = Some(url);
                    };
                }
            });

            // Background privacy blacklist & FocusTracker monitor (1.5s interval)
            let app_handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                let mut was_locked = false;
                let mut ticker = tokio::time::interval(std::time::Duration::from_millis(1500));
                loop {
                    ticker.tick().await;
                    let state = app_handle.state::<AppRuntimeState>();
                    capture_external_focus_now(&*state.platform);
                    let blacklist = state
                        .config
                        .read()
                        .map(|c| c.privacy_blacklist_apps.clone())
                        .unwrap_or_default();
                    let is_locked = state
                        .platform
                        .is_privacy_locked(&blacklist)
                        .unwrap_or(false);
                    if is_locked != was_locked {
                        was_locked = is_locked;
                        if is_locked {
                            hide_action_overlay(&app_handle, &state.overlay_hide_gen);
                            hide_ambient_stage_window(&app_handle);
                        }
                        let _ = app_handle.emit(
                            "mingor://orb-state",
                            if is_locked { "privacy_locked" } else { "idle" },
                        );
                    }
                }
            });
            Ok(())
        })
        .manage(runtime)
        .invoke_handler(tauri::generate_handler![
            get_runtime_bootstrap,
            get_system_permissions,
            open_permission_settings,
            load_config,
            save_config,
            preview_action_overlay,
            show_ambient_stage,
            resize_ambient_stage,
            hide_ambient_stage,
            emit_ambient_voice_subtitle,
            sync_orb_window_layout,
            open_window,
            open_settings_tab,
            get_active_target_app,
            hide_window,
            toggle_command_bar,
            trigger_voice_from_ui,
            trigger_emergency_stop,
            save_provider_secret,
            delete_provider_secret,
            list_configured_providers,
            fetch_provider_models,
            test_provider_connection,
            start_native_mic,
            stop_native_mic,
            transcribe_voice,
            synthesize_voice,
            launch_local_app,
            resolve_tool_approval,
            execute_guarded_tool,
            get_audit_timeline,
            clear_audit_timeline,
            pip_start,
            pip_navigate,
            pip_set_takeover,
            pip_send_input,
            pip_snapshot,
            pip_stop,
            list_skills,
            save_skill,
            delete_skill,
            replay_skill,
            run_autonomous_agent,
            steer_autonomous_agent,
            submit_user_turn,
            clear_chat_history,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Mingor desktop shell");
}

#[cfg(test)]
mod perception_tests {
    use super::*;

    #[test]
    fn detects_screen_vision_intent_in_zh_and_en() {
        assert!(intent_requests_screen_vision(
            "你能看到我当前操作的窗口是什么么？"
        ));
        assert!(intent_requests_screen_vision(
            "帮我看下屏幕上这个报错是什么"
        ));
        assert!(intent_requests_screen_vision(
            "What's on my current window?"
        ));
        assert!(!intent_requests_screen_vision("写一个 Rust 快速排序"));
    }

    #[test]
    fn matches_privacy_blacklist_case_insensitively() {
        let win = DesktopWindowInfo {
            app_name: "1Password".into(),
            app_id: "com.1password.1password".into(),
            window_title: "Vault".into(),
            pid: Some(123),
        };
        assert!(is_window_blacklisted(&win, &["1password".into()]));
        assert!(!is_window_blacklisted(&win, &["Keychain Access".into()]));
    }
}
