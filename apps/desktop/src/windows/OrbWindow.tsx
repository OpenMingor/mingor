import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  listenVoiceHotkey,
  loadAppConfig,
  openDesktopWindow,
  saveAppConfig,
  submitUserTurn,
  toggleCommandBar,
  triggerEmergencyStop,
} from "../bridge";
import {
  RealtimeMicCapture,
  StreamingSpeechPlayer,
} from "../voice/voiceEngine";

export function OrbWindow(): React.ReactElement {
  const registry = useMemo(() => createDefaultOrbRegistry(), []);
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

  const orbHostRef = useRef<HTMLDivElement | null>(null);
  const pointerOffsetRef = useRef<[number, number]>([0, 0]);
  const orbStateRef = useRef<OrbState>(orbState);
  orbStateRef.current = orbState;

  const configRef = useRef<MingorConfig>(config);
  configRef.current = config;

  const lastTurnChannelRef = useRef<"voice" | "text">("text");

  const startVoiceListening = useCallback(async () => {
    const mic = micRef.current;
    const tts = ttsRef.current;
    if (!mic || !tts) return;

    const cfg = configRef.current;
    // Barge-in: immediately interrupt active TTS playback when user triggers mic
    if (tts.isSpeaking()) {
      tts.stop();
    }

    setOrbState("listening");
    setHudMeta(
      cfg.micTriggerMode === "push_to_talk"
        ? "正在聆听（松开热键发送）"
        : "正在聆听（说完自动发送）",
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
          setHudMeta("语音指令已发送");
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
        onError: (message) => {
          setOrbState("idle");
          setHudMeta("语音引擎提示");
          setHudText(message);
          setShowHud(true);
        },
      },
    );
  }, []);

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
    void loadAppConfig().then(setConfig).catch(() => {});

    const unlisteners: Array<() => void> = [];
    void listenConfigUpdated((cfg) => setConfig(cfg)).then((fn) =>
      unlisteners.push(fn),
    );
    void listenOrbState((st) => setOrbState(st)).then((fn) =>
      unlisteners.push(fn),
    );
    void listenHudNotice((msg) => {
      ttsRef.current?.stop();
      micRef.current?.stop();
      setHudText(msg);
      setHudMeta("系统安全通知");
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
      const cfg = configRef.current;
      const shouldSpeak =
        cfg.outputMode === "voice_first" ||
        (cfg.outputMode === "smart_follow" &&
          lastTurnChannelRef.current === "voice");

      if (evt.type === "route") {
        ttsRef.current?.stop();
        setHudText("");
        setHudMeta(`${evt.providerUsed}/${evt.modelUsed} · ${evt.target}`);
        setShowHud(true);
      } else if (evt.type === "delta") {
        setHudText((prev) => prev + evt.text);
        setShowHud(true);
        if (shouldSpeak) {
          ttsRef.current?.pushDelta(evt.text, cfg.voiceEngine);
        }
      } else if (evt.type === "usage") {
        setHudMeta(
          (prev) =>
            `${prev} · ${evt.inputTokens + evt.outputTokens} tok (cache ${evt.cachedInputTokens})`,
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
  }, [startVoiceListening, stopVoiceListening]);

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
        amp = Math.max(0.12, sample.amplitude);
        bands = sample.bands;
      } else if (tts?.isSpeaking()) {
        amp = 0.34 + 0.24 * Math.abs(Math.sin(ts * 0.011));
        bands = [amp, amp * 0.85, amp * 0.6];
      } else if (state === "thinking" || state === "acting") {
        amp = 0.22 + 0.12 * Math.abs(Math.sin(ts * 0.005));
        bands = [amp, amp * 0.72, amp * 0.52];
      }

      theme.update({
        timestamp: ts,
        state,
        audioAmplitude: amp,
        bands,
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
    if (nextOutput === "silent_hud") {
      ttsRef.current?.stop();
    }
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
          onMouseDown={() => {
            if (config.micTriggerMode === "push_to_talk") {
              void startVoiceListening();
            }
          }}
          onMouseUp={() => {
            if (config.micTriggerMode === "push_to_talk") {
              stopVoiceListening();
            }
          }}
          onClick={() => {
            if (config.micTriggerMode !== "push_to_talk") {
              if (micRef.current?.isActive()) {
                stopVoiceListening();
              } else {
                void startVoiceListening();
              }
            }
          }}
          onDoubleClick={() => void toggleCommandBar()}
          onMouseMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
            const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
            pointerOffsetRef.current = [nx, -ny];
          }}
          onMouseLeave={() => {
            pointerOffsetRef.current = [0, 0];
            if (config.micTriggerMode === "push_to_talk") {
              stopVoiceListening();
            }
          }}
          title="按住说话（或 Alt+Space）· 双击唤出静默指令窗 · 拖动边缘移动"
        />
      </div>

      <div className="orb-dock" data-tauri-drag-region>
        <button
          type="button"
          className="dock-btn"
          onClick={() => {
            lastTurnChannelRef.current = "text";
            void toggleCommandBar();
          }}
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
          onClick={() => {
            ttsRef.current?.stop();
            micRef.current?.stop();
            void triggerEmergencyStop();
          }}
          title="硬件级急停（2×ESC）"
        >
          急停
        </button>
      </div>
    </div>
  );
}
