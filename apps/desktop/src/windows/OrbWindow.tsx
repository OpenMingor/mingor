import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { createDefaultOrbRegistry } from "@mingor/orb-engine";
import {
  classifySteeringIntent,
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
  emitAmbientVoiceSubtitle,
  hideDesktopWindow,
  isTauriRuntime,
  launchLocalApp,
  listenCancelVoice,
  listenChatStream,
  listenConfigUpdated,
  listenHudNotice,
  listenOrbMoved,
  listenOrbState,
  listenStartVoice,
  listenTurnChannel,
  listenVoiceHotkey,
  loadAppConfig,
  openDesktopWindow,
  openSettingsTab,
  resolveToolApproval,
  saveAppConfig,
  steerAutonomousAgent,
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
import { playMicStartCue, playMicStopCue } from "../voice/soundCues";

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

function splitThinkingAndAnswer(raw: string): {
  thinking: string;
  answer: string;
  inThink: boolean;
} {
  let thinking = "";
  let answer = "";
  let inThink = false;
  let cursor = 0;

  while (cursor < raw.length) {
    const slice = raw.slice(cursor);
    if (!inThink) {
      const openMatch = slice.match(/<think(?:ing)?>/i);
      if (!openMatch || openMatch.index === undefined) {
        answer += slice;
        break;
      }
      answer += slice.slice(0, openMatch.index);
      cursor += openMatch.index + openMatch[0].length;
      inThink = true;
    } else {
      const closeMatch = slice.match(/<\/think(?:ing)?>/i);
      if (!closeMatch || closeMatch.index === undefined) {
        thinking += slice;
        break;
      }
      thinking += slice.slice(0, closeMatch.index);
      cursor += closeMatch.index + closeMatch[0].length;
      inThink = false;
    }
  }

  return {
    thinking: thinking.trim(),
    answer: answer.replace(/^\s+/, ""),
    inThink,
  };
}

function shouldAutoSpeakReply(
  cfg: MingorConfig,
  lastChannel: "voice" | "text",
): boolean {
  if (cfg.outputMode === "silent_hud") return false;
  if (cfg.outputMode === "voice_first") return true;
  if (cfg.hudDisplayMode === "ambient_canvas") {
    return Boolean(cfg.ambientSpeakByDefault);
  }
  if (cfg.voiceEngine.ttsMode === "openai_compatible") return true;
  return cfg.outputMode === "smart_follow" && lastChannel === "voice";
}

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
  const [processLine, setProcessLine] = useState<string>("");
  const [traceLines, setTraceLines] = useState<string[]>([]);
  const [traceExpanded, setTraceExpanded] = useState(false);
  const [inlineReply, setInlineReply] = useState("");
  const [micBands, setMicBands] = useState<[number, number, number]>([
    0.2, 0.2, 0.2,
  ]);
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
  const rawAnswerStreamRef = useRef<string>("");
  const spokenAnswerLenRef = useRef<number>(0);
  const lastToolOutcomeRef = useRef<string>("");
  const isTaskBusyRef = useRef<boolean>(false);
  const steeringSessionRef = useRef<boolean>(false);
  const activeAutoStopRef = useRef<boolean>(true);
  const singleClickTimerRef = useRef<number | null>(null);
  const lastSpokenPromptRef = useRef<string>("");
  const lastBandUiSyncRef = useRef<number>(0);

  const hasExpandedOverlay =
    Boolean(pendingApproval) ||
    showHud ||
    Boolean(contextMenu) ||
    Boolean(processLine);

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

  const cancelVoiceListening = useCallback(() => {
    steeringSessionRef.current = false;
    micRef.current?.cancel();
    void emitAmbientVoiceSubtitle("", false);
    if (orbStateRef.current === "listening") {
      setOrbState(isTaskBusyRef.current ? "acting" : "idle");
      if (!isTaskBusyRef.current) {
        setProcessLine("");
      }
    }
  }, []);

  const startVoiceListening = useCallback(
    async (source: "click" | "hotkey_hold" = "click") => {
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

      // Mutually exclusive with text command bar
      void hideDesktopWindow("command-bar");

      const cfg = configRef.current;
      if (tts.isSpeaking()) {
        tts.stop();
      }

      const autoStop =
        source === "click" || cfg.micTriggerMode !== "push_to_talk";
      activeAutoStopRef.current = autoStop;

      const busyNow = isTaskBusyRef.current;
      steeringSessionRef.current = busyNow;

      const useAmbient = cfg.hudDisplayMode === "ambient_canvas";
      const listenPrompt = `🎤 ${busyNow ? t.steeringListeningHint : t.listeningHint}`;
      setOrbState("listening");
      setShowHud(false);
      setTraceExpanded(false);
      if (useAmbient) {
        setProcessLine("");
        void emitAmbientVoiceSubtitle(listenPrompt, true);
      } else {
        setProcessLine(listenPrompt);
      }
      playMicStartCue(cfg.outputMode === "silent_hud");

      await mic.start(
        cfg.voiceEngine,
        { autoStopOnSilence: autoStop },
        {
        onSpeechStart: () => {
          const curT = msgRef.current.orb;
          const line = `🎤 ${activeAutoStopRef.current ? curT.capturingAutoStopHint : curT.listeningHint}`;
          if (configRef.current.hudDisplayMode === "ambient_canvas") {
            void emitAmbientVoiceSubtitle(line, true);
          } else {
            setProcessLine(line);
          }
        },
        onInterimTranscript: (interim) => {
          if (interim.includes("识别中") || interim.includes("转写中")) {
            playMicStopCue(configRef.current.outputMode === "silent_hud");
          }
          const line = `🎤 ${interim}`;
          if (configRef.current.hudDisplayMode === "ambient_canvas") {
            void emitAmbientVoiceSubtitle(line, true);
          } else {
            setProcessLine(line);
          }
        },
        onFinalTranscript: (finalText) => {
          const curT = msgRef.current.orb;
          const useCanvasNow = configRef.current.hudDisplayMode === "ambient_canvas";
          const wasSteering =
            steeringSessionRef.current || isTaskBusyRef.current;
          steeringSessionRef.current = false;
          lastTurnChannelRef.current = "voice";

          const voiceTurn = {
            turnId: `voice-${Date.now()}`,
            inputChannel: "voice" as const,
            text: finalText,
            attachments: [],
            timestamp: Date.now(),
          };

          if (wasSteering) {
            const disposition = classifySteeringIntent(finalText);
            setShowHud(false);
            setTraceExpanded(false);
            const steerLine =
              disposition === "abort"
                ? curT.abortedLabel
                : curT.steeredLabel(finalText.slice(0, 48));
            if (useCanvasNow) {
              void emitAmbientVoiceSubtitle(steerLine, true);
            } else {
              setProcessLine(steerLine);
            }
            setTraceLines((prev) => [
              ...prev.slice(-14),
              disposition === "abort"
                ? `⏹ ${finalText}`
                : `↪ 🎤 ${finalText}`,
            ]);

            void (async () => {
              try {
                const res = await steerAutonomousAgent(disposition, voiceTurn);
                if (res.appliedMode === "aborted_active") {
                  setPendingApproval(null);
                  isTaskBusyRef.current = false;
                  setOrbState("idle");
                  setProcessLine("");
                  if (!useCanvasNow) {
                    setHudMeta("STEER · ABORT");
                    setHudText(curT.abortedLabel);
                    setShowHud(true);
                  } else {
                    void emitAmbientVoiceSubtitle("", false);
                  }
                  return;
                }
                if (res.appliedMode === "steered_loop") {
                  setPendingApproval(null);
                  setOrbState("acting");
                  return;
                }
                // No active loop left (e.g. single-turn chat or loop just finished)
                if (disposition === "abort") {
                  isTaskBusyRef.current = false;
                  setOrbState("idle");
                  setProcessLine("");
                  void emitAmbientVoiceSubtitle("", false);
                  return;
                }
                // Seamlessly continue as a fresh contextual turn so speech is never lost
                isTaskBusyRef.current = true;
                setOrbState("thinking");
                if (!useCanvasNow) {
                  setProcessLine(curT.thinkingLabel);
                }
                await submitUserTurn(voiceTurn, []);
              } catch (err) {
                setOrbState("idle");
                setProcessLine("");
                setHudMeta(curT.voiceTipTitle);
                setHudText(err instanceof Error ? err.message : String(err));
                setShowHud(true);
              }
            })();
            return;
          }

          isTaskBusyRef.current = true;
          lastSpokenPromptRef.current = finalText;
          const shortSpoken =
            finalText.length > 26 ? `${finalText.slice(0, 26)}…` : finalText;
          setOrbState("thinking");
          setShowHud(false);
          setTraceExpanded(false);
          setTraceLines([`🎤 ${finalText}`]);
          const thinkingSubtitle = `🎤 「${shortSpoken}」 · ${curT.thinkingLabel}`;
          if (useCanvasNow) {
            setProcessLine("");
            void emitAmbientVoiceSubtitle(thinkingSubtitle, true);
          } else {
            setProcessLine(thinkingSubtitle);
          }
          void submitUserTurn(voiceTurn, []).catch((err) => {
            isTaskBusyRef.current = false;
            setOrbState("idle");
            setProcessLine("");
            void emitAmbientVoiceSubtitle("", false);
            if (!useCanvasNow) {
              setHudMeta("ERROR");
              setHudText(err instanceof Error ? err.message : String(err));
              setShowHud(true);
            }
          });
        },
        onBargeIn: () => {
          tts.stop();
        },
        onNativeCapturedNoStt: (secs) => {
          const curT = msgRef.current.orb;
          steeringSessionRef.current = false;
          setOrbState(isTaskBusyRef.current ? "acting" : "idle");
          setProcessLine("");
          void emitAmbientVoiceSubtitle("", false);
          setHudMeta(curT.nativeAudioReadyTitle);
          setHudText(curT.nativeAudioReadyBody(secs));
          setShowHud(true);
        },
        onInfo: (message) => {
          steeringSessionRef.current = false;
          setOrbState(isTaskBusyRef.current ? "acting" : "idle");
          setProcessLine("");
          void emitAmbientVoiceSubtitle("", false);
          if (!message.trim()) return;
          setHudMeta(msgRef.current.orb.voiceTipTitle);
          setHudText(message);
          setShowHud(true);
        },
        onError: (message) => {
          steeringSessionRef.current = false;
          setOrbState(isTaskBusyRef.current ? "acting" : "idle");
          setProcessLine("");
          void emitAmbientVoiceSubtitle("", false);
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
      // Keep the single-line pill alive while native STT finishes transcribing
      // so the orb window doesn't visibly collapse and re-expand 20ms later.
      if (mic.isTranscribing()) {
        if (configRef.current.hudDisplayMode === "ambient_canvas") {
          void emitAmbientVoiceSubtitle("🎤 ...", true);
        } else {
          setProcessLine("🎤 ...");
        }
      } else if (orbStateRef.current === "listening") {
        setOrbState(isTaskBusyRef.current ? "acting" : "idle");
        void emitAmbientVoiceSubtitle("", false);
        if (!isTaskBusyRef.current) {
          setProcessLine("");
        }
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
    ttsRef.current?.setErrorHandler((errMsg) => {
      if (!alive) return;
      setTraceLines((prev) => [
        ...prev.slice(-14),
        `⚠️ TTS: ${errMsg.slice(0, 180)}`,
      ]);
      setHudMeta((prev) =>
        prev.includes("TTS ✕") ? prev : prev ? `${prev} · TTS ✕` : "TTS ✕",
      );
    });
    void loadAppConfig()
      .then((cfg) => {
        if (alive) setConfig(cfg);
      })
      .catch(() => {});

    const cleanups: Array<() => void> = [
      subscribeAsync(() => listenConfigUpdated((cfg) => setConfig(cfg))),
      subscribeAsync(() =>
        listenCancelVoice(() => {
          cancelVoiceListening();
        }),
      ),
      subscribeAsync(() =>
        listenStartVoice(() => {
          void startVoiceListening("click");
        }),
      ),
      subscribeAsync(() =>
        listenTurnChannel((channel) => {
          lastTurnChannelRef.current = channel;
          if (channel === "text") {
            lastSpokenPromptRef.current = "";
            cancelVoiceListening();
          }
        }),
      ),
      subscribeAsync(() =>
        listenOrbState((st) => {
          if (st !== "idle") wakeCompanion();
          if (st === "thinking" || st === "acting" || st === "waiting_approval") {
            isTaskBusyRef.current = true;
          } else if (st === "idle" || st === "privacy_locked") {
            isTaskBusyRef.current = false;
          }
          // Preserve active microphone listening or transcription overlay mid-steer
          const voiceBusy =
            Boolean(micRef.current?.isActive()) ||
            Boolean(micRef.current?.isTranscribing());
          if (!voiceBusy) {
            setOrbState(st);
          }
          if (configRef.current.hudDisplayMode === "ambient_canvas") {
            setProcessLine("");
          } else if (st === "thinking") {
            setProcessLine((prev) => prev || msgRef.current.orb.thinkingLabel);
          } else if (st === "acting") {
            setProcessLine((prev) => prev || msgRef.current.orb.actingLabel);
          } else if (st === "idle" && !voiceBusy) {
            setProcessLine("");
          }
        }),
      ),
      subscribeAsync(() =>
        listenHudNotice((notice) => {
          wakeCompanion();
          ttsRef.current?.stop();
          micRef.current?.cancel();
          isTaskBusyRef.current = false;
          steeringSessionRef.current = false;
          lastSpokenPromptRef.current = "";
          setOrbState("idle");
          setPendingApproval(null);
          setProcessLine("");
          setTraceLines([]);
          setTraceExpanded(false);
          setHudText(notice);
          setHudMeta("KILL SWITCH");
          if (configRef.current.hudDisplayMode !== "ambient_canvas") {
            setShowHud(true);
          }
        }),
      ),
      subscribeAsync(() =>
        listenVoiceHotkey((payload) => {
          const mode = configRef.current.micTriggerMode;
          if (mode === "push_to_talk") {
            if (payload.phase === "pressed") {
              void startVoiceListening("hotkey_hold");
            } else {
              stopVoiceListening();
            }
          } else if (payload.phase === "pressed") {
            if (micRef.current?.isActive()) {
              stopVoiceListening();
            } else {
              void startVoiceListening("click");
            }
          }
        }),
      ),
      subscribeAsync(() =>
        listenChatStream((evt: ChatStreamEvent) => {
          wakeCompanion();
          const cfg = configRef.current;
          const useAmbientCanvas = cfg.hudDisplayMode === "ambient_canvas";
          const shouldSpeak = shouldAutoSpeakReply(
            cfg,
            lastTurnChannelRef.current,
          );

          if (evt.type === "tier0_hit") {
            activeTurnIdRef.current = evt.turnId;
            rawAnswerStreamRef.current = "";
            spokenAnswerLenRef.current = 0;
            lastToolOutcomeRef.current = "";
            setProcessLine("");
            setTraceLines([`⚡ ${evt.actionLabel} (${evt.latencyMs}ms)`]);
            setTraceExpanded(false);
            setHudText("");
            setHudMeta(`TIER-0 · ${evt.latencyMs}ms · 0 tok`);
            if (!useAmbientCanvas) {
              setShowHud(true);
            }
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
            if (!useAmbientCanvas && !evt.hardConfirm) {
              setPendingApproval({
                actionId: evt.actionId,
                toolName: evt.toolName,
                rawMechanicalParams: evt.rawMechanicalParams,
                summary: evt.summary,
              });
            }
          } else if (evt.type === "stage_narration") {
            if (!useAmbientCanvas) {
              setProcessLine(evt.text);
            }
            setTraceLines((prev) => [...prev.slice(-14), `⋯ ${evt.text}`]);
          } else if (evt.type === "stage_present") {
            if (useAmbientCanvas) {
              setShowHud(false);
              setProcessLine("");
            }
          } else if (evt.type === "tool_call") {
            setOrbState("acting");
            // Reset any stray draft text/speech if a tool step begins so only
            // the final concise summary appears in the result HUD and TTS.
            rawAnswerStreamRef.current = "";
            spokenAnswerLenRef.current = 0;
            ttsRef.current?.stop();
            const paramPreview = Object.entries(evt.rawMechanicalParams)
              .slice(0, 2)
              .map(([k, v]) => `${k}=${v}`)
              .join(" ");
            const entry = `⚡ ${evt.toolName}${paramPreview ? ` (${paramPreview})` : ""}`;
            // Keep thinking/execution tucked in the unobtrusive single-line pill (compact mode only)
            setShowHud(false);
            if (!useAmbientCanvas) {
              setProcessLine(entry);
            }
            setTraceLines((prev) => [...prev.slice(-14), entry]);
            if (evt.toolName.startsWith("browser.")) {
              void openDesktopWindow("pip-stage");
            }
          } else if (evt.type === "steered") {
            setPendingApproval(null);
            const curT = msgRef.current.orb;
            if (evt.disposition === "abort") {
              if (!useAmbientCanvas) setProcessLine(curT.abortedLabel);
              setTraceLines((prev) => [
                ...prev.slice(-14),
                `⏹ ${evt.instruction}`,
              ]);
            } else {
              if (!useAmbientCanvas) {
                setProcessLine(curT.steeredLabel(evt.instruction.slice(0, 48)));
              }
              setTraceLines((prev) => [
                ...prev.slice(-14),
                `↪ ${evt.instruction}`,
              ]);
            }
          } else if (evt.type === "tool_result") {
            setPendingApproval(null);
            const prefix = evt.ok ? "✓" : "✕";
            const oneLine = evt.summary.replace(/\s+/g, " ").trim().slice(0, 96);
            lastToolOutcomeRef.current = `${prefix} ${evt.toolName}: ${evt.summary.slice(0, 220)}`;
            if (!useAmbientCanvas) {
              setProcessLine(`${prefix} ${evt.toolName} · ${oneLine}`);
            }
            setTraceLines((prev) => [
              ...prev.slice(-14),
              `${prefix} ${evt.toolName}: ${evt.summary.slice(0, 200)}`,
            ]);
          } else if (evt.type === "route") {
            activeTurnIdRef.current = evt.turnId;
            rawAnswerStreamRef.current = "";
            spokenAnswerLenRef.current = 0;
            lastToolOutcomeRef.current = "";
            ttsRef.current?.stop();
            setHudText("");
            setHudMeta(`${evt.modelUsed}`);
            setShowHud(false);
            setTraceExpanded(false);
            const spoken =
              lastTurnChannelRef.current === "voice"
                ? lastSpokenPromptRef.current
                : "";
            if (spoken) {
              const shortSpoken =
                spoken.length > 26 ? `${spoken.slice(0, 26)}…` : spoken;
              setTraceLines([
                `🎤 ${spoken}`,
                `→ ${evt.modelUsed} (${evt.target})`,
              ]);
              if (!useAmbientCanvas) {
                setProcessLine(`🎤 「${shortSpoken}」 · ${evt.modelUsed}`);
              }
            } else {
              setTraceLines([`→ ${evt.modelUsed} (${evt.target})`]);
              if (!useAmbientCanvas) {
                setProcessLine(msgRef.current.orb.thinkingLabel);
              }
            }
            if (evt.target === "virtual_browser") {
              void openDesktopWindow("pip-stage");
            }
          } else if (evt.type === "delta") {
            if (
              activeTurnIdRef.current &&
              evt.turnId &&
              evt.turnId !== activeTurnIdRef.current
            ) {
              activeTurnIdRef.current = evt.turnId;
              rawAnswerStreamRef.current = evt.text;
              spokenAnswerLenRef.current = 0;
              lastToolOutcomeRef.current = "";
            } else {
              if (!activeTurnIdRef.current && evt.turnId) {
                activeTurnIdRef.current = evt.turnId;
              }
              rawAnswerStreamRef.current += evt.text;
            }

            const { thinking, answer, inThink } = splitThinkingAndAnswer(
              rawAnswerStreamRef.current,
            );
            if (thinking) {
              const latestThought = thinking
                .split(/\r?\n/)
                .map((s) => s.trim())
                .filter(Boolean)
                .slice(-1)[0];
              if (inThink && !useAmbientCanvas) {
                setProcessLine(
                  latestThought
                    ? `💭 ${latestThought.slice(0, 64)}`
                    : msgRef.current.orb.thinkingLabel,
                );
              }
              setTraceLines((prev) => {
                const withoutOldThink = prev.filter((l) => !l.startsWith("💭 "));
                return [...withoutOldThink.slice(-12), `💭 ${thinking.slice(0, 600)}`];
              });
            }

            if (answer.length > 0) {
              setProcessLine("");
              setHudText(answer);
              if (!useAmbientCanvas) {
                setShowHud(true);
              }
              if (shouldSpeak && answer.length > spokenAnswerLenRef.current) {
                const freshSpeech = answer.slice(spokenAnswerLenRef.current);
                spokenAnswerLenRef.current = answer.length;
                ttsRef.current?.pushDelta(freshSpeech, cfg.voiceEngine);
              }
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
            setProcessLine("");
            const finalClean = splitThinkingAndAnswer(
              rawAnswerStreamRef.current,
            ).answer;
            if (!finalClean && lastToolOutcomeRef.current) {
              setHudText(lastToolOutcomeRef.current);
              if (!useAmbientCanvas) {
                setShowHud(true);
              }
              if (shouldSpeak) {
                ttsRef.current?.pushDelta(
                  lastToolOutcomeRef.current,
                  cfg.voiceEngine,
                );
              }
            }
            if (shouldSpeak) {
              ttsRef.current?.flush(cfg.voiceEngine);
            }
          } else if (evt.type === "error") {
            isTaskBusyRef.current = false;
            setOrbState("idle");
            setProcessLine("");
            setHudMeta("ERROR");
            setHudText(evt.message);
            if (!useAmbientCanvas) {
              setShowHud(true);
            }
          }
        }),
      ),
    ];

    return () => {
      alive = false;
      if (singleClickTimerRef.current !== null) {
        window.clearTimeout(singleClickTimerRef.current);
        singleClickTimerRef.current = null;
      }
      ttsRef.current?.setErrorHandler(null);
      micRef.current?.cancel();
      ttsRef.current?.stop();
      for (const cleanup of cleanups) cleanup();
    };
  }, [cancelVoiceListening, startVoiceListening, stopVoiceListening, wakeCompanion]);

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
          { autoStopOnSilence: activeAutoStopRef.current },
          { onBargeIn: () => tts?.stop() },
        );
        amp = Math.max(0.14, sample.amplitude);
        bands = sample.bands;
        if (ts - lastBandUiSyncRef.current >= 75) {
          lastBandUiSyncRef.current = ts;
          setMicBands([
            Math.max(0.18, Math.min(1, sample.bands[0] * 1.35 + 0.16)),
            Math.max(0.2, Math.min(1, sample.bands[1] * 1.5 + 0.18)),
            Math.max(0.18, Math.min(1, sample.bands[2] * 1.35 + 0.16)),
          ]);
        }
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
      void startVoiceListening("click");
    }
  };

  const openTextCommandBar = () => {
    cancelVoiceListening();
    lastTurnChannelRef.current = "text";
    void toggleCommandBar();
  };

  const toggleClickActionPref = async () => {
    const nextAction =
      config.orbClickAction === "voice" ? "command_bar" : "voice";
    const updated = await saveAppConfig({
      ...config,
      orbClickAction: nextAction,
    });
    setConfig(updated);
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

  const handleApprovalDecision = useCallback(
    async (approved: boolean) => {
      if (!pendingApproval) return;
      const actionId = pendingApproval.actionId;
      setPendingApproval(null);
      await resolveToolApproval(actionId, approved);
    },
    [pendingApproval],
  );

  // Support instant keyboard Enter (Approve) / Esc (Deny) on yellow approval prompts
  useEffect(() => {
    if (!pendingApproval) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Enter") {
        e.preventDefault();
        void handleApprovalDecision(true);
      } else if (e.key === "Escape") {
        e.preventDefault();
        void handleApprovalDecision(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pendingApproval, handleApprovalDecision]);

  const handleInlineReplySend = () => {
    const trimmed = inlineReply.trim();
    if (!trimmed) return;
    setInlineReply("");
    lastTurnChannelRef.current = "text";
    lastSpokenPromptRef.current = "";
    const turnPayload = {
      turnId: `inline-${Date.now()}`,
      inputChannel: "text" as const,
      text: trimmed,
      attachments: [],
      timestamp: Date.now(),
    };
    setShowHud(false);
    setTraceExpanded(false);
    setOrbState("thinking");
    setProcessLine(msgRef.current.orb.thinkingLabel);
    void submitUserTurn(turnPayload, []).catch((err) => {
      isTaskBusyRef.current = false;
      setOrbState("idle");
      setProcessLine("");
      setHudMeta("ERROR");
      setHudText(err instanceof Error ? err.message : String(err));
      setShowHud(true);
    });
  };

  const quickFixCta: { label: string; tab: "models" | "security" } | null =
    useMemo(() => {
      const isErrorBanner = hudMeta === "ERROR";
      const isVoiceNotice =
        hudMeta === msg.orb.voiceTipTitle ||
        hudMeta === msg.orb.nativeAudioReadyTitle;
      if (!isErrorBanner && !isVoiceNotice) {
        return null;
      }

      const text = hudText.toLowerCase();
      if (
        text.includes("辅助功能") ||
        text.includes("屏幕录制") ||
        text.includes("语音识别") ||
        text.includes("麦克风") ||
        text.includes("accessibility") ||
        text.includes("screen recording") ||
        text.includes("microphone") ||
        text.includes("permission") ||
        text.includes("未授权")
      ) {
        return { label: msg.orb.fixOpenSecurity, tab: "security" };
      }

      if (
        isErrorBanner &&
        (text.includes("401") ||
          text.includes("403") ||
          text.includes("authentication") ||
          text.includes("unauthorized") ||
          text.includes("api key") ||
          text.includes("未配置") ||
          text.includes("钥匙串") ||
          text.includes("vault") ||
          text.includes("sidecar") ||
          text.includes("provider"))
      ) {
        return { label: msg.orb.fixOpenModels, tab: "models" };
      }

      return null;
    }, [
      hudMeta,
      hudText,
      msg.orb.fixOpenModels,
      msg.orb.fixOpenSecurity,
      msg.orb.nativeAudioReadyTitle,
      msg.orb.voiceTipTitle,
    ]);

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
      // Debounce 220ms so a double-click never accidentally triggers single-click voice/text
      if (singleClickTimerRef.current !== null) {
        window.clearTimeout(singleClickTimerRef.current);
        singleClickTimerRef.current = null;
      }
      singleClickTimerRef.current = window.setTimeout(() => {
        singleClickTimerRef.current = null;
        if (micRef.current?.isActive()) {
          stopVoiceListening();
          return;
        }
        if (configRef.current.orbClickAction === "voice") {
          void startVoiceListening("click");
        } else {
          openTextCommandBar();
        }
      }, 220);
    }
  };

  const handleCompanionDoubleClick = () => {
    if (singleClickTimerRef.current !== null) {
      window.clearTimeout(singleClickTimerRef.current);
      singleClickTimerRef.current = null;
    }
    if (configRef.current.orbClickAction === "voice") {
      openTextCommandBar();
    } else {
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
  const showingTickerPill = !pendingApproval && !showHud && Boolean(processLine);
  const showStateChip =
    !showingTickerPill && (orbState !== "idle" || idleAsleep);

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
              {msg.orb.deny} <span className="btn-kbd-hint">Esc</span>
            </button>
            <button
              type="button"
              className="approval-btn approve"
              onClick={() => void handleApprovalDecision(true)}
            >
              {msg.orb.approve} <span className="btn-kbd-hint">↵</span>
            </button>
          </div>
        </div>
      )}

      {!pendingApproval && !showHud && processLine && !traceExpanded && (
        <div className="process-ticker-pill">
          <button
            type="button"
            className="ticker-main-btn"
            onClick={() => {
              if (!isListening) setTraceExpanded(true);
            }}
            title={isListening ? msg.orb.listeningHint : msg.orb.expandTrace}
          >
            {isListening ? (
              <span className="ticker-eq-bars" aria-hidden="true">
                <span style={{ transform: `scaleY(${micBands[0]})` }} />
                <span style={{ transform: `scaleY(${micBands[1]})` }} />
                <span style={{ transform: `scaleY(${micBands[2]})` }} />
              </span>
            ) : (
              <span className="ticker-pulse-dot" />
            )}
            <span className="ticker-line-text">{processLine}</span>
            {!isListening && traceLines.length > 1 && (
              <span className="ticker-step-count">{traceLines.length}</span>
            )}
            {!isListening && <span className="ticker-chevron">▾</span>}
          </button>
          {isListening && (
            <div className="ticker-voice-actions">
              <button
                type="button"
                className="ticker-mini-btn confirm"
                onClick={stopVoiceListening}
                title={msg.orb.finishVoice}
              >
                <CheckIcon size={11} />
              </button>
              <button
                type="button"
                className="ticker-mini-btn cancel"
                onClick={cancelVoiceListening}
                title={msg.orb.cancelVoice}
              >
                <CloseIcon size={11} />
              </button>
            </div>
          )}
        </div>
      )}

      {!pendingApproval && !showHud && processLine && traceExpanded && (
        <div className="floating-hud trace-drawer-card">
          <div className="floating-hud-header">
            <div className="hud-meta-pill">
              <span className="ticker-pulse-dot" />
              <span className="hud-meta-text">
                {msg.orb.stepsCompleted(traceLines.length)}
              </span>
            </div>
            <div className="hud-icon-actions">
              <button
                type="button"
                className="icon-ghost-btn"
                onClick={() => setTraceExpanded(false)}
                title={msg.orb.collapseTrace}
              >
                ▴
              </button>
            </div>
          </div>
          <div className="trace-lines-list">
            {traceLines.map((line, idx) => (
              <div key={`${idx}-${line.slice(0, 12)}`} className="trace-line-item">
                {line}
              </div>
            ))}
          </div>
        </div>
      )}

      {!pendingApproval && showHud && (
        <div className="floating-hud compact-result">
          <div className="floating-hud-header">
            <div className="hud-meta-pill">
              <span className="hud-meta-dot" />
              <span className="hud-meta-text">{hudMeta || "MINGOR"}</span>
              {traceLines.length > 0 && (
                <button
                  type="button"
                  className="trace-toggle-chip"
                  onClick={() => setTraceExpanded((v) => !v)}
                  title={
                    traceExpanded ? msg.orb.collapseTrace : msg.orb.expandTrace
                  }
                >
                  {msg.orb.stepsCompleted(traceLines.length)}{" "}
                  {traceExpanded ? "▴" : "▾"}
                </button>
              )}
            </div>
            <div className="hud-icon-actions">
              <button
                type="button"
                className="icon-ghost-btn"
                onClick={() => {
                  lastTurnChannelRef.current = "text";
                  void toggleCommandBar();
                }}
                title={msg.orb.quickReply}
              >
                <CommandIcon size={12} />
              </button>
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
                  ttsRef.current?.stop();
                  setHudPinned(false);
                  setShowHud(false);
                  setTraceExpanded(false);
                }}
                title={msg.orb.close}
              >
                <CloseIcon size={13} />
              </button>
            </div>
          </div>
          {traceExpanded && traceLines.length > 0 && (
            <div className="trace-lines-list embedded">
              {traceLines.map((line, idx) => (
                <div
                  key={`${idx}-${line.slice(0, 12)}`}
                  className="trace-line-item"
                >
                  {line}
                </div>
              ))}
            </div>
          )}
          <div className="floating-hud-body">{hudText || "..."}</div>
          {quickFixCta && (
            <div className="hud-fix-row">
              <button
                type="button"
                className="hud-fix-cta"
                onClick={() => void openSettingsTab(quickFixCta.tab)}
              >
                {quickFixCta.label}
              </button>
            </div>
          )}
          <div className="hud-inline-reply">
            <input
              type="text"
              className="hud-inline-input"
              value={inlineReply}
              onChange={(e) => setInlineReply(e.target.value)}
              onKeyDown={(e) => {
                if (
                  e.key === "Enter" &&
                  !e.shiftKey &&
                  !e.nativeEvent.isComposing
                ) {
                  e.preventDefault();
                  handleInlineReplySend();
                }
              }}
              placeholder={msg.orb.inlineReplyPlaceholder}
            />
            <button
              type="button"
              className="hud-inline-mic"
              onClick={() => void startVoiceListening("click")}
              title={msg.orb.dockMicStart}
            >
              <MicIcon size={12} />
            </button>
          </div>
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
        onDoubleClick={handleCompanionDoubleClick}
        onContextMenu={handleContextMenu}
        title={
          config.orbClickAction === "voice"
            ? msg.orb.tooltipVoicePrimary
            : msg.orb.tooltip
        }
      >
        {showStateChip && (
          <span
            className={`companion-state-chip ${orbState} force-visible`}
          >
            {idleAsleep && orbState === "idle" ? "SLEEPING" : STATE_LABELS[orbState]}
          </span>
        )}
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
          onClick={openTextCommandBar}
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
            micRef.current?.cancel();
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
              void toggleClickActionPref();
            }}
          >
            <span>
              {config.orbClickAction === "voice"
                ? msg.orb.ctxClickToText
                : msg.orb.ctxClickToVoice}
            </span>
            {config.orbClickAction === "voice" ? (
              <CommandIcon size={13} />
            ) : (
              <MicIcon size={13} />
            )}
          </button>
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
