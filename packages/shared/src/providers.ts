import { z } from "zod";

export const LlmProviderIdSchema = z.enum([
  "deepseek",
  "qwen",
  "glm",
  "kimi",
  "siliconflow",
  "ollama",
  "openai",
  "anthropic",
  "gemini",
  "openrouter",
  "custom_openai",
]);
export type LlmProviderId = z.infer<typeof LlmProviderIdSchema>;

export const LlmProtocolSchema = z.enum([
  "openai_compatible",
  "openai_responses",
  "anthropic",
  "google_interactions",
  "gemini",
]);
export type LlmProtocol = z.infer<typeof LlmProtocolSchema>;

export interface ProviderPreset {
  id: LlmProviderId;
  name: string;
  region: "domestic" | "global" | "local";
  protocol: LlmProtocol;
  defaultBaseUrl: string;
  defaultFastModel: string;
  defaultActionModel: string;
  requiresApiKey: boolean;
  description: string;
}

export const PROVIDER_PRESETS: readonly ProviderPreset[] = [
  {
    id: "deepseek",
    name: "DeepSeek",
    region: "domestic",
    protocol: "openai_compatible",
    defaultBaseUrl: "https://api.deepseek.com/v1",
    defaultFastModel: "deepseek-flash",
    defaultActionModel: "deepseek-v4-pro",
    requiresApiKey: true,
    description: "DeepSeek V4.1 Flash / V4 Pro，原生多模态视觉、Computer Use 与内置思考模式",
  },
  {
    id: "qwen",
    name: "通义千问 (Qwen)",
    region: "domestic",
    protocol: "openai_compatible",
    defaultBaseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    defaultFastModel: "qwen-turbo-latest",
    defaultActionModel: "qwen-vl-max-latest",
    requiresApiKey: true,
    description: "阿里云百炼直连，原生支持强多模态屏幕理解",
  },
  {
    id: "glm",
    name: "智谱 GLM",
    region: "domestic",
    protocol: "openai_compatible",
    defaultBaseUrl: "https://open.bigmodel.cn/api/paas/v4",
    defaultFastModel: "glm-4-flash",
    defaultActionModel: "glm-4v-plus",
    requiresApiKey: true,
    description: "智谱清言官方直连，含高性价比极速 Flash 档位",
  },
  {
    id: "kimi",
    name: "Moonshot Kimi",
    region: "domestic",
    protocol: "openai_compatible",
    defaultBaseUrl: "https://api.moonshot.cn/v1",
    defaultFastModel: "moonshot-v1-8k",
    defaultActionModel: "moonshot-v1-32k",
    requiresApiKey: true,
    description: "月之暗面长上下文模型，国内直连稳定",
  },
  {
    id: "siliconflow",
    name: "硅基流动 (SiliconFlow)",
    region: "domestic",
    protocol: "openai_compatible",
    defaultBaseUrl: "https://api.siliconflow.cn/v1",
    defaultFastModel: "Qwen/Qwen2.5-7B-Instruct",
    defaultActionModel: "deepseek-ai/DeepSeek-V3",
    requiresApiKey: true,
    description: "聚合国内外主流开源模型的国内高速推理平台",
  },
  {
    id: "ollama",
    name: "本地 Ollama (免 Key)",
    region: "local",
    protocol: "openai_compatible",
    defaultBaseUrl: "http://127.0.0.1:11434/v1",
    defaultFastModel: "qwen2.5:7b",
    defaultActionModel: "qwen2.5vl:7b",
    requiresApiKey: false,
    description: "100% 本地隐私运行，零 API 费用与零网络延迟",
  },
  {
    id: "openai",
    name: "OpenAI",
    region: "global",
    protocol: "openai_compatible",
    defaultBaseUrl: "https://api.openai.com/v1",
    defaultFastModel: "gpt-4o-mini",
    defaultActionModel: "gpt-4o",
    requiresApiKey: true,
    description: "OpenAI 官方多模态与 Realtime 生态",
  },
  {
    id: "anthropic",
    name: "Anthropic Claude",
    region: "global",
    protocol: "anthropic",
    defaultBaseUrl: "https://api.anthropic.com",
    defaultFastModel: "claude-3-5-haiku-latest",
    defaultActionModel: "claude-sonnet-4-20250514",
    requiresApiKey: true,
    description: "极强工具调用、代码理解与原生 Prompt Caching",
  },
  {
    id: "gemini",
    name: "Google Gemini",
    region: "global",
    protocol: "gemini",
    defaultBaseUrl: "https://generativelanguage.googleapis.com",
    defaultFastModel: "gemini-2.5-flash",
    defaultActionModel: "gemini-2.5-pro",
    requiresApiKey: true,
    description: "原生多模态与 Decisions API 高速控制面生态",
  },
  {
    id: "openrouter",
    name: "OpenRouter",
    region: "global",
    protocol: "openai_compatible",
    defaultBaseUrl: "https://openrouter.ai/api/v1",
    defaultFastModel: "google/gemini-2.5-flash",
    defaultActionModel: "anthropic/claude-sonnet-4",
    requiresApiKey: true,
    description: "单 Key 自由切换全球数百款前沿模型",
  },
  {
    id: "custom_openai",
    name: "自定义",
    region: "global",
    protocol: "openai_compatible",
    defaultBaseUrl: "https://api.openai.com/v1",
    defaultFastModel: "gpt-4o-mini",
    defaultActionModel: "gpt-4o",
    requiresApiKey: false,
    description: "自由配置任意协议、接口地址、模型名称与可选 API Key",
  },
] as const;

export function getProviderPreset(id: LlmProviderId): ProviderPreset {
  const found = PROVIDER_PRESETS.find((p) => p.id === id);
  if (!found) {
    throw new Error(`Unknown LLM provider preset: ${id}`);
  }
  return found;
}

export const ModelProfileSchema = z.object({
  providerId: LlmProviderIdSchema,
  model: z.string().trim().min(1),
  baseUrl: z.string().trim().url().optional(),
  protocol: LlmProtocolSchema.optional(),
});
export type ModelProfile = z.infer<typeof ModelProfileSchema>;

export const DecisionPlaneModeSchema = z.enum([
  "auto_fallback",
  "gemini_decisions",
  "disabled",
]);
export type DecisionPlaneMode = z.infer<typeof DecisionPlaneModeSchema>;

export const ModelRoutingConfigSchema = z.object({
  simpleMode: z.boolean(),
  defaultProfile: ModelProfileSchema,
  fastBrainProfile: ModelProfileSchema.optional(),
  actionBrainProfile: ModelProfileSchema.optional(),
  visionEyeProfile: ModelProfileSchema.optional(),
  decisionPlaneMode: DecisionPlaneModeSchema,
  decisionModel: z.string().min(1).default("gemini-decision-2"),
});
export type ModelRoutingConfig = z.infer<typeof ModelRoutingConfigSchema>;

export function createDefaultModelRoutingConfig(): ModelRoutingConfig {
  return {
    simpleMode: true,
    defaultProfile: {
      providerId: "deepseek",
      model: "deepseek-flash",
      baseUrl: "https://api.deepseek.com/v1",
    },
    decisionPlaneMode: "auto_fallback",
    decisionModel: "gemini-decision-2",
  };
}

export const AmbientHudStyleSchema = z.enum([
  "pill",
  "canvas_text",
  "subtitle",
  "editorial",
  "spotlight",
  "toast",
]);
export type AmbientHudStyle = z.infer<typeof AmbientHudStyleSchema>;

export const AmbientHudToneSchema = z.enum([
  "neutral",
  "aurora",
  "emerald",
  "amber",
  "rose",
]);
export type AmbientHudTone = z.infer<typeof AmbientHudToneSchema>;

export const AmbientHudFontScaleSchema = z.enum([
  "sm",
  "md",
  "lg",
  "xl",
  "giant",
]);
export type AmbientHudFontScale = z.infer<typeof AmbientHudFontScaleSchema>;

export const AmbientHudPositionSchema = z.enum([
  "top",
  "center",
  "bottom",
  "top_left",
  "top_right",
  "bottom_left",
  "bottom_right",
  "full_canvas",
  "custom",
]);
export type AmbientHudPosition = z.infer<typeof AmbientHudPositionSchema>;

export const AmbientHudAlignSchema = z.enum(["left", "center"]);
export type AmbientHudAlign = z.infer<typeof AmbientHudAlignSchema>;

export const AmbientStageDirectiveSchema = z.object({
  id: z.string().min(1).optional(),
  style: AmbientHudStyleSchema.default("canvas_text"),
  tone: AmbientHudToneSchema.default("neutral"),
  fontScale: AmbientHudFontScaleSchema.default("lg"),
  position: AmbientHudPositionSchema.default("center"),
  /** Optional free spatial anchor in [0, 1] when position="custom" */
  nx: z.number().min(0.05).max(0.95).optional(),
  ny: z.number().min(0.05).max(0.95).optional(),
  /** Optional preferred width in logical px (320..1240) */
  maxWidthPx: z.number().int().min(260).max(1280).optional(),
  align: AmbientHudAlignSchema.default("center"),
  title: z.string().max(120).optional(),
  content: z.string().min(1),
  /** Auto-dismiss timer in ms (0 = persist until user dismisses or replies) */
  durationMs: z.number().int().min(0).max(120_000).default(8000),
  autoDismiss: z.boolean().default(true),
  accentHex: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .optional(),
  textColorHex: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .optional(),
  /** Optional subtle dim backdrop opacity (0 = pure transparent over desktop, up to 0.65) */
  backdropDim: z.number().min(0).max(0.65).default(0),
});
export type AmbientStageDirective = z.infer<typeof AmbientStageDirectiveSchema>;

export const ChatMessageRoleSchema = z.enum(["system", "user", "assistant"]);
export type ChatMessageRole = z.infer<typeof ChatMessageRoleSchema>;

export const ChatStreamEventSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("route"),
    turnId: z.string().min(1),
    target: z.enum(["direct_chat", "host_native", "virtual_browser"]),
    reason: z.string(),
    providerUsed: LlmProviderIdSchema,
    modelUsed: z.string(),
  }),
  z.object({
    type: z.literal("delta"),
    turnId: z.string().min(1),
    text: z.string(),
  }),
  z.object({
    type: z.literal("usage"),
    turnId: z.string().min(1),
    inputTokens: z.number().int().nonnegative(),
    outputTokens: z.number().int().nonnegative(),
    cachedInputTokens: z.number().int().nonnegative().default(0),
  }),
  z.object({
    type: z.literal("tier0_hit"),
    turnId: z.string().min(1),
    ruleId: z.string().min(1),
    actionLabel: z.string(),
    latencyMs: z.number().nonnegative(),
  }),
  z.object({
    type: z.literal("tool_call"),
    turnId: z.string().min(1),
    actionId: z.string().min(1),
    toolName: z.string().min(1),
    rawMechanicalParams: z.record(z.string(), z.string()),
  }),
  z.object({
    type: z.literal("approval_required"),
    turnId: z.string().min(1),
    actionId: z.string().min(1),
    toolName: z.string().min(1),
    rawMechanicalParams: z.record(z.string(), z.string()),
    summary: z.string(),
    hardConfirm: z.boolean().default(false),
  }),
  z.object({
    type: z.literal("stage_narration"),
    turnId: z.string().min(1),
    text: z.string().min(1),
    tone: AmbientHudToneSchema.default("aurora"),
  }),
  z.object({
    type: z.literal("stage_present"),
    turnId: z.string().min(1),
    presentation: AmbientStageDirectiveSchema,
  }),
  z.object({
    type: z.literal("tool_result"),
    turnId: z.string().min(1),
    actionId: z.string().min(1),
    toolName: z.string().min(1),
    ok: z.boolean(),
    summary: z.string(),
  }),
  z.object({
    type: z.literal("steered"),
    turnId: z.string().min(1),
    disposition: z.enum(["steer", "abort", "queue_after"]),
    instruction: z.string(),
  }),
  z.object({
    type: z.literal("done"),
    turnId: z.string().min(1),
  }),
  z.object({
    type: z.literal("error"),
    turnId: z.string().min(1),
    message: z.string(),
  }),
]);
export type ChatStreamEvent = z.infer<typeof ChatStreamEventSchema>;
