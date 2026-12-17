import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  classifySteeringIntent,
  createDefaultConfig,
  type ExecutionMode,
  type ImageAttachment,
  type MingorConfig,
  type OrbState,
} from "@mingor/shared";
import { BrandWispMark, CloseIcon, MicIcon, SearchIcon } from "../components/Icons";
import { getMessages } from "../i18n";
import {
  getActiveTargetApp,
  hideDesktopWindow,
  listenConfigUpdated,
  listenOrbState,
  listenTargetApp,
  loadAppConfig,
  runAutonomousAgent,
  steerAutonomousAgent,
  submitUserTurn,
  subscribeAsync,
  triggerVoiceFromUi,
  type ActiveTargetAppInfo,
} from "../bridge";

async function fileToAttachment(
  file: File,
  source: "paste" | "drop",
): Promise<ImageAttachment | null> {
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
    return null;
  }
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
  const base64Data = dataUrl.split(",")[1] ?? "";
  if (!base64Data) return null;

  return {
    id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    mimeType: file.type as ImageAttachment["mimeType"],
    base64Data,
    width: 1280,
    height: 720,
    source,
  };
}

export function CommandBarWindow(): React.ReactElement {
  const [config, setConfig] = useState<MingorConfig>(() => createDefaultConfig());
  const [text, setText] = useState("");
  const [attachments, setAttachments] = useState<ImageAttachment[]>([]);
  const [overrideMode, setOverrideMode] = useState<ExecutionMode | "default">(
    "default",
  );
  const [autonomousMode, setAutonomousMode] = useState(false);
  const [agentOrbState, setAgentOrbState] = useState<OrbState>("idle");
  const [targetApp, setTargetApp] = useState<ActiveTargetAppInfo | null>(null);
  const [sending, setSending] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  const msg = useMemo(() => getMessages(config.language), [config.language]);
  const isAgentBusy =
    agentOrbState === "thinking" ||
    agentOrbState === "acting" ||
    agentOrbState === "waiting_approval";

  useEffect(() => {
    inputRef.current?.focus();
    void loadAppConfig().then(setConfig).catch(() => {});
    void getActiveTargetApp().then(setTargetApp).catch(() => {});
    const unlistenCfg = subscribeAsync(() => listenConfigUpdated(setConfig));
    const unlistenState = subscribeAsync(() =>
      listenOrbState((st) => setAgentOrbState(st)),
    );
    const unlistenTarget = subscribeAsync(() =>
      listenTargetApp((info) => setTargetApp(info)),
    );
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        void hideDesktopWindow("command-bar");
      }
    };
    const onFocus = () => {
      inputRef.current?.focus();
      void getActiveTargetApp().then(setTargetApp).catch(() => {});
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("focus", onFocus);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("focus", onFocus);
      unlistenCfg();
      unlistenState();
      unlistenTarget();
    };
  }, []);

  const handlePaste = async (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = Array.from(e.clipboardData.items);
    for (const item of items) {
      if (item.type.startsWith("image/")) {
        const file = item.getAsFile();
        if (file) {
          const att = await fileToAttachment(file, "paste");
          if (att) {
            setAttachments((prev) => [...prev.slice(-3), att]);
          }
        }
      }
    }
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const files = Array.from(e.dataTransfer.files);
    for (const file of files) {
      const att = await fileToAttachment(file, "drop");
      if (att) {
        setAttachments((prev) => [...prev.slice(-3), att]);
      }
    }
  };

  const handleSend = async () => {
    const trimmed = text.trim();
    if ((!trimmed && attachments.length === 0) || sending) return;
    setSending(true);

    let effectiveOverride: ExecutionMode | undefined =
      overrideMode === "default" ? undefined : overrideMode;
    let cleanText = trimmed;
    if (cleanText.startsWith("/host ")) {
      effectiveOverride = "host_native";
      cleanText = cleanText.slice(6).trim();
    } else if (cleanText.startsWith("/virtual ")) {
      effectiveOverride = "virtual_stage";
      cleanText = cleanText.slice(9).trim();
    } else if (cleanText.startsWith("/auto ")) {
      effectiveOverride = "auto";
      cleanText = cleanText.slice(6).trim();
    }

    const payload = {
      turnId: `turn-${Date.now()}`,
      inputChannel: "text" as const,
      text: cleanText,
      attachments: [...attachments],
      overrideExecutionMode: effectiveOverride,
      timestamp: Date.now(),
    };
    const steerNow = isAgentBusy && attachments.length === 0 && Boolean(cleanText);
    const useAutonomous = autonomousMode;

    // Immediately clear and hide the command bar BEFORE awaiting LLM streaming,
    // so the button feels instantaneous and OS focus returns to the target desktop app!
    setText("");
    setAttachments([]);
    setOverrideMode("default");
    setSending(false);
    await hideDesktopWindow("command-bar");

    void (async () => {
      try {
        if (steerNow) {
          const disposition = classifySteeringIntent(cleanText);
          const res = await steerAutonomousAgent(disposition, payload);
          if (res.appliedMode === "no_active_run" && disposition !== "abort") {
            if (useAutonomous) {
              await runAutonomousAgent(payload);
            } else {
              await submitUserTurn(payload, []);
            }
          }
        } else if (useAutonomous) {
          await runAutonomousAgent(payload);
        } else {
          await submitUserTurn(payload, []);
        }
      } catch {
        // Rust side emits mingor://chat-stream error events directly to the Orb popover
      }
    })();
  };

  return (
    <div
      className="command-bar-shell"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => void handleDrop(e)}
    >
      <div className="command-bar-input-row" data-tauri-drag-region>
        <div className="cmd-lead-icon" data-tauri-drag-region>
          <BrandWispMark size={20} />
          <SearchIcon size={15} />
        </div>
        <textarea
          ref={inputRef}
          className="cmd-textarea"
          rows={2}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onPaste={(e) => void handlePaste(e)}
          onKeyDown={(e) => {
            if (
              e.key === "Enter" &&
              !e.shiftKey &&
              !e.nativeEvent.isComposing
            ) {
              e.preventDefault();
              void handleSend();
            }
          }}
          placeholder={
            isAgentBusy && attachments.length === 0
              ? msg.commandBar.steerPlaceholder
              : msg.commandBar.placeholder
          }
        />
        <div className="cmd-hotkey-group">
          <span className="kbd-chip">⌘⇧Space</span>
          <button
            type="button"
            className="icon-ghost-btn close-btn"
            onClick={() => void hideDesktopWindow("command-bar")}
            title={msg.commandBar.close}
          >
            <CloseIcon size={13} />
          </button>
        </div>
      </div>

      {attachments.length > 0 && (
        <div className="attachment-strip">
          {attachments.map((att, idx) => (
            <div key={att.id} className="attachment-chip">
              <img
                src={`data:${att.mimeType};base64,${att.base64Data}`}
                alt="attachment"
              />
              <span>
                image_{idx + 1}.{att.mimeType.split("/")[1]}
              </span>
              <button
                type="button"
                className="remove-att"
                onClick={() =>
                  setAttachments((prev) => prev.filter((x) => x.id !== att.id))
                }
              >
                ×
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="command-bar-footer">
        <div className="cmd-mode-pills">
          {targetApp?.privacyLocked ? (
            <span className="cmd-target-chip locked">
              🔒 {msg.commandBar.targetLocked}
            </span>
          ) : targetApp?.appName ? (
            <span
              className="cmd-target-chip"
              title={targetApp.windowTitle || targetApp.appName}
            >
              → {targetApp.appName}
            </span>
          ) : null}
          <button
            type="button"
            className={`mini-btn mono ${overrideMode !== "default" ? "active" : ""}`}
            onClick={() => {
              const order: Array<ExecutionMode | "default"> = [
                "default",
                "host_native",
                "virtual_stage",
              ];
              const next =
                order[(order.indexOf(overrideMode) + 1) % order.length] ??
                "default";
              setOverrideMode(next);
            }}
            title={msg.commandBar.cycleModeHint}
          >
            {overrideMode === "default"
              ? msg.commandBar.modeAuto
              : overrideMode === "host_native"
                ? msg.commandBar.modeHost
                : msg.commandBar.modeVirtual}
          </button>
          <button
            type="button"
            className={`mini-btn ${autonomousMode ? "active" : ""}`}
            onClick={() => setAutonomousMode((v) => !v)}
          >
            {autonomousMode ? msg.commandBar.multiStep : msg.commandBar.singleStep}
          </button>
        </div>

        <div className="cmd-send-group">
          <button
            type="button"
            className="mini-btn"
            onClick={() => void triggerVoiceFromUi()}
            title={msg.commandBar.switchToVoice}
          >
            <MicIcon size={12} />
            {msg.commandBar.voiceBtn}
          </button>
          <button
            type="button"
            className="btn-primary"
            disabled={sending}
            onClick={() => void handleSend()}
          >
            {sending
              ? msg.commandBar.sending
              : isAgentBusy && attachments.length === 0
                ? msg.commandBar.steerSend
                : msg.commandBar.send}
          </button>
        </div>
      </div>
    </div>
  );
}
