import React, { useEffect, useMemo, useState } from "react";
import {
  createDefaultConfig,
  type MingorConfig,
  type PipControlState,
  type PrunedDomSnapshot,
} from "@mingor/shared";
import { getMessages } from "../i18n";
import {
  hideDesktopWindow,
  listenConfigUpdated,
  listenPipFrame,
  loadAppConfig,
  pipCaptureSnapshot,
  pipNavigate,
  pipSendInput,
  pipSetTakeover,
  pipStart,
  pipStop,
  saveSkill,
} from "../bridge";

export function PipStageWindow(): React.ReactElement {
  const [config, setConfig] = useState<MingorConfig>(() => createDefaultConfig());
  const [pipState, setPipState] = useState<PipControlState>("closed");
  const [urlInput, setUrlInput] = useState("https://example.com");
  const [currentUrl, setCurrentUrl] = useState("about:blank");
  const [frameB64, setFrameB64] = useState<string>("");
  const [statusMsg, setStatusMsg] = useState<string>("");
  const [snapshot, setSnapshot] = useState<PrunedDomSnapshot | null>(null);
  const [showSnapshot, setShowSnapshot] = useState(false);

  const msg = useMemo(() => getMessages(config.language), [config.language]);

  useEffect(() => {
    void loadAppConfig().then(setConfig).catch(() => {});
    let unlistenCfg: (() => void) | null = null;
    void listenConfigUpdated(setConfig).then((fn) => {
      unlistenCfg = fn;
    });
    let unlisten: (() => void) | null = null;
    void listenPipFrame((evt) => {
      setPipState(evt.state);
      if (evt.url) {
        setCurrentUrl(evt.url);
        setUrlInput(evt.url);
      }
      if (evt.jpegBase64) {
        setFrameB64(evt.jpegBase64);
      }
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      unlisten?.();
      unlistenCfg?.();
    };
  }, []);

  const isTakeover = pipState === "user_takeover";

  const handleStartOrNavigate = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const target = urlInput.trim() || "https://example.com";
    setStatusMsg(`正在加载 ${target}...`);
    try {
      if (pipState === "closed") {
        const res = await pipStart(target);
        if (res.error) {
          setStatusMsg(`启动失败: ${res.error}`);
        } else {
          setPipState("agent_running");
          setStatusMsg("虚拟小窗运行中（持久化 AI 专属身份，不干扰主屏鼠标）");
        }
      } else {
        await pipNavigate(target);
        setStatusMsg(`已导航至 ${target}`);
      }
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const handleToggleTakeover = async () => {
    if (pipState === "closed") return;
    const next = !isTakeover;
    await pipSetTakeover(next);
    setPipState(next ? "user_takeover" : "agent_running");
    setStatusMsg(
      next
        ? "人工接管已开启：直接点击下方画面或敲键盘完成扫码登录 / 验证码，完成后点击「交回 Agent」"
        : "已交回 Agent 继续后台自动执行",
    );
  };

  const handleViewportClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!isTakeover) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    void pipSendInput({
      kind: "click",
      nx,
      ny,
      button: "left",
      clickCount: 1,
    });
  };

  const handleViewportWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!isTakeover) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    void pipSendInput({
      kind: "wheel",
      nx,
      ny,
      deltaX: e.deltaX,
      deltaY: e.deltaY,
    });
  };

  const handleViewportKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!isTakeover) return;
    e.preventDefault();
    if (e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) {
      void pipSendInput({ kind: "type_text", text: e.key });
    } else {
      void pipSendInput({ kind: "key", key: e.key, code: e.code });
    }
  };

  const handleCaptureDom = async () => {
    try {
      const snap = await pipCaptureSnapshot();
      if (snap) {
        setSnapshot(snap);
        setShowSnapshot(true);
        setStatusMsg(
          `DOM 剪枝完成：${snap.nodes.length} 个交互节点（约 ${snap.estimatedTokens} Token）`,
        );
      }
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const handleSaveAsSkill = async () => {
    if (!currentUrl || currentUrl === "about:blank") return;
    const host = currentUrl.replace(/^https?:\/\//, "").split("/")[0] ?? "web";
    await saveSkill({
      id: `skill-${Date.now()}`,
      name: `快速打开 ${host}`,
      triggerPhrases: [`打开 ${host}`, `查 ${host}`],
      description: `在画中画虚拟小窗确定性打开 ${currentUrl}`,
      steps: [{ kind: "browser_navigate", url: currentUrl }],
      createdAt: Date.now(),
      updatedAt: Date.now(),
      replayCount: 0,
    });
    setStatusMsg(`已沉淀为 0-Token 高频技能「快速打开 ${host}」`);
  };

  return (
    <div className={`pip-shell ${isTakeover ? "takeover-active" : ""}`}>
      <div className="pip-header" data-tauri-drag-region>
        <div className="pip-status-group">
          <span className={`pip-dot ${pipState}`} />
          <span className="pip-title">
            {isTakeover
              ? msg.pip.titleTakeover
              : pipState === "agent_running"
                ? msg.pip.titleRunning
                : msg.pip.titleClosed}
          </span>
        </div>
        <div className="pip-controls">
          <button
            type="button"
            className={`mini-btn ${isTakeover ? "active" : "amber"}`}
            disabled={pipState === "closed"}
            onClick={() => void handleToggleTakeover()}
          >
            {isTakeover ? msg.pip.handBack : msg.pip.takeOver}
          </button>
          <button
            type="button"
            className="mini-btn"
            disabled={pipState === "closed"}
            onClick={() => void handleCaptureDom()}
          >
            {msg.pip.domPrune}
          </button>
          <button
            type="button"
            className="mini-btn"
            disabled={pipState === "closed"}
            onClick={() => void handleSaveAsSkill()}
          >
            {msg.pip.saveSkill}
          </button>
          <button
            type="button"
            className="mini-btn"
            onClick={() => void hideDesktopWindow("pip-stage")}
            title={msg.pip.hide}
          >
            —
          </button>
          <button
            type="button"
            className="mini-btn"
            onClick={() => {
              setPipState("closed");
              setFrameB64("");
              void pipStop();
            }}
            title={msg.pip.close}
          >
            ×
          </button>
        </div>
      </div>

      <form className="pip-address-bar" onSubmit={(e) => void handleStartOrNavigate(e)}>
        <input
          value={urlInput}
          onChange={(e) => setUrlInput(e.target.value)}
          placeholder={msg.pip.urlPlaceholder}
        />
        <button type="submit" className="mini-btn active">
          {pipState === "closed" ? msg.pip.start : msg.pip.go}
        </button>
      </form>

      {showSnapshot && snapshot ? (
        <div className="pip-snapshot-view">
          <div className="pip-snapshot-bar">
            <span>
              {snapshot.nodes.length} nodes · ~{snapshot.estimatedTokens} tok
            </span>
            <button
              type="button"
              className="mini-btn"
              onClick={() => setShowSnapshot(false)}
            >
              {msg.pip.backToView}
            </button>
          </div>
          <pre>{snapshot.compactPromptText}</pre>
        </div>
      ) : (
        <div
          className={`pip-viewport ${isTakeover ? "interactive" : ""}`}
          tabIndex={0}
          onClick={handleViewportClick}
          onWheel={handleViewportWheel}
          onKeyDown={handleViewportKeyDown}
        >
          {frameB64 ? (
            <img
              src={`data:image/jpeg;base64,${frameB64}`}
              alt="Virtual Browser Live Screencast"
              draggable={false}
            />
          ) : (
            <div className="pip-placeholder">
              <div className="pip-placeholder-title">{msg.pip.readyTitle}</div>
              <p>{statusMsg || msg.pip.readyDesc}</p>
            </div>
          )}
        </div>
      )}

      <div className="pip-footer">{statusMsg || msg.pip.readyDesc}</div>
    </div>
  );
}
