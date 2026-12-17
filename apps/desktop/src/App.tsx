import React, { useState } from "react";
import { isTauriRuntime } from "./bridge";
import { ActionOverlayWindow } from "./windows/ActionOverlayWindow";
import { AmbientStageWindow } from "./windows/AmbientStageWindow";
import { CommandBarWindow } from "./windows/CommandBarWindow";
import { OrbWindow } from "./windows/OrbWindow";
import { PipStageWindow } from "./windows/PipStageWindow";
import { SettingsWindow } from "./windows/SettingsWindow";

type WindowMode =
  | "orb"
  | "command-bar"
  | "pip-stage"
  | "settings"
  | "action-overlay"
  | "ambient-stage";

function resolveInitialWindow(): WindowMode {
  const params = new URLSearchParams(window.location.search);
  const w = params.get("window");
  if (
    w === "command-bar" ||
    w === "settings" ||
    w === "pip-stage" ||
    w === "action-overlay" ||
    w === "ambient-stage" ||
    w === "orb"
  ) {
    return w;
  }
  return "orb";
}

export function App(): React.ReactElement {
  const [windowMode, setWindowMode] = useState<WindowMode>(resolveInitialWindow);
  const inBrowserPreview = !isTauriRuntime();
  const params =
    typeof window !== "undefined"
      ? new URLSearchParams(window.location.search)
      : new URLSearchParams();
  const showDesktopBackdrop =
    inBrowserPreview && params.get("backdrop") === "desktop";
  const showLightBackdrop =
    inBrowserPreview && params.get("backdrop") === "light";
  const hidePreviewChrome = inBrowserPreview && params.get("chrome") === "0";

  return (
    <>
      {showLightBackdrop && (
        <div className="preview-light-backdrop" aria-hidden="true">
          <div className="preview-menubar light">
            <div className="preview-menubar-left">
              <span className="preview-apple"></span>
              <strong>Finder</strong>
              <span>File</span>
              <span>Edit</span>
              <span>View</span>
              <span>Go</span>
              <span>Window</span>
              <span>Help</span>
            </div>
            <div className="preview-menubar-right">
              <span>Wi‑Fi</span>
              <span>100%</span>
              <span>Thu 15:36</span>
            </div>
          </div>

          <div className="preview-light-ribbon one" />
          <div className="preview-light-ribbon two" />
          <div className="preview-light-dock">
            <span className="dock-dot d1" />
            <span className="dock-dot d2" />
            <span className="dock-dot d3" />
            <span className="dock-dot d4" />
            <span className="dock-dot d5" />
          </div>
        </div>
      )}

      {showDesktopBackdrop && (
        <div className="preview-desktop-backdrop" aria-hidden="true">
          <div className="preview-menubar">
            <div className="preview-menubar-left">
              <span className="preview-apple"></span>
              <strong>Google Chrome</strong>
              <span>File</span>
              <span>Edit</span>
              <span>View</span>
              <span>History</span>
              <span>Bookmarks</span>
            </div>
            <div className="preview-menubar-right">
              <span>Wi‑Fi</span>
              <span>100%</span>
              <span>Thu 15:14</span>
            </div>
          </div>

          <div className="preview-mock-browser">
            <div className="preview-browser-tabs">
              <div className="preview-traffic-lights">
                <i className="tl-red" />
                <i className="tl-yellow" />
                <i className="tl-green" />
              </div>
              <div className="preview-tab active">
                OpenMingor / mingor — GitHub
              </div>
              <div className="preview-tab">网易云音乐 · 每日推荐</div>
              <div className="preview-tab">Mail — 收件箱 (3)</div>
            </div>
            <div className="preview-browser-urlbar">
              <span>←</span>
              <span>→</span>
              <span>↻</span>
              <div className="preview-url-pill">
                github.com/OpenMingor/mingor
              </div>
            </div>
            <div className="preview-browser-content">
              <div className="preview-gh-header">
                <div className="preview-gh-title">
                  OpenMingor / <strong>mingor</strong>
                  <span className="preview-gh-badge">Public · Apache-2.0</span>
                </div>
                <div className="preview-gh-stats">
                  <span>★ 2.4k</span>
                  <span>Fork 318</span>
                </div>
              </div>
              <p className="preview-gh-desc">
                Cross-platform ambient desktop AI copilot with native OS Vision OCR,
                primary browser control, zero-Python runtime, and Jarvis-style spatial HUD.
              </p>
              <div className="preview-gh-grid">
                <div className="preview-gh-card">
                  <div className="preview-gh-card-title">apps/desktop</div>
                  <div className="preview-gh-card-sub">
                    Tauri v2 · Rust macOS/Windows Platform · React Ambient Stage
                  </div>
                </div>
                <div className="preview-gh-card">
                  <div className="preview-gh-card-title">packages/agent-core</div>
                  <div className="preview-gh-card-sub">
                    Tool-First Loop · OpenAI Responses · MCP Pool · Skill Cache
                  </div>
                </div>
                <div className="preview-gh-card">
                  <div className="preview-gh-card-title">packages/security-guard</div>
                  <div className="preview-gh-card-sub">
                    3-Tier Policy · Unforgeable Hard Confirm · Untrusted Data Isolation
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {inBrowserPreview && !hidePreviewChrome && (
        <div className="browser-preview-switcher">
          <span>浏览器预览模式：</span>
          {(
            [
              "orb",
              "ambient-stage",
              "command-bar",
              "pip-stage",
              "settings",
              "action-overlay",
            ] as const
          ).map((m) => (
            <button
              key={m}
              type="button"
              className={`mini-btn ${windowMode === m ? "active" : ""}`}
              onClick={() => setWindowMode(m)}
            >
              {m}
            </button>
          ))}
        </div>
      )}

      {windowMode === "orb" && <OrbWindow />}
      {windowMode === "ambient-stage" && <AmbientStageWindow />}
      {windowMode === "command-bar" && <CommandBarWindow />}
      {windowMode === "pip-stage" && <PipStageWindow />}
      {windowMode === "settings" && <SettingsWindow />}
      {windowMode === "action-overlay" && <ActionOverlayWindow />}
    </>
  );
}
