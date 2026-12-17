use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicU64, Ordering as AtomicOrdering};
use std::sync::{Arc, Mutex, RwLock};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};

use crate::config::MingorConfig;
use crate::platform::traits::{
    validate_http_url, DesktopPlatform, DisplayNormalizedCoord, ExternalWindowRef, MediaAction,
    MouseButton, PlatformError,
};
use crate::security::kill_switch::KillSwitch;

const MAX_BODY_BYTES: usize = 256 * 1024;
const USER_TAKEOVER_DISTANCE_PX: f64 = 28.0;
const USER_TAKEOVER_WINDOW_SECS: u64 = 12;

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HostDesktopActionRequest {
    pub action: String,
    #[serde(default)]
    pub app_name: Option<String>,
    #[serde(default)]
    pub app_id: Option<String>,
    #[serde(default)]
    pub target_app: Option<String>,
    #[serde(default)]
    pub nx: Option<f64>,
    #[serde(default)]
    pub ny: Option<f64>,
    #[serde(default)]
    pub button: Option<String>,
    #[serde(default)]
    pub count: Option<u8>,
    #[serde(default)]
    pub text: Option<String>,
    #[serde(default)]
    pub modifiers: Vec<String>,
    #[serde(default)]
    pub key: Option<String>,
    #[serde(default)]
    pub delta_x: Option<i32>,
    #[serde(default)]
    pub delta_y: Option<i32>,
    #[serde(default)]
    pub max_depth: Option<u8>,
    #[serde(default)]
    pub max_dimension_px: Option<u32>,
    #[serde(default)]
    pub query: Option<String>,
    #[serde(default)]
    pub media_action: Option<String>,
    #[serde(default)]
    pub language: Option<String>,
    #[serde(default)]
    pub duration_ms: Option<u64>,
    #[serde(default)]
    pub url: Option<String>,
    #[serde(default)]
    pub display_id: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HostDesktopActionResponse {
    pub ok: bool,
    pub output: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error_code: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub image_base64: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub image_mime_type: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub width: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub height: Option<u32>,
}

impl HostDesktopActionResponse {
    fn ok_text(output: impl Into<String>) -> Self {
        Self {
            ok: true,
            output: output.into(),
            ..Default::default()
        }
    }

    fn err_text(code: impl Into<String>, output: impl Into<String>) -> Self {
        Self {
            ok: false,
            error_code: Some(code.into()),
            output: output.into(),
            ..Default::default()
        }
    }
}

#[derive(Default)]
pub struct TakeoverGuard {
    last_ai_cursor: Mutex<Option<(f64, f64, Instant)>>,
}

impl TakeoverGuard {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn reset(&self) {
        if let Ok(mut g) = self.last_ai_cursor.lock() {
            *g = None;
        }
    }

    pub fn check_for_user_takeover(&self, current: (f64, f64)) -> Result<(), PlatformError> {
        let Ok(mut guard) = self.last_ai_cursor.lock() else {
            return Ok(());
        };
        if let Some((lx, ly, at)) = *guard {
            if at.elapsed() <= Duration::from_secs(USER_TAKEOVER_WINDOW_SECS) {
                let dist = (current.0 - lx).hypot(current.1 - ly);
                if dist > USER_TAKEOVER_DISTANCE_PX {
                    *guard = None;
                    return Err(PlatformError::UserTakeoverDetected);
                }
            } else {
                *guard = None;
            }
        }
        Ok(())
    }

    pub fn record_ai_cursor(&self, pos: (f64, f64)) {
        if let Ok(mut guard) = self.last_ai_cursor.lock() {
            *guard = Some((pos.0, pos.1, Instant::now()));
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ActionOverlayEvent {
    pub id: String,
    pub kind: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub display_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub nx: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ny: Option<f64>,
    pub label: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub button: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub count: Option<u8>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub delta_x: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub delta_y: Option<i32>,
    pub duration_ms: u32,
    pub timestamp: u64,
}

pub type OverlayEmitter = Arc<dyn Fn(ActionOverlayEvent) + Send + Sync>;

static OVERLAY_EVENT_SEQ: AtomicU64 = AtomicU64::new(1);

pub fn next_overlay_id(prefix: &str) -> String {
    let seq = OVERLAY_EVENT_SEQ.fetch_add(1, AtomicOrdering::Relaxed);
    format!("{prefix}-{seq}")
}

pub fn now_unix_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn emit_overlay(ctx: &HostBridgeContext, event: ActionOverlayEvent) {
    let enabled = ctx
        .config
        .read()
        .map(|c| c.show_action_overlay)
        .unwrap_or(true);
    if !enabled {
        return;
    }
    if let Some(cb) = &ctx.on_overlay_event {
        cb(event);
    }
}

fn format_hotkey_display(modifiers: &[String], key: &str) -> String {
    let mut parts: Vec<String> = modifiers
        .iter()
        .filter_map(|m| match m.trim().to_lowercase().as_str() {
            "cmd" | "command" | "meta" | "super" => Some("⌘".into()),
            "ctrl" | "control" => Some("⌃".into()),
            "alt" | "option" => Some("⌥".into()),
            "shift" => Some("⇧".into()),
            other if !other.is_empty() => Some(other.to_uppercase()),
            _ => None,
        })
        .collect();
    let k = match key.trim().to_lowercase().as_str() {
        "return" | "enter" => "↵".into(),
        "escape" | "esc" => "ESC".into(),
        "space" => "SPACE".into(),
        "tab" => "⇥".into(),
        "backspace" | "delete" => "⌫".into(),
        "up" | "arrowup" => "↑".into(),
        "down" | "arrowdown" => "↓".into(),
        "left" | "arrowleft" => "←".into(),
        "right" | "arrowright" => "→".into(),
        other => other.to_uppercase(),
    };
    parts.push(k);
    parts.join(" + ")
}

pub struct HostBridgeContext {
    pub platform: Arc<dyn DesktopPlatform>,
    pub kill_switch: Arc<KillSwitch>,
    pub config: Arc<RwLock<MingorConfig>>,
    pub session_token: String,
    pub takeover: Arc<TakeoverGuard>,
    pub on_overlay_event: Option<OverlayEmitter>,
    pub last_perceived_display_id: RwLock<String>,
}

fn remember_display_id(ctx: &HostBridgeContext, display_id: &str) {
    let trimmed = display_id.trim();
    if trimmed.is_empty() {
        return;
    }
    if let Ok(mut guard) = ctx.last_perceived_display_id.write() {
        *guard = trimmed.to_string();
    }
}

fn resolve_action_display_id(
    ctx: &HostBridgeContext,
    requested_display_id: Option<&str>,
    target_app: Option<&str>,
) -> String {
    if let Some(did) = requested_display_id
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        return did.to_string();
    }
    if let Some(app) = target_app.map(str::trim).filter(|s| !s.is_empty()) {
        if let Some(target) = resolve_target_window(&*ctx.platform, Some(app), None) {
            let resolved = ctx.platform.resolve_display_for_target(Some(&target));
            if !resolved.is_empty() {
                return resolved;
            }
        }
    }
    if let Ok(guard) = ctx.last_perceived_display_id.read() {
        let remembered = guard.trim();
        if !remembered.is_empty() {
            return remembered.to_string();
        }
    }
    ctx.platform.resolve_display_for_target(None)
}

fn canonical_app_alias(raw: &str) -> &str {
    match raw {
        "谷歌浏览器" | "google chrome" | "chrome" | "chrome浏览器" | "浏览器" => {
            "google chrome"
        }
        "safari" | "safari浏览器" => "safari",
        "microsoft edge" | "edge" => "microsoft edge",
        "备忘录" | "notes" | "apple notes" => "notes",
        "提醒事项" | "提醒" | "reminders" => "reminders",
        "网易云音乐" | "网易云" | "netease music" | "netease cloud music" | "neteasemusic" => {
            "neteasemusic"
        }
        "微信" | "wechat" => "wechat",
        "邮件" | "mail" => "mail",
        "访达" | "finder" => "finder",
        "终端" | "terminal" => "terminal",
        "系统设置" | "设置" | "system settings" | "system preferences" => "system settings",
        "日历" | "calendar" => "calendar",
        "计算器" | "calculator" => "calculator",
        other => other,
    }
}

fn foreground_matches_target(fg_name: &str, fg_id: &str, requested: &str) -> bool {
    let req = requested.trim().to_lowercase();
    if req.is_empty() {
        return true;
    }
    let name = fg_name.trim().to_lowercase();
    let id = fg_id.trim().to_lowercase();
    if name == req || id == req || name.contains(&req) || req.contains(&name) || id.contains(&req) {
        return true;
    }
    let req_canon = canonical_app_alias(&req);
    let name_canon = canonical_app_alias(&name);
    if !req_canon.is_empty()
        && (name_canon == req_canon || name.contains(req_canon) || id.contains(req_canon))
    {
        return true;
    }
    !name_canon.is_empty() && req.contains(name_canon)
}

fn constant_time_eq(a: &str, b: &str) -> bool {
    let ab = a.as_bytes();
    let bb = b.as_bytes();
    if ab.len() != bb.len() {
        return false;
    }
    let mut diff = 0u8;
    for (&x, &y) in ab.iter().zip(bb.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

fn resolve_target_window(
    platform: &dyn DesktopPlatform,
    requested_app: Option<&str>,
    requested_id: Option<&str>,
) -> Option<ExternalWindowRef> {
    let windows = platform.list_visible_windows(12).unwrap_or_default();
    if let Some(name) = requested_app.map(str::trim).filter(|s| !s.is_empty()) {
        if let Some(found) = windows
            .iter()
            .find(|w| foreground_matches_target(&w.app_name, &w.app_id, name))
        {
            return Some(ExternalWindowRef {
                app_id: requested_id
                    .filter(|s| !s.is_empty())
                    .unwrap_or(&found.app_id)
                    .to_string(),
                app_name: found.app_name.clone(),
                window_title: found.window_title.clone(),
                pid: found.pid.unwrap_or(0),
            });
        }
        return Some(ExternalWindowRef {
            app_id: requested_id.unwrap_or_default().to_string(),
            app_name: name.to_string(),
            window_title: String::new(),
            pid: 0,
        });
    }

    if let Ok(last) = platform.get_last_external_target() {
        let pid = if last.pid > 0 {
            last.pid
        } else {
            windows
                .iter()
                .find(|w| w.app_name.eq_ignore_ascii_case(&last.app_name))
                .and_then(|w| w.pid)
                .unwrap_or(0)
        };
        return Some(ExternalWindowRef { pid, ..last });
    }

    windows.into_iter().next().map(|w| ExternalWindowRef {
        app_id: w.app_id,
        app_name: w.app_name,
        window_title: w.window_title,
        pid: w.pid.unwrap_or(0),
    })
}

fn ensure_safe_for_injection(
    ctx: &HostBridgeContext,
    target_app: Option<&str>,
) -> Result<(), (String, String)> {
    // Guard 1: Hardware Kill Switch lock (`INPUT_INJECTION_LOCKED`)
    if ctx.kill_switch.is_locked() {
        return Err((
            "kill_switch".into(),
            PlatformError::KillSwitchEngaged.to_string(),
        ));
    }

    // Guard 2: Privacy Blacklist hard stop
    let blacklist = ctx
        .config
        .read()
        .map(|c| c.privacy_blacklist_apps.clone())
        .unwrap_or_default();
    if ctx.platform.is_privacy_locked(&blacklist).unwrap_or(false) {
        return Err((
            "privacy_locked".into(),
            "Blocked desktop action: foreground application is in privacy blacklist.".into(),
        ));
    }
    if let Some(app) = target_app {
        let lower = app.to_lowercase();
        if blacklist
            .iter()
            .any(|b| !b.trim().is_empty() && lower.contains(&b.trim().to_lowercase()))
        {
            return Err((
                "privacy_locked".into(),
                format!("Blocked desktop action: target app '{app}' is in privacy blacklist."),
            ));
        }
    }

    // Guard 3: Human-in-the-Loop user cursor movement yields control immediately
    if let Ok(cur_pos) = ctx.platform.get_cursor_position() {
        if let Err(err) = ctx.takeover.check_for_user_takeover(cur_pos) {
            return Err(("user_takeover".into(), err.to_string()));
        }
    }

    // Guard 4: Isolate Mingor self-focus — restore external target ONLY when Mingor
    // itself is focused or the requested target_app is not already the active foreground
    // app (re-invoking `open -a` on an already-focused Chrome window can drop Omnibox focus).
    let fg = ctx.platform.get_foreground_app().ok();
    let should_refocus = match (&fg, target_app) {
        (Some(f), _) if f.is_mingor_self => true,
        (Some(f), Some(req_app)) => !foreground_matches_target(&f.app_name, &f.app_id, req_app),
        (None, Some(_)) => true,
        _ => false,
    };
    if should_refocus {
        if let Some(target) = resolve_target_window(&*ctx.platform, target_app, None) {
            let _ = ctx.platform.restore_focus(&target);
        }
    }

    Ok(())
}

fn format_platform_err(err: PlatformError) -> HostDesktopActionResponse {
    match err {
        PlatformError::PermissionDenied(perm) if perm == "accessibility" => {
            HostDesktopActionResponse::err_text(
                "permission_accessibility",
                "macOS 辅助功能权限未开启，无法读取控件树或模拟键鼠操作。请前往「系统设置 → 隐私与安全性 → 辅助功能」勾选 Mingor（或当前开发终端）后重试。",
            )
        }
        PlatformError::PermissionDenied(perm) if perm == "screen_recording" => {
            HostDesktopActionResponse::err_text(
                "permission_screen_recording",
                "macOS 屏幕录制权限未开启，无法截屏看屏。请前往「系统设置 → 隐私与安全性 → 屏幕录制」勾选 Mingor（或当前开发终端）并重启后重试。",
            )
        }
        PlatformError::PermissionDenied(perm) => HostDesktopActionResponse::err_text(
            format!("permission_{perm}"),
            format!("OS permission denied for {perm}."),
        ),
        PlatformError::UserTakeoverDetected => HostDesktopActionResponse::err_text(
            "user_takeover",
            "检测到你主动移动了鼠标，Mingor 已立即让出控制权并暂停操作。",
        ),
        other => HostDesktopActionResponse::err_text("platform_error", other.to_string()),
    }
}

pub fn execute_host_action(
    ctx: &HostBridgeContext,
    req: HostDesktopActionRequest,
) -> HostDesktopActionResponse {
    let blacklist = ctx
        .config
        .read()
        .map(|c| c.privacy_blacklist_apps.clone())
        .unwrap_or_default();

    match req.action.as_str() {
        "list_windows" => {
            if ctx.platform.is_privacy_locked(&blacklist).unwrap_or(false) {
                return HostDesktopActionResponse::err_text(
                    "privacy_locked",
                    "Privacy blacklist app is active; window listing redacted.",
                );
            }
            match ctx.platform.list_visible_windows(10) {
                Ok(wins) => {
                    let lines: Vec<String> = wins
                        .into_iter()
                        .filter(|w| {
                            let ln = w.app_name.to_lowercase();
                            !blacklist
                                .iter()
                                .any(|b| !b.is_empty() && ln.contains(&b.to_lowercase()))
                        })
                        .enumerate()
                        .map(|(i, w)| {
                            let ext = ExternalWindowRef {
                                app_id: w.app_id.clone(),
                                app_name: w.app_name.clone(),
                                window_title: w.window_title.clone(),
                                pid: w.pid.unwrap_or(0),
                            };
                            let disp = ctx.platform.resolve_display_for_target(Some(&ext));
                            if w.window_title.is_empty() {
                                format!("{}. {} [display: {}]", i + 1, w.app_name, disp)
                            } else {
                                format!(
                                    "{}. {} — {} [display: {}]",
                                    i + 1,
                                    w.app_name,
                                    w.window_title,
                                    disp
                                )
                            }
                        })
                        .collect();
                    HostDesktopActionResponse::ok_text(if lines.is_empty() {
                        "No visible external windows detected.".into()
                    } else {
                        lines.join("\n")
                    })
                }
                Err(e) => format_platform_err(e),
            }
        }
        "screenshot" => {
            if ctx.platform.is_privacy_locked(&blacklist).unwrap_or(false) {
                return HostDesktopActionResponse::err_text(
                    "privacy_locked",
                    "Privacy blacklist app is active; screenshot capture blocked.",
                );
            }
            let max_dim = req
                .max_dimension_px
                .or_else(|| {
                    ctx.config
                        .read()
                        .ok()
                        .map(|c| c.cost_policy.max_image_dimension_px)
                })
                .unwrap_or(1024)
                .clamp(640, 1600);
            let target_disp_opt: Option<String> = req
                .display_id
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(ToOwned::to_owned)
                .or_else(|| {
                    let app_hint = req.app_name.as_deref().or(req.target_app.as_deref());
                    app_hint.and_then(|name| {
                        resolve_target_window(&*ctx.platform, Some(name), req.app_id.as_deref())
                            .map(|t| ctx.platform.resolve_display_for_target(Some(&t)))
                    })
                });
            match ctx
                .platform
                .capture_display_screen(max_dim, target_disp_opt.as_deref())
            {
                Ok(frame) => {
                    let disp = if frame.display_id.is_empty() {
                        "main".to_string()
                    } else {
                        frame.display_id.clone()
                    };
                    remember_display_id(ctx, &disp);
                    emit_overlay(
                        ctx,
                        ActionOverlayEvent {
                            id: next_overlay_id("screen"),
                            kind: "inspect".into(),
                            display_id: Some(disp.clone()),
                            nx: None,
                            ny: None,
                            label: "Screen Capture".into(),
                            detail: Some(format!("{}×{} ({disp})", frame.width, frame.height)),
                            button: None,
                            count: None,
                            delta_x: None,
                            delta_y: None,
                            duration_ms: 1000,
                            timestamp: now_unix_ms(),
                        },
                    );
                    HostDesktopActionResponse {
                        ok: true,
                        output: format!(
                            "Captured compressed screen on display \"{disp}\" ({}x{}, {}).",
                            frame.width, frame.height, frame.mime_type
                        ),
                        error_code: None,
                        image_base64: Some(frame.base64_data),
                        image_mime_type: Some(frame.mime_type),
                        width: Some(frame.width),
                        height: Some(frame.height),
                    }
                }
                Err(e) => format_platform_err(e),
            }
        }
        "inspect_ui" => {
            if ctx.platform.is_privacy_locked(&blacklist).unwrap_or(false) {
                return HostDesktopActionResponse::err_text(
                    "privacy_locked",
                    "Privacy blacklist app is active; UI tree inspection blocked.",
                );
            }
            let Some(target) = resolve_target_window(
                &*ctx.platform,
                req.app_name.as_deref().or(req.target_app.as_deref()),
                req.app_id.as_deref(),
            ) else {
                return HostDesktopActionResponse::err_text(
                    "no_target",
                    "No active external application window found to inspect.",
                );
            };

            match ctx
                .platform
                .get_window_ui_tree(&target, req.max_depth.unwrap_or(14))
            {
                Ok(tree) => {
                    let disp = if tree.display_id.is_empty() {
                        "main".to_string()
                    } else {
                        tree.display_id.clone()
                    };
                    remember_display_id(ctx, &disp);
                    emit_overlay(
                        ctx,
                        ActionOverlayEvent {
                            id: next_overlay_id("inspect"),
                            kind: "inspect".into(),
                            display_id: Some(disp.clone()),
                            nx: None,
                            ny: None,
                            label: tree.target_app.clone(),
                            detail: Some(format!("{} UI nodes", tree.nodes.len())),
                            button: None,
                            count: None,
                            delta_x: None,
                            delta_y: None,
                            duration_ms: 1100,
                            timestamp: now_unix_ms(),
                        },
                    );
                    let mut lines = vec![format!(
                        "Target App: {} (Display: {}, Title: {}, Nodes: {})",
                        tree.target_app,
                        disp,
                        if target.window_title.is_empty() {
                            "N/A"
                        } else {
                            &target.window_title
                        },
                        tree.nodes.len()
                    )];
                    for (i, n) in tree.nodes.iter().take(120).enumerate() {
                        lines.push(format!(
                            "[{}] {} \"{}\" ({:.3}, {:.3})",
                            i + 1,
                            n.role,
                            n.label,
                            n.bounds.nx,
                            n.bounds.ny
                        ));
                    }
                    if !tree.web_text_excerpt.trim().is_empty() {
                        lines.push("--- WEB PAGE TEXT EXCERPT ---".into());
                        lines.push(tree.web_text_excerpt);
                    }
                    HostDesktopActionResponse::ok_text(lines.join("\n"))
                }
                Err(e) => format_platform_err(e),
            }
        }
        "list_apps" => match ctx.platform.list_installed_apps() {
            Ok(apps) => {
                let filter = req.query.as_deref().unwrap_or("").trim().to_lowercase();
                let mut lines: Vec<String> = Vec::new();
                for app in apps {
                    let match_ok = filter.is_empty()
                        || app.name.to_lowercase().contains(&filter)
                        || app.localized_name.to_lowercase().contains(&filter)
                        || app.bundle_id.to_lowercase().contains(&filter);
                    if match_ok {
                        if !app.localized_name.is_empty()
                            && !app.localized_name.eq_ignore_ascii_case(&app.name)
                        {
                            lines.push(format!("{} ({})", app.name, app.localized_name));
                        } else {
                            lines.push(app.name);
                        }
                        if lines.len() >= 100 {
                            break;
                        }
                    }
                }
                HostDesktopActionResponse::ok_text(if lines.is_empty() {
                    "No matching installed applications found.".into()
                } else {
                    lines.join("\n")
                })
            }
            Err(e) => format_platform_err(e),
        },
        "ocr_screen" => {
            if ctx.platform.is_privacy_locked(&blacklist).unwrap_or(false) {
                return HostDesktopActionResponse::err_text(
                    "privacy_locked",
                    "Privacy blacklist app is active; screen OCR blocked.",
                );
            }
            let lang = req
                .language
                .as_deref()
                .filter(|s| !s.trim().is_empty())
                .unwrap_or("zh-Hans");
            let target_disp_opt: Option<String> = req
                .display_id
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(ToOwned::to_owned)
                .or_else(|| {
                    let app_hint = req.app_name.as_deref().or(req.target_app.as_deref());
                    app_hint.and_then(|name| {
                        resolve_target_window(&*ctx.platform, Some(name), req.app_id.as_deref())
                            .map(|t| ctx.platform.resolve_display_for_target(Some(&t)))
                    })
                });
            match ctx
                .platform
                .ocr_display_screen(lang, target_disp_opt.as_deref())
            {
                Ok(res) => {
                    let disp = if res.display_id.is_empty() {
                        "main".to_string()
                    } else {
                        res.display_id.clone()
                    };
                    remember_display_id(ctx, &disp);
                    emit_overlay(
                        ctx,
                        ActionOverlayEvent {
                            id: next_overlay_id("ocr"),
                            kind: "inspect".into(),
                            display_id: Some(disp.clone()),
                            nx: None,
                            ny: None,
                            label: "Screen OCR".into(),
                            detail: Some(format!(
                                "{} blocks · {}ms",
                                res.blocks.len(),
                                res.latency_ms
                            )),
                            button: None,
                            count: None,
                            delta_x: None,
                            delta_y: None,
                            duration_ms: 1100,
                            timestamp: now_unix_ms(),
                        },
                    );
                    let filter = req.query.as_deref().unwrap_or("").trim().to_lowercase();
                    let mut lines = vec![format!(
                        "OCR Engine: {} (Display: {}, {} blocks in {}ms). Format: \"text\" (nx, ny)",
                        res.engine,
                        disp,
                        res.blocks.len(),
                        res.latency_ms
                    )];
                    for b in res.blocks {
                        if !filter.is_empty() && !b.text.to_lowercase().contains(&filter) {
                            continue;
                        }
                        lines.push(format!(
                            "\"{}\" ({:.3}, {:.3})",
                            b.text, b.bounds.nx, b.bounds.ny
                        ));
                    }
                    HostDesktopActionResponse::ok_text(lines.join("\n"))
                }
                Err(e) => format_platform_err(e),
            }
        }
        "media_control" => {
            if ctx.kill_switch.is_locked() {
                return HostDesktopActionResponse::err_text(
                    "kill_switch",
                    PlatformError::KillSwitchEngaged.to_string(),
                );
            }
            let raw_cmd = req
                .media_action
                .as_deref()
                .or(req.key.as_deref())
                .unwrap_or("play_pause")
                .trim()
                .to_lowercase();
            let parsed = match raw_cmd.as_str() {
                "play" | "pause" | "play_pause" | "toggle" => MediaAction::PlayPause,
                "next" | "next_track" | "skip" => MediaAction::Next,
                "previous" | "prev" | "prev_track" => MediaAction::Previous,
                "volume_up" | "vol_up" => MediaAction::VolumeUp,
                "volume_down" | "vol_down" => MediaAction::VolumeDown,
                "mute" => MediaAction::Mute,
                other => {
                    return HostDesktopActionResponse::err_text(
                        "invalid_params",
                        format!("Unsupported media_action: {other}"),
                    );
                }
            };
            match ctx.platform.media_control(parsed) {
                Ok(()) => {
                    let label = match parsed {
                        MediaAction::PlayPause => "⏯ Play / Pause",
                        MediaAction::Next => "⏭ Next Track",
                        MediaAction::Previous => "⏮ Previous Track",
                        MediaAction::VolumeUp => "🔊 Volume Up",
                        MediaAction::VolumeDown => "🔉 Volume Down",
                        MediaAction::Mute => "🔇 Mute",
                    };
                    emit_overlay(
                        ctx,
                        ActionOverlayEvent {
                            id: next_overlay_id("media"),
                            kind: "hotkey".into(),
                            display_id: None,
                            nx: None,
                            ny: None,
                            label: label.into(),
                            detail: None,
                            button: None,
                            count: None,
                            delta_x: None,
                            delta_y: None,
                            duration_ms: 1200,
                            timestamp: now_unix_ms(),
                        },
                    );
                    HostDesktopActionResponse::ok_text(format!("Executed media control: {raw_cmd}"))
                }
                Err(e) => format_platform_err(e),
            }
        }
        "clipboard_read" => {
            if ctx.platform.is_privacy_locked(&blacklist).unwrap_or(false) {
                return HostDesktopActionResponse::err_text(
                    "privacy_locked",
                    "Privacy blacklist app is active; clipboard read blocked.",
                );
            }
            match ctx.platform.read_clipboard() {
                Ok(text) => {
                    HostDesktopActionResponse::ok_text(text.chars().take(8000).collect::<String>())
                }
                Err(e) => format_platform_err(e),
            }
        }
        "clipboard_write" => {
            if ctx.kill_switch.is_locked() {
                return HostDesktopActionResponse::err_text(
                    "kill_switch",
                    PlatformError::KillSwitchEngaged.to_string(),
                );
            }
            if ctx.platform.is_privacy_locked(&blacklist).unwrap_or(false) {
                return HostDesktopActionResponse::err_text(
                    "privacy_locked",
                    "Privacy blacklist app is active; clipboard write blocked.",
                );
            }
            let text = req.text.unwrap_or_default();
            match ctx.platform.write_clipboard(&text) {
                Ok(()) => HostDesktopActionResponse::ok_text(format!(
                    "Copied {} characters to clipboard.",
                    text.chars().count()
                )),
                Err(e) => format_platform_err(e),
            }
        }
        "wait" => {
            if ctx.kill_switch.is_locked() {
                return HostDesktopActionResponse::err_text(
                    "kill_switch",
                    PlatformError::KillSwitchEngaged.to_string(),
                );
            }
            let ms = req.duration_ms.unwrap_or(800).clamp(100, 5000);
            if ctx.platform.platform_name() != "mock" {
                let mut elapsed = 0u64;
                while elapsed < ms {
                    if ctx.kill_switch.is_locked() {
                        return HostDesktopActionResponse::err_text(
                            "kill_switch",
                            PlatformError::KillSwitchEngaged.to_string(),
                        );
                    }
                    let slice = (ms - elapsed).min(100);
                    std::thread::sleep(std::time::Duration::from_millis(slice));
                    elapsed += slice;
                }
            }
            HostDesktopActionResponse::ok_text(format!("Waited {ms}ms for UI to settle."))
        }
        "focus_app" => {
            if ctx.kill_switch.is_locked() {
                return HostDesktopActionResponse::err_text(
                    "kill_switch",
                    PlatformError::KillSwitchEngaged.to_string(),
                );
            }
            let Some(target) = resolve_target_window(
                &*ctx.platform,
                req.app_name.as_deref().or(req.target_app.as_deref()),
                req.app_id.as_deref(),
            ) else {
                return HostDesktopActionResponse::err_text(
                    "no_target",
                    "focus_app requires appName or an active external window.",
                );
            };
            let target_lower = target.app_name.to_lowercase();
            let target_id_lower = target.app_id.to_lowercase();
            if blacklist.iter().any(|b| {
                let r = b.trim().to_lowercase();
                !r.is_empty() && (target_lower.contains(&r) || target_id_lower.contains(&r))
            }) {
                return HostDesktopActionResponse::err_text(
                    "privacy_locked",
                    format!(
                        "Blocked focus_app: target '{}' is in privacy blacklist.",
                        target.app_name
                    ),
                );
            }
            match ctx.platform.restore_focus(&target) {
                Ok(()) => {
                    if ctx.platform.platform_name() != "mock" {
                        std::thread::sleep(std::time::Duration::from_millis(140));
                    }
                    let resolved_disp = ctx.platform.resolve_display_for_target(Some(&target));
                    remember_display_id(ctx, &resolved_disp);
                    let _ = ctx.platform.record_external_target(target.clone());
                    emit_overlay(
                        ctx,
                        ActionOverlayEvent {
                            id: next_overlay_id("focus"),
                            kind: "focus".into(),
                            display_id: Some(resolved_disp.clone()),
                            nx: None,
                            ny: None,
                            label: target.app_name.clone(),
                            detail: None,
                            button: None,
                            count: None,
                            delta_x: None,
                            delta_y: None,
                            duration_ms: 1250,
                            timestamp: now_unix_ms(),
                        },
                    );
                    HostDesktopActionResponse::ok_text(format!(
                        "Focused application: {} (display: {resolved_disp})",
                        target.app_name
                    ))
                }
                Err(e) => format_platform_err(e),
            }
        }
        "launch_app" => {
            if ctx.kill_switch.is_locked() {
                return HostDesktopActionResponse::err_text(
                    "kill_switch",
                    PlatformError::KillSwitchEngaged.to_string(),
                );
            }
            let app_name = req
                .app_name
                .as_deref()
                .or(req.target_app.as_deref())
                .unwrap_or("")
                .trim();
            if app_name.is_empty() {
                return HostDesktopActionResponse::err_text(
                    "invalid_params",
                    "launch_app requires non-empty appName.",
                );
            }
            let app_lower = app_name.to_lowercase();
            if blacklist.iter().any(|b| {
                let r = b.trim().to_lowercase();
                !r.is_empty() && app_lower.contains(&r)
            }) {
                return HostDesktopActionResponse::err_text(
                    "privacy_locked",
                    format!("Blocked launch_app: target '{app_name}' is in privacy blacklist."),
                );
            }
            match ctx.platform.launch_app(app_name) {
                Ok(()) => {
                    // Wait until the newly launched app actually takes OS foreground focus
                    // so subsequent batched actions (e.g. Cmd+N -> desktop.type) land reliably.
                    let mut settled_ref = ExternalWindowRef {
                        app_id: String::new(),
                        app_name: app_name.to_string(),
                        window_title: String::new(),
                        pid: 0,
                    };
                    if ctx.platform.platform_name() != "mock" {
                        let deadline =
                            std::time::Instant::now() + std::time::Duration::from_millis(1500);
                        while std::time::Instant::now() < deadline {
                            std::thread::sleep(std::time::Duration::from_millis(80));
                            if let Ok(fg) = ctx.platform.get_foreground_app() {
                                if !fg.is_mingor_self
                                    && foreground_matches_target(&fg.app_name, &fg.app_id, app_name)
                                {
                                    settled_ref = ExternalWindowRef {
                                        app_id: fg.app_id,
                                        app_name: fg.app_name,
                                        window_title: fg.window_title,
                                        pid: fg.pid,
                                    };
                                    break;
                                }
                            }
                        }
                        std::thread::sleep(std::time::Duration::from_millis(160));
                    }
                    let resolved_disp = ctx.platform.resolve_display_for_target(Some(&settled_ref));
                    remember_display_id(ctx, &resolved_disp);
                    let _ = ctx.platform.record_external_target(settled_ref);
                    emit_overlay(
                        ctx,
                        ActionOverlayEvent {
                            id: next_overlay_id("launch"),
                            kind: "focus".into(),
                            display_id: Some(resolved_disp.clone()),
                            nx: None,
                            ny: None,
                            label: app_name.to_string(),
                            detail: Some("Launch".into()),
                            button: None,
                            count: None,
                            delta_x: None,
                            delta_y: None,
                            duration_ms: 1300,
                            timestamp: now_unix_ms(),
                        },
                    );
                    HostDesktopActionResponse::ok_text(format!(
                        "Launched application: {app_name} (display: {resolved_disp})"
                    ))
                }
                Err(e) => format_platform_err(e),
            }
        }
        "open_url" => {
            if ctx.kill_switch.is_locked() {
                return HostDesktopActionResponse::err_text(
                    "kill_switch",
                    PlatformError::KillSwitchEngaged.to_string(),
                );
            }
            let raw_url = req.url.as_deref().unwrap_or("").trim();
            let safe_url = match validate_http_url(raw_url) {
                Ok(u) => u,
                Err(e) => {
                    return HostDesktopActionResponse::err_text("invalid_url", e.to_string());
                }
            };
            let browser_app = req
                .app_name
                .as_deref()
                .or(req.target_app.as_deref())
                .map(str::trim)
                .filter(|s| !s.is_empty());
            if let Some(app) = browser_app {
                let app_lower = app.to_lowercase();
                if blacklist.iter().any(|b| {
                    let r = b.trim().to_lowercase();
                    !r.is_empty() && app_lower.contains(&r)
                }) {
                    return HostDesktopActionResponse::err_text(
                        "privacy_locked",
                        format!("Blocked open_url: target '{app}' is in privacy blacklist."),
                    );
                }
            }
            match ctx.platform.open_url(&safe_url, browser_app) {
                Ok(()) => {
                    let mut settled_ref: Option<ExternalWindowRef> = None;
                    if ctx.platform.platform_name() != "mock" {
                        let deadline =
                            std::time::Instant::now() + std::time::Duration::from_millis(1400);
                        while std::time::Instant::now() < deadline {
                            std::thread::sleep(std::time::Duration::from_millis(80));
                            if let Ok(fg) = ctx.platform.get_foreground_app() {
                                if !fg.is_mingor_self
                                    && browser_app.is_none_or(|b| {
                                        foreground_matches_target(&fg.app_name, &fg.app_id, b)
                                    })
                                {
                                    settled_ref = Some(ExternalWindowRef {
                                        app_id: fg.app_id,
                                        app_name: fg.app_name,
                                        window_title: fg.window_title,
                                        pid: fg.pid,
                                    });
                                    break;
                                }
                            }
                        }
                        std::thread::sleep(std::time::Duration::from_millis(160));
                    }
                    let resolved_disp = ctx
                        .platform
                        .resolve_display_for_target(settled_ref.as_ref());
                    remember_display_id(ctx, &resolved_disp);
                    if let Some(ref target_ref) = settled_ref {
                        let _ = ctx.platform.record_external_target(target_ref.clone());
                    }
                    let label = browser_app.unwrap_or("Browser").to_string();
                    emit_overlay(
                        ctx,
                        ActionOverlayEvent {
                            id: next_overlay_id("url"),
                            kind: "focus".into(),
                            display_id: Some(resolved_disp.clone()),
                            nx: None,
                            ny: None,
                            label: label.clone(),
                            detail: Some("Open URL".into()),
                            button: None,
                            count: None,
                            delta_x: None,
                            delta_y: None,
                            duration_ms: 1300,
                            timestamp: now_unix_ms(),
                        },
                    );
                    HostDesktopActionResponse::ok_text(format!(
                        "Opened URL {safe_url} in {label} (display: {resolved_disp})."
                    ))
                }
                Err(e) => format_platform_err(e),
            }
        }
        "click" => {
            let (Some(nx), Some(ny)) = (req.nx, req.ny) else {
                return HostDesktopActionResponse::err_text(
                    "invalid_params",
                    "click requires normalized coordinates nx and ny in [0, 1].",
                );
            };
            if let Err((code, msg)) = ensure_safe_for_injection(ctx, req.target_app.as_deref()) {
                return HostDesktopActionResponse::err_text(code, msg);
            }
            let target_disp = resolve_action_display_id(
                ctx,
                req.display_id.as_deref(),
                req.target_app.as_deref(),
            );
            remember_display_id(ctx, &target_disp);
            let coord = DisplayNormalizedCoord {
                display_id: target_disp.clone(),
                nx,
                ny,
            };
            let btn_str = match req.button.as_deref().unwrap_or("left") {
                "right" => "right",
                "middle" => "middle",
                _ => "left",
            };
            let btn = match btn_str {
                "right" => MouseButton::Right,
                "middle" => MouseButton::Middle,
                _ => MouseButton::Left,
            };
            let count = req.count.unwrap_or(1).clamp(1, 3);
            if coord.validate().is_ok() {
                let click_label = match (btn_str, count) {
                    ("right", _) => "Right Click",
                    ("middle", _) => "Middle Click",
                    (_, 2) => "Double Click",
                    (_, 3) => "Triple Click",
                    _ => "Click",
                };
                emit_overlay(
                    ctx,
                    ActionOverlayEvent {
                        id: next_overlay_id("click"),
                        kind: "click".into(),
                        display_id: Some(target_disp.clone()),
                        nx: Some(nx),
                        ny: Some(ny),
                        label: click_label.into(),
                        detail: req.target_app.clone(),
                        button: Some(btn_str.into()),
                        count: Some(count),
                        delta_x: None,
                        delta_y: None,
                        duration_ms: 1500,
                        timestamp: now_unix_ms(),
                    },
                );
            }
            ctx.kill_switch.arm_for_acting();
            let res = ctx.platform.click(&coord, btn, count);
            ctx.kill_switch.disarm_when_idle();
            match res {
                Ok(()) => {
                    if let Ok(pos) = ctx.platform.get_cursor_position() {
                        ctx.takeover.record_ai_cursor(pos);
                    }
                    HostDesktopActionResponse::ok_text(format!(
                        "Clicked ({nx:.3}, {ny:.3}) on display \"{target_disp}\" count={count}"
                    ))
                }
                Err(e) => format_platform_err(e),
            }
        }
        "type" => {
            let text = req.text.unwrap_or_default();
            if text.is_empty() {
                return HostDesktopActionResponse::err_text(
                    "invalid_params",
                    "type requires non-empty text.",
                );
            }
            if let Err((code, msg)) = ensure_safe_for_injection(ctx, req.target_app.as_deref()) {
                return HostDesktopActionResponse::err_text(code, msg);
            }
            ctx.kill_switch.arm_for_acting();
            let char_count = text.chars().count();
            let res = ctx.platform.type_text(&text);
            ctx.kill_switch.disarm_when_idle();
            match res {
                Ok(()) => {
                    let target_disp = resolve_action_display_id(
                        ctx,
                        req.display_id.as_deref(),
                        req.target_app.as_deref(),
                    );
                    // Never expose raw typed plaintext in the screen overlay (privacy guard)
                    emit_overlay(
                        ctx,
                        ActionOverlayEvent {
                            id: next_overlay_id("type"),
                            kind: "type".into(),
                            display_id: Some(target_disp),
                            nx: None,
                            ny: None,
                            label: format!("{char_count} chars"),
                            detail: req.target_app.clone(),
                            button: None,
                            count: None,
                            delta_x: None,
                            delta_y: None,
                            duration_ms: 1350,
                            timestamp: now_unix_ms(),
                        },
                    );
                    HostDesktopActionResponse::ok_text(format!(
                        "Typed {char_count} characters into active window."
                    ))
                }
                Err(e) => format_platform_err(e),
            }
        }
        "hotkey" => {
            let key = req.key.unwrap_or_default();
            if key.trim().is_empty() {
                return HostDesktopActionResponse::err_text(
                    "invalid_params",
                    "hotkey requires key name (e.g. 'c', 'return', 'space').",
                );
            }
            if let Err((code, msg)) = ensure_safe_for_injection(ctx, req.target_app.as_deref()) {
                return HostDesktopActionResponse::err_text(code, msg);
            }
            ctx.kill_switch.arm_for_acting();
            let res = ctx.platform.press_hotkey(&req.modifiers, &key);
            ctx.kill_switch.disarm_when_idle();
            match res {
                Ok(()) => {
                    if ctx.platform.platform_name() != "mock" {
                        std::thread::sleep(std::time::Duration::from_millis(180));
                    }
                    let target_disp = resolve_action_display_id(
                        ctx,
                        req.display_id.as_deref(),
                        req.target_app.as_deref(),
                    );
                    emit_overlay(
                        ctx,
                        ActionOverlayEvent {
                            id: next_overlay_id("hotkey"),
                            kind: "hotkey".into(),
                            display_id: Some(target_disp),
                            nx: None,
                            ny: None,
                            label: format_hotkey_display(&req.modifiers, &key),
                            detail: req.target_app.clone(),
                            button: None,
                            count: None,
                            delta_x: None,
                            delta_y: None,
                            duration_ms: 1450,
                            timestamp: now_unix_ms(),
                        },
                    );
                    HostDesktopActionResponse::ok_text(format!(
                        "Pressed hotkey: {}{}",
                        if req.modifiers.is_empty() {
                            String::new()
                        } else {
                            format!("{}+", req.modifiers.join("+"))
                        },
                        key
                    ))
                }
                Err(e) => format_platform_err(e),
            }
        }
        "scroll" => {
            if let Err((code, msg)) = ensure_safe_for_injection(ctx, req.target_app.as_deref()) {
                return HostDesktopActionResponse::err_text(code, msg);
            }
            let target_disp = resolve_action_display_id(
                ctx,
                req.display_id.as_deref(),
                req.target_app.as_deref(),
            );
            remember_display_id(ctx, &target_disp);
            let coord = match (req.nx, req.ny) {
                (Some(nx), Some(ny)) => Some(DisplayNormalizedCoord {
                    display_id: target_disp.clone(),
                    nx,
                    ny,
                }),
                _ => None,
            };
            let dx = req.delta_x.unwrap_or(0);
            let dy = req.delta_y.unwrap_or(-5);
            emit_overlay(
                ctx,
                ActionOverlayEvent {
                    id: next_overlay_id("scroll"),
                    kind: "scroll".into(),
                    display_id: Some(target_disp),
                    nx: req.nx.map(|v| v.clamp(0.0, 1.0)),
                    ny: req.ny.map(|v| v.clamp(0.0, 1.0)),
                    label: if dy < 0 {
                        "Scroll Down".into()
                    } else if dy > 0 {
                        "Scroll Up".into()
                    } else if dx < 0 {
                        "Scroll Left".into()
                    } else {
                        "Scroll Right".into()
                    },
                    detail: req.target_app.clone(),
                    button: None,
                    count: None,
                    delta_x: Some(dx),
                    delta_y: Some(dy),
                    duration_ms: 1200,
                    timestamp: now_unix_ms(),
                },
            );
            ctx.kill_switch.arm_for_acting();
            let res = ctx.platform.scroll(coord.as_ref(), dx, dy);
            ctx.kill_switch.disarm_when_idle();
            match res {
                Ok(()) => {
                    if let Ok(pos) = ctx.platform.get_cursor_position() {
                        ctx.takeover.record_ai_cursor(pos);
                    }
                    HostDesktopActionResponse::ok_text(format!("Scrolled dx={dx}, dy={dy}"))
                }
                Err(e) => format_platform_err(e),
            }
        }
        other => HostDesktopActionResponse::err_text(
            "unknown_action",
            format!("Unsupported host desktop action: {other}"),
        ),
    }
}

async fn write_http_response(stream: &mut TcpStream, status: u16, reason: &str, body: &str) {
    let resp = format!(
        "HTTP/1.1 {status} {reason}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    let _ = stream.write_all(resp.as_bytes()).await;
}

async fn handle_connection(mut stream: TcpStream, ctx: Arc<HostBridgeContext>) {
    let mut buf = Vec::with_capacity(4096);
    let mut temp = [0u8; 4096];
    let header_end = loop {
        match stream.read(&mut temp).await {
            Ok(0) | Err(_) => return,
            Ok(n) => {
                buf.extend_from_slice(&temp[..n]);
                if let Some(pos) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
                    break pos + 4;
                }
                if buf.len() > 16 * 1024 {
                    write_http_response(&mut stream, 431, "Headers Too Large", r#"{"ok":false}"#)
                        .await;
                    return;
                }
            }
        }
    };

    let header_str = String::from_utf8_lossy(&buf[..header_end]);
    let mut lines = header_str.lines();
    let request_line = lines.next().unwrap_or("");
    let mut parts = request_line.split_whitespace();
    let method = parts.next().unwrap_or("");
    let path = parts.next().unwrap_or("");

    let mut auth_header = String::new();
    let mut content_len: usize = 0;
    for line in lines {
        if let Some((k, v)) = line.split_once(':') {
            let key = k.trim().to_ascii_lowercase();
            if key == "authorization" {
                auth_header = v.trim().to_string();
            } else if key == "content-length" {
                content_len = v.trim().parse::<usize>().unwrap_or(0);
            }
        }
    }

    let token = auth_header.strip_prefix("Bearer ").unwrap_or("").trim();
    if !constant_time_eq(&ctx.session_token, token) {
        write_http_response(
            &mut stream,
            401,
            "Unauthorized",
            r#"{"ok":false,"output":"Unauthorized host bridge token"}"#,
        )
        .await;
        return;
    }

    if method != "POST" || path != "/internal/desktop/action" {
        write_http_response(
            &mut stream,
            404,
            "Not Found",
            r#"{"ok":false,"output":"Not found"}"#,
        )
        .await;
        return;
    }

    if content_len > MAX_BODY_BYTES {
        write_http_response(
            &mut stream,
            413,
            "Payload Too Large",
            r#"{"ok":false,"output":"Body too large"}"#,
        )
        .await;
        return;
    }

    while buf.len() < header_end + content_len {
        match stream.read(&mut temp).await {
            Ok(0) | Err(_) => break,
            Ok(n) => buf.extend_from_slice(&temp[..n]),
        }
    }

    let body_bytes = &buf[header_end..(header_end + content_len).min(buf.len())];
    let parsed: Result<HostDesktopActionRequest, _> = serde_json::from_slice(body_bytes);
    match parsed {
        Ok(req) => {
            let ctx_clone = ctx.clone();
            let result = tokio::task::spawn_blocking(move || execute_host_action(&ctx_clone, req))
                .await
                .unwrap_or_else(|e| {
                    HostDesktopActionResponse::err_text(
                        "internal",
                        format!("Host bridge worker panicked: {e}"),
                    )
                });
            let json = serde_json::to_string(&result).unwrap_or_else(|_| r#"{"ok":false}"#.into());
            write_http_response(&mut stream, 200, "OK", &json).await;
        }
        Err(err) => {
            let payload = serde_json::json!({
                "ok": false,
                "errorCode": "invalid_json",
                "output": format!("Invalid desktop action payload: {err}")
            });
            write_http_response(&mut stream, 400, "Bad Request", &payload.to_string()).await;
        }
    }
}

/// Spawns the loopback-only authenticated Rust Host Desktop Bridge bound strictly
/// to `127.0.0.1:0`, returning its base URL (e.g. `http://127.0.0.1:54321`).
pub async fn spawn_host_bridge(ctx: Arc<HostBridgeContext>) -> Result<String, String> {
    let listener = TcpListener::bind("127.0.0.1:0")
        .await
        .map_err(|e| format!("Failed binding host desktop bridge on 127.0.0.1: {e}"))?;
    let addr = listener
        .local_addr()
        .map_err(|e| format!("Failed reading host bridge addr: {e}"))?;

    tokio::spawn(async move {
        loop {
            if let Ok((stream, _peer)) = listener.accept().await {
                let c = ctx.clone();
                tokio::spawn(async move {
                    handle_connection(stream, c).await;
                });
            }
        }
    });

    Ok(format!("http://127.0.0.1:{}", addr.port()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::platform::mock::MockPlatform;
    use crate::platform::traits::ForegroundAppInfo;

    fn make_ctx(fg: ForegroundAppInfo) -> Arc<HostBridgeContext> {
        Arc::new(HostBridgeContext {
            platform: Arc::new(MockPlatform::new(fg)),
            kill_switch: Arc::new(KillSwitch::new()),
            config: Arc::new(RwLock::new(MingorConfig::default())),
            session_token: "a".repeat(64),
            takeover: Arc::new(TakeoverGuard::new()),
            on_overlay_event: None,
            last_perceived_display_id: RwLock::new("main".into()),
        })
    }

    #[test]
    fn takeover_guard_detects_manual_mouse_movement() {
        let guard = TakeoverGuard::new();
        guard.record_ai_cursor((500.0, 500.0));
        // Small jitter within 28px is tolerated
        assert!(guard.check_for_user_takeover((510.0, 505.0)).is_ok());
        // Manual user move > 28px immediately yields control
        assert!(matches!(
            guard.check_for_user_takeover((620.0, 500.0)),
            Err(PlatformError::UserTakeoverDetected)
        ));
    }

    #[test]
    fn host_bridge_blocks_injection_when_kill_switch_or_privacy_blacklist_active() {
        let ctx = make_ctx(ForegroundAppInfo {
            app_id: "com.apple.Safari".into(),
            app_name: "Safari".into(),
            window_title: "Docs".into(),
            is_mingor_self: false,
            pid: 100,
        });

        ctx.kill_switch.trigger_emergency_stop();
        let res = execute_host_action(
            &ctx,
            HostDesktopActionRequest {
                action: "click".into(),
                nx: Some(0.5),
                ny: Some(0.5),
                ..Default::default()
            },
        );
        assert!(!res.ok);
        assert_eq!(res.error_code.as_deref(), Some("kill_switch"));

        let locked_ctx = make_ctx(ForegroundAppInfo {
            app_id: "com.1password.1password".into(),
            app_name: "1Password".into(),
            window_title: "Vault".into(),
            is_mingor_self: false,
            pid: 200,
        });
        let priv_res = execute_host_action(
            &locked_ctx,
            HostDesktopActionRequest {
                action: "inspect_ui".into(),
                ..Default::default()
            },
        );
        assert!(!priv_res.ok);
        assert_eq!(priv_res.error_code.as_deref(), Some("privacy_locked"));

        let ocr_blocked = execute_host_action(
            &locked_ctx,
            HostDesktopActionRequest {
                action: "ocr_screen".into(),
                ..Default::default()
            },
        );
        assert!(!ocr_blocked.ok);
        assert_eq!(ocr_blocked.error_code.as_deref(), Some("privacy_locked"));

        let shot_blocked = execute_host_action(
            &locked_ctx,
            HostDesktopActionRequest {
                action: "screenshot".into(),
                ..Default::default()
            },
        );
        assert!(!shot_blocked.ok);
        assert_eq!(shot_blocked.error_code.as_deref(), Some("privacy_locked"));

        let launch_blocked = execute_host_action(
            &locked_ctx,
            HostDesktopActionRequest {
                action: "launch_app".into(),
                app_name: Some("1Password".into()),
                ..Default::default()
            },
        );
        assert!(!launch_blocked.ok);
        assert_eq!(launch_blocked.error_code.as_deref(), Some("privacy_locked"));

        let focus_kill_blocked = execute_host_action(
            &ctx,
            HostDesktopActionRequest {
                action: "focus_app".into(),
                app_name: Some("Safari".into()),
                ..Default::default()
            },
        );
        assert!(!focus_kill_blocked.ok);
        assert_eq!(
            focus_kill_blocked.error_code.as_deref(),
            Some("kill_switch")
        );
    }

    #[tokio::test]
    async fn host_bridge_enforces_256bit_bearer_auth_on_loopback() {
        let ctx = make_ctx(ForegroundAppInfo {
            app_id: "com.apple.Notes".into(),
            app_name: "Notes".into(),
            window_title: "Todo".into(),
            is_mingor_self: false,
            pid: 300,
        });
        let base_url = spawn_host_bridge(ctx).await.expect("spawn bridge");
        let client = reqwest::Client::new();

        // Missing token -> 401
        let unauth = client
            .post(format!("{base_url}/internal/desktop/action"))
            .json(&serde_json::json!({ "action": "list_windows" }))
            .send()
            .await
            .expect("unauth request");
        assert_eq!(unauth.status().as_u16(), 401);

        // Valid token -> 200 + window list
        let ok = client
            .post(format!("{base_url}/internal/desktop/action"))
            .header("Authorization", format!("Bearer {}", "a".repeat(64)))
            .json(&serde_json::json!({ "action": "list_windows" }))
            .send()
            .await
            .expect("auth request");
        assert_eq!(ok.status().as_u16(), 200);
        let body: serde_json::Value = ok.json().await.expect("json body");
        assert_eq!(body.get("ok").and_then(|v| v.as_bool()), Some(true));
        assert!(body
            .get("output")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .contains("Notes"));
    }

    #[test]
    fn host_bridge_emits_overlay_events_without_leaking_typed_plaintext() {
        let events: Arc<Mutex<Vec<ActionOverlayEvent>>> = Arc::new(Mutex::new(Vec::new()));
        let captured = events.clone();

        let ctx = Arc::new(HostBridgeContext {
            platform: Arc::new(MockPlatform::new(ForegroundAppInfo {
                app_id: "com.apple.Notes".into(),
                app_name: "Notes".into(),
                window_title: "Draft".into(),
                is_mingor_self: false,
                pid: 400,
            })),
            kill_switch: Arc::new(KillSwitch::new()),
            config: Arc::new(RwLock::new(MingorConfig::default())),
            session_token: "b".repeat(64),
            takeover: Arc::new(TakeoverGuard::new()),
            on_overlay_event: Some(Arc::new(move |evt| {
                if let Ok(mut g) = captured.lock() {
                    g.push(evt);
                }
            })),
            last_perceived_display_id: RwLock::new("main".into()),
        });

        let click_res = execute_host_action(
            &ctx,
            HostDesktopActionRequest {
                action: "click".into(),
                target_app: Some("Notes".into()),
                nx: Some(0.42),
                ny: Some(0.68),
                button: Some("left".into()),
                count: Some(2),
                ..Default::default()
            },
        );
        assert!(click_res.ok);

        let hotkey_res = execute_host_action(
            &ctx,
            HostDesktopActionRequest {
                action: "hotkey".into(),
                target_app: Some("Notes".into()),
                modifiers: vec!["cmd".into()],
                key: Some("n".into()),
                ..Default::default()
            },
        );
        assert!(hotkey_res.ok);

        let secret_text = "super-secret-password-999";
        let type_res = execute_host_action(
            &ctx,
            HostDesktopActionRequest {
                action: "type".into(),
                target_app: Some("Notes".into()),
                text: Some(secret_text.into()),
                ..Default::default()
            },
        );
        assert!(type_res.ok);

        // Disable overlay and confirm zero extra events are emitted
        ctx.config.write().unwrap().show_action_overlay = false;
        let _ = execute_host_action(
            &ctx,
            HostDesktopActionRequest {
                action: "click".into(),
                nx: Some(0.2),
                ny: Some(0.2),
                ..Default::default()
            },
        );

        let recorded = events.lock().unwrap();
        assert_eq!(recorded.len(), 3);
        assert_eq!(recorded[0].kind, "click");
        assert_eq!(recorded[0].nx, Some(0.42));
        assert_eq!(recorded[0].ny, Some(0.68));
        assert_eq!(recorded[0].label, "Double Click");

        assert_eq!(recorded[1].kind, "hotkey");
        assert_eq!(recorded[1].label, "⌘ + N");

        assert_eq!(recorded[2].kind, "type");
        assert!(!recorded[2].label.contains(secret_text));
        assert!(recorded[2].label.contains("25 chars"));
    }

    #[test]
    fn multi_monitor_geometry_selects_secondary_and_negative_origin_displays() {
        use crate::platform::traits::{select_display_for_rect, DisplayBoundsInfo};

        let displays = vec![
            DisplayBoundsInfo {
                display_id: "display:left".into(),
                origin_x: -1920.0,
                origin_y: 0.0,
                width: 1920.0,
                height: 1080.0,
                is_main: false,
            },
            DisplayBoundsInfo {
                display_id: "main".into(),
                origin_x: 0.0,
                origin_y: 0.0,
                width: 1512.0,
                height: 982.0,
                is_main: true,
            },
            DisplayBoundsInfo {
                display_id: "display:right".into(),
                origin_x: 1512.0,
                origin_y: 0.0,
                width: 2560.0,
                height: 1440.0,
                is_main: false,
            },
        ];

        // Chrome sitting on left-hand negative-coordinate secondary monitor
        let left_hit = select_display_for_rect(&displays, -1600.0, 120.0, 1200.0, 800.0).unwrap();
        assert_eq!(left_hit.display_id, "display:left");

        // Window straddling main + right display (75% on right display)
        let straddle_hit =
            select_display_for_rect(&displays, 1212.0, 100.0, 1200.0, 800.0).unwrap();
        assert_eq!(straddle_hit.display_id, "display:right");

        // Window on main display
        let main_hit = select_display_for_rect(&displays, 100.0, 80.0, 1000.0, 700.0).unwrap();
        assert_eq!(main_hit.display_id, "main");
    }

    #[test]
    fn open_url_enforces_http_scheme_kill_switch_and_propagates_display_id() {
        let events: Arc<Mutex<Vec<ActionOverlayEvent>>> = Arc::new(Mutex::new(Vec::new()));
        let captured = events.clone();

        let ctx = Arc::new(HostBridgeContext {
            platform: Arc::new(MockPlatform::new(ForegroundAppInfo {
                app_id: "com.google.Chrome".into(),
                app_name: "Google Chrome".into(),
                window_title: "New Tab".into(),
                is_mingor_self: false,
                pid: 512,
            })),
            kill_switch: Arc::new(KillSwitch::new()),
            config: Arc::new(RwLock::new(MingorConfig::default())),
            session_token: "c".repeat(64),
            takeover: Arc::new(TakeoverGuard::new()),
            on_overlay_event: Some(Arc::new(move |evt| {
                if let Ok(mut g) = captured.lock() {
                    g.push(evt);
                }
            })),
            last_perceived_display_id: RwLock::new("display:2".into()),
        });

        // Legal https URL succeeds
        let ok = execute_host_action(
            &ctx,
            HostDesktopActionRequest {
                action: "open_url".into(),
                url: Some("https://www.baidu.com".into()),
                app_name: Some("Google Chrome".into()),
                ..Default::default()
            },
        );
        assert!(ok.ok);
        assert!(ok.output.contains("https://www.baidu.com"));

        // Non-http schemes are rejected
        for bad in [
            "file:///etc/passwd",
            "javascript:alert(1)",
            "data:text/html,hi",
            "https://bad url.com",
        ] {
            let blocked = execute_host_action(
                &ctx,
                HostDesktopActionRequest {
                    action: "open_url".into(),
                    url: Some(bad.into()),
                    ..Default::default()
                },
            );
            assert!(!blocked.ok, "expected rejection for {bad}");
            assert_eq!(blocked.error_code.as_deref(), Some("invalid_url"));
        }

        // Explicit displayId propagates through click & overlay event
        let click_secondary = execute_host_action(
            &ctx,
            HostDesktopActionRequest {
                action: "click".into(),
                nx: Some(0.5),
                ny: Some(0.3),
                display_id: Some("display:2".into()),
                ..Default::default()
            },
        );
        assert!(click_secondary.ok);
        assert!(click_secondary.output.contains("display:2"));
        let recorded = events.lock().unwrap();
        let last_click = recorded.iter().rfind(|e| e.kind == "click").unwrap();
        assert_eq!(last_click.display_id.as_deref(), Some("display:2"));

        // Foreground alias matching works bidirectionally (zh <-> en) so localized
        // macOS window names like "备忘录" match "Notes" and "Google Chrome" matches "谷歌浏览器".
        assert!(foreground_matches_target(
            "Google Chrome",
            "com.google.Chrome",
            "谷歌浏览器"
        ));
        assert!(foreground_matches_target("备忘录", "", "Notes"));
        assert!(foreground_matches_target("访达", "", "Finder"));
        assert!(!foreground_matches_target(
            "Notes",
            "com.apple.Notes",
            "Google Chrome"
        ));
    }
}
