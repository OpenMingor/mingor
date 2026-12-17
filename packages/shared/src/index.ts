import { z } from "zod";
import {
  ModelRoutingConfigSchema,
  createDefaultModelRoutingConfig,
} from "./providers.js";
import {
  VoiceEngineConfigSchema,
  createDefaultVoiceEngineConfig,
} from "./voice.js";
import { McpServerConfigSchema } from "./tools.js";

export * from "./providers.js";
export * from "./voice.js";
export * from "./tools.js";
export * from "./browserAndSkills.js";

export const OrbStateSchema = z.enum([
  "idle",
  "listening",
  "thinking",
  "acting",
  "waiting_approval",
  "privacy_locked",
]);
export type OrbState = z.infer<typeof OrbStateSchema>;

export const OutputModeSchema = z.enum([
  "smart_follow",
  "voice_first",
  "silent_hud",
]);
export type OutputMode = z.infer<typeof OutputModeSchema>;

export const ExecutionModeSchema = z.enum([
  "host_native",
  "virtual_stage",
  "auto",
]);
export type ExecutionMode = z.infer<typeof ExecutionModeSchema>;

export const ActionApprovalPolicySchema = z.enum(["always_ask", "auto_allow"]);
export type ActionApprovalPolicy = z.infer<typeof ActionApprovalPolicySchema>;

export const SecretStorageModeSchema = z.enum([
  "local_encrypted",
  "system_keychain",
]);
export type SecretStorageMode = z.infer<typeof SecretStorageModeSchema>;

export const HudDisplayModeSchema = z.enum([
  "ambient_canvas",
  "compact_bubble",
]);
export type HudDisplayMode = z.infer<typeof HudDisplayModeSchema>;

export const MicTriggerModeSchema = z.enum([
  "push_to_talk",
  "toggle",
  "continuous",
]);
export type MicTriggerMode = z.infer<typeof MicTriggerModeSchema>;

export const OrbClickActionSchema = z.enum(["command_bar", "voice"]);
export type OrbClickAction = z.infer<typeof OrbClickActionSchema>;

export const CostPresetSchema = z.enum(["eco", "balanced", "performance"]);
export type CostPreset = z.infer<typeof CostPresetSchema>;

export const AppLanguageSchema = z.enum(["auto", "zh-CN", "en-US", "ja-JP"]);
export type AppLanguage = z.infer<typeof AppLanguageSchema>;

export const DisplayNormalizedCoordSchema = z.object({
  displayId: z.string().min(1),
  nx: z.number().min(0).max(1),
  ny: z.number().min(0).max(1),
});
export type DisplayNormalizedCoord = z.infer<typeof DisplayNormalizedCoordSchema>;

export const NormalizedRectSchema = z
  .object({
    displayId: z.string().min(1),
    x: z.number().min(0).max(1),
    y: z.number().min(0).max(1),
    width: z.number().gt(0).max(1),
    height: z.number().gt(0).max(1),
  })
  .refine((r) => r.x + r.width <= 1.0001 && r.y + r.height <= 1.0001, {
    message: "NormalizedRect must stay within display bounds [0, 1]",
  });
export type NormalizedRect = z.infer<typeof NormalizedRectSchema>;

export const OrbSignalFrameSchema = z.object({
  timestamp: z.number().nonnegative(),
  state: OrbStateSchema,
  audioAmplitude: z.number().min(0).max(1),
  bands: z.tuple([
    z.number().min(0).max(1),
    z.number().min(0).max(1),
    z.number().min(0).max(1),
  ]),
  progress: z.number().min(0).max(1).optional(),
  pointerOffset: z.tuple([
    z.number().min(-1).max(1),
    z.number().min(-1).max(1),
  ]),
  dragOffset: z
    .tuple([z.number().min(-1).max(1), z.number().min(-1).max(1)])
    .optional(),
  idleAsleep: z.boolean().optional(),
  eyeTrackingEnabled: z.boolean().optional(),
  audioResonanceEnabled: z.boolean().optional(),
  colorScheme: z.enum(["light", "dark"]),
});
export type OrbSignalFrame = z.infer<typeof OrbSignalFrameSchema>;

export const CompanionBehaviorSchema = z.object({
  eyeTracking: z.boolean().default(true),
  audioResonance: z.boolean().default(true),
  idleSleepMinutes: z.number().int().min(0).max(60).default(5),
});
export type CompanionBehavior = z.infer<typeof CompanionBehaviorSchema>;

export const TokenBudgetPolicySchema = z.object({
  preset: CostPresetSchema,
  maxStepsPerTask: z.number().int().min(1).max(100),
  maxTokensPerTask: z.number().int().min(1000).max(1_000_000),
  maxImageDimensionPx: z.number().int().min(512).max(2048),
  keepRawVisualHistorySteps: z.number().int().min(0).max(1),
  enablePromptCaching: z.boolean(),
  enableLocalTier0Rules: z.boolean(),
  maxLoopStagnationSteps: z.number().int().min(1).max(10),
});
export type TokenBudgetPolicy = z.infer<typeof TokenBudgetPolicySchema>;

export const MingorConfigSchema = z.object({
  onboardingCompleted: z.boolean().default(false),
  language: AppLanguageSchema.default("auto"),
  outputMode: OutputModeSchema,
  executionMode: ExecutionModeSchema,
  actionApprovalPolicy: ActionApprovalPolicySchema.default("always_ask"),
  secretStorageMode: SecretStorageModeSchema.default("local_encrypted"),
  hudDisplayMode: HudDisplayModeSchema.default("ambient_canvas"),
  ambientSpeakByDefault: z.boolean().default(false),
  showActionOverlay: z.boolean().default(true),
  orbClickAction: OrbClickActionSchema.default("command_bar"),
  micTriggerMode: MicTriggerModeSchema,
  orbThemeId: z.string().min(1),
  orbSizePx: z.number().int().min(44).max(128),
  companionBehavior: CompanionBehaviorSchema.default({
    eyeTracking: true,
    audioResonance: true,
    idleSleepMinutes: 5,
  }),
  costPolicy: TokenBudgetPolicySchema,
  modelRouting: ModelRoutingConfigSchema,
  voiceEngine: VoiceEngineConfigSchema,
  mcpServers: z.array(McpServerConfigSchema).default([]),
  privacyBlacklistApps: z.array(z.string().min(1)),
});
export type MingorConfig = z.infer<typeof MingorConfigSchema>;

export function createBudgetPolicyForPreset(
  preset: CostPreset,
): TokenBudgetPolicy {
  switch (preset) {
    case "eco":
      return {
        preset,
        maxStepsPerTask: 12,
        maxTokensPerTask: 25_000,
        maxImageDimensionPx: 1024,
        keepRawVisualHistorySteps: 1,
        enablePromptCaching: true,
        enableLocalTier0Rules: true,
        maxLoopStagnationSteps: 3,
      };
    case "balanced":
      return {
        preset,
        maxStepsPerTask: 15,
        maxTokensPerTask: 50_000,
        maxImageDimensionPx: 1280,
        keepRawVisualHistorySteps: 1,
        enablePromptCaching: true,
        enableLocalTier0Rules: true,
        maxLoopStagnationSteps: 3,
      };
    case "performance":
      return {
        preset,
        maxStepsPerTask: 25,
        maxTokensPerTask: 120_000,
        maxImageDimensionPx: 1600,
        keepRawVisualHistorySteps: 1,
        enablePromptCaching: true,
        enableLocalTier0Rules: true,
        maxLoopStagnationSteps: 4,
      };
  }
}

export function createDefaultConfig(): MingorConfig {
  return {
    onboardingCompleted: false,
    language: "auto",
    outputMode: "smart_follow",
    executionMode: "auto",
    actionApprovalPolicy: "always_ask",
    secretStorageMode: "local_encrypted",
    hudDisplayMode: "ambient_canvas",
    ambientSpeakByDefault: false,
    showActionOverlay: true,
    orbClickAction: "command_bar",
    micTriggerMode: "push_to_talk",
    orbThemeId: "mist-wisp",
    orbSizePx: 76,
    companionBehavior: {
      eyeTracking: true,
      audioResonance: true,
      idleSleepMinutes: 5,
    },
    costPolicy: createBudgetPolicyForPreset("balanced"),
    modelRouting: createDefaultModelRoutingConfig(),
    voiceEngine: createDefaultVoiceEngineConfig(),
    mcpServers: [],
    privacyBlacklistApps: [
      "1Password",
      "Bitwarden",
      "Keychain Access",
      "KeePassXC",
    ],
  };
}

export const ImageAttachmentSchema = z.object({
  id: z.string().min(1),
  mimeType: z.enum(["image/png", "image/jpeg", "image/webp"]),
  base64Data: z.string().min(1),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  source: z.enum(["paste", "drop", "region_capture", "screen_frame"]),
});
export type ImageAttachment = z.infer<typeof ImageAttachmentSchema>;

export const UserTurnInputSchema = z.object({
  turnId: z.string().min(1),
  inputChannel: z.enum(["voice", "text"]),
  text: z.string(),
  attachments: z.array(ImageAttachmentSchema).default([]),
  overrideExecutionMode: ExecutionModeSchema.optional(),
  timestamp: z.number().nonnegative(),
});
export type UserTurnInput = z.infer<typeof UserTurnInputSchema>;

export const DesktopWindowInfoSchema = z.object({
  appName: z.string(),
  appId: z.string().default(""),
  windowTitle: z.string().default(""),
  pid: z.number().int().nonnegative().optional(),
});
export type DesktopWindowInfo = z.infer<typeof DesktopWindowInfoSchema>;

export const DesktopContextSnapshotSchema = z.object({
  platform: z.enum(["macos", "windows", "linux"]).default("macos"),
  capturedAt: z.number().nonnegative(),
  privacyLocked: z.boolean().default(false),
  activeWindow: DesktopWindowInfoSchema.nullable().default(null),
  visibleWindows: z.array(DesktopWindowInfoSchema).max(12).default([]),
  permissions: z.object({
    microphone: z.boolean().default(false),
    screenRecording: z.boolean().default(false),
    accessibility: z.boolean().default(false),
  }),
  screenCaptureAttached: z.boolean().default(false),
  screenCaptureNote: z.string().optional(),
});
export type DesktopContextSnapshot = z.infer<
  typeof DesktopContextSnapshotSchema
>;

export const ActionRiskLevelSchema = z.enum([
  "read_only",
  "mutating",
  "forbidden",
]);
export type ActionRiskLevel = z.infer<typeof ActionRiskLevelSchema>;

export const ApprovalRequestSchema = z.object({
  actionId: z.string().min(1),
  riskLevel: ActionRiskLevelSchema,
  toolName: z.string().min(1),
  /** Unforgeable raw mechanical parameters rendered directly to the user */
  rawMechanicalParams: z.record(z.string(), z.string()),
  summary: z.string().min(1),
  /** True for irreversible external actions (send email/message, delete) that still require confirmation even under auto_allow */
  hardConfirm: z.boolean().default(false),
  createdAt: z.number().nonnegative(),
});
export type ApprovalRequest = z.infer<typeof ApprovalRequestSchema>;

export const ActionOverlayKindSchema = z.enum([
  "click",
  "type",
  "hotkey",
  "scroll",
  "focus",
  "inspect",
  "clear",
]);
export type ActionOverlayKind = z.infer<typeof ActionOverlayKindSchema>;

export const ActionOverlayEventSchema = z.object({
  id: z.string().min(1),
  kind: ActionOverlayKindSchema,
  nx: z.number().min(0).max(1).optional(),
  ny: z.number().min(0).max(1).optional(),
  label: z.string().max(120),
  detail: z.string().max(180).optional(),
  button: z.enum(["left", "right", "middle"]).optional(),
  count: z.number().int().min(1).max(3).optional(),
  deltaX: z.number().int().optional(),
  deltaY: z.number().int().optional(),
  durationMs: z.number().int().min(200).max(5000).default(1500),
  timestamp: z.number().nonnegative(),
});
export type ActionOverlayEvent = z.infer<typeof ActionOverlayEventSchema>;

export const SidecarAuthFrameSchema = z.object({
  type: z.literal("auth"),
  sessionToken: z.string().min(32),
  clientId: z.string().min(1),
});
export type SidecarAuthFrame = z.infer<typeof SidecarAuthFrameSchema>;

export const SidecarMessageSchema = z.discriminatedUnion("type", [
  SidecarAuthFrameSchema,
  z.object({
    type: z.literal("auth_ok"),
    protocolVersion: z.literal("1.0"),
  }),
  z.object({
    type: z.literal("user_turn"),
    payload: UserTurnInputSchema,
  }),
  z.object({
    type: z.literal("orb_state"),
    state: OrbStateSchema,
    progress: z.number().min(0).max(1).optional(),
  }),
  z.object({
    type: z.literal("hud_delta"),
    turnId: z.string().min(1),
    textDelta: z.string(),
    done: z.boolean(),
  }),
  z.object({
    type: z.literal("approval_required"),
    request: ApprovalRequestSchema,
  }),
  z.object({
    type: z.literal("approval_decision"),
    actionId: z.string().min(1),
    approved: z.boolean(),
  }),
  z.object({
    type: z.literal("emergency_stop"),
    reason: z.string().min(1),
  }),
]);
export type SidecarMessage = z.infer<typeof SidecarMessageSchema>;
