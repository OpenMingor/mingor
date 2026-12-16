import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import type { McpServerConfig, ToolDefinition } from "@mingor/shared";
import { wrapUntrustedData } from "@mingor/security-guard";

interface JsonRpcResponse {
  jsonrpc: "2.0";
  id?: number;
  result?: unknown;
  error?: { code: number; message: string };
}

interface PendingRpc {
  resolve: (value: unknown) => void;
  reject: (reason: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * Lightweight, zero-dependency Model Context Protocol (MCP) stdio JSON-RPC 2.0 client.
 * Every external MCP tool response is wrapped in `<untrusted_data>` to defend against
 * indirect prompt injection.
 */
export class McpStdioClient {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private nextId = 1;
  private readonly pending = new Map<number, PendingRpc>();
  private buffer = "";

  constructor(private readonly server: McpServerConfig) {}

  async connect(timeoutMs = 10_000): Promise<void> {
    if (this.proc) return;
    if (this.server.transport !== "stdio" || !this.server.command) {
      throw new Error(`MCP server "${this.server.id}" is not a valid stdio config`);
    }

    const child = spawn(this.server.command, this.server.args ?? [], {
      stdio: ["pipe", "pipe", "pipe"],
    });
    this.proc = child;

    child.stdout.setEncoding("utf-8");
    child.stdout.on("data", (chunk: string) => {
      this.buffer += chunk;
      let nl = this.buffer.indexOf("\n");
      while (nl !== -1) {
        const line = this.buffer.slice(0, nl).trim();
        this.buffer = this.buffer.slice(nl + 1);
        if (line.length > 0) {
          this.handleMessage(line);
        }
        nl = this.buffer.indexOf("\n");
      }
    });

    child.on("exit", (code) => {
      for (const [id, req] of this.pending.entries()) {
        clearTimeout(req.timer);
        this.pending.delete(id);
        req.reject(new Error(`MCP server "${this.server.id}" exited (code=${code})`));
      }
      this.proc = null;
    });

    await this.request(
      "initialize",
      {
        protocolVersion: "2024-11-05",
        capabilities: {},
        clientInfo: { name: "openmingor", version: "0.1.0" },
      },
      timeoutMs,
    );
    this.notify("notifications/initialized", {});
  }

  async listTools(): Promise<ToolDefinition[]> {
    const res = (await this.request("tools/list", {})) as {
      tools?: Array<{
        name: string;
        description?: string;
        inputSchema?: Record<string, unknown>;
      }>;
    };
    return (res.tools ?? []).map((t) => ({
      name: `mcp.${this.server.id}.${t.name}`,
      description: t.description ?? "",
      source: "mcp",
      serverId: this.server.id,
      inputSchema: t.inputSchema ?? {},
    }));
  }

  async callTool(
    toolName: string,
    args: Record<string, unknown>,
  ): Promise<string> {
    const prefix = `mcp.${this.server.id}.`;
    const rawName = toolName.startsWith(prefix)
      ? toolName.slice(prefix.length)
      : toolName;

    const res = (await this.request("tools/call", {
      name: rawName,
      arguments: args,
    })) as {
      content?: Array<{ type?: string; text?: string }>;
    };

    const text = (res.content ?? [])
      .map((c) => c.text ?? JSON.stringify(c))
      .join("\n");

    return wrapUntrustedData(`mcp:${this.server.id}:${rawName}`, text);
  }

  async close(): Promise<void> {
    if (!this.proc) return;
    const child = this.proc;
    this.proc = null;
    child.kill();
  }

  private notify(method: string, params: unknown): void {
    if (!this.proc) return;
    const msg = JSON.stringify({ jsonrpc: "2.0", method, params });
    this.proc.stdin.write(`${msg}\n`);
  }

  private request(
    method: string,
    params: unknown,
    timeoutMs = 15_000,
  ): Promise<unknown> {
    if (!this.proc) {
      return Promise.reject(new Error(`MCP server "${this.server.id}" not connected`));
    }
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pending.delete(id)) {
          reject(new Error(`MCP request "${method}" timed out after ${timeoutMs}ms`));
        }
      }, timeoutMs);

      this.pending.set(id, { resolve, reject, timer });
      const msg = JSON.stringify({ jsonrpc: "2.0", id, method, params });
      this.proc?.stdin.write(`${msg}\n`);
    });
  }

  private handleMessage(line: string): void {
    let msg: JsonRpcResponse;
    try {
      msg = JSON.parse(line) as JsonRpcResponse;
    } catch {
      return;
    }
    if (typeof msg.id !== "number") return;
    const entry = this.pending.get(msg.id);
    if (!entry) return;
    clearTimeout(entry.timer);
    this.pending.delete(msg.id);
    if (msg.error) {
      entry.reject(new Error(`MCP error (${msg.error.code}): ${msg.error.message}`));
    } else {
      entry.resolve(msg.result);
    }
  }
}

/**
 * Selects only the Top-K most relevant tools for the current user query,
 * preventing large MCP registries from inflating LLM input tokens (Red Line #9).
 */
export function selectRelevantTools(
  query: string,
  allTools: ToolDefinition[],
  maxTools = 8,
): ToolDefinition[] {
  if (allTools.length <= maxTools) return allTools;

  const tokens = query
    .toLowerCase()
    .split(/[\s,.;:!?/\\()[\]{}"'，。！？、]+/)
    .filter((t) => t.length >= 2);

  const scored = allTools.map((tool, index) => {
    const haystack = `${tool.name} ${tool.description}`.toLowerCase();
    let score = 0;
    for (const tok of tokens) {
      if (tool.name.toLowerCase().includes(tok)) score += 3;
      else if (haystack.includes(tok)) score += 1;
    }
    return { tool, score, index };
  });

  scored.sort((a, b) => b.score - a.score || a.index - b.index);
  return scored.slice(0, maxTools).map((s) => s.tool);
}
