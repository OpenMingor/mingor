import {
  getProviderPreset,
  type ImageAttachment,
  type LlmProtocol,
  type ModelProfile,
} from "@mingor/shared";

export interface LlmToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface LlmToolCall {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
}

export interface LlmMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  attachments?: ImageAttachment[];
  toolCalls?: LlmToolCall[];
  toolCallId?: string;
  toolName?: string;
}

export interface LlmCompletionRequest {
  profile: ModelProfile;
  apiKey?: string;
  messages: LlmMessage[];
  tools?: LlmToolDefinition[];
  toolChoice?: "auto" | "none";
  temperature?: number;
  maxTokens?: number;
  enablePromptCaching?: boolean;
  signal?: AbortSignal;
}

export type LlmStreamChunk =
  | { type: "delta"; text: string }
  | { type: "tool_call"; call: LlmToolCall }
  | {
      type: "usage";
      inputTokens: number;
      outputTokens: number;
      cachedInputTokens: number;
    }
  | { type: "done" };

export interface ConnectionTestResult {
  ok: boolean;
  latencyMs: number;
  providerId: ModelProfile["providerId"];
  model: string;
  message: string;
}

export interface ModelListResult {
  ok: boolean;
  latencyMs: number;
  models: string[];
  message: string;
}

function trimTrailingSlash(url: string): string {
  return url.replace(/\/+$/, "");
}

function extractModelIds(payload: unknown): string[] {
  if (!payload || typeof payload !== "object") return [];
  const obj = payload as Record<string, unknown>;
  const rawList = Array.isArray(payload)
    ? payload
    : Array.isArray(obj["data"])
      ? obj["data"]
      : Array.isArray(obj["models"])
        ? obj["models"]
        : [];

  const ids = new Set<string>();
  for (const item of rawList) {
    if (typeof item === "string" && item.trim()) {
      ids.add(item.trim());
      continue;
    }
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    // Gemini models return `name: "models/gemini-..."` + `supportedGenerationMethods`
    if (typeof rec["name"] === "string" && rec["name"].trim()) {
      const methods = rec["supportedGenerationMethods"];
      if (
        Array.isArray(methods) &&
        methods.length > 0 &&
        !methods.includes("generateContent")
      ) {
        continue;
      }
      ids.add(rec["name"].trim().replace(/^models\//, ""));
      continue;
    }
    if (typeof rec["id"] === "string" && rec["id"].trim()) {
      ids.add(rec["id"].trim());
    }
  }
  return Array.from(ids).sort((a, b) => a.localeCompare(b));
}

async function* parseSseStream(
  body: ReadableStream<Uint8Array>,
): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      let newlineIdx = buffer.indexOf("\n");
      while (newlineIdx !== -1) {
        const rawLine = buffer.slice(0, newlineIdx).replace(/\r$/, "");
        buffer = buffer.slice(newlineIdx + 1);
        if (rawLine.startsWith("data:")) {
          const payload = rawLine.slice(5).trim();
          if (payload.length > 0) {
            yield payload;
          }
        }
        newlineIdx = buffer.indexOf("\n");
      }
    }
    const trailing = buffer.trim();
    if (trailing.startsWith("data:")) {
      const payload = trailing.slice(5).trim();
      if (payload.length > 0) {
        yield payload;
      }
    }
  } finally {
    reader.releaseLock();
  }
}

function parseToolArgumentsJson(raw: string): Record<string, unknown> {
  const trimmed = raw.trim();
  if (!trimmed) return {};
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return { value: parsed };
  } catch {
    return {};
  }
}

function buildOpenAiMessages(messages: LlmMessage[]): unknown[] {
  return messages.map((msg) => {
    if (msg.role === "tool") {
      return {
        role: "tool",
        tool_call_id: msg.toolCallId || "call_0",
        content: msg.content,
      };
    }
    if (msg.role === "assistant" && msg.toolCalls && msg.toolCalls.length > 0) {
      return {
        role: "assistant",
        content: msg.content.length > 0 ? msg.content : null,
        tool_calls: msg.toolCalls.map((tc) => ({
          id: tc.id,
          type: "function",
          function: {
            name: tc.name,
            arguments: JSON.stringify(tc.arguments),
          },
        })),
      };
    }
    if (!msg.attachments || msg.attachments.length === 0) {
      return { role: msg.role, content: msg.content };
    }
    const parts: unknown[] = [{ type: "text", text: msg.content }];
    for (const img of msg.attachments) {
      parts.push({
        type: "image_url",
        image_url: {
          url: `data:${img.mimeType};base64,${img.base64Data}`,
        },
      });
    }
    return { role: msg.role, content: parts };
  });
}

async function* streamOpenAiCompatible(
  req: LlmCompletionRequest,
  baseUrl: string,
): AsyncGenerator<LlmStreamChunk> {
  const endpoint = `${trimTrailingSlash(baseUrl)}/chat/completions`;
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (req.apiKey && req.apiKey.trim().length > 0) {
    headers["Authorization"] = `Bearer ${req.apiKey.trim()}`;
  }

  const body: Record<string, unknown> = {
    model: req.profile.model,
    messages: buildOpenAiMessages(req.messages),
    stream: true,
    temperature: req.temperature ?? 0.3,
  };
  if (req.tools && req.tools.length > 0) {
    body["tools"] = req.tools.map((t) => ({
      type: "function",
      function: {
        name: t.name,
        description: t.description,
        parameters: t.parameters,
      },
    }));
    body["tool_choice"] = req.toolChoice ?? "auto";
  }
  if (req.maxTokens) {
    body["max_tokens"] = req.maxTokens;
  }
  if (
    req.profile.providerId !== "ollama" &&
    req.profile.providerId !== "custom_openai"
  ) {
    body["stream_options"] = { include_usage: true };
  }

  const res = await fetch(endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    signal: req.signal,
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => res.statusText);
    throw new Error(`LLM request failed (${res.status}): ${errText.slice(0, 300)}`);
  }
  if (!res.body) {
    throw new Error("Empty response stream from OpenAI-compatible provider");
  }

  const pendingToolCalls = new Map<
    number,
    { id: string; name: string; argsRaw: string }
  >();

  const flushToolCalls = function* (): Generator<LlmStreamChunk> {
    const ordered = Array.from(pendingToolCalls.entries()).sort(
      ([a], [b]) => a - b,
    );
    pendingToolCalls.clear();
    for (const [idx, entry] of ordered) {
      if (!entry.name.trim()) continue;
      yield {
        type: "tool_call",
        call: {
          id: entry.id || `call_${idx}_${Date.now()}`,
          name: entry.name.trim(),
          arguments: parseToolArgumentsJson(entry.argsRaw),
        },
      };
    }
  };

  for await (const payload of parseSseStream(res.body)) {
    if (payload === "[DONE]") {
      yield* flushToolCalls();
      yield { type: "done" };
      return;
    }
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(payload) as Record<string, unknown>;
    } catch {
      continue;
    }

    const choices = parsed["choices"] as
      | Array<{
          delta?: {
            content?: string;
            tool_calls?: Array<{
              index?: number;
              id?: string;
              function?: { name?: string; arguments?: string };
            }>;
          };
        }>
      | undefined;
    const delta = choices?.[0]?.delta;
    const text = delta?.content;
    if (typeof text === "string" && text.length > 0) {
      yield { type: "delta", text };
    }
    if (Array.isArray(delta?.tool_calls)) {
      for (let i = 0; i < delta.tool_calls.length; i += 1) {
        const tc = delta.tool_calls[i];
        if (!tc) continue;
        const idx = typeof tc.index === "number" ? tc.index : i;
        const cur = pendingToolCalls.get(idx) ?? {
          id: "",
          name: "",
          argsRaw: "",
        };
        if (typeof tc.id === "string" && tc.id.length > 0) {
          cur.id = tc.id;
        }
        if (typeof tc.function?.name === "string" && tc.function.name.length > 0) {
          cur.name += tc.function.name;
        }
        if (typeof tc.function?.arguments === "string") {
          cur.argsRaw += tc.function.arguments;
        }
        pendingToolCalls.set(idx, cur);
      }
    }

    const usage = parsed["usage"] as
      | {
          prompt_tokens?: number;
          completion_tokens?: number;
          prompt_tokens_details?: { cached_tokens?: number };
        }
      | undefined;
    if (usage && typeof usage.prompt_tokens === "number") {
      yield {
        type: "usage",
        inputTokens: usage.prompt_tokens,
        outputTokens: usage.completion_tokens ?? 0,
        cachedInputTokens: usage.prompt_tokens_details?.cached_tokens ?? 0,
      };
    }
  }
  yield* flushToolCalls();
  yield { type: "done" };
}

async function* streamOpenAiResponses(
  req: LlmCompletionRequest,
  baseUrl: string,
): AsyncGenerator<LlmStreamChunk> {
  const cleanBase = trimTrailingSlash(baseUrl);
  const endpointsToTry = [`${cleanBase}/responses`];
  if (!/\/v\d+$/.test(cleanBase)) {
    endpointsToTry.push(`${cleanBase}/v1/responses`);
  }
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (req.apiKey && req.apiKey.trim().length > 0) {
    headers["Authorization"] = `Bearer ${req.apiKey.trim()}`;
  }

  const instructions = req.messages
    .filter((m) => m.role === "system")
    .map((m) => m.content)
    .join("\n\n");

  const input: unknown[] = [];
  for (const msg of req.messages) {
    if (msg.role === "system") continue;
    if (msg.role === "tool") {
      input.push({
        type: "function_call_output",
        call_id: msg.toolCallId || "call_0",
        output: msg.content,
      });
      continue;
    }
    if (msg.role === "assistant" && msg.toolCalls && msg.toolCalls.length > 0) {
      if (msg.content.trim().length > 0) {
        input.push({
          role: "assistant",
          content: [{ type: "output_text", text: msg.content }],
        });
      }
      for (const tc of msg.toolCalls) {
        input.push({
          type: "function_call",
          call_id: tc.id,
          name: tc.name,
          arguments: JSON.stringify(tc.arguments),
        });
      }
      continue;
    }
    if (!msg.attachments || msg.attachments.length === 0) {
      input.push({
        role: msg.role,
        content: [
          {
            type: msg.role === "assistant" ? "output_text" : "input_text",
            text: msg.content,
          },
        ],
      });
      continue;
    }
    const parts: unknown[] = [{ type: "input_text", text: msg.content }];
    for (const img of msg.attachments) {
      parts.push({
        type: "input_image",
        image_url: `data:${img.mimeType};base64,${img.base64Data}`,
      });
    }
    input.push({ role: msg.role, content: parts });
  }

  const body: Record<string, unknown> = {
    model: req.profile.model,
    input,
    stream: true,
  };
  if (req.tools && req.tools.length > 0) {
    body["tools"] = req.tools.map((t) => ({
      type: "function",
      name: t.name,
      description: t.description,
      parameters: t.parameters,
    }));
    body["tool_choice"] = req.toolChoice ?? "auto";
  }
  if (instructions.length > 0) {
    body["instructions"] = instructions;
  }
  if (typeof req.temperature === "number") {
    body["temperature"] = req.temperature;
  }
  if (req.maxTokens) {
    body["max_output_tokens"] = req.maxTokens;
  }

  let res: Response | null = null;
  let lastErrText = "";
  for (let i = 0; i < endpointsToTry.length; i += 1) {
    const candidate = endpointsToTry[i]!;
    const attempt = await fetch(candidate, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: req.signal,
    });
    if (attempt.ok) {
      res = attempt;
      break;
    }
    lastErrText = await attempt.text().catch(() => attempt.statusText);
    if (attempt.status === 404 && i + 1 < endpointsToTry.length) {
      continue;
    }
    throw new Error(
      `Responses API request failed (${attempt.status}): ${lastErrText.slice(0, 300)}`,
    );
  }

  if (!res || !res.body) {
    throw new Error("Empty response stream from Responses API");
  }

  let emittedDelta = false;
  const emittedCallIds = new Set<string>();
  const pendingFnCalls = new Map<
    string,
    { callId: string; name: string; argsRaw: string }
  >();

  for await (const payload of parseSseStream(res.body)) {
    if (payload === "[DONE]") {
      yield { type: "done" };
      return;
    }
    let evt: Record<string, unknown>;
    try {
      evt = JSON.parse(payload) as Record<string, unknown>;
    } catch {
      continue;
    }

    const evtType = evt["type"];
    if (evtType === "response.output_text.delta") {
      const delta = evt["delta"];
      if (typeof delta === "string" && delta.length > 0) {
        emittedDelta = true;
        yield { type: "delta", text: delta };
      }
    } else if (evtType === "response.output_text.done") {
      const text = evt["text"];
      if (!emittedDelta && typeof text === "string" && text.length > 0) {
        emittedDelta = true;
        yield { type: "delta", text };
      }
    } else if (evtType === "response.content_part.done") {
      const part = evt["part"] as { type?: string; text?: string } | undefined;
      if (
        !emittedDelta &&
        part &&
        typeof part.text === "string" &&
        part.text.length > 0
      ) {
        emittedDelta = true;
        yield { type: "delta", text: part.text };
      }
    } else if (evtType === "response.output_item.added") {
      const item = evt["item"] as
        | { id?: string; type?: string; call_id?: string; name?: string; arguments?: string }
        | undefined;
      if (item?.type === "function_call" && item.name) {
        const key = item.id ?? item.call_id ?? `fn_${pendingFnCalls.size}`;
        pendingFnCalls.set(key, {
          callId: item.call_id ?? key,
          name: item.name,
          argsRaw: item.arguments ?? "",
        });
      }
    } else if (evtType === "response.function_call_arguments.delta") {
      const itemId = String(evt["item_id"] ?? "");
      const delta = typeof evt["delta"] === "string" ? evt["delta"] : "";
      const cur = pendingFnCalls.get(itemId);
      if (cur) cur.argsRaw += delta;
    } else if (evtType === "response.function_call_arguments.done") {
      const itemId = String(evt["item_id"] ?? "");
      const cur = pendingFnCalls.get(itemId);
      const argsStr =
        typeof evt["arguments"] === "string"
          ? evt["arguments"]
          : (cur?.argsRaw ?? "");
      if (cur && !emittedCallIds.has(cur.callId)) {
        emittedCallIds.add(cur.callId);
        yield {
          type: "tool_call",
          call: {
            id: cur.callId,
            name: cur.name,
            arguments: parseToolArgumentsJson(argsStr),
          },
        };
      }
    } else if (evtType === "response.output_item.done") {
      const item = evt["item"] as
        | { id?: string; type?: string; call_id?: string; name?: string; arguments?: string }
        | undefined;
      if (item?.type === "function_call" && item.name) {
        const key = item.id ?? item.call_id ?? "";
        const pending = key ? pendingFnCalls.get(key) : undefined;
        const callId = item.call_id ?? pending?.callId ?? item.id ?? `call_${Date.now()}`;
        const argsStr =
          typeof item.arguments === "string" && item.arguments.length > 0
            ? item.arguments
            : (pending?.argsRaw ?? "");
        if (!emittedCallIds.has(callId)) {
          emittedCallIds.add(callId);
          yield {
            type: "tool_call",
            call: {
              id: callId,
              name: item.name,
              arguments: parseToolArgumentsJson(argsStr),
            },
          };
        }
      }
    } else if (evtType === "response.completed") {
      const resp = evt["response"] as
        | {
            output_text?: string;
            output?: Array<{
              type?: string;
              call_id?: string;
              id?: string;
              name?: string;
              arguments?: string;
              content?: Array<{ type?: string; text?: string }>;
            }>;
            usage?: {
              input_tokens?: number;
              output_tokens?: number;
              input_tokens_details?: { cached_tokens?: number };
            };
          }
        | undefined;
      if (resp && Array.isArray(resp.output)) {
        for (const item of resp.output) {
          if (item.type === "function_call" && item.name) {
            const callId = item.call_id ?? item.id ?? `call_${Date.now()}`;
            if (!emittedCallIds.has(callId)) {
              emittedCallIds.add(callId);
              yield {
                type: "tool_call",
                call: {
                  id: callId,
                  name: item.name,
                  arguments: parseToolArgumentsJson(item.arguments ?? ""),
                },
              };
            }
          }
        }
      }
      if (!emittedDelta && resp) {
        let fallbackText =
          typeof resp.output_text === "string" ? resp.output_text : "";
        if (!fallbackText && Array.isArray(resp.output)) {
          fallbackText = resp.output
            .flatMap((item) => item.content ?? [])
            .map((part) => (typeof part.text === "string" ? part.text : ""))
            .join("");
        }
        if (fallbackText.length > 0) {
          emittedDelta = true;
          yield { type: "delta", text: fallbackText };
        }
      }
      if (resp?.usage && typeof resp.usage.input_tokens === "number") {
        yield {
          type: "usage",
          inputTokens: resp.usage.input_tokens,
          outputTokens: resp.usage.output_tokens ?? 0,
          cachedInputTokens: resp.usage.input_tokens_details?.cached_tokens ?? 0,
        };
      }
      yield { type: "done" };
      return;
    } else if (evtType === "response.failed" || evtType === "error") {
      const errObj = (evt["error"] ??
        (evt["response"] as { error?: { message?: string } } | undefined)
          ?.error) as { message?: string } | undefined;
      throw new Error(errObj?.message || "Responses API stream error");
    }
  }
  yield { type: "done" };
}

async function* streamAnthropic(
  req: LlmCompletionRequest,
  baseUrl: string,
): AsyncGenerator<LlmStreamChunk> {
  const cleanBase = trimTrailingSlash(baseUrl);
  const endpoint = cleanBase.endsWith("/v1")
    ? `${cleanBase}/messages`
    : `${cleanBase}/v1/messages`;
  const systemText = req.messages
    .filter((m) => m.role === "system")
    .map((m) => m.content)
    .join("\n\n");

  const nonSystem: Array<{ role: "user" | "assistant"; content: unknown }> = [];
  for (const m of req.messages) {
    if (m.role === "system") continue;
    if (m.role === "tool") {
      const block = {
        type: "tool_result",
        tool_use_id: m.toolCallId || "call_0",
        content: m.content,
      };
      const prev = nonSystem[nonSystem.length - 1];
      if (prev && prev.role === "user" && Array.isArray(prev.content)) {
        prev.content.push(block);
      } else {
        nonSystem.push({ role: "user", content: [block] });
      }
      continue;
    }
    if (m.role === "assistant" && m.toolCalls && m.toolCalls.length > 0) {
      const blocks: unknown[] = [];
      if (m.content.trim().length > 0) {
        blocks.push({ type: "text", text: m.content });
      }
      for (const tc of m.toolCalls) {
        blocks.push({
          type: "tool_use",
          id: tc.id,
          name: tc.name,
          input: tc.arguments,
        });
      }
      nonSystem.push({ role: "assistant", content: blocks });
      continue;
    }
    if (!m.attachments || m.attachments.length === 0) {
      const prev = nonSystem[nonSystem.length - 1];
      if (m.role === "user" && prev && prev.role === "user" && Array.isArray(prev.content)) {
        prev.content.push({ type: "text", text: m.content });
      } else {
        nonSystem.push({ role: m.role, content: m.content });
      }
      continue;
    }
    const blocks: unknown[] = [{ type: "text", text: m.content }];
    for (const img of m.attachments) {
      blocks.push({
        type: "image",
        source: {
          type: "base64",
          media_type: img.mimeType,
          data: img.base64Data,
        },
      });
    }
    const prev = nonSystem[nonSystem.length - 1];
    if (m.role === "user" && prev && prev.role === "user" && Array.isArray(prev.content)) {
      prev.content.push(...blocks);
    } else {
      nonSystem.push({ role: m.role, content: blocks });
    }
  }

  const payload: Record<string, unknown> = {
    model: req.profile.model,
    max_tokens: req.maxTokens ?? 2048,
    temperature: req.temperature ?? 0.3,
    stream: true,
    messages: nonSystem,
  };

  if (req.tools && req.tools.length > 0) {
    payload["tools"] = req.tools.map((t, idx) => ({
      name: t.name,
      description: t.description,
      input_schema: t.parameters,
      ...(req.enablePromptCaching && idx === req.tools!.length - 1
        ? { cache_control: { type: "ephemeral" } }
        : {}),
    }));
  }

  if (systemText.length > 0) {
    payload["system"] = req.enablePromptCaching
      ? [
          {
            type: "text",
            text: systemText,
            cache_control: { type: "ephemeral" },
          },
        ]
      : systemText;
  }

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "anthropic-version": "2023-06-01",
  };
  if (req.apiKey && req.apiKey.trim().length > 0) {
    headers["x-api-key"] = req.apiKey.trim();
  }

  const res = await fetch(endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
    signal: req.signal,
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => res.statusText);
    throw new Error(`Anthropic request failed (${res.status}): ${errText.slice(0, 300)}`);
  }
  if (!res.body) {
    throw new Error("Empty response stream from Anthropic");
  }

  let inputTokens = 0;
  let cachedInputTokens = 0;
  let outputTokens = 0;
  const activeToolBlocks = new Map<
    number,
    { id: string; name: string; inputJson: string }
  >();

  for await (const raw of parseSseStream(res.body)) {
    let evt: Record<string, unknown>;
    try {
      evt = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      continue;
    }

    const evtType = evt["type"];
    if (evtType === "message_start") {
      const msg = evt["message"] as
        | { usage?: { input_tokens?: number; cache_read_input_tokens?: number } }
        | undefined;
      inputTokens = msg?.usage?.input_tokens ?? 0;
      cachedInputTokens = msg?.usage?.cache_read_input_tokens ?? 0;
    } else if (evtType === "content_block_start") {
      const idx = typeof evt["index"] === "number" ? evt["index"] : 0;
      const block = evt["content_block"] as
        | { type?: string; id?: string; name?: string; input?: Record<string, unknown> }
        | undefined;
      if (block?.type === "tool_use" && block.name) {
        activeToolBlocks.set(idx, {
          id: block.id ?? `toolu_${idx}_${Date.now()}`,
          name: block.name,
          inputJson:
            block.input && Object.keys(block.input).length > 0
              ? JSON.stringify(block.input)
              : "",
        });
      }
    } else if (evtType === "content_block_delta") {
      const idx = typeof evt["index"] === "number" ? evt["index"] : 0;
      const delta = evt["delta"] as
        | { type?: string; text?: string; partial_json?: string }
        | undefined;
      if (typeof delta?.text === "string" && delta.text.length > 0) {
        yield { type: "delta", text: delta.text };
      } else if (
        delta?.type === "input_json_delta" &&
        typeof delta.partial_json === "string"
      ) {
        const cur = activeToolBlocks.get(idx);
        if (cur) cur.inputJson += delta.partial_json;
      }
    } else if (evtType === "content_block_stop") {
      const idx = typeof evt["index"] === "number" ? evt["index"] : 0;
      const doneBlock = activeToolBlocks.get(idx);
      if (doneBlock) {
        activeToolBlocks.delete(idx);
        yield {
          type: "tool_call",
          call: {
            id: doneBlock.id,
            name: doneBlock.name,
            arguments: parseToolArgumentsJson(doneBlock.inputJson),
          },
        };
      }
    } else if (evtType === "message_delta") {
      const usage = evt["usage"] as { output_tokens?: number } | undefined;
      outputTokens = usage?.output_tokens ?? outputTokens;
    } else if (evtType === "message_stop") {
      yield {
        type: "usage",
        inputTokens,
        outputTokens,
        cachedInputTokens,
      };
      yield { type: "done" };
      return;
    }
  }
  yield { type: "done" };
}

async function* streamGemini(
  req: LlmCompletionRequest,
  baseUrl: string,
): AsyncGenerator<LlmStreamChunk> {
  const key = req.apiKey?.trim() ?? "";
  const query = key.length > 0 ? `alt=sse&key=${encodeURIComponent(key)}` : "alt=sse";
  const endpoint = `${trimTrailingSlash(baseUrl)}/v1beta/models/${encodeURIComponent(req.profile.model)}:streamGenerateContent?${query}`;

  const systemText = req.messages
    .filter((m) => m.role === "system")
    .map((m) => m.content)
    .join("\n\n");

  const contents: unknown[] = [];
  for (const m of req.messages) {
    if (m.role === "system") continue;
    if (m.role === "tool") {
      contents.push({
        role: "user",
        parts: [
          {
            functionResponse: {
              name: m.toolName || "tool",
              response: { result: m.content },
            },
          },
        ],
      });
      continue;
    }
    if (m.role === "assistant" && m.toolCalls && m.toolCalls.length > 0) {
      const parts: unknown[] = [];
      if (m.content.trim().length > 0) {
        parts.push({ text: m.content });
      }
      for (const tc of m.toolCalls) {
        parts.push({
          functionCall: {
            name: tc.name,
            args: tc.arguments,
          },
        });
      }
      contents.push({ role: "model", parts });
      continue;
    }
    const parts: unknown[] = [{ text: m.content }];
    for (const img of m.attachments ?? []) {
      parts.push({
        inlineData: {
          mimeType: img.mimeType,
          data: img.base64Data,
        },
      });
    }
    contents.push({
      role: m.role === "assistant" ? "model" : "user",
      parts,
    });
  }

  const body: Record<string, unknown> = {
    contents,
    generationConfig: {
      temperature: req.temperature ?? 0.3,
      ...(req.maxTokens ? { maxOutputTokens: req.maxTokens } : {}),
    },
  };

  if (req.tools && req.tools.length > 0) {
    body["tools"] = [
      {
        functionDeclarations: req.tools.map((t) => ({
          name: t.name,
          description: t.description,
          parameters: t.parameters,
        })),
      },
    ];
  }

  if (systemText.length > 0) {
    body["systemInstruction"] = {
      parts: [{ text: systemText }],
    };
  }

  const res = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: req.signal,
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => res.statusText);
    throw new Error(`Gemini request failed (${res.status}): ${errText.slice(0, 300)}`);
  }
  if (!res.body) {
    throw new Error("Empty response stream from Gemini");
  }

  let latestUsage: { input: number; output: number; cached: number } | null = null;

  for await (const raw of parseSseStream(res.body)) {
    let evt: Record<string, unknown>;
    try {
      evt = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      continue;
    }

    const candidates = evt["candidates"] as
      | Array<{
          content?: {
            parts?: Array<{
              text?: string;
              functionCall?: {
                name?: string;
                args?: Record<string, unknown>;
              };
            }>;
          };
        }>
      | undefined;
    const parts = candidates?.[0]?.content?.parts ?? [];
    for (let pi = 0; pi < parts.length; pi += 1) {
      const part = parts[pi];
      if (!part) continue;
      if (typeof part.text === "string" && part.text.length > 0) {
        yield { type: "delta", text: part.text };
      }
      if (part.functionCall?.name) {
        yield {
          type: "tool_call",
          call: {
            id: `gem_call_${Date.now()}_${pi}`,
            name: part.functionCall.name,
            arguments:
              part.functionCall.args &&
              typeof part.functionCall.args === "object" &&
              !Array.isArray(part.functionCall.args)
                ? part.functionCall.args
                : {},
          },
        };
      }
    }

    const meta = evt["usageMetadata"] as
      | {
          promptTokenCount?: number;
          candidatesTokenCount?: number;
          cachedContentTokenCount?: number;
        }
      | undefined;
    if (meta && typeof meta.promptTokenCount === "number") {
      latestUsage = {
        input: meta.promptTokenCount,
        output: meta.candidatesTokenCount ?? 0,
        cached: meta.cachedContentTokenCount ?? 0,
      };
    }
  }

  if (latestUsage) {
    yield {
      type: "usage",
      inputTokens: latestUsage.input,
      outputTokens: latestUsage.output,
      cachedInputTokens: latestUsage.cached,
    };
  }
  yield { type: "done" };
}

async function* streamGoogleInteractions(
  req: LlmCompletionRequest,
  baseUrl: string,
): AsyncGenerator<LlmStreamChunk> {
  const cleanBase = trimTrailingSlash(baseUrl);
  const endpoint = /\/v1(beta)?$/.test(cleanBase)
    ? `${cleanBase}/interactions`
    : `${cleanBase}/v1beta/interactions`;

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "text/event-stream",
  };
  if (req.apiKey && req.apiKey.trim().length > 0) {
    headers["x-goog-api-key"] = req.apiKey.trim();
  }

  const systemText = req.messages
    .filter((m) => m.role === "system")
    .map((m) => m.content)
    .join("\n\n");

  const input = req.messages
    .filter((m) => m.role !== "system")
    .map((m) => {
      const content: unknown[] = [{ type: "text", text: m.content }];
      for (const img of m.attachments ?? []) {
        content.push({
          type: "image",
          data: img.base64Data,
          mime_type: img.mimeType,
        });
      }
      return {
        type: m.role === "assistant" ? "model_output" : "user_input",
        content,
      };
    });

  const body: Record<string, unknown> = {
    model: req.profile.model,
    stream: true,
    input,
  };
  if (systemText.length > 0) {
    body["system_instruction"] = systemText;
  }
  if (typeof req.temperature === "number" || req.maxTokens) {
    body["generation_config"] = {
      ...(typeof req.temperature === "number"
        ? { temperature: req.temperature }
        : {}),
      ...(req.maxTokens ? { max_output_tokens: req.maxTokens } : {}),
    };
  }

  const res = await fetch(endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    signal: req.signal,
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => res.statusText);
    throw new Error(
      `Google Interactions request failed (${res.status}): ${errText.slice(0, 300)}`,
    );
  }
  if (!res.body) {
    throw new Error("Empty response stream from Google Interactions API");
  }

  for await (const raw of parseSseStream(res.body)) {
    if (raw === "[DONE]") {
      yield { type: "done" };
      return;
    }
    let evt: Record<string, unknown>;
    try {
      evt = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      continue;
    }

    const evtType = evt["event_type"] ?? evt["type"];
    if (evtType === "step.delta" || evtType === "content.delta") {
      const delta = evt["delta"] as { type?: string; text?: string } | undefined;
      if (delta?.type === "text" && typeof delta.text === "string" && delta.text.length > 0) {
        yield { type: "delta", text: delta.text };
      }
    } else if (evtType === "interaction.completed") {
      const usage = (evt["usage"] ??
        (evt["interaction"] as
          | {
              usage?: {
                total_input_tokens?: number;
                total_output_tokens?: number;
                total_cached_tokens?: number;
              };
            }
          | undefined)?.usage) as
        | {
            total_input_tokens?: number;
            total_output_tokens?: number;
            total_cached_tokens?: number;
          }
        | undefined;
      if (usage && typeof usage.total_input_tokens === "number") {
        yield {
          type: "usage",
          inputTokens: usage.total_input_tokens,
          outputTokens: usage.total_output_tokens ?? 0,
          cachedInputTokens: usage.total_cached_tokens ?? 0,
        };
      }
      yield { type: "done" };
      return;
    } else if (evtType === "error") {
      const errObj = evt["error"] as { message?: string } | undefined;
      throw new Error(errObj?.message || "Google Interactions stream error");
    }
  }
  yield { type: "done" };
}

export class UnifiedLlmClient {
  async *streamCompletion(
    req: LlmCompletionRequest,
  ): AsyncGenerator<LlmStreamChunk> {
    const preset = getProviderPreset(req.profile.providerId);
    const baseUrl = req.profile.baseUrl ?? preset.defaultBaseUrl;

    if (preset.requiresApiKey && (!req.apiKey || req.apiKey.trim().length === 0)) {
      throw new Error(`API key is required for provider "${preset.name}"`);
    }

    const protocol: LlmProtocol = req.profile.protocol ?? preset.protocol;
    switch (protocol) {
      case "openai_compatible":
        yield* streamOpenAiCompatible(req, baseUrl);
        return;
      case "openai_responses":
        yield* streamOpenAiResponses(req, baseUrl);
        return;
      case "anthropic":
        yield* streamAnthropic(req, baseUrl);
        return;
      case "google_interactions":
        yield* streamGoogleInteractions(req, baseUrl);
        return;
      case "gemini":
        yield* streamGemini(req, baseUrl);
        return;
    }
  }

  async completeText(
    req: LlmCompletionRequest,
    callbacks?: { onDelta?: (text: string) => void },
  ): Promise<{
    text: string;
    toolCalls: LlmToolCall[];
    inputTokens: number;
    outputTokens: number;
    cachedInputTokens: number;
  }> {
    let text = "";
    const toolCalls: LlmToolCall[] = [];
    let inputTokens = 0;
    let outputTokens = 0;
    let cachedInputTokens = 0;
    for await (const chunk of this.streamCompletion(req)) {
      if (chunk.type === "delta") {
        text += chunk.text;
        callbacks?.onDelta?.(chunk.text);
      } else if (chunk.type === "tool_call") {
        toolCalls.push(chunk.call);
      } else if (chunk.type === "usage") {
        inputTokens = chunk.inputTokens;
        outputTokens = chunk.outputTokens;
        cachedInputTokens = chunk.cachedInputTokens;
      }
    }
    return { text, toolCalls, inputTokens, outputTokens, cachedInputTokens };
  }

  async listModels(
    profile: Pick<ModelProfile, "providerId" | "baseUrl" | "protocol">,
    apiKey?: string,
  ): Promise<ModelListResult> {
    const started = performance.now();
    try {
      const preset = getProviderPreset(profile.providerId);
      const baseUrl = trimTrailingSlash(profile.baseUrl || preset.defaultBaseUrl);
      const protocol: LlmProtocol = profile.protocol ?? preset.protocol;
      const trimmedKey = apiKey?.trim() ?? "";

      const headers: Record<string, string> = {
        Accept: "application/json",
      };
      const urlsToTry: string[] = [];

      if (protocol === "anthropic") {
        if (trimmedKey) headers["x-api-key"] = trimmedKey;
        headers["anthropic-version"] = "2023-06-01";
        urlsToTry.push(
          baseUrl.endsWith("/v1") ? `${baseUrl}/models` : `${baseUrl}/v1/models`,
        );
      } else if (protocol === "gemini" || protocol === "google_interactions") {
        if (trimmedKey) headers["x-goog-api-key"] = trimmedKey;
        const suffix = trimmedKey
          ? `?key=${encodeURIComponent(trimmedKey)}`
          : "";
        urlsToTry.push(
          /\/v1(beta)?$/.test(baseUrl)
            ? `${baseUrl}/models${suffix}`
            : `${baseUrl}/v1beta/models${suffix}`,
        );
      } else {
        if (trimmedKey) headers["Authorization"] = `Bearer ${trimmedKey}`;
        urlsToTry.push(`${baseUrl}/models`);
        if (!/\/v\d+$/.test(baseUrl)) {
          urlsToTry.push(`${baseUrl}/v1/models`);
        }
      }

      let lastErr = "Failed to fetch models";
      for (const endpoint of urlsToTry) {
        const res = await fetch(endpoint, { method: "GET", headers });
        if (!res.ok) {
          const errText = await res.text().catch(() => res.statusText);
          lastErr = `HTTP ${res.status}: ${errText.slice(0, 240)}`;
          if (res.status === 404 && urlsToTry.length > 1) {
            continue;
          }
          break;
        }
        const json = (await res.json()) as unknown;
        const models = extractModelIds(json);
        return {
          ok: true,
          latencyMs: Math.round(performance.now() - started),
          models,
          message: `Found ${models.length} models`,
        };
      }

      return {
        ok: false,
        latencyMs: Math.round(performance.now() - started),
        models: [],
        message: lastErr,
      };
    } catch (err) {
      return {
        ok: false,
        latencyMs: Math.round(performance.now() - started),
        models: [],
        message: err instanceof Error ? err.message : String(err),
      };
    }
  }

  async testConnection(
    profile: ModelProfile,
    apiKey?: string,
  ): Promise<ConnectionTestResult> {
    const started = performance.now();
    try {
      const res = await this.completeText({
        profile,
        apiKey,
        messages: [
          { role: "system", content: "Reply with OK only." },
          { role: "user", content: "ping" },
        ],
        maxTokens: 64,
        temperature: 0,
      });
      return {
        ok: true,
        latencyMs: Math.round(performance.now() - started),
        providerId: profile.providerId,
        model: profile.model,
        message: `Connected (${res.text.trim().slice(0, 40) || "OK"})`,
      };
    } catch (err) {
      return {
        ok: false,
        latencyMs: Math.round(performance.now() - started),
        providerId: profile.providerId,
        model: profile.model,
        message: err instanceof Error ? err.message : String(err),
      };
    }
  }
}
