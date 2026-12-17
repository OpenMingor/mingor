import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  createDefaultConfig,
  type AmbientHudPosition,
  type AmbientHudStyle,
  type AmbientHudTone,
  type AmbientStageDirective,
  type ChatStreamEvent,
  type MingorConfig,
} from "@mingor/shared";
import {
  CheckIcon,
  CloseIcon,
  CommandIcon,
  CopyIcon,
  MicIcon,
  PinIcon,
} from "../components/Icons";
import { MarkdownRenderer } from "../components/MarkdownRenderer";
import {
  hideAmbientStage,
  isTauriRuntime,
  listenChatStream,
  listenConfigUpdated,
  listenHudNotice,
  loadAppConfig,
  openSettingsTab,
  resizeAmbientStage,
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
  neutral: "#e2e8f0",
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

function normalizeVisualStyle(
  style: AmbientHudStyle,
  content?: string,
): "pill" | "canvas_text" | "editorial" | "toast" {
  const txt = (content ?? "").trim();
  const isRichOrLong =
    txt.includes("\n") ||
    /^#{1,4}\s/m.test(txt) ||
    /^\s*[-*•\d]+[.)]?\s/m.test(txt) ||
    txt.includes("```") ||
    txt.length > 96;
  if (isRichOrLong && (style === "canvas_text" || style === "subtitle" || style === "pill" || style === "toast")) {
    return "editorial";
  }
  if (style === "subtitle") return "canvas_text";
  if (style === "spotlight") return "editorial";
  return style;
}

function resolvePreviewDemoScene(): string | null {
  if (isTauriRuntime() || typeof window === "undefined") return null;
  return new URLSearchParams(window.location.search).get("demo") ?? "pill";
}

function buildPreviewPresentation(demo: string | null): AmbientStageDirective | null {
  if (!demo || demo === "hard_confirm") return null;
  if (demo === "pill") {
    return {
      style: "pill",
      tone: "neutral",
      fontScale: "md",
      position: "top",
      align: "center",
      content: "听到了，已为你打开网易云音乐并开始播放。",
      durationMs: 4800,
      autoDismiss: true,
      backdropDim: 0,
    };
  }
  if (demo === "canvas_giant") {
    return {
      style: "canvas_text",
      tone: "aurora",
      fontScale: "giant",
      position: "center",
      align: "center",
      maxWidthPx: 920,
      content:
        "已总结完当前页面\n\nOpenMingor 现已支持零 Python 原生 OCR 与全屏空间文字投影。",
      durationMs: 7500,
      autoDismiss: true,
      backdropDim: 0,
    };
  }
  if (demo === "canvas_full") {
    return {
      style: "canvas_text",
      tone: "aurora",
      fontScale: "xl",
      position: "full_canvas",
      align: "center",
      maxWidthPx: 960,
      title: "OpenMingor / mingor · 页面速览",
      content:
        "这是一个跨平台桌面 AI 伴侣核心仓库：\n\n- **原生感知闭环**：直接读取主浏览器正文与全屏 Vision OCR 坐标\n- **无界空间输出**：结果直接以大字铺在屏幕上，默认零弹窗边框\n- **外发硬确认**：发邮件与删文件前始终在中央核对真实参数",
      durationMs: 14000,
      autoDismiss: true,
      backdropDim: 0.42,
    };
  }
  if (demo === "editorial_topright" || demo === "editorial_hover") {
    return {
      style: "editorial",
      tone: "aurora",
      fontScale: "md",
      position: "top_right",
      align: "left",
      maxWidthPx: 492,
      content:
        "### OpenMingor 架构要点\n\n- `apps/desktop`：Tauri v2 + macOS / Windows 隔离层\n- `packages/agent-core`：Tool-First 循环 + MCP 动态连接池\n- `packages/security-guard`：三色策略 + 不可伪造参数硬确认\n\n> 需要我继续翻看最近 Commit 还是整理成邮件草稿？",
      durationMs: demo === "editorial_hover" ? 0 : 12000,
      autoDismiss: demo !== "editorial_hover",
      backdropDim: 0,
    };
  }
  return {
    style: "canvas_text",
    tone: "emerald",
    fontScale: "xl",
    position: "center",
    align: "center",
    content: "已完成操作。",
    durationMs: 5200,
    autoDismiss: true,
    backdropDim: 0,
  };
}

export function AmbientStageWindow(): React.ReactElement {
  const [config, setConfig] = useState<MingorConfig>(() => createDefaultConfig());
  const configRef = useRef(config);
  configRef.current = config;

  const msg = useMemo(() => getMessages(config.language), [config.language]);
  const previewDemo = useMemo(() => resolvePreviewDemoScene(), []);

  const [presentation, setPresentation] = useState<AmbientStageDirective | null>(() =>
    buildPreviewPresentation(previewDemo),
  );
  const [pendingApproval, setPendingApproval] =
    useState<PendingStageApproval | null>(() =>
      previewDemo === "hard_confirm"
        ? {
            actionId: "demo-hard-1",
            toolName: "mcp.gmail.send_email",
            rawMechanicalParams: {
              to: "alice@example.com",
              subject: "Q4 OpenMingor 架构升级周报",
              body: "Hi Alice，本周已完成无界空间投影、原生 Vision OCR 与主浏览器直控闭环……",
            },
            summary:
              "不可逆外发或删除操作 (mcp.gmail.send_email)，请核对真实参数后确认放行。",
            hardConfirm: true,
          }
        : null,
    );
  const [isErrorStage, setIsErrorStage] = useState(false);
  const [traceLines, setTraceLines] = useState<string[]>(() =>
    previewDemo
      ? [
          "→ deepseek-flash (host_native)",
          "⋯ 正在读取「Google Chrome」界面与网页内容…",
          "✓ desktop.inspect_ui: AXWebArea 2180 chars",
        ]
      : [],
  );
  const [traceOpen, setTraceOpen] = useState(false);
  const [replyOpen, setReplyOpen] = useState<boolean>(
    () => previewDemo === "editorial_hover",
  );
  const [pinned, setPinned] = useState<boolean>(
    () => previewDemo === "editorial_hover",
  );
  const [hovered, setHovered] = useState<boolean>(
    () => previewDemo === "editorial_hover",
  );
  const [inputFocused, setInputFocused] = useState(false);
  const [followUpText, setFollowUpText] = useState("");
  const [copied, setCopied] = useState(false);
  const [fadingOut, setFadingOut] = useState(false);
  const [remainingMs, setRemainingMs] = useState<number>(() => {
    const p = buildPreviewPresentation(previewDemo);
    return p && p.autoDismiss && p.durationMs > 0 ? Math.round(p.durationMs * 0.68) : 0;
  });

  const deltaAccRef = useRef<string>("");
  const stagePresentedThisTurnRef = useRef<boolean>(false);
  const activeTurnIdRef = useRef<string | null>(null);
  const fadeTimerRef = useRef<number | null>(null);
  const contentMeasureRef = useRef<HTMLDivElement | null>(null);
  const stageWindowShownRef = useRef<boolean>(false);
  const remainingMsRef = useRef<number>(remainingMs);
  remainingMsRef.current = remainingMs;
  const pendingApprovalRef = useRef<PendingStageApproval | null>(pendingApproval);
  pendingApprovalRef.current = pendingApproval;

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
      setTraceOpen(false);
      setReplyOpen(false);
      setIsErrorStage(false);
      setFadingOut(false);
      setRemainingMs(0);
      stageWindowShownRef.current = false;
      void hideAmbientStage();
    }, 220);
  }, [clearFadeTimer]);

  const handleApprovalDecision = useCallback(
    async (approved: boolean) => {
      if (!pendingApprovalRef.current) return;
      const targetId = pendingApprovalRef.current.actionId;
      setPendingApproval(null);
      await resolveToolApproval(targetId, approved);
      if (!approved) {
        dismissStage();
      }
    },
    [dismissStage],
  );

  // Subscribe once for the full lifecycle (no dependency churn / zero dropped events)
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
        listenHudNotice((notice) => {
          if (configRef.current.hudDisplayMode !== "ambient_canvas") return;
          clearFadeTimer();
          setFadingOut(false);
          setPendingApproval(null);
          setIsErrorStage(false);
          setReplyOpen(false);
          setTraceOpen(false);
          const dir: AmbientStageDirective = {
            style: "pill",
            tone: "rose",
            fontScale: "md",
            position: "top",
            align: "center",
            content: notice,
            durationMs: 4200,
            autoDismiss: true,
            backdropDim: 0,
          };
          setPresentation(dir);
          setRemainingMs(4200);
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
            setIsErrorStage(false);
            setTraceLines([`→ ${evt.modelUsed} (${evt.target})`]);
            setTraceOpen(false);
            setReplyOpen(false);
          } else if (evt.type === "tier0_hit") {
            clearFadeTimer();
            setFadingOut(false);
            activeTurnIdRef.current = evt.turnId;
            deltaAccRef.current = "";
            stagePresentedThisTurnRef.current = false;
            setIsErrorStage(false);
            setTraceLines([`⚡ ${evt.actionLabel} (${evt.latencyMs}ms)`]);
          } else if (evt.type === "stage_narration") {
            // Execution status lives in the Orb's top capsule; keep trace history only
            setTraceLines((prev) => [...prev.slice(-15), `⋯ ${evt.text}`]);
          } else if (evt.type === "tool_call") {
            deltaAccRef.current = "";
            if (evt.toolName !== "hud.present") {
              setPresentation(null);
            }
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
          } else if (evt.type === "stage_present") {
            clearFadeTimer();
            setFadingOut(false);
            stagePresentedThisTurnRef.current = true;
            setIsErrorStage(false);
            setReplyOpen(false);
            setTraceOpen(false);
            const effectivePos: AmbientHudPosition =
              (evt.presentation.backdropDim ?? 0) > 0.01
                ? "full_canvas"
                : (evt.presentation.position ?? "center");
            const vs = normalizeVisualStyle(
              evt.presentation.style,
              evt.presentation.content,
            );
            const clickThrough =
              effectivePos === "full_canvas" ||
              vs === "pill" ||
              vs === "canvas_text" ||
              vs === "toast";
            // Click-through overlays cannot be manually clicked to close, so always
            // guarantee a generous bounded auto-dismiss duration so they remain easy to read.
            const minReadableMs =
              vs === "editorial"
                ? Math.min(26_000, Math.max(14_000, evt.presentation.content.length * 52))
                : Math.min(18_000, Math.max(5800, evt.presentation.content.length * 52));
            const safeDuration = clickThrough
              ? evt.presentation.durationMs > 0
                ? Math.max(minReadableMs, evt.presentation.durationMs)
                : minReadableMs
              : evt.presentation.autoDismiss
                ? Math.max(minReadableMs, evt.presentation.durationMs)
                : 0;
            const safeAutoDismiss = clickThrough ? true : evt.presentation.autoDismiss;
            const normalizedPres: AmbientStageDirective = {
              ...evt.presentation,
              style: vs,
              autoDismiss: safeAutoDismiss,
              durationMs: safeAutoDismiss ? safeDuration : 0,
            };
            setPinned(!safeAutoDismiss || safeDuration === 0);
            setPresentation(normalizedPres);
            setRemainingMs(safeAutoDismiss ? safeDuration : 0);
          } else if (evt.type === "delta") {
            if (activeTurnIdRef.current && evt.turnId !== activeTurnIdRef.current) {
              activeTurnIdRef.current = evt.turnId;
              deltaAccRef.current = evt.text;
            } else {
              deltaAccRef.current += evt.text;
            }
          } else if (evt.type === "done") {
            if (!stagePresentedThisTurnRef.current) {
              const fallbackText = stripThinkingTags(deltaAccRef.current);
              if (fallbackText.length > 0) {
                const isShort =
                  fallbackText.length <= 42 && !fallbackText.includes("\n");
                const isRichOrLong =
                  fallbackText.includes("\n") || fallbackText.length > 96;
                const style = isShort
                  ? "pill"
                  : isRichOrLong
                    ? "editorial"
                    : "canvas_text";
                const dur = isShort
                  ? 5500
                  : isRichOrLong
                    ? Math.min(26_000, Math.max(14_000, fallbackText.length * 52))
                    : Math.min(18_000, Math.max(7000, fallbackText.length * 52));
                setPinned(false);
                setPresentation({
                  style,
                  tone: "aurora",
                  fontScale: isShort ? "md" : isRichOrLong ? "md" : "xl",
                  position: isShort ? "top" : isRichOrLong ? "bottom" : "center",
                  align: isRichOrLong ? "left" : "center",
                  content: fallbackText,
                  durationMs: dur,
                  autoDismiss: true,
                  backdropDim: 0,
                });
                setRemainingMs(dur);
              }
            }
          } else if (evt.type === "error") {
            clearFadeTimer();
            setFadingOut(false);
            setIsErrorStage(true);
            setPinned(true);
            setPresentation({
              style: "editorial",
              tone: "rose",
              fontScale: "md",
              position: "top",
              align: "left",
              content: evt.message,
              durationMs: 0,
              autoDismiss: false,
              backdropDim: 0,
            });
            setRemainingMs(0);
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

  // Smooth auto-dismiss countdown (pauses whenever hovered, pinned, typing, or inspecting)
  const freezePreviewTimer = Boolean(previewDemo);
  const pauseTimer =
    freezePreviewTimer ||
    pinned ||
    hovered ||
    replyOpen ||
    inputFocused ||
    traceOpen ||
    followUpText.trim().length > 0 ||
    Boolean(pendingApproval) ||
    !presentation ||
    !presentation.autoDismiss ||
    presentation.durationMs <= 0;

  useEffect(() => {
    if (pauseTimer || remainingMsRef.current <= 0) return;
    const tickMs = 100;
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
  }, [pauseTimer, presentation?.id, presentation?.durationMs, dismissStage]);

  // Keyboard shortcuts: Esc dismisses / denies; Enter approves hard confirm
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (pendingApprovalRef.current) {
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
  }, [handleApprovalDecision, dismissStage]);

  const effectivePosition: AmbientHudPosition = pendingApproval
    ? "center"
    : (presentation?.backdropDim ?? 0) > 0.01
      ? "full_canvas"
      : (presentation?.position ?? "center");

  const visualStyle = presentation
    ? normalizeVisualStyle(presentation.style, presentation.content)
    : "editorial";

  const isClickThroughMode =
    !pendingApproval &&
    (effectivePosition === "full_canvas" ||
      visualStyle === "pill" ||
      visualStyle === "canvas_text" ||
      visualStyle === "toast");

  // Single authoritative window lifecycle controller (eliminates empty-frame flashes and
  // show/hide races):
  // - When empty, hide immediately.
  // - When content mounts, wait 2 animation frames so React & fonts lay out the actual text,
  //   measure exact rendered dimensions, then invoke `showAmbientStage` once with exact bounds.
  // - Subsequent dynamic changes (hover/trace/reply expand) only call `resizeAmbientStage`.
  useEffect(() => {
    if (!isTauriRuntime()) return;
    if (!pendingApproval && !presentation) {
      stageWindowShownRef.current = false;
      void hideAmbientStage();
      return;
    }
    if (fadingOut) return;

    const el = contentMeasureRef.current;
    if (!el) return;

    if (effectivePosition === "full_canvas") {
      stageWindowShownRef.current = true;
      void showAmbientStage({
        position: "full_canvas",
        focus: false,
        clickThrough: true,
      });
      return;
    }

    let cancelled = false;
    let raf1 = 0;
    let raf2 = 0;
    let lastW = -1;
    let lastH = -1;
    let lastKey = "";

    const computeBounds = () => {
      const rect = el.getBoundingClientRect();
      const naturalW = Math.max(rect.width, el.scrollWidth);
      const naturalH = Math.max(rect.height, el.scrollHeight);
      if (naturalW <= 4 || naturalH <= 4) return null;
      const padW = isClickThroughMode ? 28 : 32;
      const padH = isClickThroughMode ? 24 : 32;
      const preferredMinW = pendingApproval
        ? 640
        : visualStyle === "editorial"
          ? Math.min(920, presentation?.maxWidthPx ?? 640)
          : visualStyle === "canvas_text"
            ? Math.min(920, presentation?.maxWidthPx ?? 560)
            : 260;
      const desiredW = Math.max(
        preferredMinW,
        Math.min(1240, Math.ceil(naturalW) + padW),
      );
      const desiredH = Math.max(
        pendingApproval ? 280 : visualStyle === "editorial" ? 180 : 62,
        Math.min(680, Math.ceil(naturalH) + padH),
      );
      return { desiredW, desiredH };
    };

    const syncBounds = (allowShow: boolean) => {
      if (cancelled) return;
      const measured = computeBounds();
      if (!measured) return;
      const { desiredW, desiredH } = measured;
      const key = `${effectivePosition}:${presentation?.nx ?? ""}:${presentation?.ny ?? ""}:${isClickThroughMode ? 1 : 0}:${pendingApproval ? 1 : 0}`;
      if (
        !allowShow &&
        Math.abs(desiredW - lastW) < 6 &&
        Math.abs(desiredH - lastH) < 6 &&
        key === lastKey
      ) {
        return;
      }
      lastW = desiredW;
      lastH = desiredH;
      lastKey = key;
      const payload = {
        position: effectivePosition,
        nx: presentation?.nx,
        ny: presentation?.ny,
        widthPx: desiredW,
        heightPx: desiredH,
        focus: Boolean(pendingApproval),
        clickThrough: isClickThroughMode,
      };
      if (allowShow || !stageWindowShownRef.current) {
        stageWindowShownRef.current = true;
        void showAmbientStage(payload);
      } else {
        void resizeAmbientStage(payload);
      }
    };

    raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        syncBounds(true);
      });
    });

    const ro = new ResizeObserver(() => {
      if (!stageWindowShownRef.current) return;
      window.cancelAnimationFrame(raf2);
      raf2 = window.requestAnimationFrame(() => syncBounds(false));
    });
    ro.observe(el);

    return () => {
      cancelled = true;
      ro.disconnect();
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
    };
  }, [
    effectivePosition,
    isClickThroughMode,
    fadingOut,
    pendingApproval,
    presentation,
    traceOpen,
    replyOpen,
    hovered,
  ]);

  const sendFollowUp = useCallback(async () => {
    const text = followUpText.trim();
    if (!text) return;
    setFollowUpText("");
    setReplyOpen(false);
    setPinned(false);
    dismissStage();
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
  }, [followUpText, dismissStage]);

  const accentColor =
    presentation?.accentHex ?? TONE_ACCENT_MAP[presentation?.tone ?? "aurora"];
  const customTextColor = presentation?.textColorHex;
  const backdropDim =
    !pendingApproval && presentation ? (presentation.backdropDim ?? 0) : 0;

  const progressRatio =
    presentation && presentation.autoDismiss && presentation.durationMs > 0
      ? Math.max(0, Math.min(1, remainingMs / presentation.durationMs))
      : 0;

  if (!pendingApproval && !presentation) {
    return <div className="spatial-stage-root empty" />;
  }

  const revealChrome = hovered || replyOpen || inputFocused || traceOpen || isErrorStage;
  const compactTauriHost = isTauriRuntime() && effectivePosition !== "full_canvas";

  const customAnchorStyle: React.CSSProperties =
    effectivePosition === "custom" && !isTauriRuntime()
      ? {
          position: "fixed",
          left: `${Math.round((presentation?.nx ?? 0.5) * 100)}%`,
          top: `${Math.round((presentation?.ny ?? 0.5) * 100)}%`,
          transform: "translate(-50%, -50%)",
        }
      : {};

  const widthLimitStyle: React.CSSProperties = presentation?.maxWidthPx
    ? { maxWidth: `${presentation.maxWidthPx}px` }
    : {};

  return (
    <div
      className={[
        "spatial-stage-root",
        `pos-${effectivePosition}`,
        compactTauriHost ? "tauri-compact-host" : "",
        fadingOut ? "fading-out" : "",
      ]
        .filter(Boolean)
        .join(" ")}
      style={
        {
          "--stage-accent": accentColor,
          ...(customTextColor ? { "--stage-text-color": customTextColor } : {}),
          background:
            backdropDim > 0.01
              ? `radial-gradient(ellipse 74% 68% at 50% 50%, rgba(5, 8, 16, ${Math.min(0.84, backdropDim + 0.32)}) 0%, rgba(5, 8, 16, ${Math.min(0.68, backdropDim)}) 100%)`
              : "transparent",
        } as React.CSSProperties
      }
      onClick={(e) => {
        // Clicking empty dimmed backdrop dismisses full-canvas projections effortlessly
        if (backdropDim > 0.01 && e.target === e.currentTarget && !pendingApproval) {
          dismissStage();
        }
      }}
    >
      <div
        ref={contentMeasureRef}
        className={`spatial-content-anchor ${revealChrome ? "chrome-revealed" : ""}`}
        style={{ ...customAnchorStyle, ...widthLimitStyle }}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => {
          if (!inputFocused) setHovered(false);
        }}
      >
        {/* 1. High-Priority Unforgeable Hard Confirmation Card */}
        {pendingApproval && (
          <div
            className={`ambient-approval-card ${pendingApproval.hardConfirm ? "hard-confirm" : ""}`}
          >
            <div className="ambient-approval-head">
              <div className="ambient-approval-title-group">
                <span className="ambient-approval-dot" />
                <span className="ambient-approval-badge">
                  {pendingApproval.hardConfirm
                    ? msg.stage.hardConfirmTitle
                    : msg.orb.approvalBadge}
                </span>
              </div>
              <code className="ambient-approval-tool">
                {pendingApproval.toolName}
              </code>
            </div>
            <p className="ambient-approval-summary">{pendingApproval.summary}</p>
            <div className="ambient-approval-params">
              <div className="ambient-params-caption">VERIFIED RAW PARAMETERS</div>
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
                <span>{msg.orb.deny}</span>
                <kbd className="ambient-kbd">Esc</kbd>
              </button>
              <button
                type="button"
                className="ambient-btn-allow"
                onClick={() => void handleApprovalDecision(true)}
              >
                <CheckIcon size={13} />
                <span>{msg.orb.approve}</span>
                <kbd className="ambient-kbd allow">↵</kbd>
              </button>
            </div>
          </div>
        )}

        {/* 2. Pure Frameless Spatial Output (Zero Chrome by Default; Hover Reveals Edge Bar) */}
        {!pendingApproval && presentation && (
          <div
            className={[
              "spatial-output-wrap",
              `visual-${visualStyle}`,
              `scale-${presentation.fontScale}`,
              `align-${presentation.align ?? "center"}`,
              isClickThroughMode ? "passive-pass-through" : "",
            ]
              .filter(Boolean)
              .join(" ")}
          >
            {/* Hover-Only Edge Floating Micro Toolbar */}
            <div
              className={`spatial-hover-bar ${revealChrome ? "visible" : ""}`}
              role="toolbar"
            >
              {traceLines.length > 0 && (
                <button
                  type="button"
                  className={`spatial-micro-pill ${traceOpen ? "active" : ""}`}
                  onClick={() => setTraceOpen((v) => !v)}
                >
                  {msg.orb.stepsCompleted(traceLines.length)}
                </button>
              )}
              <button
                type="button"
                className={`spatial-micro-btn ${replyOpen ? "active" : ""}`}
                onClick={() => setReplyOpen((v) => !v)}
                title={msg.stage.followUpPlaceholder}
              >
                <CommandIcon size={12} />
              </button>
              <button
                type="button"
                className="spatial-micro-btn"
                onClick={() => void triggerVoiceFromUi()}
                title={msg.orb.dockMicStart}
              >
                <MicIcon size={12} />
              </button>
              <button
                type="button"
                className={`spatial-micro-btn ${pinned ? "active" : ""}`}
                onClick={() => setPinned((p) => !p)}
                title={msg.stage.pinHint}
              >
                <PinIcon size={12} />
              </button>
              <button
                type="button"
                className="spatial-micro-btn"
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
                className="spatial-micro-btn"
                onClick={dismissStage}
                title="Esc"
              >
                <CloseIcon size={12} />
              </button>
            </div>

            {/* Mode A: Skydive Signature Crisp Black Pill + Living Companion Dot */}
            {visualStyle === "pill" && (
              <div className="skydive-pill-row">
                <div className="skydive-pill-bubble">
                  <MarkdownRenderer
                    content={presentation.content}
                    className="skydive-pill-md"
                  />
                  {presentation.autoDismiss &&
                    presentation.durationMs > 0 &&
                    !pinned && (
                      <div className="spatial-hairline-track pill-track">
                        <div
                          className={`spatial-hairline-fill ${pauseTimer ? "paused" : ""}`}
                          style={{ width: `${Math.round(progressRatio * 100)}%` }}
                        />
                      </div>
                    )}
                </div>
                <span
                  className={`skydive-pill-dot tone-${presentation.tone}`}
                  aria-hidden="true"
                />
              </div>
            )}

            {/* Mode B: Pure Transparent Frameless Typography Directly on Desktop */}
            {visualStyle === "canvas_text" && (
              <div className="spatial-canvas-text">
                {presentation.title && (
                  <div className="spatial-canvas-kicker">{presentation.title}</div>
                )}
                <MarkdownRenderer
                  content={presentation.content}
                  className="spatial-canvas-md"
                />
                {presentation.autoDismiss &&
                  presentation.durationMs > 0 &&
                  !pinned && (
                    <div className="spatial-hairline-track canvas-track">
                      <div
                        className={`spatial-hairline-fill ${pauseTimer ? "paused" : ""}`}
                        style={{ width: `${Math.round(progressRatio * 100)}%` }}
                      />
                    </div>
                  )}
              </div>
            )}

            {/* Mode C: Borderless Clean Reading Block (Zero Header/Footer Chrome) */}
            {visualStyle === "editorial" && (
              <div className="spatial-editorial-sheet">
                {presentation.title && (
                  <div className="spatial-editorial-title">{presentation.title}</div>
                )}
                <MarkdownRenderer content={presentation.content} />
                {isErrorStage && (
                  <div className="ambient-error-cta" style={{ padding: "10px 0 0" }}>
                    <button
                      type="button"
                      className="ambient-cta-btn"
                      onClick={() => void openSettingsTab("models")}
                    >
                      {msg.orb.fixOpenModels}
                    </button>
                  </div>
                )}
                {presentation.autoDismiss &&
                  presentation.durationMs > 0 &&
                  !pinned && (
                    <div className="spatial-hairline-track editorial-track">
                      <div
                        className={`spatial-hairline-fill ${pauseTimer ? "paused" : ""}`}
                        style={{ width: `${Math.round(progressRatio * 100)}%` }}
                      />
                    </div>
                  )}
              </div>
            )}

            {/* Mode D: Ultra-Light Toast */}
            {visualStyle === "toast" && (
              <div className="spatial-toast-strip">
                <span className="spatial-toast-dot" />
                <MarkdownRenderer content={presentation.content} />
              </div>
            )}

            {/* Optional Expandable Execution Trace (Only when toggled via hover bar) */}
            {traceOpen && traceLines.length > 0 && (
              <div className="spatial-hover-drawer">
                {traceLines.map((line, idx) => (
                  <div
                    key={`${idx}-${line.slice(0, 12)}`}
                    className="ambient-trace-line"
                  >
                    {line}
                  </div>
                ))}
              </div>
            )}

            {/* Optional Inline Follow-up Input (Revealed on demand from hover bar) */}
            {replyOpen && (
              <div className="spatial-hover-reply">
                <input
                  type="text"
                  autoFocus
                  className="spatial-reply-input"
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
                  className="spatial-micro-btn"
                  onClick={() => void triggerVoiceFromUi()}
                  title={msg.orb.dockMicStart}
                >
                  <MicIcon size={12} />
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
