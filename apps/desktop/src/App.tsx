import React, { useState } from "react";
import { isTauriRuntime } from "./bridge";
import { CommandBarWindow } from "./windows/CommandBarWindow";
import { OrbWindow } from "./windows/OrbWindow";
import { SettingsWindow } from "./windows/SettingsWindow";

type WindowMode = "orb" | "command-bar" | "settings";

function resolveInitialWindow(): WindowMode {
  const params = new URLSearchParams(window.location.search);
  const w = params.get("window");
  if (w === "command-bar" || w === "settings" || w === "orb") {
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
          {(["orb", "command-bar", "settings"] as const).map((m) => (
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
      {windowMode === "command-bar" && <CommandBarWindow />}
      {windowMode === "settings" && <SettingsWindow />}
    </>
  );
}
