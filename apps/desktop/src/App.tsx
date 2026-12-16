import React, { useEffect, useMemo, useRef, useState } from "react";
import { createDefaultOrbRegistry } from "@mingor/orb-engine";
import { ActionSecurityGuard } from "@mingor/security-guard";
import {
  createDefaultConfig,
  type ExecutionMode,
  type MingorConfig,
  type OrbState,
  type OutputMode,
} from "@mingor/shared";

const STATES: Array<{ id: OrbState; label: string }> = [
  { id: "idle", label: "待机" },
  { id: "listening", label: "聆听" },
  { id: "thinking", label: "思考" },
  { id: "acting", label: "执行" },
  { id: "waiting_approval", label: "待审批" },
  { id: "privacy_locked", label: "隐私锁" },
];

const EXEC_MODES: Array<{ id: ExecutionMode; label: string }> = [
  { id: "auto", label: "Agent 自动切换" },
  { id: "host_native", label: "本机原生操控" },
  { id: "virtual_stage", label: "虚拟小窗操控" },
];

const OUTPUT_MODES: Array<{ id: OutputMode; label: string }> = [
  { id: "smart_follow", label: "智能跟随" },
  { id: "voice_first", label: "语音优先" },
  { id: "silent_hud", label: "静音浮窗" },
];

export function App(): React.ReactElement {
  const registry = useMemo(() => createDefaultOrbRegistry(), []);
  const guard = useMemo(() => new ActionSecurityGuard(), []);

  const [config, setConfig] = useState<MingorConfig>(() => createDefaultConfig());
  const [orbState, setOrbState] = useState<OrbState>("idle");
  const [commandText, setCommandText] = useState("");
  const [pastedImages, setPastedImages] = useState<number>(0);
  const [hudMessage, setHudMessage] = useState<string>(
    "你好，我是 Mingor（明哥）0-Key 体验态。点击极光球切换聆听，或直接输入指令与粘贴截图测试。",
  );

  const orbHostRef = useRef<HTMLDivElement | null>(null);
  const pointerOffsetRef = useRef<[number, number]>([0, 0]);
  const orbStateRef = useRef<OrbState>(orbState);
  orbStateRef.current = orbState;

  useEffect(() => {
    const host = orbHostRef.current;
    if (!host) return;

    const theme = registry.create(config.orbThemeId);
    theme.mount(host);
    const dpr = window.devicePixelRatio || 1;
    theme.resize(host.clientWidth || 164, host.clientHeight || 164, dpr);

    let rafId = 0;
    const render = (ts: number) => {
      const state = orbStateRef.current;
      const simulatedAmp =
        state === "listening"
          ? 0.48 + 0.32 * Math.abs(Math.sin(ts * 0.008))
          : state === "thinking" || state === "acting"
            ? 0.25 + 0.15 * Math.abs(Math.sin(ts * 0.005))
            : 0.06;

      theme.update({
        timestamp: ts,
        state,
        audioAmplitude: simulatedAmp,
        bands: [
          simulatedAmp,
          simulatedAmp * 0.75,
          simulatedAmp * 0.55,
        ],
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

  const demoApproval = useMemo(() => {
    if (orbState !== "waiting_approval") return null;
    return guard.evaluate({
      actionId: "demo-act-1",
      toolName: "fs.delete_file",
      params: {
        path: "~/Documents/draft-report.docx",
        mode: "move_to_trash",
      },
      modelSummary: "移除重复草稿文档",
    }).approvalRequest;
  }, [guard, orbState]);

  const handleSubmitCommand = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = commandText.trim();
    if (!trimmed && pastedImages === 0) return;

    const channelLabel =
      config.outputMode === "voice_first" ? "语音播报" : "静默浮窗";
    setOrbState("thinking");
    setHudMessage(
      `已接收静默指令「${trimmed || "图片分析"}」（附带 ${pastedImages} 张截图）→ 执行模式: ${config.executionMode}，输出通道: ${channelLabel}。`,
    );
    setCommandText("");
    setPastedImages(0);
    window.setTimeout(() => setOrbState("idle"), 1400);
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const hasImage = Array.from(e.clipboardData.items).some((item) =>
      item.type.startsWith("image/"),
    );
    if (hasImage) {
      setPastedImages((n) => n + 1);
      setHudMessage("已从剪贴板附带 1 张截图，可继续输入指令并回车发送。");
    }
  };

  const themes = registry.list();

  return (
    <div className="stage">
      <div className="drag-bar" data-tauri-drag-region>
        <strong>Mingor · 明哥</strong>
        <span className="badge">OpenMingor v0.1</span>
      </div>

      <div
        className="orb-shell"
        ref={orbHostRef}
        onClick={() =>
          setOrbState((prev) => (prev === "listening" ? "idle" : "listening"))
        }
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
          const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
          pointerOffsetRef.current = [nx, -ny];
        }}
        onMouseLeave={() => {
          pointerOffsetRef.current = [0, 0];
        }}
        title="点击切换聆听 / 待机"
      />

      {demoApproval ? (
        <div className="approval-card">
          <div>
            <strong>敏感动作审批（原始机械参数硬展示）</strong> · 工具:{" "}
            <code>{demoApproval.toolName}</code>
          </div>
          <pre>{JSON.stringify(demoApproval.rawMechanicalParams, null, 2)}</pre>
          <div className="chip-row" style={{ marginTop: 8 }}>
            <button
              type="button"
              className="chip active"
              onClick={() => {
                setOrbState("acting");
                setHudMessage("用户已确认原始机械参数，继续安全执行。");
              }}
            >
              确认放行
            </button>
            <button
              type="button"
              className="chip danger"
              onClick={() => {
                setOrbState("idle");
                setHudMessage("已拒绝该操作，任务安全终止。");
              }}
            >
              取消拦截
            </button>
          </div>
        </div>
      ) : (
        <div className="hud-bubble">{hudMessage}</div>
      )}

      <form className="command-box" onSubmit={handleSubmitCommand}>
        <input
          className="command-input"
          value={commandText}
          onChange={(e) => setCommandText(e.target.value)}
          onPaste={handlePaste}
          placeholder={
            pastedImages > 0
              ? `已附带 ${pastedImages} 张图片，输入指令回车...`
              : "静默快捷指令（支持直接 Cmd/Ctrl+V 粘贴截图）..."
          }
        />
        <button type="submit" className="chip active">
          发送
        </button>
      </form>

      <div className="section-label">
        <span>极光球状态预览</span>
        <span>皮肤切换</span>
      </div>
      <div className="chip-row">
        {STATES.map((s) => (
          <button
            key={s.id}
            type="button"
            className={`chip ${orbState === s.id ? "active" : ""}`}
            onClick={() => setOrbState(s.id)}
          >
            {s.label}
          </button>
        ))}
        {themes.map((t) => (
          <button
            key={t.id}
            type="button"
            className={`chip ${config.orbThemeId === t.id ? "active" : ""}`}
            onClick={() => setConfig((c) => ({ ...c, orbThemeId: t.id }))}
          >
            {t.name}
          </button>
        ))}
      </div>

      <div className="section-label">
        <span>电脑操控模式</span>
        <span>输出模式</span>
      </div>
      <div className="chip-row">
        {EXEC_MODES.map((m) => (
          <button
            key={m.id}
            type="button"
            className={`chip ${config.executionMode === m.id ? "active" : ""}`}
            onClick={() => setConfig((c) => ({ ...c, executionMode: m.id }))}
          >
            {m.label}
          </button>
        ))}
      </div>
      <div className="chip-row">
        {OUTPUT_MODES.map((m) => (
          <button
            key={m.id}
            type="button"
            className={`chip ${config.outputMode === m.id ? "active" : ""}`}
            onClick={() => setConfig((c) => ({ ...c, outputMode: m.id }))}
          >
            {m.label}
          </button>
        ))}
        <button
          type="button"
          className="chip danger"
          onClick={() => {
            setOrbState("idle");
            setHudMessage("已触发硬件级急停（Kill Switch），所有操控动作已熔断。");
          }}
        >
          急停 (2×ESC)
        </button>
      </div>
    </div>
  );
}
