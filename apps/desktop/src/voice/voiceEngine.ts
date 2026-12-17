import {
  SentenceChunker,
  type VoiceEngineConfig,
} from "@mingor/shared";
import {
  isTauriRuntime,
  listenAudioSpectrum,
  startNativeMic,
  stopNativeMic,
  synthesizeVoice,
  transcribeVoice,
} from "../bridge";

export interface AudioSpectrumSample {
  amplitude: number;
  bands: [number, number, number];
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<{
    isFinal: boolean;
    0?: { transcript?: string };
  }>;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

function createWebSpeechRecognition(): SpeechRecognitionLike | null {
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  return Ctor ? new Ctor() : null;
}

async function blobToBase64(blob: Blob): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
  return dataUrl.split(",")[1] ?? "";
}

/**
 * Low-latency streaming sentence TTS player with immediate < 20ms barge-in stop.
 */
export class StreamingSpeechPlayer {
  private readonly chunker = new SentenceChunker();
  private readonly queue: string[] = [];
  private speaking = false;
  private activeAudio: HTMLAudioElement | null = null;
  private generationId = 0;
  private lastEnqueuedClause = "";
  private onErrorCb: ((message: string) => void) | null = null;

  setErrorHandler(cb: ((message: string) => void) | null): void {
    this.onErrorCb = cb;
  }

  isSpeaking(): boolean {
    return this.speaking;
  }

  pushDelta(delta: string, voiceConfig: VoiceEngineConfig): void {
    const clauses = this.chunker.push(delta);
    for (const c of clauses) {
      this.enqueueClause(c, voiceConfig);
    }
  }

  flush(voiceConfig: VoiceEngineConfig): void {
    const last = this.chunker.flush();
    if (last) {
      this.enqueueClause(last, voiceConfig);
    }
  }

  speakImmediate(text: string, voiceConfig: VoiceEngineConfig): void {
    this.stop();
    this.enqueueClause(text, voiceConfig);
  }

  stop(): void {
    this.generationId += 1;
    this.chunker.reset();
    this.queue.length = 0;
    this.lastEnqueuedClause = "";
    this.speaking = false;
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    if (this.activeAudio) {
      this.activeAudio.pause();
      this.activeAudio.src = "";
      this.activeAudio = null;
    }
  }

  private enqueueClause(clause: string, voiceConfig: VoiceEngineConfig): void {
    const normalized = clause.trim();
    if (!normalized) return;
    // Guard against duplicate clause replay or runaway queue buildup
    if (normalized === this.lastEnqueuedClause || this.queue.length >= 16) {
      return;
    }
    this.lastEnqueuedClause = normalized;
    this.queue.push(normalized);
    if (!this.speaking) {
      void this.drainQueue(this.generationId, voiceConfig);
    }
  }

  private async drainQueue(
    gen: number,
    voiceConfig: VoiceEngineConfig,
  ): Promise<void> {
    this.speaking = true;
    try {
      while (this.queue.length > 0 && gen === this.generationId) {
        const sentence = this.queue.shift();
        if (!sentence) continue;
        if (voiceConfig.ttsMode === "openai_compatible") {
          await this.playRemoteTts(sentence, gen);
        } else {
          await this.playSystemSpeech(sentence, voiceConfig, gen);
        }
      }
    } finally {
      if (gen === this.generationId) {
        this.speaking = false;
      }
    }
  }

  private playSystemSpeech(
    text: string,
    voiceConfig: VoiceEngineConfig,
    gen: number,
  ): Promise<void> {
    if (
      typeof window === "undefined" ||
      !("speechSynthesis" in window) ||
      gen !== this.generationId
    ) {
      return Promise.resolve();
    }

    return new Promise<void>((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        resolve();
      };
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = voiceConfig.sttLanguage || "zh-CN";
      utter.rate = voiceConfig.ttsSpeed;
      utter.onend = done;
      utter.onerror = done;
      window.speechSynthesis.speak(utter);
    });
  }

  private async playRemoteTts(text: string, gen: number): Promise<void> {
    if (gen !== this.generationId) return;
    try {
      const res = await synthesizeVoice(text);
      if (gen !== this.generationId || !res.audioBase64) return;
      await new Promise<void>((resolve) => {
        const audio = new Audio(`data:${res.mimeType};base64,${res.audioBase64}`);
        this.activeAudio = audio;
        audio.onended = () => {
          this.activeAudio = null;
          resolve();
        };
        audio.onerror = () => {
          this.activeAudio = null;
          resolve();
        };
        void audio.play().catch(() => resolve());
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.onErrorCb?.(msg);
    }
  }
}

export interface MicSessionCallbacks {
  onSpeechStart?: () => void;
  onInterimTranscript?: (text: string) => void;
  onFinalTranscript: (text: string) => void;
  onBargeIn?: () => void;
  onNativeCapturedNoStt?: (durationSec: string) => void;
  onInfo?: (message: string) => void;
  onError?: (message: string) => void;
}

/**
 * Dual-backend real-time microphone engine:
 * - Inside Tauri desktop app: uses Rust native `cpal` (macOS CoreAudio / Windows WASAPI),
 *   bypassing WKWebView `navigator.mediaDevices` restrictions completely.
 * - Inside browser preview: gracefully falls back to Web Audio API + MediaRecorder.
 */
export class RealtimeMicCapture {
  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private stream: MediaStream | null = null;
  private freqBins: Uint8Array<ArrayBuffer> | null = null;
  private timeBins: Uint8Array<ArrayBuffer> | null = null;

  private recorder: MediaRecorder | null = null;
  private recordedChunks: Blob[] = [];
  private recognition: SpeechRecognitionLike | null = null;

  private nativeMode = false;
  private nativeSpectrum: AudioSpectrumSample = { amplitude: 0, bands: [0, 0, 0] };
  private nativeSpeechDetected = false;
  private unlistenSpectrum: (() => void) | null = null;
  private activeVoiceConfig: VoiceEngineConfig | null = null;
  private activeCallbacks: MicSessionCallbacks | null = null;

  private active = false;
  private transcribing = false;
  private sessionGen = 0;
  private voiceHoldMs = 0;
  private silenceMs = 0;
  private idleNoSpeechMs = 0;
  private hasHeardSpeech = false;
  private lastSampleTs = 0;

  isActive(): boolean {
    return this.active;
  }

  isTranscribing(): boolean {
    return this.transcribing;
  }

  async start(
    voiceConfig: VoiceEngineConfig,
    options: { autoStopOnSilence: boolean },
    callbacks: MicSessionCallbacks,
  ): Promise<void> {
    if (this.active) return;

    this.sessionGen += 1;
    this.active = true;
    this.transcribing = false;
    this.activeVoiceConfig = voiceConfig;
    this.activeCallbacks = callbacks;
    this.voiceHoldMs = 0;
    this.silenceMs = 0;
    this.idleNoSpeechMs = 0;
    this.hasHeardSpeech = false;
    this.lastSampleTs = performance.now();
    this.nativeSpectrum = { amplitude: 0, bands: [0, 0, 0] };
    this.nativeSpeechDetected = false;

    // Path A: Native Rust cpal audio engine inside Tauri (macOS CoreAudio / Windows WASAPI)
    if (isTauriRuntime()) {
      this.nativeMode = true;
      try {
        this.unlistenSpectrum = await listenAudioSpectrum((payload) => {
          this.nativeSpectrum = {
            amplitude: payload.amplitude,
            bands: payload.bands,
          };
          this.nativeSpeechDetected = payload.speechDetected;
        });
        await startNativeMic();
        return;
      } catch (err) {
        this.cleanupNativeListener();
        this.active = false;
        this.nativeMode = false;
        callbacks.onError?.(
          err instanceof Error ? err.message : String(err),
        );
        return;
      }
    }

    // Path B: Browser preview fallback (standard Web Audio API)
    this.nativeMode = false;
    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== "function"
    ) {
      this.active = false;
      callbacks.onError?.(
        "当前浏览器环境不支持直接采集麦克风，请使用 HTTPS / localhost 或桌面客户端运行。",
      );
      return;
    }

    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      this.audioCtx = new AudioContext();
      const source = this.audioCtx.createMediaStreamSource(this.stream);
      this.analyser = this.audioCtx.createAnalyser();
      this.analyser.fftSize = 256;
      this.analyser.smoothingTimeConstant = 0.72;
      source.connect(this.analyser);
      this.freqBins = new Uint8Array(
        new ArrayBuffer(this.analyser.frequencyBinCount),
      );
      this.timeBins = new Uint8Array(new ArrayBuffer(this.analyser.fftSize));
    } catch (err) {
      this.active = false;
      callbacks.onError?.(
        `无法访问麦克风，请检查麦克风权限: ${err instanceof Error ? err.message : String(err)}`,
      );
      return;
    }

    if (voiceConfig.sttMode === "system_browser") {
      const rec = createWebSpeechRecognition();
      if (rec) {
        this.recognition = rec;
        rec.lang = voiceConfig.sttLanguage || "zh-CN";
        rec.continuous = !options.autoStopOnSilence;
        rec.interimResults = true;
        let finalAccum = "";

        rec.onresult = (evt) => {
          let interim = "";
          for (let i = evt.resultIndex; i < evt.results.length; i++) {
            const r = evt.results[i];
            const transcript = r?.[0]?.transcript ?? "";
            if (r?.isFinal) finalAccum += transcript;
            else interim += transcript;
          }
          const preview = (finalAccum + interim).trim();
          if (preview) {
            this.hasHeardSpeech = true;
            callbacks.onInterimTranscript?.(preview);
          }
        };
        rec.onerror = (evt) => {
          if (evt.error && evt.error !== "aborted" && evt.error !== "no-speech") {
            callbacks.onError?.(`系统语音识别错误: ${evt.error}`);
          }
        };
        rec.onend = () => {
          const text = finalAccum.trim();
          finalAccum = "";
          if (text) callbacks.onFinalTranscript(text);
        };
        try {
          rec.start();
        } catch {
          // ignore
        }
        return;
      }
    }

    if (this.stream && typeof MediaRecorder !== "undefined") {
      this.recordedChunks = [];
      const mime = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : "audio/webm";
      this.recorder = new MediaRecorder(this.stream, { mimeType: mime });
      this.recorder.ondataavailable = (evt) => {
        if (evt.data.size > 0) this.recordedChunks.push(evt.data);
      };
      this.recorder.onstop = () => {
        const chunks = this.recordedChunks.splice(0, this.recordedChunks.length);
        if (chunks.length === 0) return;
        const blob = new Blob(chunks, { type: mime });
        void (async () => {
          try {
            const b64 = await blobToBase64(blob);
            const res = await transcribeVoice(b64, mime);
            if (res.text) callbacks.onFinalTranscript(res.text);
          } catch (err) {
            callbacks.onError?.(err instanceof Error ? err.message : String(err));
          }
        })();
      };
      this.recorder.start();
    }
  }

  sampleFrame(
    now: number,
    voiceConfig: VoiceEngineConfig,
    isAiSpeaking: boolean,
    options: { autoStopOnSilence: boolean },
    callbacks: Pick<MicSessionCallbacks, "onBargeIn">,
  ): AudioSpectrumSample {
    const dt = Math.max(0, Math.min(100, now - this.lastSampleTs));
    this.lastSampleTs = now;

    if (!this.active) {
      return { amplitude: 0, bands: [0, 0, 0] };
    }

    let sample: AudioSpectrumSample;
    let isSpeech: boolean;

    if (this.nativeMode) {
      sample = this.nativeSpectrum;
      isSpeech = this.nativeSpeechDetected;
    } else {
      if (!this.analyser || !this.freqBins || !this.timeBins) {
        return { amplitude: 0, bands: [0, 0, 0] };
      }
      this.analyser.getByteTimeDomainData(this.timeBins);
      this.analyser.getByteFrequencyData(this.freqBins);

      let sumSq = 0;
      for (let i = 0; i < this.timeBins.length; i++) {
        const centered = ((this.timeBins[i] ?? 128) - 128) / 128;
        sumSq += centered * centered;
      }
      const rms = Math.sqrt(sumSq / this.timeBins.length);
      const amplitude = Math.min(1, rms * 3.8);
      const avgBand = (start: number, end: number): number => {
        let acc = 0;
        const count = Math.max(1, end - start);
        for (let i = start; i < end; i++) {
          acc += (this.freqBins?.[i] ?? 0) / 255;
        }
        return Math.min(1, acc / count);
      };
      const n = this.freqBins.length;
      sample = {
        amplitude,
        bands: [
          avgBand(0, Math.floor(n * 0.18)),
          avgBand(Math.floor(n * 0.18), Math.floor(n * 0.52)),
          avgBand(Math.floor(n * 0.52), n),
        ],
      };
      isSpeech = rms >= voiceConfig.vadEnergyThreshold;
    }

    if (isSpeech) {
      this.voiceHoldMs += dt;
      this.silenceMs = 0;
      this.idleNoSpeechMs = 0;
      if (this.voiceHoldMs >= 90) {
        if (!this.hasHeardSpeech) {
          this.hasHeardSpeech = true;
          this.activeCallbacks?.onSpeechStart?.();
        }
        if (isAiSpeaking && voiceConfig.enableBargeIn) {
          callbacks.onBargeIn?.();
        }
      }
    } else {
      this.voiceHoldMs = 0;
      if (this.hasHeardSpeech) {
        this.silenceMs += dt;
        if (options.autoStopOnSilence && this.silenceMs >= voiceConfig.vadSilenceMs) {
          this.stop();
        }
      } else if (options.autoStopOnSilence) {
        this.idleNoSpeechMs += dt;
        // Auto-cancel if user opened mic and said nothing for 8 seconds
        if (this.idleNoSpeechMs >= 8000) {
          const cb = this.activeCallbacks;
          this.cancel();
          cb?.onInfo?.("");
        }
      }
    }

    return sample;
  }

  private cleanupNativeListener(): void {
    this.unlistenSpectrum?.();
    this.unlistenSpectrum = null;
  }

  /**
   * Immediately aborts the active capture or in-flight transcription silently
   * (discards audio, emits no transcript/info/error). Used when switching to
   * text input or when the user explicitly clicks cancel.
   */
  cancel(): void {
    this.sessionGen += 1;
    const wasNative = this.nativeMode;
    this.active = false;
    this.transcribing = false;
    this.nativeMode = false;
    this.cleanupNativeListener();

    if (wasNative) {
      void stopNativeMic().catch(() => {});
    }

    if (this.recognition) {
      try {
        this.recognition.abort();
      } catch {
        // ignore
      }
      this.recognition = null;
    }

    if (this.recorder && this.recorder.state !== "inactive") {
      this.recorder.onstop = null;
      try {
        this.recorder.stop();
      } catch {
        // ignore
      }
      this.recorder = null;
    }

    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
      this.stream = null;
    }

    if (this.audioCtx) {
      void this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
    this.analyser = null;
    this.freqBins = null;
    this.timeBins = null;
  }

  stop(): void {
    if (!this.active) return;
    this.active = false;

    const callbacks = this.activeCallbacks;
    const voiceConfig = this.activeVoiceConfig;

    if (this.nativeMode) {
      this.nativeMode = false;
      this.cleanupNativeListener();
      const myGen = this.sessionGen;
      this.transcribing = true;
      void (async () => {
        try {
          const rec = await stopNativeMic();
          if (myGen !== this.sessionGen) return;
          if (!rec.wavBase64 || rec.durationMs < 250) {
            this.transcribing = false;
            callbacks?.onInfo?.("");
            return;
          }
          const isNativeSystem = voiceConfig?.sttMode !== "openai_compatible";
          callbacks?.onInterimTranscript?.(
            isNativeSystem
              ? `系统原生识别中 (${(rec.durationMs / 1000).toFixed(1)}s)...`
              : `云端转写中 (${(rec.durationMs / 1000).toFixed(1)}s)...`,
          );
          const result = await transcribeVoice(rec.wavBase64, rec.mimeType);
          if (myGen !== this.sessionGen) return;
          this.transcribing = false;
          const clean = result.text?.trim() ?? "";
          if (clean) {
            callbacks?.onFinalTranscript(clean);
          } else {
            callbacks?.onInfo?.("未识别到有效语音内容，请靠近麦克风再试一次。");
          }
        } catch (err) {
          if (myGen !== this.sessionGen) return;
          this.transcribing = false;
          callbacks?.onError?.(err instanceof Error ? err.message : String(err));
        }
      })();
      return;
    }

    if (this.recognition) {
      try {
        this.recognition.stop();
      } catch {
        // ignore
      }
      this.recognition = null;
    }

    if (this.recorder && this.recorder.state !== "inactive") {
      try {
        this.recorder.stop();
      } catch {
        // ignore
      }
      this.recorder = null;
    }

    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
      this.stream = null;
    }

    if (this.audioCtx) {
      void this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
    this.analyser = null;
    this.freqBins = null;
    this.timeBins = null;
  }
}
