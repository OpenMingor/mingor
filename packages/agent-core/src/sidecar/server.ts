import http from "node:http";
import type { AddressInfo } from "node:net";
import { z } from "zod";
import {
  BrowserPipDriver,
  ExecutionRouter,
  GuardedToolExecutor,
  McpStdioClient,
  Tier0LocalRuleEngine,
  selectRelevantTools,
  type RouteTarget,
} from "@mingor/drivers";
import {
  ActionSecurityGuard,
  ApprovalGate,
  AuditTimeline,
} from "@mingor/security-guard";
import {
  ChatStreamEventSchema,
  DesktopContextSnapshotSchema,
  MingorConfigSchema,
  MingorSkillSchema,
  ModelProfileSchema,
  PipUserInputSchema,
  UserTurnInputSchema,
  VoiceEngineConfigSchema,
  getProviderPreset,
  type ChatStreamEvent,
  type McpServerConfig,
  type ToolDefinition,
} from "@mingor/shared";
import {
  DecisionOrchestrator,
  GeminiDecisionPlaneProvider,
} from "../decisionPlane.js";
import { UnifiedLlmClient } from "../llm/client.js";
import {
  AutonomousAgentLoop,
  inferDefaultStagePresentation,
  type HostDesktopActionInvoker,
  type HostDesktopActionResult,
  type RuntimeMcpTool,
} from "../loop/autonomousLoop.js";
import { SkillCacheEngine } from "../skills/skillCache.js";
import { VoiceApiClient } from "../voice/client.js";
import { SteerableTaskQueue, verifySidecarToken } from "../steeringAndAuth.js";

const OptionalApiKeySchema = z
  .string()
  .nullish()
  .transform((v) => (typeof v === "string" && v.trim().length > 0 ? v : undefined));

const ChatRequestBodySchema = z.object({
  turn: UserTurnInputSchema,
  config: MingorConfigSchema,
  apiKey: OptionalApiKeySchema,
  decisionPlaneApiKey: OptionalApiKeySchema,
  desktopContext: DesktopContextSnapshotSchema.optional(),
  hostBridgeUrl: z.string().nullish(),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string(),
      }),
    )
    .default([]),
});

function createLoopbackHostInvoker(
  hostBridgeUrl: string | null | undefined,
  sessionToken: string,
): HostDesktopActionInvoker | undefined {
  const url = hostBridgeUrl?.trim();
  if (!url || !url.startsWith("http://127.0.0.1:")) {
    return undefined;
  }
  return async (action, params): Promise<HostDesktopActionResult> => {
    const res = await fetch(`${url}/internal/desktop/action`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${sessionToken}`,
      },
      body: JSON.stringify({ action, ...params }),
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => res.statusText);
      return { ok: false, output: `Host bridge error (${res.status}): ${txt}` };
    }
    return (await res.json()) as HostDesktopActionResult;
  };
}

const TestConnectionBodySchema = z.object({
  profile: ModelProfileSchema,
  apiKey: OptionalApiKeySchema,
});

const ListModelsBodySchema = z.object({
  profile: ModelProfileSchema.partial({ model: true }),
  apiKey: OptionalApiKeySchema,
});

const VoiceTranscribeBodySchema = z.object({
  audioBase64: z.string().min(1),
  mimeType: z.string().min(1),
  voiceConfig: VoiceEngineConfigSchema,
  apiKey: OptionalApiKeySchema,
});

const VoiceSynthesizeBodySchema = z.object({
  text: z.string().min(1).max(2000),
  voiceConfig: VoiceEngineConfigSchema,
  apiKey: OptionalApiKeySchema,
});

const ResolveApprovalBodySchema = z.object({
  actionId: z.string().min(1),
  approved: z.boolean(),
});

const ExecuteToolBodySchema = z.object({
  turnId: z.string().min(1),
  toolName: z.string().min(1),
  params: z.record(z.string(), z.unknown()).default({}),
  approvalTimeoutMs: z.number().int().min(1000).max(300_000).optional(),
});

const PipStartBodySchema = z.object({
  initialUrl: z.string().optional(),
  cdpUrl: z.string().optional(),
});

const PipNavigateBodySchema = z.object({
  url: z.string().min(1),
});

const PipTakeoverBodySchema = z.object({
  enabled: z.boolean(),
});

const SkillIdBodySchema = z.object({
  id: z.string().min(1),
});

const SteerBodySchema = z.object({
  disposition: z.enum(["steer", "abort"]),
  turn: UserTurnInputSchema,
});

function sanitizeMcpApiName(canonical: string): string {
  const cleaned = canonical.replace(/[^a-zA-Z0-9_-]/g, "_").replace(/_+/g, "_");
  return cleaned.slice(0, 64);
}

class McpRuntimePool {
  private readonly entries = new Map<
    string,
    {
      signature: string;
      client: McpStdioClient;
      tools: ToolDefinition[];
    }
  >();

  async resolveToolsForTurn(
    servers: McpServerConfig[],
    query: string,
    maxTools = 6,
  ): Promise<RuntimeMcpTool[]> {
    const enabledStdio = servers.filter(
      (s) => s.enabled && s.transport === "stdio" && Boolean(s.command?.trim()),
    );
    const activeIds = new Set(enabledStdio.map((s) => s.id));

    // Close removed or disabled MCP server sessions
    for (const [id, entry] of this.entries.entries()) {
      if (!activeIds.has(id)) {
        this.entries.delete(id);
        await entry.client.close().catch(() => {});
      }
    }

    if (enabledStdio.length === 0) return [];

    const allDefs: Array<{ def: ToolDefinition; client: McpStdioClient }> = [];
    for (const srv of enabledStdio) {
      const signature = JSON.stringify({
        command: srv.command,
        args: srv.args ?? [],
      });
      let entry = this.entries.get(srv.id);
      if (entry && entry.signature !== signature) {
        this.entries.delete(srv.id);
        await entry.client.close().catch(() => {});
        entry = undefined;
      }
      if (!entry) {
        const client = new McpStdioClient(srv);
        try {
          await client.connect(3500);
          const tools = await client.listTools();
          entry = { signature, client, tools };
          this.entries.set(srv.id, entry);
        } catch {
          await client.close().catch(() => {});
          continue;
        }
      }
      for (const def of entry.tools) {
        allDefs.push({ def, client: entry.client });
      }
    }

    if (allDefs.length === 0) return [];
    const selectedDefs = selectRelevantTools(
      query,
      allDefs.map((x) => x.def),
      maxTools,
    );
    const selectedNames = new Set(selectedDefs.map((d) => d.name));
    const usedApiNames = new Set<string>();
    const out: RuntimeMcpTool[] = [];
    for (const { def, client } of allDefs) {
      if (!selectedNames.has(def.name)) continue;
      let apiName = sanitizeMcpApiName(def.name);
      if (usedApiNames.has(apiName)) {
        apiName = `${apiName.slice(0, 58)}_${out.length + 1}`;
      }
      usedApiNames.add(apiName);
      out.push({
        apiName,
        canonicalName: def.name,
        description: def.description,
        inputSchema: def.inputSchema,
        call: (args) => client.callTool(def.name, args),
      });
    }
    return out;
  }

  async closeAll(): Promise<void> {
    const closing: Promise<void>[] = [];
    for (const entry of this.entries.values()) {
      closing.push(entry.client.close().catch(() => {}));
    }
    this.entries.clear();
    await Promise.all(closing);
  }
}

function writeSseEvent(res: http.ServerResponse, evt: ChatStreamEvent): void {
  ChatStreamEventSchema.parse(evt);
  res.write(`data: ${JSON.stringify(evt)}\n\n`);
}

async function readJsonBody(req: http.IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let totalBytes = 0;
  const maxBytes = 10 * 1024 * 1024;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buf.length;
    if (totalBytes > maxBytes) {
      throw new Error("Request body exceeds 10MB limit");
    }
    chunks.push(buf);
  }
  const text = Buffer.concat(chunks).toString("utf-8");
  return text.length > 0 ? JSON.parse(text) : {};
}

export interface RunningSidecar {
  port: number;
  host: "127.0.0.1";
  close: () => Promise<void>;
}

/**
 * Starts the local-only Agent Core Sidecar bound strictly to 127.0.0.1.
 * Every route requires constant-time verification of the 256-bit session token
 * injected by the Tauri Rust parent process via stdin.
 */
export async function startAuthenticatedSidecar(options: {
  sessionToken: string;
  port?: number;
  llmClient?: UnifiedLlmClient;
  skillStoragePath?: string;
  decisionPlaneBaseUrl?: string;
}): Promise<RunningSidecar> {
  if (options.sessionToken.length < 32) {
    throw new Error("Sidecar sessionToken must be at least 32 characters");
  }

  const llm = options.llmClient ?? new UnifiedLlmClient();
  const voiceClient = new VoiceApiClient();
  const router = new ExecutionRouter();
  const tier0 = new Tier0LocalRuleEngine();
  const securityGuard = new ActionSecurityGuard();
  const approvalGate = new ApprovalGate();
  const auditTimeline = new AuditTimeline(500);
  const toolExecutor = new GuardedToolExecutor(
    securityGuard,
    approvalGate,
    auditTimeline,
  );
  const browserPip = new BrowserPipDriver();
  const mcpPool = new McpRuntimePool();
  const skillCache = new SkillCacheEngine(options.skillStoragePath);
  const steeringQueue = new SteerableTaskQueue();
  const autonomousLoop = new AutonomousAgentLoop(
    llm,
    toolExecutor,
    browserPip,
    steeringQueue,
  );
  const activeControllers = new Map<string, AbortController>();
  let activeAutonomousLoops = 0;

  const server = http.createServer(async (req, res) => {
    // Reject cross-origin browser requests to prevent local web-to-sidecar hijacking
    if (req.headers["origin"] && !req.headers["origin"].startsWith("tauri://") && !req.headers["origin"].startsWith("http://localhost")) {
      res.writeHead(403, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Forbidden origin" }));
      return;
    }

    const authHeader = req.headers["authorization"] ?? "";
    const candidateToken = authHeader.startsWith("Bearer ")
      ? authHeader.slice(7).trim()
      : "";
    if (!verifySidecarToken(options.sessionToken, candidateToken)) {
      res.writeHead(401, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Unauthorized sidecar session token" }));
      return;
    }

    const url = req.url ?? "/";

    if (req.method === "GET" && url === "/v1/health") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, protocolVersion: "1.0" }));
      return;
    }

    if (req.method === "POST" && url === "/v1/emergency-stop") {
      for (const ctrl of activeControllers.values()) {
        ctrl.abort("emergency_stop");
      }
      activeControllers.clear();
      const rejectedApprovals = approvalGate.rejectAll("emergency_stop");
      if (browserPip.getState() === "agent_running") {
        browserPip.setTakeover(true);
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ stopped: true, rejectedApprovals }));
      return;
    }

    // ============ Browser PiP Endpoints ============
    if (req.method === "POST" && url === "/v1/pip/start") {
      try {
        const parsed = PipStartBodySchema.parse(await readJsonBody(req));
        if (parsed.cdpUrl) {
          await browserPip.attachToCdpUrl(parsed.cdpUrl, parsed.initialUrl);
        } else {
          await browserPip.start({ initialUrl: parsed.initialUrl });
        }
        auditTimeline.record({
          toolName: "browser_pip.start",
          riskLevel: "read_only",
          decision: "auto_allowed",
          rawMechanicalParams: { url: parsed.initialUrl ?? "https://example.com" },
          resultSummary: `PiP state=${browserPip.getState()}`,
        });
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            ok: true,
            state: browserPip.getState(),
            latestFrame: browserPip.getLatestFrame(),
          }),
        );
      } catch (err) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            ok: false,
            error: err instanceof Error ? err.message : String(err),
          }),
        );
      }
      return;
    }

    if (req.method === "POST" && url === "/v1/pip/navigate") {
      try {
        const parsed = PipNavigateBodySchema.parse(await readJsonBody(req));
        if (browserPip.getState() === "closed") {
          await browserPip.start({ initialUrl: parsed.url });
        } else {
          await browserPip.navigate(parsed.url);
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true, state: browserPip.getState() }));
      } catch (err) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            ok: false,
            error: err instanceof Error ? err.message : String(err),
          }),
        );
      }
      return;
    }

    if (req.method === "GET" && url === "/v1/pip/stream") {
      res.writeHead(200, {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
      });
      const unsub = browserPip.subscribe((evt) => {
        res.write(`data: ${JSON.stringify(evt)}\n\n`);
      });
      req.on("close", () => {
        unsub();
      });
      return;
    }

    if (req.method === "POST" && url === "/v1/pip/takeover") {
      try {
        const parsed = PipTakeoverBodySchema.parse(await readJsonBody(req));
        const nextState = browserPip.setTakeover(parsed.enabled);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true, state: nextState }));
      } catch (err) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: false, error: String(err) }));
      }
      return;
    }

    if (req.method === "POST" && url === "/v1/pip/input") {
      try {
        const input = PipUserInputSchema.parse(await readJsonBody(req));
        await browserPip.dispatchUserInput(input);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true }));
      } catch (err) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            ok: false,
            error: err instanceof Error ? err.message : String(err),
          }),
        );
      }
      return;
    }

    if (req.method === "GET" && url === "/v1/pip/snapshot") {
      try {
        const snapshot = await browserPip.capturePrunedDomSnapshot();
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(snapshot));
      } catch (err) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            error: err instanceof Error ? err.message : String(err),
          }),
        );
      }
      return;
    }

    if (req.method === "POST" && url === "/v1/pip/stop") {
      await browserPip.stop();
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, state: "closed" }));
      return;
    }

    // ============ Deterministic Skill Caching Endpoints ============
    if (req.method === "GET" && url === "/v1/skills") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ skills: skillCache.list() }));
      return;
    }

    if (req.method === "POST" && url === "/v1/skills") {
      try {
        const skill = MingorSkillSchema.parse(await readJsonBody(req));
        const saved = skillCache.save(skill);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ skill: saved }));
      } catch (err) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            error: err instanceof Error ? err.message : String(err),
          }),
        );
      }
      return;
    }

    if (req.method === "DELETE" && url === "/v1/skills") {
      try {
        const parsed = SkillIdBodySchema.parse(await readJsonBody(req));
        const deleted = skillCache.delete(parsed.id);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ deleted }));
      } catch (err) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: String(err) }));
      }
      return;
    }

    if (req.method === "POST" && url === "/v1/skills/replay") {
      try {
        const parsed = SkillIdBodySchema.parse(await readJsonBody(req));
        const report = await skillCache.replay(parsed.id, {
          navigate: async (u) => {
            if (browserPip.getState() === "closed") {
              await browserPip.start({ initialUrl: u });
            } else {
              await browserPip.navigate(u);
            }
          },
          clickSelector: (sel) => browserPip.clickSelector(sel),
          typeSelector: (sel, txt, enter) =>
            browserPip.typeSelector(sel, txt, enter),
          runBuiltinTool: (name, params) =>
            toolExecutor.runBuiltinTool(name, params),
        });
        auditTimeline.record({
          toolName: `skill.replay.${parsed.id}`,
          riskLevel: "read_only",
          decision: "auto_allowed",
          rawMechanicalParams: { skillId: parsed.id },
          resultSummary: `ok=${report.ok} steps=${report.stepsExecuted} tokens=${report.tokensSpent}`,
        });
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(report));
      } catch (err) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            error: err instanceof Error ? err.message : String(err),
          }),
        );
      }
      return;
    }

    if (req.method === "GET" && url === "/v1/audit") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ entries: auditTimeline.list(100) }));
      return;
    }

    if (req.method === "DELETE" && url === "/v1/audit") {
      auditTimeline.clear();
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ cleared: true }));
      return;
    }

    if (req.method === "POST" && url === "/v1/approvals/resolve") {
      try {
        const parsed = ResolveApprovalBodySchema.parse(await readJsonBody(req));
        const resolved = approvalGate.resolve(parsed.actionId, parsed.approved);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ resolved }));
      } catch (err) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            error: err instanceof Error ? err.message : String(err),
          }),
        );
      }
      return;
    }

    if (req.method === "POST" && url === "/v1/tools/execute") {
      let body: z.infer<typeof ExecuteToolBodySchema>;
      try {
        body = ExecuteToolBodySchema.parse(await readJsonBody(req));
      } catch (err) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            error: err instanceof Error ? err.message : "Invalid tool request",
          }),
        );
        return;
      }

      res.writeHead(200, {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
      });

      const outcome = await toolExecutor.runBuiltinTool(
        body.toolName,
        body.params,
        {
          turnId: body.turnId,
          approvalTimeoutMs: body.approvalTimeoutMs,
          onApprovalRequired: (approvalReq) => {
            writeSseEvent(res, {
              type: "approval_required",
              turnId: body.turnId,
              actionId: approvalReq.actionId,
              toolName: approvalReq.toolName,
              rawMechanicalParams: approvalReq.rawMechanicalParams,
              summary: approvalReq.summary,
              hardConfirm: Boolean(approvalReq.hardConfirm),
            });
          },
        },
      );

      writeSseEvent(res, {
        type: "tool_result",
        turnId: body.turnId,
        actionId: `res-${Date.now()}`,
        toolName: body.toolName,
        ok: outcome.ok,
        summary: outcome.output,
      });
      writeSseEvent(res, { type: "done", turnId: body.turnId });
      res.end();
      return;
    }

    if (req.method === "POST" && url === "/v1/models/list") {
      try {
        const parsed = ListModelsBodySchema.parse(await readJsonBody(req));
        const result = await llm.listModels(parsed.profile, parsed.apiKey);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(result));
      } catch (err) {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            ok: false,
            latencyMs: 0,
            models: [],
            message: err instanceof Error ? err.message : String(err),
          }),
        );
      }
      return;
    }

    if (req.method === "POST" && url === "/v1/test-connection") {
      try {
        const parsed = TestConnectionBodySchema.parse(await readJsonBody(req));
        const result = await llm.testConnection(parsed.profile, parsed.apiKey);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(result));
      } catch (err) {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            ok: false,
            latencyMs: 0,
            providerId: "custom_openai",
            model: "",
            message: err instanceof Error ? err.message : String(err),
          }),
        );
      }
      return;
    }

    if (req.method === "POST" && url === "/v1/voice/transcribe") {
      try {
        const parsed = VoiceTranscribeBodySchema.parse(await readJsonBody(req));
        const ctrl = new AbortController();
        const reqId = `stt-${Date.now()}`;
        activeControllers.set(reqId, ctrl);
        try {
          const result = await voiceClient.transcribe({
            audioBase64: parsed.audioBase64,
            mimeType: parsed.mimeType,
            voiceConfig: parsed.voiceConfig,
            apiKey: parsed.apiKey,
            signal: ctrl.signal,
          });
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify(result));
        } finally {
          activeControllers.delete(reqId);
        }
      } catch (err) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            error: err instanceof Error ? err.message : String(err),
          }),
        );
      }
      return;
    }

    if (req.method === "POST" && url === "/v1/voice/synthesize") {
      try {
        const parsed = VoiceSynthesizeBodySchema.parse(await readJsonBody(req));
        const ctrl = new AbortController();
        const reqId = `tts-${Date.now()}`;
        activeControllers.set(reqId, ctrl);
        try {
          const result = await voiceClient.synthesize({
            text: parsed.text,
            voiceConfig: parsed.voiceConfig,
            apiKey: parsed.apiKey,
            signal: ctrl.signal,
          });
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify(result));
        } finally {
          activeControllers.delete(reqId);
        }
      } catch (err) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            error: err instanceof Error ? err.message : String(err),
          }),
        );
      }
      return;
    }

    if (req.method === "POST" && url === "/v1/agent/steer") {
      try {
        const parsed = SteerBodySchema.parse(await readJsonBody(req));

        if (parsed.disposition === "abort") {
          if (activeAutonomousLoops > 0) {
            steeringQueue.enqueue({
              disposition: "abort",
              input: parsed.turn,
            });
            approvalGate.rejectAll("user_steer_abort");
            for (const ctrl of activeControllers.values()) {
              ctrl.abort("user_steer_abort");
            }
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(
              JSON.stringify({
                accepted: true,
                appliedMode: "aborted_active",
                activeLoops: activeAutonomousLoops,
                queueSize: steeringQueue.size(),
              }),
            );
            return;
          }

          if (activeControllers.size > 0) {
            for (const ctrl of activeControllers.values()) {
              ctrl.abort("user_steer_abort");
            }
            approvalGate.rejectAll("user_steer_abort");
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(
              JSON.stringify({
                accepted: true,
                appliedMode: "aborted_active",
                activeLoops: 0,
                queueSize: 0,
              }),
            );
            return;
          }

          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(
            JSON.stringify({
              accepted: false,
              appliedMode: "no_active_run",
              activeLoops: 0,
              queueSize: steeringQueue.size(),
            }),
          );
          return;
        }

        // Course-correction steering: inject directly into live autonomous loop
        if (activeAutonomousLoops > 0) {
          steeringQueue.enqueue({
            disposition: parsed.disposition,
            input: parsed.turn,
          });
          // Release any pending approval prompt so the loop immediately re-plans
          approvalGate.rejectAll("user_steered_new_direction");
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(
            JSON.stringify({
              accepted: true,
              appliedMode: "steered_loop",
              activeLoops: activeAutonomousLoops,
              queueSize: steeringQueue.size(),
            }),
          );
          return;
        }

        // If only a single-turn chat stream is active, preempt it cleanly and tell
        // the caller to start a fresh contextual turn with the new direction.
        for (const ctrl of activeControllers.values()) {
          ctrl.abort("user_steer_redirect");
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            accepted: false,
            appliedMode: "no_active_run",
            activeLoops: 0,
            queueSize: steeringQueue.size(),
          }),
        );
      } catch (err) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: String(err) }));
      }
      return;
    }

    if (req.method === "POST" && url === "/v1/agent/run") {
      let body: z.infer<typeof ChatRequestBodySchema>;
      try {
        body = ChatRequestBodySchema.parse(await readJsonBody(req));
      } catch (err) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            error: err instanceof Error ? err.message : "Invalid agent run body",
          }),
        );
        return;
      }

      const { turn, config, apiKey, desktopContext, hostBridgeUrl } = body;
      const hostDesktopInvoker = createLoopbackHostInvoker(
        hostBridgeUrl,
        options.sessionToken,
      );
      const routeDecision = router.route(turn, config.executionMode);
      const profile = config.modelRouting.simpleMode
        ? config.modelRouting.defaultProfile
        : (config.modelRouting.actionBrainProfile ??
          config.modelRouting.defaultProfile);

      res.writeHead(200, {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
      });

      writeSseEvent(res, {
        type: "route",
        turnId: turn.turnId,
        target: routeDecision.target,
        reason: routeDecision.reason,
        providerUsed: profile.providerId,
        modelUsed: profile.model,
      });

      const controller = new AbortController();
      activeControllers.set(turn.turnId, controller);
      if (activeAutonomousLoops === 0) {
        steeringQueue.drain();
      }
      activeAutonomousLoops += 1;

      try {
        const mcpTools = await mcpPool.resolveToolsForTurn(
          config.mcpServers ?? [],
          turn.text,
        );
        await autonomousLoop.run({
          turn,
          config,
          profile,
          apiKey,
          history: body.history,
          desktopContext,
          hostDesktopInvoker,
          routeTarget: routeDecision.target,
          mcpTools,
          signal: controller.signal,
          emit: (evt) => writeSseEvent(res, evt),
        });
        writeSseEvent(res, { type: "done", turnId: turn.turnId });
      } catch (err) {
        if (controller.signal.aborted) {
          const reason = String(controller.signal.reason ?? "");
          if (reason === "user_steer_abort") {
            steeringQueue.drain();
            writeSseEvent(res, {
              type: "delta",
              turnId: turn.turnId,
              text: "已按你的指令中止当前任务。",
            });
          }
          writeSseEvent(res, { type: "done", turnId: turn.turnId });
        } else {
          writeSseEvent(res, {
            type: "error",
            turnId: turn.turnId,
            message: err instanceof Error ? err.message : String(err),
          });
        }
      } finally {
        activeAutonomousLoops = Math.max(0, activeAutonomousLoops - 1);
        activeControllers.delete(turn.turnId);
        res.end();
      }
      return;
    }

    if (req.method === "POST" && url === "/v1/chat/stream") {
      let body: z.infer<typeof ChatRequestBodySchema>;
      try {
        body = ChatRequestBodySchema.parse(await readJsonBody(req));
      } catch (err) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            error: err instanceof Error ? err.message : "Invalid request body",
          }),
        );
        return;
      }

      const {
        turn,
        config,
        apiKey,
        decisionPlaneApiKey,
        history,
        desktopContext,
        hostBridgeUrl,
      } = body;
      const hostDesktopInvoker = createLoopbackHostInvoker(
        hostBridgeUrl,
        options.sessionToken,
      );

      // Tier 0 deterministic local shortcut interception (0 LLM tokens, < 20ms)
      if (config.costPolicy.enableLocalTier0Rules && turn.attachments.length === 0) {
        const hit = tier0.match(turn.text);
        if (hit) {
          auditTimeline.record({
            turnId: turn.turnId,
            toolName: hit.ruleId,
            riskLevel: "read_only",
            decision: "auto_allowed",
            rawMechanicalParams: { text: turn.text },
            resultSummary: hit.action.reply,
          });
          res.writeHead(200, {
            "Content-Type": "text/event-stream; charset=utf-8",
            "Cache-Control": "no-cache",
            Connection: "keep-alive",
          });
          writeSseEvent(res, {
            type: "tier0_hit",
            turnId: turn.turnId,
            ruleId: hit.ruleId,
            actionLabel: hit.actionLabel,
            latencyMs: hit.latencyMs,
          });
          writeSseEvent(res, {
            type: "stage_present",
            turnId: turn.turnId,
            presentation: {
              style: "pill",
              tone: "emerald",
              fontScale: "md",
              position: "top",
              align: "center",
              content: hit.action.reply,
              durationMs: 4200,
              autoDismiss: true,
              backdropDim: 0,
            },
          });
          writeSseEvent(res, {
            type: "delta",
            turnId: turn.turnId,
            text: hit.action.reply,
          });
          writeSseEvent(res, { type: "done", turnId: turn.turnId });
          res.end();
          return;
        }
      }

      // Deterministic Skill Cache 0-Token replay interception
      if (turn.attachments.length === 0 && turn.text.trim().length > 0) {
        const matchedSkill = skillCache.match(turn.text);
        if (matchedSkill) {
          const startedMs = performance.now();
          res.writeHead(200, {
            "Content-Type": "text/event-stream; charset=utf-8",
            "Cache-Control": "no-cache",
            Connection: "keep-alive",
          });
          writeSseEvent(res, {
            type: "tier0_hit",
            turnId: turn.turnId,
            ruleId: `skill.${matchedSkill.id}`,
            actionLabel: `技能缓存直放：${matchedSkill.name}`,
            latencyMs: Math.max(1, Math.round(performance.now() - startedMs)),
          });
          const replayReport = await skillCache.replay(matchedSkill.id, {
            navigate: async (u) => {
              if (browserPip.getState() === "closed") {
                await browserPip.start({ initialUrl: u });
              } else {
                await browserPip.navigate(u);
              }
            },
            clickSelector: (sel) => browserPip.clickSelector(sel),
            typeSelector: (sel, txt, enter) =>
              browserPip.typeSelector(sel, txt, enter),
            runBuiltinTool: async (toolName, params) => {
              const r = await toolExecutor.runBuiltinTool(toolName, params, {
                turnId: turn.turnId,
                autoAllowMutating: config.actionApprovalPolicy === "auto_allow",
              });
              return { ok: r.ok, output: r.output };
            },
          });
          const replayText = replayReport.ok
            ? `已完成技能缓存回放「${matchedSkill.name}」（共 ${replayReport.stepsExecuted} 步，消耗 ${replayReport.tokensSpent} Token）。`
            : `技能缓存「${matchedSkill.name}」回放未完全成功：${replayReport.logs.slice(-2).join("；")}`;
          writeSseEvent(res, {
            type: "stage_present",
            turnId: turn.turnId,
            presentation: inferDefaultStagePresentation(replayText, turn.text),
          });
          writeSseEvent(res, {
            type: "delta",
            turnId: turn.turnId,
            text: replayText,
          });
          writeSseEvent(res, { type: "done", turnId: turn.turnId });
          res.end();
          return;
        }
      }

      // Optional DecisionPlane ultra-fast classification ($0 output billing via Gemini D2)
      let decisionPlaneTarget: RouteTarget | undefined;
      const effectiveExecMode = turn.overrideExecutionMode ?? config.executionMode;
      if (
        effectiveExecMode === "auto" &&
        config.modelRouting.decisionPlaneMode !== "disabled" &&
        decisionPlaneApiKey
      ) {
        try {
          const dp = new DecisionOrchestrator(
            new GeminiDecisionPlaneProvider({
              apiKey: decisionPlaneApiKey,
              baseUrl: options.decisionPlaneBaseUrl,
              timeoutMs: 1600,
            }),
          );
          const evalRes = await dp.evaluateTurnRouting(
            turn.text,
            turn.attachments.length > 0,
          );
          if (evalRes.confidence >= 0.6) {
            decisionPlaneTarget = evalRes.target;
          }
        } catch {
          // Gracefully degrade to local zero-latency heuristic routing
        }
      }

      const routeDecision = router.route(
        turn,
        config.executionMode,
        decisionPlaneTarget,
      );
      const profile = config.modelRouting.simpleMode
        ? config.modelRouting.defaultProfile
        : routeDecision.target === "direct_chat"
          ? (config.modelRouting.fastBrainProfile ??
            config.modelRouting.defaultProfile)
          : (config.modelRouting.actionBrainProfile ??
            config.modelRouting.defaultProfile);

      res.writeHead(200, {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
      });

      writeSseEvent(res, {
        type: "route",
        turnId: turn.turnId,
        target: routeDecision.target,
        reason: routeDecision.reason,
        providerUsed: profile.providerId,
        modelUsed: profile.model,
      });

      if (
        getProviderPreset(profile.providerId).requiresApiKey &&
        (!apiKey || apiKey.trim().length === 0)
      ) {
        const sandboxMsg = `【0-Key 体验沙盒】已收到「${turn.text || "图片指令"}」（当前路由: ${routeDecision.target}）。点击悬浮球下方「设置」填入任意国内外模型 API Key 或切换本地免费 Ollama，即可激活完整流式对话！（提示：直接说“现在几点”“静音”“打开计算器”可在 0-Key 模式下零 Token 立即执行）`;
        writeSseEvent(res, {
          type: "stage_present",
          turnId: turn.turnId,
          presentation: {
            style: "editorial",
            tone: "amber",
            fontScale: "md",
            position: "center",
            align: "left",
            content: sandboxMsg,
            durationMs: 0,
            autoDismiss: false,
            backdropDim: 0,
          },
        });
        writeSseEvent(res, {
          type: "delta",
          turnId: turn.turnId,
          text: sandboxMsg,
        });
        writeSseEvent(res, { type: "done", turnId: turn.turnId });
        res.end();
        return;
      }

      const controller = new AbortController();
      activeControllers.set(turn.turnId, controller);

      // Tool-First unified execution: every turn enters AutonomousAgentLoop with
      // native Function Calling tools + Top-K MCP tools. Pure chat turns naturally
      // finish in 1 turn without invoking any tool; action intents seamlessly run
      // multi-step desktop/browser/OCR/MCP loops without brittle regex gates.
      if (activeAutonomousLoops === 0) {
        steeringQueue.drain();
      }
      activeAutonomousLoops += 1;
      try {
        const mcpTools = await mcpPool.resolveToolsForTurn(
          config.mcpServers ?? [],
          turn.text,
        );
        await autonomousLoop.run({
          turn,
          config,
          profile,
          apiKey,
          history,
          desktopContext,
          hostDesktopInvoker,
          routeTarget: routeDecision.target,
          mcpTools,
          signal: controller.signal,
          emit: (evt) => writeSseEvent(res, evt),
        });
        writeSseEvent(res, { type: "done", turnId: turn.turnId });
      } catch (err) {
        if (controller.signal.aborted) {
          const reason = String(controller.signal.reason ?? "");
          if (reason === "user_steer_abort") {
            steeringQueue.drain();
            writeSseEvent(res, {
              type: "delta",
              turnId: turn.turnId,
              text: "已按你的指令中止当前任务。",
            });
          }
          writeSseEvent(res, { type: "done", turnId: turn.turnId });
        } else {
          writeSseEvent(res, {
            type: "error",
            turnId: turn.turnId,
            message: err instanceof Error ? err.message : String(err),
          });
        }
      } finally {
        activeAutonomousLoops = Math.max(0, activeAutonomousLoops - 1);
        activeControllers.delete(turn.turnId);
        res.end();
      }
      return;
    }

    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "Not found" }));
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port ?? 0, "127.0.0.1", () => resolve());
  });

  const addr = server.address() as AddressInfo;
  return {
    port: addr.port,
    host: "127.0.0.1",
    close: async () => {
      await mcpPool.closeAll().catch(() => {});
      await browserPip.stop().catch(() => {});
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    },
  };
}
