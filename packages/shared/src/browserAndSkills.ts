import { z } from "zod";

export const PipControlStateSchema = z.enum([
  "closed",
  "agent_running",
  "user_takeover",
]);
export type PipControlState = z.infer<typeof PipControlStateSchema>;

export const PrunedDomNodeSchema = z.object({
  id: z.number().int().min(1).max(255),
  role: z.string().min(1),
  label: z.string(),
  selector: z.string().min(1),
  nx: z.number().min(0).max(1),
  ny: z.number().min(0).max(1),
  interactive: z.boolean(),
});
export type PrunedDomNode = z.infer<typeof PrunedDomNodeSchema>;

export const PrunedDomSnapshotSchema = z.object({
  url: z.string(),
  title: z.string(),
  nodes: z.array(PrunedDomNodeSchema).max(255),
  compactPromptText: z.string(),
  estimatedTokens: z.number().int().nonnegative(),
  capturedAt: z.number().nonnegative(),
});
export type PrunedDomSnapshot = z.infer<typeof PrunedDomSnapshotSchema>;

export const PipFrameEventSchema = z.object({
  type: z.enum(["frame", "status"]),
  state: PipControlStateSchema,
  url: z.string(),
  title: z.string(),
  jpegBase64: z.string().optional(),
  viewportWidth: z.number().int().positive().optional(),
  viewportHeight: z.number().int().positive().optional(),
  timestamp: z.number().nonnegative(),
});
export type PipFrameEvent = z.infer<typeof PipFrameEventSchema>;

export const PipUserInputSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("click"),
    nx: z.number().min(0).max(1),
    ny: z.number().min(0).max(1),
    button: z.enum(["left", "right", "middle"]).default("left"),
    clickCount: z.number().int().min(1).max(3).default(1),
  }),
  z.object({
    kind: z.literal("wheel"),
    nx: z.number().min(0).max(1),
    ny: z.number().min(0).max(1),
    deltaX: z.number(),
    deltaY: z.number(),
  }),
  z.object({
    kind: z.literal("type_text"),
    text: z.string().min(1).max(500),
  }),
  z.object({
    kind: z.literal("key"),
    key: z.string().min(1),
    code: z.string().optional(),
  }),
]);
export type PipUserInput = z.infer<typeof PipUserInputSchema>;

export const SkillStepSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("browser_navigate"),
    url: z.string().url(),
    note: z.string().optional(),
  }),
  z.object({
    kind: z.literal("browser_click"),
    selector: z.string().min(1),
    fallbackLabel: z.string().optional(),
  }),
  z.object({
    kind: z.literal("browser_type"),
    selector: z.string().min(1),
    text: z.string(),
    pressEnter: z.boolean().default(false),
  }),
  z.object({
    kind: z.literal("builtin_tool"),
    toolName: z.string().min(1),
    params: z.record(z.string(), z.unknown()).default({}),
  }),
]);
export type SkillStep = z.infer<typeof SkillStepSchema>;

export const MingorSkillSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  triggerPhrases: z.array(z.string().min(1)).min(1),
  description: z.string(),
  steps: z.array(SkillStepSchema).min(1),
  createdAt: z.number().nonnegative(),
  updatedAt: z.number().nonnegative(),
  replayCount: z.number().int().nonnegative().default(0),
});
export type MingorSkill = z.infer<typeof MingorSkillSchema>;
