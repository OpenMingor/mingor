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
import {
  isTauriRuntime,
  launchLocalApp,
  listenChatStream,
  listenConfigUpdated,
  listenHudNotice,
  listenOrbState,
  listenVoiceHotkey,
  loadAppConfig,
  openDesktopWindow,
  resolveToolApproval,
  saveAppConfig,
  submitUserTurn,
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
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(
    null,
  );
  const [pendingApproval, setPendingApproval] = useState<{
    actionId: string;
    toolName: string;
    rawMechanicalParams: Record<string, string>;
    summary: string;
  } | null>(null);

  const orbHostRef = useRef<HTMLDivElement | null>(null);
  const pointerOffsetRef = useRef<[number, number]>([0, 0]);
  const dragOffsetRef = useRef<[number, number]>([0, 0]);
  const dragTrackRef = useRef<{
    active: boolean;
    startedDrag: boolean;
    startX: number;
    startY: number;
  }>({ active: false, startedDrag: false, startX: 0, startY: 0 });
  const lastInteractionAtRef = useRef<number>(Date.now());

  const orbStateRef = useRef<OrbState>(orbState);
  orbStateRef.current = orbState;

  const idleAsleepRef = useRef<boolean>(idleAsleep);
  idleAsleepRef.current = idleAsleep;

  const configRef = useRef<MingorConfig>(config);
  configRef.current = config;

  const lastTurnChannelRef = useRef<"voice" | "text">("text");

  const wakeCompanion = useCallback(() => {
    lastInteractionAtRef.current = Date.now();
    if (idleAsleepRef.current) {
      setIdleAsleep(false);
    }
  }, []);

  const startVoiceListening = useCallback(async () => {
    wakeCompanion();
    if (orbStateRef.current === "privacy_locked") {
      setHudMeta("隐私暂停中");
      setHudText("右键灵体可随时解除隐私锁定。");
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
    setHudMeta(
      cfg.micTriggerMode === "push_to_talk"
        ? "LISTENING · 松开发送"
        : "LISTENING · 说完自动发送",
    );
    setHudText("正在聆听你的声音...");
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
          setHudMeta("THINKING · 语音指令已发送");
          setHudText(`你: ${finalText}`);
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
        onInfo: (message) => {
          setOrbState("idle");
          setHudMeta("原生麦克风就绪");
          setHudText(message);
          setShowHud(true);
        },
        onError: (message) => {
          setOrbState("idle");
          setHudMeta("语音引擎提示");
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

  // Idle Sleep watcher (closes eyes peacefully after configured idle minutes)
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

  // Close context menu when clicking outside or pressing Escape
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
    void loadAppConfig().then(setConfig).catch(() => {});

    const unlisteners: Array<() => void> = [];
    void listenConfigUpdated((cfg) => setConfig(cfg)).then((fn) =>
      unlisteners.push(fn),
    );
    void listenOrbState((st) => {
      if (st !== "idle") wakeCompanion();
      setOrbState(st);
    }).then((fn) => unlisteners.push(fn));
    void listenHudNotice((msg) => {
      wakeCompanion();
      ttsRef.current?.stop();
      micRef.current?.stop();
      setPendingApproval(null);
      setHudText(msg);
      setHudMeta("SECURITY NOTICE");
      setShowHud(true);
    }).then((fn) => unlisteners.push(fn));

    void listenVoiceHotkey((payload) => {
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
    }).then((fn) => unlisteners.push(fn));

    void listenChatStream((evt: ChatStreamEvent) => {
      wakeCompanion();
      const cfg = configRef.current;
      const shouldSpeak =
        cfg.outputMode === "voice_first" ||
        (cfg.outputMode === "smart_follow" &&
          lastTurnChannelRef.current === "voice");

      if (evt.type === "tier0_hit") {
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
          const appName = evt.actionLabel.replace(/^启动本地应用\s*/, "").trim();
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
      } else if (evt.type === "tool_result") {
        setPendingApproval(null);
        setHudMeta(`${evt.ok ? "PASSED" : "BLOCKED"} · ${evt.toolName}`);
        setHudText(evt.summary);
        setShowHud(true);
      } else if (evt.type === "route") {
        ttsRef.current?.stop();
        setHudText("");
        setHudMeta(`${evt.modelUsed} · ${evt.target}`);
        setShowHud(true);
        if (evt.target === "virtual_browser") {
          void openDesktopWindow("pip-stage");
        }
      } else if (evt.type === "delta") {
        setHudText((prev) => prev + evt.text);
        setShowHud(true);
        if (shouldSpeak) {
          ttsRef.current?.pushDelta(evt.text, cfg.voiceEngine);
        }
      } else if (evt.type === "usage") {
        const totalTok = evt.inputTokens + evt.outputTokens;
        const formatted =
          totalTok >= 1000 ? `${(totalTok / 1000).toFixed(1)}k` : String(totalTok);
        setHudMeta(
          (prev) =>
            `${prev} · ${formatted} tok${evt.cachedInputTokens > 0 ? " · cached" : ""}`,
        );
      } else if (evt.type === "done") {
        if (shouldSpeak) {
          ttsRef.current?.flush(cfg.voiceEngine);
        }
      } else if (evt.type === "error") {
        setHudText((prev) => `${prev ? `${prev}\n` : ""}错误: ${evt.message}`);
        setShowHud(true);
      }
    }).then((fn) => unlisteners.push(fn));

    return () => {
      micRef.current?.stop();
      ttsRef.current?.stop();
      for (const fn of unlisteners) fn();
    };
  }, [startVoiceListening, stopVoiceListening, wakeCompanion]);

  useEffect(() => {
    const host = orbHostRef.current;
    if (!host) return;

    const theme = registry.create(config.orbThemeId);
    theme.mount(host, {
      eyeTracking: config.companionBehavior?.eyeTracking ?? true,
      audioResonance: config.companionBehavior?.audioResonance ?? true,
    });
    const dpr = window.devicePixelRatio || 1;
    theme.resize(host.clientWidth || 158, host.clientHeight || 158, dpr);

    let rafId = 0;
    const render = (ts: number) => {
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

      theme.update({
        timestamp: ts,
        state,
        audioAmplitude: amp,
        bands,
        progress: state === "acting" ? (ts * 0.00028) % 1 : undefined,
        pointerOffset: pointerOffsetRef.current,
        dragOffset: dragOffsetRef.current,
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
    };
  }, [config.orbThemeId, config.companionBehavior, registry]);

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
        ? "已切换为「纯浮窗静音模式」，办公室完全不发声。"
        : "已恢复「智能跟随输出模式」。",
    );
    setShowHud(true);
  };

  const togglePrivacyLock = () => {
    wakeCompanion();
    if (orbState === "privacy_locked") {
      setOrbState("idle");
      setHudMeta("PRIVACY UNLOCKED");
      setHudText("已恢复常规待机状态。");
    } else {
      ttsRef.current?.stop();
      micRef.current?.stop();
      setOrbState("privacy_locked");
      setHudMeta("PRIVACY LOCKED");
      setHudText("已进入隐私闭眼休眠，暂停语音与屏幕感知。");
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

    // Give subtle spring tilt feedback during drag
    dragOffsetRef.current = [
      Math.max(-1, Math.min(1, dx / 48)),
      Math.max(-1, Math.min(1, dy / 48)),
    ];

    if (dist > 6 && !drag.startedDrag) {
      drag.startedDrag = true;
      if (isTauriRuntime()) {
        // Trigger native OS frameless window drag with spring tail sway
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
    const menuWidth = 190;
    const menuHeight = 250;
    const x = Math.min(e.clientX, Math.max(8, window.innerWidth - menuWidth - 8));
    const y = Math.min(e.clientY, Math.max(8, window.innerHeight - menuHeight - 8));
    setContextMenu({ x, y });
  };

  const isListening = orbState === "listening";
  const showStateChip = orbState !== "idle" || idleAsleep;

  return (
    <div className="orb-window">
      {/* 1. Unforgeable Raw Mechanical Parameter Approval Card (Redline #10) */}
      {pendingApproval && (
        <div className="approval-popover">
          <div className="approval-header">
            <span className="approval-badge">
              <LockIcon size={12} />
              高危参数审批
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
              Deny
            </button>
            <button
              type="button"
              className="approval-btn approve"
              onClick={() => void handleApprovalDecision(true)}
            >
              Approve
            </button>
          </div>
        </div>
      )}

      {/* 2. Sleek Compact Obsidian HUD Reply Bubble */}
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
                title={hudPinned ? "取消固定" : "固定气泡"}
              >
                <PinIcon size={12} />
              </button>
              <button
                type="button"
                className="icon-ghost-btn"
                onClick={() => void navigator.clipboard?.writeText(hudText)}
                title="复制回复"
              >
                <CopyIcon size={12} />
              </button>
              {!hudPinned && (
                <button
                  type="button"
                  className="icon-ghost-btn"
                  onClick={() => setShowHud(false)}
                  title="收起气泡"
                >
                  <CloseIcon size={12} />
                </button>
              )}
            </div>
          </div>
          <div className="floating-hud-body">{hudText || "..."}</div>
        </div>
      )}

      {/* 3. Pure Frameless 3D Companion Stage + Hover-Only 5-Icon Micro Pill Dock */}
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
          onPointerDown={handleCompanionPointerDown}
          onPointerMove={handleCompanionPointerMove}
          onPointerUp={handleCompanionPointerUp}
          onDoubleClick={() => {
            lastTurnChannelRef.current = "text";
            void toggleCommandBar();
          }}
          onContextMenu={handleContextMenu}
          title="单击语音 · 拖动移动 · 双击指令窗 · 右键切换形态与静音"
        >
          <span
            className={`companion-state-chip ${orbState} ${showStateChip ? "force-visible" : ""}`}
          >
            {idleAsleep && orbState === "idle" ? "SLEEPING" : STATE_LABELS[orbState]}
          </span>
          <div className="companion-canvas-host" ref={orbHostRef} />
        </div>

        <div className="micro-pill-dock" role="toolbar" aria-label="Mingor 快捷操作">
          <button
            type="button"
            className={`micro-dock-btn ${isListening ? "active" : ""}`}
            onClick={toggleVoiceClick}
            title={isListening ? "停止语音聆听" : "开始实时语音 (Alt+Space)"}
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
            title="静默图文指令窗 (Cmd/Ctrl+Shift+Space)"
          >
            <CommandIcon size={14} />
          </button>
          <button
            type="button"
            className="micro-dock-btn"
            onClick={() => void openDesktopWindow("pip-stage")}
            title="画中画虚拟浏览器（不抢主屏鼠标）"
          >
            <PipIcon size={14} />
          </button>
          <button
            type="button"
            className="micro-dock-btn"
            onClick={() => void openDesktopWindow("settings")}
            title="打开 Mingor 设置中心"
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
            title="硬件级急停 (2×ESC)"
          >
            <StopSquareIcon size={13} />
          </button>
        </div>
      </div>

      {/* 4. Right-Click Obsidian Quick Context Menu */}
      {contextMenu && (
        <div
          className="orb-context-menu"
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="ctx-section-label">Companion Form</div>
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
                <span>{meta.chineseName}</span>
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
                ? "恢复智能语音跟随"
                : "切换办公纯浮窗静音"}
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
              {orbState === "privacy_locked" ? "解除隐私休眠" : "隐私暂停（闭眼休眠）"}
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
            <span>打开设置中心...</span>
            <SettingsIcon size={13} />
          </button>
        </div>
      )}
    </div>
  );
}
