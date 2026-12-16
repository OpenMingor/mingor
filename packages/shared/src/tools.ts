import { z } from "zod";

export const McpServerTransportSchema = z.enum(["stdio", "http"]);
export type McpServerTransport = z.infer<typeof McpServerTransportSchema>;

export const McpServerConfigSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  transport: McpServerTransportSchema,
  enabled: z.boolean().default(true),
  /** For stdio transport */
  command: z.string().optional(),
  args: z.array(z.string()).default([]),
  /** For Streamable HTTP transport */
  url: z.string().url().optional(),
});
export type McpServerConfig = z.infer<typeof McpServerConfigSchema>;

export const ToolSourceSchema = z.enum([
  "tier0_local",
  "builtin_os",
  "mcp",
  "browser_pip",
]);
export type ToolSource = z.infer<typeof ToolSourceSchema>;

export const ToolDefinitionSchema = z.object({
  name: z.string().min(1),
  description: z.string(),
  source: ToolSourceSchema,
  serverId: z.string().optional(),
  inputSchema: z.record(z.string(), z.unknown()).default({}),
});
export type ToolDefinition = z.infer<typeof ToolDefinitionSchema>;

export const AuditDecisionSchema = z.enum([
  "auto_allowed",
  "user_approved",
  "user_denied",
  "blocked_forbidden",
  "blocked_privacy",
  "aborted_timeout",
]);
export type AuditDecision = z.infer<typeof AuditDecisionSchema>;

export const AuditEntrySchema = z.object({
  id: z.string().min(1),
  timestamp: z.number().nonnegative(),
  turnId: z.string().optional(),
  toolName: z.string().min(1),
  riskLevel: z.enum(["read_only", "mutating", "forbidden"]),
  decision: AuditDecisionSchema,
  rawMechanicalParams: z.record(z.string(), z.string()),
  resultSummary: z.string(),
});
export type AuditEntry = z.infer<typeof AuditEntrySchema>;
