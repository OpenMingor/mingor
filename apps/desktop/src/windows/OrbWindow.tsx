import React, { useEffect, useMemo, useRef, useState } from "react";
import { createDefaultOrbRegistry } from "@mingor/orb-engine";
import {
  createDefaultConfig,
  type ChatStreamEvent,
  type MingorConfig,
  type OrbState,
} from "@mingor/shared";
import {
  listenChatStream,
  listenConfigUpdated,
  listenHudNotice,
  listenOrbState,
  loadAppConfig,
  openDesktopWindow,
  saveAppConfig,
  toggleCommandBar,
  triggerEmergencyStop,
} from "../bridge";

export function OrbWindow(): React.ReactElement {
  const registry = useMemo(() => createDefaultOrbRegistry(), []);
  const [config, setConfig] = useState<MingorConfig>(() => createDefaultConfig());
  const [orbState, setOrbState] = useState<OrbState>("idle");
  const [hudText, setHudText] = useState<string>("");
  const [hudMeta, setHudMeta] = useState<string>("");
  const [hudPinned, setHudPinned] = useState(false);
  const [showHud, setShowHud] = useState(false);

  const orbHostRef = useRef<HTMLDivElement | null>(null);
  const pointerOffsetRef = useRef<[number, number]>([0, 0]);
  const orbStateRef = useRef<OrbState>(orbState);
  orbStateRef.current = orbState;

  useEffect(() => {
    void loadAppConfig().then(setConfig).catch(() => {});

    const unlisteners: Array<() => void> = [];
    void listenConfigUpdated((cfg) => setConfig(cfg)).then((fn) =>
      unlisteners.push(fn),
    );
    void listenOrbState((st) => setOrbState(st)).then((fn) =>
      unlisteners.push(fn),
    );
    void listenHudNotice((msg) => {
      setHudText(msg);
      setHudMeta("系统安全通知");
      setShowHud(true);
    }).then((fn) => unlisteners.push(fn));

    void listenChatStream((evt: ChatStreamEvent) => {
      if (evt.type === "route") {
        setHudText("");
        setHudMeta(`${evt.providerUsed}/${evt.modelUsed} · ${evt.target}`);
        setShowHud(true);
      } else if (evt.type === "delta") {
        setHudText((prev) => prev + evt.text);
        setShowHud(true);
      } else if (evt.type === "usage") {
        setHudMeta(
          (prev) =>
            `${prev} · ${evt.inputTokens + evt.outputTokens} tok (cache ${evt.cachedInputTokens})`,
        );
      } else if (evt.type === "error") {
        setHudText((prev) => `${prev ? `${prev}\n` : ""}错误: ${evt.message}`);
        setShowHud(true);
      }
    }).then((fn) => unlisteners.push(fn));

    return () => {
      for (const fn of unlisteners) fn();
    };
  }, []);

  useEffect(() => {
    const host = orbHostRef.current;
    if (!host) return;

    const theme = registry.create(config.orbThemeId);
    theme.mount(host);
    const dpr = window.devicePixelRatio || 1;
    theme.resize(host.clientWidth || 156, host.clientHeight || 156, dpr);

    let rafId = 0;
    const render = (ts: number) => {
      const state = orbStateRef.current;
      const amp =
        state === "listening"
          ? 0.45 + 0.32 * Math.abs(Math.sin(ts * 0.008))
          : state === "thinking" || state === "acting"
            ? 0.24 + 0.14 * Math.abs(Math.sin(ts * 0.005))
            : 0.06;

      theme.update({
        timestamp: ts,
        state,
        audioAmplitude: amp,
        bands: [amp, amp * 0.72, amp * 0.52],
        progress: state === "acting" ? (ts * 0.00025) % 1 : undefined,
        pointerOffset: pointerOffsetRef.current,
        colorScheme: "dark",
      });
      rafId = requestAnimationFrame(render);
    };
    rafId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(rafId);
      theme.unmount();
    };
  }, [config.orbThemeId, registry]);

  const toggleSilentMode = async () => {
    const nextOutput =
      config.outputMode === "silent_hud" ? "smart_follow" : "silent_hud";
    const updated = await saveAppConfig({ ...config, outputMode: nextOutput });
    setConfig(updated);
    setHudMeta("输出模式已切换");
    setHudText(
      nextOutput === "silent_hud"
        ? "已开启「纯浮窗静音模式」，办公室完全不发声。"
        : "已恢复「智能跟随输出模式」。",
    );
    setShowHud(true);
  };

  return (
    <div className="orb-window">
      {showHud && (
        <div className="floating-hud">
          <div className="floating-hud-header">
            <span className="hud-meta">{hudMeta || "Mingor · 明哥"}</span>
            <div className="hud-actions">
              <button
                type="button"
                className={`mini-btn ${hudPinned ? "active" : ""}`}
                onClick={() => setHudPinned((v) => !v)}
                title="固定浮窗"
              >
                {hudPinned ? "已固定" : "固定"}
              </button>
              <button
                type="button"
                className="mini-btn"
                onClick={() => navigator.clipboard?.writeText(hudText)}
                title="复制回复"
              >
                复制
              </button>
              {!hudPinned && (
                <button
                  type="button"
                  className="mini-btn"
                  onClick={() => setShowHud(false)}
                  title="收起气泡"
                >
                  ×
                </button>
              )}
            </div>
          </div>
          <div className="floating-hud-body">{hudText || "..."}</div>
        </div>
      )}

      <div className="orb-center-area" data-tauri-drag-region>
        <div
          className="orb-canvas-host"
          ref={orbHostRef}
          onClick={() =>
            setOrbState((prev) => (prev === "listening" ? "idle" : "listening"))
          }
          onDoubleClick={() => void toggleCommandBar()}
          onMouseMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
            const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
            pointerOffsetRef.current = [nx, -ny];
          }}
          onMouseLeave={() => {
            pointerOffsetRef.current = [0, 0];
          }}
          title="单击切换聆听 · 双击唤出快捷指令窗 · 拖动边缘移动"
        />
      </div>

      <div className="orb-dock" data-tauri-drag-region>
        <button
          type="button"
          className="dock-btn"
          onClick={() => void toggleCommandBar()}
          title="全局快捷键 Cmd/Ctrl + Shift + Space"
        >
          指令
        </button>
        <button
          type="button"
          className={`dock-btn ${config.outputMode === "silent_hud" ? "active" : ""}`}
          onClick={() => void toggleSilentMode()}
          title="一键切换静音办公浮窗"
        >
          {config.outputMode === "silent_hud" ? "静音中" : "语音/跟随"}
        </button>
        <button
          type="button"
          className="dock-btn"
          onClick={() => void openDesktopWindow("settings")}
        >
          设置
        </button>
        <button
          type="button"
          className="dock-btn danger"
          onClick={() => void triggerEmergencyStop()}
          title="硬件级急停（2×ESC）"
        >
          急停
        </button>
      </div>
    </div>
  );
}
