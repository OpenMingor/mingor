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

export const SteerDispositionSchema = z.enum(["steer", "abort", "queue_after"]);
export type SteerDisposition = z.infer<typeof SteerDispositionSchema>;

export const SteerAgentResponseSchema = z.object({
  accepted: z.boolean(),
  appliedMode: z.enum(["steered_loop", "aborted_active", "no_active_run"]),
  activeLoops: z.number().int().nonnegative(),
  queueSize: z.number().int().nonnegative(),
});
export type SteerAgentResponse = z.infer<typeof SteerAgentResponseSchema>;

const ABORT_EXACT_RE =
  /^(?:停|停下|停一下|停止|暂停|算了|取消|别做了|不用了|别管了|打住|中止|终止|别弄了|先别|stop|cancel|abort|halt|never\s*mind|forget\s+it)[。！？!.,，\s]*$/i;

const REDIRECT_HINT_RE =
  /(?:改成|换成|改一下|换一下|改为|换为|不如|而是|但是|不过|顺便|改为|instead|actually|change\s+to|switch\s+to)/i;

/**
 * Classifies an in-flight voice/text interruption into either a clean abort
 * ("stop", "算了", "别做了") or a live course correction ("改成明天下午").
 */
export function classifySteeringIntent(rawText: string): "abort" | "steer" {
  const cleaned = rawText.trim();
  if (!cleaned) return "abort";
  if (REDIRECT_HINT_RE.test(cleaned)) {
    return "steer";
  }
  if (cleaned.length <= 16 && ABORT_EXACT_RE.test(cleaned)) {
    return "abort";
  }
  return "steer";
}
