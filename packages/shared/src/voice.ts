import { z } from "zod";

export const SttModeSchema = z.enum(["system_browser", "openai_compatible"]);
export type SttMode = z.infer<typeof SttModeSchema>;

export const TtsModeSchema = z.enum(["system_speech", "openai_compatible"]);
export type TtsMode = z.infer<typeof TtsModeSchema>;

export const VoiceEngineConfigSchema = z.object({
  sttMode: SttModeSchema,
  sttBaseUrl: z.string().url().optional(),
  sttModel: z.string().min(1),
  sttLanguage: z.string().min(2),
  ttsMode: TtsModeSchema,
  ttsBaseUrl: z.string().url().optional(),
  ttsModel: z.string().min(1),
  ttsVoice: z.string().min(1),
  ttsSpeed: z.number().min(0.5).max(2.0),
  vadSilenceMs: z.number().int().min(300).max(4000),
  vadEnergyThreshold: z.number().min(0.005).max(0.5),
  enableBargeIn: z.boolean(),
});
export type VoiceEngineConfig = z.infer<typeof VoiceEngineConfigSchema>;

export function createDefaultVoiceEngineConfig(): VoiceEngineConfig {
  return {
    sttMode: "system_browser",
    sttBaseUrl: "https://api.openai.com/v1",
    sttModel: "whisper-1",
    sttLanguage: "zh-CN",
    ttsMode: "system_speech",
    ttsBaseUrl: "https://api.openai.com/v1",
    ttsModel: "tts-1",
    ttsVoice: "alloy",
    ttsSpeed: 1.05,
    vadSilenceMs: 900,
    vadEnergyThreshold: 0.035,
    enableBargeIn: true,
  };
}

/**
 * Strips Markdown formatting artifacts so spoken TTS output sounds natural.
 */
export function stripMarkdownForSpeech(raw: string): string {
  return raw
    .replace(/```[\s\S]*?```/g, " 代码块已显示在浮窗中。")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[*_~#>]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

const STRONG_BREAK = /[。！？!?\n]/;
const SOFT_BREAK = /[，,；;：:]/;

/**
 * Streaming sentence-level chunker for sub-300ms TTS first-audio latency.
 * Emits the first short clause aggressively so voice starts immediately while LLM streams.
 */
export class SentenceChunker {
  private buffer = "";
  private emittedFirst = false;

  push(delta: string): string[] {
    this.buffer += delta;
    const ready: string[] = [];

    while (this.buffer.length > 0) {
      const strongIdx = this.buffer.search(STRONG_BREAK);
      if (strongIdx !== -1) {
        const piece = stripMarkdownForSpeech(this.buffer.slice(0, strongIdx + 1));
        this.buffer = this.buffer.slice(strongIdx + 1);
        if (piece.length > 0) {
          this.emittedFirst = true;
          ready.push(piece);
        }
        continue;
      }

      // First-clause fast start: split on soft punctuation at index >= 6 once buffer reaches threshold
      const minSoftLen = this.emittedFirst ? 36 : 12;
      if (this.buffer.length >= minSoftLen) {
        const restIdx = this.buffer.slice(6).search(SOFT_BREAK);
        if (restIdx !== -1) {
          const softIdx = restIdx + 6;
          const piece = stripMarkdownForSpeech(this.buffer.slice(0, softIdx + 1));
          this.buffer = this.buffer.slice(softIdx + 1);
          if (piece.length > 0) {
            this.emittedFirst = true;
            ready.push(piece);
          }
          continue;
        }
      }
      break;
    }

    return ready;
  }

  flush(): string | null {
    const piece = stripMarkdownForSpeech(this.buffer);
    this.buffer = "";
    this.emittedFirst = false;
    return piece.length > 0 ? piece : null;
  }

  reset(): void {
    this.buffer = "";
    this.emittedFirst = false;
  }
}
