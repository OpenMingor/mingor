import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { createDefaultOrbRegistry } from "@mingor/orb-engine";
import {
  createDefaultConfig,
  type ChatStreamEvent,
  type MingorConfig,
  type OrbState,
} from "@mingor/shared";
import {
  CheckIcon,
  CloseIcon,
  CommandIcon,
  CopyIcon,
  LockIcon,
  MicIcon,
  MoonSleepIcon,
  PinIcon,
  PipIcon,
  SettingsIcon,
  StopSquareIcon,
  VolumeOffIcon,
} from "../components/Icons";
import { getMessages, resolveLocale } from "../i18n";
import {
  isTauriRuntime,
  launchLocalApp,
  listenChatStream,
  listenConfigUpdated,
  listenHudNotice,
  listenOrbMoved,
  listenOrbState,
  listenVoiceHotkey,
  loadAppConfig,
  openDesktopWindow,
  resolveToolApproval,
  saveAppConfig,
  submitUserTurn,
  subscribeAsync,
  syncOrbWindowLayout,
  toggleCommandBar,
  triggerEmergencyStop,
} from "../bridge";
import {
  RealtimeMicCapture,
  StreamingSpeechPlayer,
} from "../voice/voiceEngine";

const STATE_LABELS: Record<OrbState, string> = {
  idle: "IDLE",
  listening: "LISTENING",
  thinking: "THINKING",
  acting: "ACTING",
  waiting_approval: "APPROVAL",
  privacy_locked: "PRIVACY LOCKED",
};

const QUICK_SKIN_IDS = [
  "mist-wisp",
  "obsidian-sprite",
  "celadon-spirit",
  "minimal-halo",
] as const;

export function OrbWindow(): React.ReactElement {
  const registry = useMemo(() => createDefaultOrbRegistry(), []);
  const themes = useMemo(() => registry.list(), [registry]);
  const micRef = useRef<RealtimeMicCapture | null>(null);
  const ttsRef = useRef<StreamingSpeechPlayer | null>(null);

  if (!micRef.current) micRef.current = new RealtimeMicCapture();
  if (!ttsRef.current) ttsRef.current = new StreamingSpeechPlayer();

  const [config, setConfig] = useState<MingorConfig>(() => createDefaultConfig());
  const [orbState, setOrbState] = useState<OrbState>("idle");
  const [hudText, setHudText] = useState<string>("");
  const [hudMeta, setHudMeta] = useState<string>("");
  const [hudPinned, setHudPinned] = useState(false);
  const [showHud, setShowHud] = useState(false);
  const [dockHovered, setDockHovered] = useState(false);
  const [idleAsleep, setIdleAsleep] = useState(false);
  const [popoverPlacement, setPopoverPlacement] = useState<"above" | "below">(
    "above",
  );
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(
    null,
  );
  const [pendingApproval, setPendingApproval] = useState<{
    actionId: string;
    toolName: string;
    rawMechanicalParams: Record<string, string>;
    summary: string;
  } | null>(null);

  const locale = resolveLocale(config.language);
  const msg = useMemo(() => getMessages(config.language), [config.language]);
  const msgRef = useRef(msg);
  msgRef.current = msg;

  const orbHostRef = useRef<HTMLDivElement | null>(null);
  const themeInstanceRef = useRef<ReturnType<typeof registry.create> | null>(
    null,
  );
  const pointerOffsetRef = useRef<[number, number]>([0, 0]);
  const dragOffsetRef = useRef<[number, number]>([0, 0]);
  const moveInertiaRef = useRef<[number, number]>([0, 0]);
  const lastMoveSampleRef = useRef<{ x: number; y: number; ts: number } | null>(
    null,
  );
  const suppressMoveUntilRef = useRef<number>(0);
  const dragTrackRef = useRef<{
    active: boolean;
    startedDrag: boolean;
    startX: number;
    startY: number;
  }>({ active: false, startedDrag: false, startX: 0, startY: 0 });
  const lastInteractionAtRef = useRef<number>(Date.now());

  const orbSizePx = Math.max(44, Math.min(128, config.orbSizePx || 76));
  const canvasSize = Math.round(
    Math.max(112, Math.min(268, orbSizePx * 2.1)),
  );
  const canvasSizeRef = useRef<number>(canvasSize);
  canvasSizeRef.current = canvasSize;

  const orbStateRef = useRef<OrbState>(orbState);
  orbStateRef.current = orbState;

  const idleAsleepRef = useRef<boolean>(idleAsleep);
  idleAsleepRef.current = idleAsleep;

  const configRef = useRef<MingorConfig>(config);
  configRef.current = config;

  const lastTurnChannelRef = useRef<"voice" | "text">("text");
  const activeTurnIdRef = useRef<string | null>(null);
  const showingToolStatusRef = useRef<boolean>(false);

  const hasExpandedOverlay =
    Boolean(pendingApproval) || showHud || Boolean(contextMenu);

  // Dynamically grow/shrink the native frameless orb window so dragging up is
  // never blocked by an invisible empty area hitting the OS top menu bar,
  // and live-resizes immediately whenever the user changes Floating Size.
  useEffect(() => {
    let active = true;
    suppressMoveUntilRef.current = performance.now() + 220;
    void syncOrbWindowLayout(hasExpandedOverlay, orbSizePx)
      .then((placement) => {
        if (active) setPopoverPlacement(placement);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [hasExpandedOverlay, orbSizePx]);

  // Listen to native OS window move events so dragging triggers genuine spring
  // tilt, tail swoosh, and jelly squash-stretch even while OS owns the drag loop.
  useEffect(() => {
    return subscribeAsync(() =>
      listenOrbMoved(({ x, y }) => {
        const now = performance.now();
        if (now < suppressMoveUntilRef.current) {
          lastMoveSampleRef.current = { x, y, ts: now };
          return;
        }
        const prev = lastMoveSampleRef.current;
        lastMoveSampleRef.current = { x, y, ts: now };
        if (!prev) return;

        const dtSec = Math.max(0.008, Math.min(0.1, (now - prev.ts) / 1000));
        const dx = x - prev.x;
        const dy = y - prev.y;
        if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return;

        // Ignore huge jumps (e.g. monitor teleport / programmatic reposition)
        if (Math.hypot(dx, dy) > 260) return;

        const vx = Math.max(-1, Math.min(1, dx / dtSec / 820));
        const vy = Math.max(-1, Math.min(1, dy / dtSec / 820));
        moveInertiaRef.current = [
          moveInertiaRef.current[0] * 0.35 + vx * 0.65,
          moveInertiaRef.current[1] * 0.35 + vy * 0.65,
        ];
      }),
    );
  }, []);

  const wakeCompanion = useCallback(() => {
    lastInteractionAtRef.current = Date.now();
    if (idleAsleepRef.current) {
      setIdleAsleep(false);
    }
  }, []);

  const startVoiceListening = useCallback(async () => {
    wakeCompanion();
    const t = msgRef.current.orb;
    if (orbStateRef.current === "privacy_locked") {
      setHudMeta(t.privacyLockedTitle);
      setHudText(t.privacyLockedBody);
      setShowHud(true);
      return;
    }

    const mic = micRef.current;
    const tts = ttsRef.current;
    if (!mic || !tts) return;

    const cfg = configRef.current;
    if (tts.isSpeaking()) {
      tts.stop();
    }

    setOrbState("listening");
    setHudMeta("LISTENING");
    setHudText(t.listeningHint);
    setShowHud(true);

    await mic.start(
      cfg.voiceEngine,
      { autoStopOnSilence: cfg.micTriggerMode !== "push_to_talk" },
      {
        onInterimTranscript: (interim) => {
          setHudText(interim);
          setShowHud(true);
        },
        onFinalTranscript: (finalText) => {
          setOrbState("thinking");
          setHudMeta("THINKING");
          setHudText(finalText);
          lastTurnChannelRef.current = "voice";
          void submitUserTurn(
            {
              turnId: `voice-${Date.now()}`,
              inputChannel: "voice",
              text: finalText,
              attachments: [],
              timestamp: Date.now(),
            },
            [],
          );
        },
        onBargeIn: () => {
          tts.stop();
        },
        onNativeCapturedNoStt: (secs) => {
          const curT = msgRef.current.orb;
          setOrbState("idle");
          setHudMeta(curT.nativeAudioReadyTitle);
          setHudText(curT.nativeAudioReadyBody(secs));
          setShowHud(true);
        },
        onInfo: (message) => {
          setOrbState("idle");
          setHudMeta(msgRef.current.orb.nativeAudioReadyTitle);
          setHudText(message);
          setShowHud(true);
        },
        onError: (message) => {
          setOrbState("idle");
          setHudMeta(msgRef.current.orb.voiceTipTitle);
          setHudText(message);
          setShowHud(true);
        },
      },
    );
  }, [wakeCompanion]);

  const stopVoiceListening = useCallback(() => {
    const mic = micRef.current;
    if (mic?.isActive()) {
      mic.stop();
      if (orbStateRef.current === "listening") {
        setOrbState("idle");
      }
    }
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => {
      const mins = configRef.current.companionBehavior?.idleSleepMinutes ?? 5;
      if (mins <= 0 || orbStateRef.current !== "idle") {
        if (idleAsleepRef.current) setIdleAsleep(false);
        return;
      }
      if (Date.now() - lastInteractionAtRef.current >= mins * 60_000) {
        setIdleAsleep(true);
      }
    }, 10_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!contextMenu) return;
    const dismiss = () => setContextMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setContextMenu(null);
    };
    window.addEventListener("pointerdown", dismiss);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", dismiss);
      window.removeEventListener("keydown", onKey);
    };
  }, [contextMenu]);

  useEffect(() => {
    let alive = true;
    void loadAppConfig()
      .then((cfg) => {
        if (alive) setConfig(cfg);
      })
      .catch(() => {});

    const cleanups: Array<() => void> = [
      subscribeAsync(() => listenConfigUpdated((cfg) => setConfig(cfg))),
      subscribeAsync(() =>
        listenOrbState((st) => {
          if (st !== "idle") wakeCompanion();
          setOrbState(st);
        }),
      ),
      subscribeAsync(() =>
        listenHudNotice((notice) => {
          wakeCompanion();
          ttsRef.current?.stop();
          micRef.current?.stop();
          setPendingApproval(null);
          setHudText(notice);
          setHudMeta("SECURITY NOTICE");
          setShowHud(true);
        }),
      ),
      subscribeAsync(() =>
        listenVoiceHotkey((payload) => {
          const mode = configRef.current.micTriggerMode;
          if (mode === "push_to_talk") {
            if (payload.phase === "pressed") {
              void startVoiceListening();
            } else {
              stopVoiceListening();
            }
          } else if (payload.phase === "pressed") {
            if (micRef.current?.isActive()) {
              stopVoiceListening();
            } else {
              void startVoiceListening();
            }
          }
        }),
      ),
      subscribeAsync(() =>
        listenChatStream((evt: ChatStreamEvent) => {
          wakeCompanion();
          const cfg = configRef.current;
          const shouldSpeak =
            cfg.outputMode === "voice_first" ||
            (cfg.outputMode === "smart_follow" &&
              lastTurnChannelRef.current === "voice");

          if (evt.type === "tier0_hit") {
            activeTurnIdRef.current = evt.turnId;
            setHudText("");
            setHudMeta(`TIER-0 · ${evt.latencyMs}ms · 0 tok`);
            setShowHud(true);
            if (evt.ruleId === "tier0.output.silent") {
              ttsRef.current?.stop();
              void saveAppConfig({ ...cfg, outputMode: "silent_hud" });
            } else if (evt.ruleId === "tier0.output.smart_follow") {
              void saveAppConfig({ ...cfg, outputMode: "smart_follow" });
            } else if (evt.ruleId === "tier0.exec.virtual") {
              void saveAppConfig({ ...cfg, executionMode: "virtual_stage" });
            } else if (evt.ruleId === "tier0.exec.host") {
              void saveAppConfig({ ...cfg, executionMode: "host_native" });
            } else if (evt.ruleId === "tier0.exec.auto") {
              void saveAppConfig({ ...cfg, executionMode: "auto" });
            } else if (evt.ruleId === "tier0.app.open") {
              const appName = evt.actionLabel
                .replace(/^启动本地应用\s*/, "")
                .trim();
              if (appName) void launchLocalApp(appName);
            }
          } else if (evt.type === "approval_required") {
            setOrbState("waiting_approval");
            setPendingApproval({
              actionId: evt.actionId,
              toolName: evt.toolName,
              rawMechanicalParams: evt.rawMechanicalParams,
              summary: evt.summary,
            });
          } else if (evt.type === "tool_call") {
            setOrbState("acting");
            showingToolStatusRef.current = true;
            const paramPreview = Object.entries(evt.rawMechanicalParams)
              .slice(0, 2)
              .map(([k, v]) => `${k}=${v}`)
              .join(" ");
            setHudMeta(`ACTING · ${evt.toolName}`);
            setHudText(
              `⚡ ${evt.toolName}${paramPreview ? ` (${paramPreview})` : ""}`,
            );
            setShowHud(true);
            if (evt.toolName.startsWith("browser.")) {
              void openDesktopWindow("pip-stage");
            }
          } else if (evt.type === "tool_result") {
            setPendingApproval(null);
            showingToolStatusRef.current = true;
            setHudMeta(`${evt.ok ? "PASSED" : "BLOCKED"} · ${evt.toolName}`);
            setHudText(evt.summary);
            setShowHud(true);
          } else if (evt.type === "route") {
            activeTurnIdRef.current = evt.turnId;
            showingToolStatusRef.current = false;
            ttsRef.current?.stop();
            setHudText("");
            setHudMeta(`${evt.modelUsed} · ${evt.target}`);
            setShowHud(true);
            if (evt.target === "virtual_browser") {
              void openDesktopWindow("pip-stage");
            }
          } else if (evt.type === "delta") {
            const resetFromToolStatus = showingToolStatusRef.current;
            showingToolStatusRef.current = false;
            if (
              resetFromToolStatus ||
              (activeTurnIdRef.current &&
                evt.turnId &&
                evt.turnId !== activeTurnIdRef.current)
            ) {
              if (evt.turnId) activeTurnIdRef.current = evt.turnId;
              setHudText(evt.text);
            } else {
              if (!activeTurnIdRef.current && evt.turnId) {
                activeTurnIdRef.current = evt.turnId;
              }
              setHudText((prev) => prev + evt.text);
            }
            setShowHud(true);
            if (shouldSpeak) {
              ttsRef.current?.pushDelta(evt.text, cfg.voiceEngine);
            }
          } else if (evt.type === "usage") {
            const totalTok = evt.inputTokens + evt.outputTokens;
            const formatted =
              totalTok >= 1000
                ? `${(totalTok / 1000).toFixed(1)}k`
                : String(totalTok);
            setHudMeta(
              (prev) =>
                `${prev} · ${formatted} tok${evt.cachedInputTokens > 0 ? " · cached" : ""}`,
            );
          } else if (evt.type === "done") {
            if (shouldSpeak) {
              ttsRef.current?.flush(cfg.voiceEngine);
            }
          } else if (evt.type === "error") {
            setHudText(
              (prev) => `${prev ? `${prev}\n` : ""}ERR: ${evt.message}`,
            );
            setShowHud(true);
          }
        }),
      ),
    ];

    return () => {
      alive = false;
      micRef.current?.stop();
      ttsRef.current?.stop();
      for (const cleanup of cleanups) cleanup();
    };
  }, [startVoiceListening, stopVoiceListening, wakeCompanion]);

  useEffect(() => {
    const host = orbHostRef.current;
    if (!host) return;

    const theme = registry.create(config.orbThemeId);
    themeInstanceRef.current = theme;
    theme.mount(host, {
      eyeTracking: config.companionBehavior?.eyeTracking ?? true,
      audioResonance: config.companionBehavior?.audioResonance ?? true,
    });
    const dpr = window.devicePixelRatio || 1;
    theme.resize(canvasSize, canvasSize, dpr);

    let rafId = 0;
    let lastRenderTs = 0;
    const render = (ts: number) => {
      const dt =
        lastRenderTs === 0
          ? 0.016
          : Math.max(0.004, Math.min(0.05, (ts - lastRenderTs) / 1000));
      lastRenderTs = ts;

      // Exponentially decay native window move inertia back to rest so the
      // engine's under-damped spring naturally wobbles & settles on stop.
      const decay = Math.exp(-dt * 8.5);
      moveInertiaRef.current = [
        Math.abs(moveInertiaRef.current[0]) < 0.004
          ? 0
          : moveInertiaRef.current[0] * decay,
        Math.abs(moveInertiaRef.current[1]) < 0.004
          ? 0
          : moveInertiaRef.current[1] * decay,
      ];

      const combinedDrag: [number, number] = [
        Math.max(
          -1,
          Math.min(1, dragOffsetRef.current[0] + moveInertiaRef.current[0]),
        ),
        Math.max(
          -1,
          Math.min(1, dragOffsetRef.current[1] + moveInertiaRef.current[1]),
        ),
      ];

      const state = orbStateRef.current;
      const cfg = configRef.current;
      const mic = micRef.current;
      const tts = ttsRef.current;

      let amp = 0.06;
      let bands: [number, number, number] = [0.06, 0.04, 0.03];

      if (mic?.isActive()) {
        const sample = mic.sampleFrame(
          ts,
          cfg.voiceEngine,
          Boolean(tts?.isSpeaking()),
          { autoStopOnSilence: cfg.micTriggerMode !== "push_to_talk" },
          { onBargeIn: () => tts?.stop() },
        );
        amp = Math.max(0.14, sample.amplitude);
        bands = sample.bands;
      } else if (tts?.isSpeaking()) {
        amp = 0.34 + 0.24 * Math.abs(Math.sin(ts * 0.011));
        bands = [amp, amp * 0.85, amp * 0.6];
      } else if (state === "thinking" || state === "acting") {
        amp = 0.2 + 0.1 * Math.abs(Math.sin(ts * 0.005));
        bands = [amp, amp * 0.72, amp * 0.52];
      }

      // Self-heal if host container ever loses its mounted canvas
      if (host.childElementCount === 0) {
        const curSize = canvasSizeRef.current;
        theme.mount(host, {
          eyeTracking: cfg.companionBehavior?.eyeTracking ?? true,
          audioResonance: cfg.companionBehavior?.audioResonance ?? true,
        });
        theme.resize(curSize, curSize, window.devicePixelRatio || 1);
      }

      theme.update({
        timestamp: ts,
        state,
        audioAmplitude: amp,
        bands,
        progress: state === "acting" ? (ts * 0.00028) % 1 : undefined,
        pointerOffset: pointerOffsetRef.current,
        dragOffset: combinedDrag,
        idleAsleep: idleAsleepRef.current,
        eyeTrackingEnabled: cfg.companionBehavior?.eyeTracking ?? true,
        audioResonanceEnabled: cfg.companionBehavior?.audioResonance ?? true,
        colorScheme: "dark",
      });
      rafId = requestAnimationFrame(render);
    };
    rafId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(rafId);
      theme.unmount();
      themeInstanceRef.current = null;
    };
  }, [config.orbThemeId, registry]);

  // Smoothly resize the active canvas buffer whenever Floating Size changes
  useEffect(() => {
    const theme = themeInstanceRef.current;
    if (!theme) return;
    const dpr = window.devicePixelRatio || 1;
    theme.resize(canvasSize, canvasSize, dpr);
  }, [canvasSize]);

  const toggleVoiceClick = () => {
    if (micRef.current?.isActive()) {
      stopVoiceListening();
    } else {
      void startVoiceListening();
    }
  };

  const toggleSilentMode = async () => {
    const nextOutput =
      config.outputMode === "silent_hud" ? "smart_follow" : "silent_hud";
    if (nextOutput === "silent_hud") {
      ttsRef.current?.stop();
    }
    const updated = await saveAppConfig({ ...config, outputMode: nextOutput });
    setConfig(updated);
    setHudMeta("OUTPUT MODE");
    setHudText(
      nextOutput === "silent_hud"
        ? msg.orb.silentEnabledBody
        : msg.orb.smartFollowBody,
    );
    setShowHud(true);
  };

  const togglePrivacyLock = () => {
    wakeCompanion();
    if (orbState === "privacy_locked") {
      setOrbState("idle");
      setHudMeta("PRIVACY UNLOCKED");
      setHudText(msg.orb.privacyOffBody);
    } else {
      ttsRef.current?.stop();
      micRef.current?.stop();
      setOrbState("privacy_locked");
      setHudMeta("PRIVACY LOCKED");
      setHudText(msg.orb.privacyOnBody);
    }
    setShowHud(true);
  };

  const handleSelectSkin = async (skinId: string) => {
    setContextMenu(null);
    const updated = await saveAppConfig({ ...config, orbThemeId: skinId });
    setConfig(updated);
  };

  const handleApprovalDecision = async (approved: boolean) => {
    if (!pendingApproval) return;
    const actionId = pendingApproval.actionId;
    setPendingApproval(null);
    await resolveToolApproval(actionId, approved);
  };

  const handleCompanionPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    wakeCompanion();
    setContextMenu(null);
    dragTrackRef.current = {
      active: true,
      startedDrag: false,
      startX: e.clientX,
      startY: e.clientY,
    };
  };

  const handleCompanionPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
    pointerOffsetRef.current = [nx, -ny];

    const drag = dragTrackRef.current;
    if (!drag.active) return;

    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    const dist = Math.hypot(dx, dy);

    dragOffsetRef.current = [
      Math.max(-1, Math.min(1, dx / 48)),
      Math.max(-1, Math.min(1, dy / 48)),
    ];

    if (dist > 6 && !drag.startedDrag) {
      drag.startedDrag = true;
      if (isTauriRuntime()) {
        void getCurrentWindow()
          .startDragging()
          .finally(() => {
            dragTrackRef.current.active = false;
            dragOffsetRef.current = [0, 0];
          });
      }
    }
  };

  const handleCompanionPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const wasDrag = dragTrackRef.current.startedDrag;
    dragTrackRef.current.active = false;
    dragTrackRef.current.startedDrag = false;
    dragOffsetRef.current = [0, 0];

    if (!wasDrag) {
      toggleVoiceClick();
    }
  };

  const handleContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    wakeCompanion();
    // Ensure window expands so the full context menu renders cleanly inside bounds
    setContextMenu({ x: 76, y: 12 });
  };

  const isListening = orbState === "listening";
  const showStateChip = orbState !== "idle" || idleAsleep;

  const overlayPanel = (
    <>
      {pendingApproval && (
        <div className="approval-popover">
          <div className="approval-header">
            <span className="approval-badge">
              <LockIcon size={12} />
              {msg.orb.approvalBadge}
            </span>
            <span className="approval-tool">{pendingApproval.toolName}</span>
          </div>
          <div className="approval-params-box">
            {Object.entries(pendingApproval.rawMechanicalParams).map(([k, v]) => (
              <div key={k} className="approval-param-row">
                <span className="approval-param-key">{k}:</span>
                <span>{v}</span>
              </div>
            ))}
          </div>
          <div className="approval-actions">
            <button
              type="button"
              className="approval-btn deny"
              onClick={() => void handleApprovalDecision(false)}
            >
              {msg.orb.deny}
            </button>
            <button
              type="button"
              className="approval-btn approve"
              onClick={() => void handleApprovalDecision(true)}
            >
              {msg.orb.approve}
            </button>
          </div>
        </div>
      )}

      {!pendingApproval && showHud && (
        <div className="floating-hud">
          <div className="floating-hud-header">
            <div className="hud-meta-pill">
              <span className="hud-meta-dot" />
              <span className="hud-meta-text">{hudMeta || "MINGOR"}</span>
            </div>
            <div className="hud-icon-actions">
              <button
                type="button"
                className={`icon-ghost-btn ${hudPinned ? "active" : ""}`}
                onClick={() => setHudPinned((v) => !v)}
                title={hudPinned ? msg.orb.unpin : msg.orb.pin}
              >
                <PinIcon size={13} />
              </button>
              <button
                type="button"
                className="icon-ghost-btn"
                onClick={() => void navigator.clipboard?.writeText(hudText)}
                title={msg.orb.copy}
              >
                <CopyIcon size={13} />
              </button>
              <button
                type="button"
                className="icon-ghost-btn close-btn"
                onClick={() => {
                  setHudPinned(false);
                  setShowHud(false);
                }}
                title={msg.orb.close}
              >
                <CloseIcon size={13} />
              </button>
            </div>
          </div>
          <div className="floating-hud-body">{hudText || "..."}</div>
        </div>
      )}
    </>
  );

  const companionStage = (
    <div
      className={`companion-stage-zone ${dockHovered || isListening ? "dock-visible" : ""}`}
      onMouseEnter={() => {
        wakeCompanion();
        setDockHovered(true);
      }}
      onMouseLeave={() => {
        setDockHovered(false);
        pointerOffsetRef.current = [0, 0];
        dragOffsetRef.current = [0, 0];
      }}
    >
      <div
        className="companion-canvas-shell"
        style={{ width: canvasSize, height: canvasSize }}
        onPointerDown={handleCompanionPointerDown}
        onPointerMove={handleCompanionPointerMove}
        onPointerUp={handleCompanionPointerUp}
        onDoubleClick={() => {
          lastTurnChannelRef.current = "text";
          void toggleCommandBar();
        }}
        onContextMenu={handleContextMenu}
        title={msg.orb.tooltip}
      >
        <span
          className={`companion-state-chip ${orbState} ${showStateChip ? "force-visible" : ""}`}
        >
          {idleAsleep && orbState === "idle" ? "SLEEPING" : STATE_LABELS[orbState]}
        </span>
        <div className="companion-canvas-host" ref={orbHostRef} />
      </div>

      <div className="micro-pill-dock" role="toolbar" aria-label="Mingor actions">
        <button
          type="button"
          className={`micro-dock-btn ${isListening ? "active" : ""}`}
          onClick={toggleVoiceClick}
          title={isListening ? msg.orb.dockMicStop : msg.orb.dockMicStart}
        >
          <MicIcon size={14} />
        </button>
        <button
          type="button"
          className="micro-dock-btn"
          onClick={() => {
            lastTurnChannelRef.current = "text";
            void toggleCommandBar();
          }}
          title={msg.orb.dockCommand}
        >
          <CommandIcon size={14} />
        </button>
        <button
          type="button"
          className="micro-dock-btn"
          onClick={() => void openDesktopWindow("pip-stage")}
          title={msg.orb.dockPip}
        >
          <PipIcon size={14} />
        </button>
        <button
          type="button"
          className="micro-dock-btn"
          onClick={() => void openDesktopWindow("settings")}
          title={msg.orb.dockSettings}
        >
          <SettingsIcon size={14} />
        </button>
        <button
          type="button"
          className="micro-dock-btn danger"
          onClick={() => {
            ttsRef.current?.stop();
            micRef.current?.stop();
            void triggerEmergencyStop();
          }}
          title={msg.orb.dockStop}
        >
          <StopSquareIcon size={13} />
        </button>
      </div>
    </div>
  );

  const windowClass = hasExpandedOverlay
    ? `orb-window expanded-${popoverPlacement}`
    : "orb-window";

  return (
    <div className={windowClass}>
      {companionStage}
      {overlayPanel}

      {contextMenu && (
        <div
          className="orb-context-menu"
          style={{
            left: contextMenu.x,
            top: popoverPlacement === "below" ? 186 : contextMenu.y,
          }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="ctx-section-label">{msg.orb.ctxForm}</div>
          {QUICK_SKIN_IDS.map((id) => {
            const meta = themes.find((t) => t.id === id);
            if (!meta) return null;
            const selected = config.orbThemeId === id;
            return (
              <button
                key={id}
                type="button"
                className={`ctx-item ${selected ? "selected" : ""}`}
                onClick={() => void handleSelectSkin(id)}
              >
                <span>{locale === "zh-CN" ? meta.chineseName : meta.name}</span>
                {selected && <CheckIcon size={12} />}
              </button>
            );
          })}
          <div className="ctx-divider" />
          <button
            type="button"
            className="ctx-item"
            onClick={() => {
              setContextMenu(null);
              void toggleSilentMode();
            }}
          >
            <span>
              {config.outputMode === "silent_hud"
                ? msg.orb.ctxSilentOff
                : msg.orb.ctxSilentOn}
            </span>
            <VolumeOffIcon size={13} />
          </button>
          <button
            type="button"
            className="ctx-item"
            onClick={() => {
              setContextMenu(null);
              togglePrivacyLock();
            }}
          >
            <span>
              {orbState === "privacy_locked"
                ? msg.orb.ctxPrivacyOff
                : msg.orb.ctxPrivacyOn}
            </span>
            <MoonSleepIcon size={13} />
          </button>
          <div className="ctx-divider" />
          <button
            type="button"
            className="ctx-item"
            onClick={() => {
              setContextMenu(null);
              void openDesktopWindow("settings");
            }}
          >
            <span>{msg.orb.ctxSettings}</span>
            <SettingsIcon size={13} />
          </button>
        </div>
      )}
    </div>
  );
}
