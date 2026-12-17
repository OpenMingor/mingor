import fs from "node:fs/promises";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  ActionSecurityGuard,
  ApprovalGate,
  AuditTimeline,
  wrapUntrustedData,
  type ProposedToolAction,
} from "@mingor/security-guard";
import type { ApprovalRequest } from "@mingor/shared";

const execFileAsync = promisify(execFile);

/**
 * Safely splits a command line string into argv tokens respecting single/double quotes
 * without ever spawning an intermediate shell interpreter.
 */
function splitArgvSafe(raw: string): string[] {
  const tokens: string[] = [];
  let cur = "";
  let quote: "'" | '"' | null = null;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i]!;
    if (quote) {
      if (ch === quote) {
        quote = null;
      } else if (ch === "\\" && quote === '"' && i + 1 < raw.length) {
        cur += raw[i + 1]!;
        i += 1;
      } else {
        cur += ch;
      }
    } else if (ch === "'" || ch === '"') {
      quote = ch;
    } else if (/\s/.test(ch)) {
      if (cur.length > 0) {
        tokens.push(cur);
        cur = "";
      }
    } else {
      cur += ch;
    }
  }
  if (cur.length > 0) tokens.push(cur);
  return tokens;
}

export interface ToolExecutionContext {
  turnId?: string;
  onApprovalRequired?: (request: ApprovalRequest) => void;
  approvalTimeoutMs?: number;
  /**
   * When true (`actionApprovalPolicy === "auto_allow"`), Level 2 mutating tools
   * run without blocking for a confirmation popover. Level 3 `forbidden` rules
   * are STILL hard-blocked unconditionally.
   */
  autoAllowMutating?: boolean;
}

export interface ToolExecutionOutcome {
  ok: boolean;
  output: string;
  decision:
    | "auto_allowed"
    | "user_approved"
    | "user_denied"
    | "blocked_forbidden"
    | "blocked_privacy"
    | "aborted_timeout";
}

/**
 * Unified guarded executor: EVERY tool execution MUST pass through
 * `ActionSecurityGuard` + `ApprovalGate` + `AuditTimeline` (Red Line #3).
 */
export class GuardedToolExecutor {
  constructor(
    private readonly guard: ActionSecurityGuard,
    private readonly approvalGate: ApprovalGate,
    private readonly audit: AuditTimeline,
  ) {}

  async execute(
    action: ProposedToolAction,
    runner: (params: Record<string, unknown>) => Promise<string>,
    ctx: ToolExecutionContext = {},
  ): Promise<ToolExecutionOutcome> {
    const evalRes = this.guard.evaluate(action);
    const rawParams =
      evalRes.approvalRequest?.rawMechanicalParams ??
      Object.fromEntries(
        Object.entries(action.params).map(([k, v]) => [
          k,
          typeof v === "string" ? v.slice(0, 500) : JSON.stringify(v).slice(0, 500),
        ]),
      );

    if (evalRes.riskLevel === "forbidden") {
      const msg = evalRes.blockedReason ?? "Blocked by security policy";
      this.audit.record({
        turnId: ctx.turnId,
        toolName: action.toolName,
        riskLevel: "forbidden",
        decision: "blocked_forbidden",
        rawMechanicalParams: rawParams,
        resultSummary: msg,
      });
      return { ok: false, output: msg, decision: "blocked_forbidden" };
    }

    let decision: ToolExecutionOutcome["decision"] = "auto_allowed";
    const mustAskUser =
      evalRes.requiresApproval &&
      evalRes.approvalRequest &&
      (!ctx.autoAllowMutating || Boolean(evalRes.approvalRequest.hardConfirm));
    if (mustAskUser && evalRes.approvalRequest) {
      const approvalPromise = this.approvalGate.requestApproval(
        evalRes.approvalRequest,
        ctx.approvalTimeoutMs ?? 60_000,
      );
      ctx.onApprovalRequired?.(evalRes.approvalRequest);
      const resolution = await approvalPromise;
      decision = resolution.decision;
      if (!resolution.approved) {
        this.audit.record({
          turnId: ctx.turnId,
          toolName: action.toolName,
          riskLevel: evalRes.riskLevel,
          decision,
          rawMechanicalParams: rawParams,
          resultSummary: resolution.reason,
        });
        return { ok: false, output: resolution.reason, decision };
      }
    }

    try {
      const output = await runner(action.params);
      this.audit.record({
        turnId: ctx.turnId,
        toolName: action.toolName,
        riskLevel: evalRes.riskLevel,
        decision,
        rawMechanicalParams: rawParams,
        resultSummary: output.slice(0, 200),
      });
      return { ok: true, output, decision };
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      this.audit.record({
        turnId: ctx.turnId,
        toolName: action.toolName,
        riskLevel: evalRes.riskLevel,
        decision,
        rawMechanicalParams: rawParams,
        resultSummary: `Error: ${errMsg.slice(0, 180)}`,
      });
      return { ok: false, output: errMsg, decision };
    }
  }

  async runBuiltinTool(
    toolName: string,
    params: Record<string, unknown>,
    ctx: ToolExecutionContext = {},
  ): Promise<ToolExecutionOutcome> {
    const actionId = `act-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    return this.execute(
      { actionId, toolName, params },
      async (p) => {
        switch (toolName) {
          case "fs.read_file": {
            const target = path.resolve(String(p["path"] ?? ""));
            const content = await fs.readFile(target, "utf-8");
            return wrapUntrustedData(`file:${target}`, content.slice(0, 16_000));
          }
          case "fs.list_dir": {
            const target = path.resolve(String(p["path"] ?? "."));
            const entries = await fs.readdir(target, { withFileTypes: true });
            const listing = entries
              .slice(0, 120)
              .map((e) => `${e.isDirectory() ? "[dir]" : "[file]"} ${e.name}`)
              .join("\n");
            return wrapUntrustedData(`dir:${target}`, listing);
          }
          case "fs.write_file": {
            const target = path.resolve(String(p["path"] ?? ""));
            const content = String(p["content"] ?? "");
            await fs.mkdir(path.dirname(target), { recursive: true });
            await fs.writeFile(target, content, "utf-8");
            return `Successfully wrote ${Buffer.byteLength(content, "utf-8")} bytes to ${target}`;
          }
          case "fs.delete_file": {
            const target = path.resolve(String(p["path"] ?? ""));
            await fs.unlink(target);
            return `Deleted file ${target}`;
          }
          case "shell.exec": {
            let program = String(p["program"] ?? "").trim();
            let args = Array.isArray(p["args"])
              ? p["args"].map((a) => String(a))
              : [];
            if (!program && typeof p["command"] === "string" && p["command"].trim()) {
              const tokens = splitArgvSafe(p["command"].trim());
              program = tokens[0] ?? "";
              args = tokens.slice(1);
            }
            if (!program) {
              throw new Error("shell.exec requires explicit `program` executable name");
            }
            const { stdout, stderr } = await execFileAsync(program, args, {
              timeout: 15_000,
              maxBuffer: 1024 * 1024,
            });
            return wrapUntrustedData(
              `shell:${program}`,
              (stdout || stderr).slice(0, 8000),
            );
          }
          default:
            throw new Error(`Unknown builtin tool: ${toolName}`);
        }
      },
      ctx,
    );
  }
}
