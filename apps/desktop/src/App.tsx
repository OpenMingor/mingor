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

  return (
    <>
      {inBrowserPreview && (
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
