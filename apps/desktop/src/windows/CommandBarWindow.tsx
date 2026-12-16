import React, { useEffect, useRef, useState } from "react";
import type { ExecutionMode, ImageAttachment } from "@mingor/shared";
import { BrandWispMark, SearchIcon } from "../components/Icons";
import {
  hideDesktopWindow,
  runAutonomousAgent,
  submitUserTurn,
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
  const [text, setText] = useState("");
  const [attachments, setAttachments] = useState<ImageAttachment[]>([]);
  const [overrideMode, setOverrideMode] = useState<ExecutionMode | "default">(
    "default",
  );
  const [autonomousMode, setAutonomousMode] = useState(false);
  const [sending, setSending] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        void hideDesktopWindow("command-bar");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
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

    try {
      const payload = {
        turnId: `turn-${Date.now()}`,
        inputChannel: "text" as const,
        text: cleanText,
        attachments,
        overrideExecutionMode: effectiveOverride,
        timestamp: Date.now(),
      };
      if (autonomousMode) {
        await runAutonomousAgent(payload);
      } else {
        await submitUserTurn(payload, []);
      }
      setText("");
      setAttachments([]);
      setOverrideMode("default");
      await hideDesktopWindow("command-bar");
    } finally {
      setSending(false);
    }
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
          rows={3}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onPaste={(e) => void handlePaste(e)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void handleSend();
            }
          }}
          placeholder="Ask Mingor or paste a screenshot...（回车发送，Shift+回车换行）"
        />
        <div className="cmd-hotkey-group" data-tauri-drag-region>
          <span className="kbd-chip">⌘⇧Space</span>
          <span className="kbd-chip">ESC</span>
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
          {(
            [
              ["default", "Default"],
              ["auto", "/auto"],
              ["host_native", "/host"],
              ["virtual_stage", "/virtual"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={`mini-btn mono ${overrideMode === id ? "active" : ""}`}
              onClick={() => setOverrideMode(id)}
            >
              {label}
            </button>
          ))}
          <button
            type="button"
            className={`mini-btn ${autonomousMode ? "active" : ""}`}
            onClick={() => setAutonomousMode((v) => !v)}
            title="开启后由 AutonomousAgentLoop 多步自动调用工具与画中画小窗"
          >
            {autonomousMode ? "✓ 多步自主" : "单轮极速"}
          </button>
        </div>

        <button
          type="button"
          className="btn-primary"
          disabled={sending}
          onClick={() => void handleSend()}
        >
          {sending ? "发送中..." : "发送 ↵"}
        </button>
      </div>
    </div>
  );
}
