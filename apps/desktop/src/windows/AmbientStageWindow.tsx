import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  createDefaultConfig,
  type AmbientHudTone,
  type AmbientStageDirective,
  type ChatStreamEvent,
  type MingorConfig,
} from "@mingor/shared";
import {
  CheckIcon,
  CloseIcon,
  CopyIcon,
  MicIcon,
  PinIcon,
} from "../components/Icons";
import { MarkdownRenderer } from "../components/MarkdownRenderer";
import {
  hideAmbientStage,
  isTauriRuntime,
  listenAmbientVoiceSubtitle,
  listenChatStream,
  listenConfigUpdated,
  listenHudNotice,
  loadAppConfig,
  openSettingsTab,
  resolveToolApproval,
  showAmbientStage,
  submitUserTurn,
  subscribeAsync,
  triggerVoiceFromUi,
} from "../bridge";
import { getMessages } from "../i18n";

interface PendingStageApproval {
  actionId: string;
  toolName: string;
  rawMechanicalParams: Record<string, string>;
  summary: string;
  hardConfirm: boolean;
}

const TONE_ACCENT_MAP: Record<AmbientHudTone, string> = {
  neutral: "#94a3b8",
  aurora: "#38bdf8",
  emerald: "#34d399",
  amber: "#f59e0b",
  rose: "#fb7185",
};

function stripThinkingTags(raw: string): string {
  return raw
    .replace(/<think(?:ing)?>[\s\S]*?<\/think(?:ing)?>/gi, "")
    .replace(/<\/?think(?:ing)?>/gi, "")
    .trim();
}

export function AmbientStageWindow(): React.ReactElement {
  const [config, setConfig] = useState<MingorConfig>(() => createDefaultConfig());
  const configRef = useRef(config);
  configRef.current = config;

  const msg = useMemo(() => getMessages(config.language), [config.language]);

  const [presentation, setPresentation] = useState<AmbientStageDirective | null>(() =>
    !isTauriRuntime()
      ? {
          style: "editorial",
          tone: "aurora",
          fontScale: "md",
          position: "bottom",
          title: "Mingor · Ambient Stage",
          content:
            "已为你总结当前页面核心内容：\n\n- **全屏空间画布**：支持 `subtitle` / `editorial` / `spotlight` / `toast` 自主排版与定时消散\n- **主浏览器直控**：优先读取当前 Chrome / Safari 正文与坐标\n- **外发硬确认**：发邮件、发消息与删除文件始终弹窗核对原始参数",
          durationMs: 0,
          autoDismiss: false,
        }
      : null,
  );
  const [narration, setNarration] = useState<{
    text: string;
    tone: AmbientHudTone;
    kind: "voice" | "action";
  } | null>(null);
  const [pendingApproval, setPendingApproval] =
    useState<PendingStageApproval | null>(null);
  const [metaBadge, setMetaBadge] = useState<string>("");
  const [traceLines, setTraceLines] = useState<string[]>([]);
  const [traceOpen, setTraceOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [inputFocused, setInputFocused] = useState(false);
  const [followUpText, setFollowUpText] = useState("");
  const [copied, setCopied] = useState(false);
  const [fadingOut, setFadingOut] = useState(false);
  const [remainingMs, setRemainingMs] = useState<number>(0);

  const deltaAccRef = useRef<string>("");
  const stagePresentedThisTurnRef = useRef<boolean>(false);
  const activeTurnIdRef = useRef<string | null>(null);
  const fadeTimerRef = useRef<number | null>(null);
  const contentMeasureRef = useRef<HTMLDivElement | null>(null);
  const pendingApprovalRef = useRef<PendingStageApproval | null>(pendingApproval);
  pendingApprovalRef.current = pendingApproval;
  const presentationRef = useRef<AmbientStageDirective | null>(presentation);
  presentationRef.current = presentation;
  const narrationRef = useRef(narration);
  narrationRef.current = narration;

  const clearFadeTimer = useCallback(() => {
    if (fadeTimerRef.current !== null) {
      window.clearTimeout(fadeTimerRef.current);
      fadeTimerRef.current = null;
    }
  }, []);

  const dismissStage = useCallback(() => {
    clearFadeTimer();
    setFadingOut(true);
    fadeTimerRef.current = window.setTimeout(() => {
      setPresentation(null);
      setNarration(null);
      setTraceOpen(false);
      setFadingOut(false);
      setRemainingMs(0);
      void hideAmbientStage();
    }, 220);
  }, [clearFadeTimer]);

  const handleApprovalDecision = useCallback(
    async (approved: boolean) => {
      if (!pendingApproval) return;
      const targetId = pendingApproval.actionId;
      setPendingApproval(null);
      await resolveToolApproval(targetId, approved);
      if (!approved) {
        setNarration({
          text: configRef.current.language === "en-US" ? "Action cancelled." : "已拦截该操作。",
          tone: "amber",
          kind: "action",
        });
      }
    },
    [pendingApproval],
  );

  // Load config & subscribe to live sidecar / voice / notice streams
  useEffect(() => {
    let alive = true;
    void loadAppConfig()
      .then((cfg) => {
        if (alive) setConfig(cfg);
      })
      .catch(() => {});

    const cleanups: Array<() => void> = [
      subscribeAsync(() =>
        listenConfigUpdated((cfg) => {
          setConfig(cfg);
          if (
            cfg.hudDisplayMode === "compact_bubble" &&
            !pendingApprovalRef.current?.hardConfirm
          ) {
            dismissStage();
          }
        }),
      ),
      subscribeAsync(() =>
        listenAmbientVoiceSubtitle(({ text, active }) => {
          if (configRef.current.hudDisplayMode !== "ambient_canvas") return;
          clearFadeTimer();
          setFadingOut(false);
          if (active && text.trim().length > 0) {
            setPresentation(null);
            setNarration({ text: text.trim(), tone: "aurora", kind: "voice" });
          } else if (!active) {
            setNarration((prev) => (prev?.kind === "voice" ? null : prev));
            if (!presentationRef.current && !pendingApprovalRef.current) {
              void hideAmbientStage();
            }
          }
        }),
      ),
      subscribeAsync(() =>
        listenHudNotice((notice) => {
          if (configRef.current.hudDisplayMode !== "ambient_canvas") return;
          clearFadeTimer();
          setFadingOut(false);
          setPendingApproval(null);
          setNarration(null);
          setMetaBadge("KILL SWITCH");
          setPresentation({
            style: "spotlight",
            tone: "rose",
            fontScale: "md",
            position: "bottom",
            content: notice,
            durationMs: 4800,
            autoDismiss: true,
          });
          setRemainingMs(4800);
          void showAmbientStage("bottom", false, false, 200);
        }),
      ),
      subscribeAsync(() =>
        listenChatStream((evt: ChatStreamEvent) => {
          const useCanvas = configRef.current.hudDisplayMode === "ambient_canvas";
          const isHardApproval =
            evt.type === "approval_required" && Boolean(evt.hardConfirm);
          if (!useCanvas && !isHardApproval) return;

          if (evt.type === "route") {
            clearFadeTimer();
            setFadingOut(false);
            activeTurnIdRef.current = evt.turnId;
            deltaAccRef.current = "";
            stagePresentedThisTurnRef.current = false;
            setMetaBadge(evt.modelUsed);
            setTraceLines([`→ ${evt.modelUsed} (${evt.target})`]);
            setTraceOpen(false);
          } else if (evt.type === "tier0_hit") {
            clearFadeTimer();
            setFadingOut(false);
            activeTurnIdRef.current = evt.turnId;
            deltaAccRef.current = "";
            stagePresentedThisTurnRef.current = false;
            setMetaBadge(`TIER-0 · ${evt.latencyMs}ms · 0 tok`);
            setTraceLines([`⚡ ${evt.actionLabel} (${evt.latencyMs}ms)`]);
          } else if (evt.type === "stage_narration") {
            clearFadeTimer();
            setFadingOut(false);
            setNarration({
              text: evt.text,
              tone: evt.tone ?? "aurora",
              kind: "action",
            });
            setTraceLines((prev) => [...prev.slice(-15), `⋯ ${evt.text}`]);
          } else if (evt.type === "tool_call") {
            clearFadeTimer();
            setFadingOut(false);
            deltaAccRef.current = "";
            const preview = Object.entries(evt.rawMechanicalParams)
              .slice(0, 2)
              .map(([k, v]) => `${k}=${v}`)
              .join(" ");
            setTraceLines((prev) => [
              ...prev.slice(-15),
              `⚡ ${evt.toolName}${preview ? ` (${preview})` : ""}`,
            ]);
          } else if (evt.type === "tool_result") {
            setPendingApproval(null);
            const prefix = evt.ok ? "✓" : "✕";
            setTraceLines((prev) => [
              ...prev.slice(-15),
              `${prefix} ${evt.toolName}: ${evt.summary.slice(0, 180)}`,
            ]);
          } else if (evt.type === "approval_required") {
            clearFadeTimer();
            setFadingOut(false);
            setPendingApproval({
              actionId: evt.actionId,
              toolName: evt.toolName,
              rawMechanicalParams: evt.rawMechanicalParams,
              summary: evt.summary,
              hardConfirm: Boolean(evt.hardConfirm),
            });
            void showAmbientStage("center", true, false, 330);
          } else if (evt.type === "stage_present") {
            clearFadeTimer();
            setFadingOut(false);
            stagePresentedThisTurnRef.current = true;
            setNarration(null);
            setPinned(!evt.presentation.autoDismiss || evt.presentation.durationMs === 0);
            setPresentation(evt.presentation);
            setRemainingMs(
              evt.presentation.autoDismiss ? evt.presentation.durationMs : 0,
            );
            void showAmbientStage(
              evt.presentation.position ?? "bottom",
              false,
              false,
              220,
            );
          } else if (evt.type === "delta") {
            if (activeTurnIdRef.current && evt.turnId !== activeTurnIdRef.current) {
              activeTurnIdRef.current = evt.turnId;
              deltaAccRef.current = evt.text;
            } else {
              deltaAccRef.current += evt.text;
            }
          } else if (evt.type === "usage") {
            const totalTok = evt.inputTokens + evt.outputTokens;
            const formatted =
              totalTok >= 1000 ? `${(totalTok / 1000).toFixed(1)}k` : String(totalTok);
            setMetaBadge((prev) =>
              prev ? `${prev} · ${formatted} tok` : `${formatted} tok`,
            );
          } else if (evt.type === "done") {
            if (!stagePresentedThisTurnRef.current) {
              const fallbackText = stripThinkingTags(deltaAccRef.current);
              if (fallbackText.length > 0) {
                const dur = Math.min(20_000, Math.max(6000, fallbackText.length * 45));
                setNarration(null);
                setPinned(false);
                setPresentation({
                  style: fallbackText.length <= 72 ? "subtitle" : "editorial",
                  tone: "aurora",
                  fontScale: fallbackText.length <= 72 ? "lg" : "md",
                  position: "bottom",
                  content: fallbackText,
                  durationMs: dur,
                  autoDismiss: true,
                });
                setRemainingMs(dur);
                void showAmbientStage("bottom", false, false, 220);
              } else if (!pendingApprovalRef.current) {
                setNarration(null);
                void hideAmbientStage();
              }
            }
          } else if (evt.type === "error") {
            clearFadeTimer();
            setFadingOut(false);
            setNarration(null);
            setMetaBadge("ERROR");
            setPinned(true);
            setPresentation({
              style: "spotlight",
              tone: "rose",
              fontScale: "md",
              position: "bottom",
              content: evt.message,
              durationMs: 0,
              autoDismiss: false,
            });
            setRemainingMs(0);
            void showAmbientStage("bottom", false, false, 220);
          }
        }),
      ),
    ];

    return () => {
      alive = false;
      clearFadeTimer();
      for (const cleanup of cleanups) cleanup();
    };
  }, [clearFadeTimer, dismissStage]);

  // Dynamically fit the frameless window height to the actual rendered card so
  // empty transparent space never blocks mouse clicks on apps underneath.
  const isNarrationOnly = Boolean(narration) && !presentation && !pendingApproval;
  const activePosition: "bottom" | "center" | "top" = pendingApproval
    ? "center"
    : (presentation?.position ?? "bottom");

  useEffect(() => {
    const el = contentMeasureRef.current;
    if (!el || (!pendingApproval && !presentation && !narration)) return;
    let rafId = 0;
    let lastSentH = -1;
    let lastSentMode = "";
    const syncSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.height <= 4) return;
      const desiredH = Math.max(76, Math.min(436, Math.ceil(rect.height) + 28));
      const modeKey = `${activePosition}:${isNarrationOnly ? 1 : 0}:${pendingApproval ? 1 : 0}`;
      if (Math.abs(desiredH - lastSentH) < 4 && modeKey === lastSentMode) return;
      lastSentH = desiredH;
      lastSentMode = modeKey;
      void showAmbientStage(
        activePosition,
        Boolean(pendingApproval),
        isNarrationOnly,
        desiredH,
      );
    };
    const ro = new ResizeObserver(() => {
      window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(syncSize);
    });
    ro.observe(el);
    rafId = window.requestAnimationFrame(syncSize);
    return () => {
      ro.disconnect();
      window.cancelAnimationFrame(rafId);
    };
  }, [activePosition, isNarrationOnly, pendingApproval, presentation, narration, traceOpen]);

  // Smooth auto-dismiss countdown (automatically pauses on hover, pin, trace open, or typing)
  const pauseTimer =
    pinned ||
    hovered ||
    inputFocused ||
    traceOpen ||
    followUpText.trim().length > 0 ||
    Boolean(pendingApproval) ||
    !presentation ||
    !presentation.autoDismiss ||
    presentation.durationMs <= 0;

  useEffect(() => {
    if (pauseTimer || remainingMs <= 0) return;
    const tickMs = 60;
    const id = window.setInterval(() => {
      setRemainingMs((prev) => {
        const next = prev - tickMs;
        if (next <= 0) {
          window.clearInterval(id);
          dismissStage();
          return 0;
        }
        return next;
      });
    }, tickMs);
    return () => window.clearInterval(id);
  }, [pauseTimer, remainingMs, dismissStage]);

  // Keyboard shortcuts: Esc dismisses (or denies approval); Enter confirms approval
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (pendingApproval) {
        if (e.key === "Escape") {
          e.preventDefault();
          void handleApprovalDecision(false);
        } else if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          void handleApprovalDecision(true);
        }
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        dismissStage();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [pendingApproval, handleApprovalDecision, dismissStage]);

  const sendFollowUp = useCallback(async () => {
    const text = followUpText.trim();
    if (!text) return;
    setFollowUpText("");
    setPinned(false);
    setNarration({
      text: `… ${text.slice(0, 48)}`,
      tone: "aurora",
      kind: "action",
    });
    await submitUserTurn(
      {
        turnId: `stage-${Date.now()}`,
        inputChannel: "text",
        text,
        attachments: [],
        timestamp: Date.now(),
      },
      [],
    );
  }, [followUpText]);

  const accentColor =
    presentation?.accentHex ??
    TONE_ACCENT_MAP[presentation?.tone ?? narration?.tone ?? "aurora"];

  const progressRatio =
    presentation && presentation.autoDismiss && presentation.durationMs > 0
      ? Math.max(0, Math.min(1, remainingMs / presentation.durationMs))
      : 0;

  const isErrorCard = metaBadge === "ERROR";
  const showEmpty = !pendingApproval && !presentation && !narration;

  if (showEmpty) {
    return <div className="ambient-stage-root empty" />;
  }

  return (
    <div
      className={`ambient-stage-root pos-${activePosition} ${fadingOut ? "fading-out" : ""}`}
      style={{ "--stage-accent": accentColor } as React.CSSProperties}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <div ref={contentMeasureRef} className="ambient-stage-measure-wrap">
      {/* 1. High-Priority Unforgeable Confirmation Bar (especially hardConfirm external actions) */}
      {pendingApproval && (
        <div
          className={`ambient-approval-card ${pendingApproval.hardConfirm ? "hard-confirm" : ""}`}
        >
          <div className="ambient-approval-head">
            <span className="ambient-approval-badge">
              {pendingApproval.hardConfirm
                ? msg.stage.hardConfirmTitle
                : msg.orb.approvalBadge}
            </span>
            <code className="ambient-approval-tool">{pendingApproval.toolName}</code>
          </div>
          <p className="ambient-approval-summary">{pendingApproval.summary}</p>
          <div className="ambient-approval-params">
            {Object.entries(pendingApproval.rawMechanicalParams).map(([k, v]) => (
              <div key={k} className="ambient-approval-param-row">
                <span className="ambient-param-key">{k}</span>
                <span className="ambient-param-val">{v}</span>
              </div>
            ))}
          </div>
          <div className="ambient-approval-actions">
            <button
              type="button"
              className="ambient-btn-deny"
              onClick={() => void handleApprovalDecision(false)}
            >
              {msg.orb.deny} (Esc)
            </button>
            <button
              type="button"
              className="ambient-btn-allow"
              onClick={() => void handleApprovalDecision(true)}
            >
              <CheckIcon size={13} /> {msg.orb.approve} (↵)
            </button>
          </div>
        </div>
      )}

      {/* 2. Live Continuous Narration / Voice Subtitle Pill */}
      {!pendingApproval && narration && !presentation && (
        <div className={`ambient-narration-pill ${narration.kind}`}>
          <span className="ambient-pulse-dot" />
          <span className="ambient-narration-text">{narration.text}</span>
          {traceLines.length > 0 && (
            <button
              type="button"
              className="ambient-pill-trace-btn"
              onClick={() => setTraceOpen((v) => !v)}
            >
              {traceLines.length} {traceOpen ? "▲" : "▼"}
            </button>
          )}
          <button
            type="button"
            className="ambient-icon-btn"
            onClick={dismissStage}
            title="Esc"
          >
            <CloseIcon size={12} />
          </button>
        </div>
      )}

      {/* 3. Agent-Controlled Ambient Stage Presentation (Subtitle / Editorial / Spotlight / Toast) */}
      {!pendingApproval && presentation && (
        <div
          className={[
            "ambient-stage-surface",
            `style-${presentation.style}`,
            `tone-${presentation.tone}`,
            `scale-${presentation.fontScale}`,
          ].join(" ")}
        >
          {/* Compact Top Strip */}
          <div className="ambient-stage-header">
            <div className="ambient-stage-meta-left">
              <span className="ambient-stage-dot" />
              {presentation.title ? (
                <span className="ambient-stage-title">{presentation.title}</span>
              ) : (
                <span className="ambient-stage-meta">{metaBadge || "Mingor"}</span>
              )}
              {traceLines.length > 0 && (
                <button
                  type="button"
                  className="ambient-trace-chip"
                  onClick={() => setTraceOpen((v) => !v)}
                >
                  {msg.orb.stepsCompleted(traceLines.length)} {traceOpen ? "▲" : "▼"}
                </button>
              )}
            </div>

            <div className="ambient-stage-tools">
              <button
                type="button"
                className={`ambient-icon-btn ${pinned ? "active" : ""}`}
                onClick={() => setPinned((p) => !p)}
                title={msg.stage.pinHint}
              >
                <PinIcon size={12} />
              </button>
              <button
                type="button"
                className="ambient-icon-btn"
                onClick={() => {
                  void navigator.clipboard?.writeText(presentation.content);
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 1400);
                }}
                title={msg.orb.copy}
              >
                {copied ? <CheckIcon size={12} /> : <CopyIcon size={12} />}
              </button>
              <button
                type="button"
                className="ambient-icon-btn"
                onClick={dismissStage}
                title="Esc"
              >
                <CloseIcon size={12} />
              </button>
            </div>
          </div>

          {/* Optional Expandable Execution Trace */}
          {traceOpen && traceLines.length > 0 && (
            <div className="ambient-trace-drawer">
              {traceLines.map((line, idx) => (
                <div key={`${idx}-${line.slice(0, 12)}`} className="ambient-trace-line">
                  {line}
                </div>
              ))}
            </div>
          )}

          {/* Main Spatial Typography / Markdown Body */}
          <div className="ambient-stage-body">
            {presentation.style === "subtitle" || presentation.style === "toast" ? (
              <div className="ambient-subtitle-copy">
                <MarkdownRenderer content={presentation.content} />
              </div>
            ) : (
              <MarkdownRenderer content={presentation.content} />
            )}
          </div>

          {isErrorCard && (
            <div className="ambient-error-cta">
              <button
                type="button"
                className="ambient-cta-btn"
                onClick={() => void openSettingsTab("models")}
              >
                {msg.orb.fixOpenModels}
              </button>
            </div>
          )}

          {/* Seamless Follow-up Bar */}
          {presentation.style !== "toast" && (
            <div className="ambient-followup-bar">
              <input
                type="text"
                className="ambient-followup-input"
                value={followUpText}
                placeholder={msg.stage.followUpPlaceholder}
                onFocus={() => setInputFocused(true)}
                onBlur={() => setInputFocused(false)}
                onChange={(e) => setFollowUpText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void sendFollowUp();
                  }
                }}
              />
              <button
                type="button"
                className="ambient-mic-btn"
                onClick={() => void triggerVoiceFromUi()}
                title={msg.orb.dockMicStart}
              >
                <MicIcon size={13} />
              </button>
            </div>
          )}

          {/* Subtle Auto-Dismiss Countdown Hairline */}
          {presentation.autoDismiss && presentation.durationMs > 0 && !pinned && (
            <div className="ambient-countdown-track">
              <div
                className={`ambient-countdown-fill ${pauseTimer ? "paused" : ""}`}
                style={{ width: `${Math.round(progressRatio * 100)}%` }}
              />
            </div>
          )}
        </div>
      )}
      </div>
    </div>
  );
}
