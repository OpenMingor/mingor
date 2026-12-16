import {
  SentenceChunker,
  type VoiceEngineConfig,
} from "@mingor/shared";
import { synthesizeVoice, transcribeVoice } from "../bridge";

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
    this.queue.push(clause);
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
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = voiceConfig.sttLanguage || "zh-CN";
      utter.rate = voiceConfig.ttsSpeed;
      utter.onend = () => resolve();
      utter.onerror = () => resolve();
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
    } catch {
      // Fall back silently rather than crashing speech loop
    }
  }
}

export interface MicSessionCallbacks {
  onInterimTranscript?: (text: string) => void;
  onFinalTranscript: (text: string) => void;
  onBargeIn?: () => void;
  onError?: (message: string) => void;
}

/**
 * Real-time Web Audio FFT analyzer + local RMS VAD + dual-mode STT recorder
 * (zero-config system speech recognition or OpenAI/Groq/SenseVoice compatible API).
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
  private active = false;
  private voiceHoldMs = 0;
  private silenceMs = 0;
  private hasHeardSpeech = false;
  private lastSampleTs = 0;

  isActive(): boolean {
    return this.active;
  }

  async start(
    voiceConfig: VoiceEngineConfig,
    options: { autoStopOnSilence: boolean },
    callbacks: MicSessionCallbacks,
  ): Promise<void> {
    if (this.active) return;

    this.active = true;
    this.voiceHoldMs = 0;
    this.silenceMs = 0;
    this.hasHeardSpeech = false;
    this.lastSampleTs = performance.now();

    // Open real microphone stream for 60fps FFT Orb reactivity + local VAD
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
        `无法访问麦克风，请检查系统麦克风权限: ${err instanceof Error ? err.message : String(err)}`,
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
            if (r?.isFinal) {
              finalAccum += transcript;
            } else {
              interim += transcript;
            }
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
          if (text) {
            callbacks.onFinalTranscript(text);
          }
        };

        try {
          rec.start();
        } catch {
          // Ignore double-start races
        }
        return;
      }
    }

    // OpenAI / Groq / SenseVoice / local whisper.cpp HTTP recording path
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
            if (res.text) {
              callbacks.onFinalTranscript(res.text);
            }
          } catch (err) {
            callbacks.onError?.(
              err instanceof Error ? err.message : String(err),
            );
          }
        })();
      };
      this.recorder.start();
    }
  }

  /**
   * Samples live 60fps FFT spectrum for the Fluid Orb Shader and runs local RMS VAD
   * for millisecond barge-in detection and silence auto-stop.
   */
  sampleFrame(
    now: number,
    voiceConfig: VoiceEngineConfig,
    isAiSpeaking: boolean,
    options: { autoStopOnSilence: boolean },
    callbacks: Pick<MicSessionCallbacks, "onBargeIn">,
  ): AudioSpectrumSample {
    const dt = Math.max(0, Math.min(100, now - this.lastSampleTs));
    this.lastSampleTs = now;

    if (!this.active || !this.analyser || !this.freqBins || !this.timeBins) {
      return { amplitude: 0, bands: [0, 0, 0] };
    }

    this.analyser.getByteTimeDomainData(this.timeBins);
    this.analyser.getByteFrequencyData(this.freqBins);

    // Compute normalized RMS amplitude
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
    const bands: [number, number, number] = [
      avgBand(0, Math.floor(n * 0.18)),
      avgBand(Math.floor(n * 0.18), Math.floor(n * 0.52)),
      avgBand(Math.floor(n * 0.52), n),
    ];

    // Local millisecond VAD for barge-in & silence detection
    if (rms >= voiceConfig.vadEnergyThreshold) {
      this.voiceHoldMs += dt;
      this.silenceMs = 0;
      if (this.voiceHoldMs >= 120) {
        this.hasHeardSpeech = true;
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
      }
    }

    return { amplitude, bands };
  }

  stop(): void {
    if (!this.active) return;
    this.active = false;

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
