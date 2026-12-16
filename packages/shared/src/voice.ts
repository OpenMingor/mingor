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
