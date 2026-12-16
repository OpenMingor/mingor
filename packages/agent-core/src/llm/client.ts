import {
  getProviderPreset,
  type ImageAttachment,
  type LlmProtocol,
  type ModelProfile,
} from "@mingor/shared";

export interface LlmMessage {
  role: "system" | "user" | "assistant";
  content: string;
  attachments?: ImageAttachment[];
}

export interface LlmCompletionRequest {
  profile: ModelProfile;
  apiKey?: string;
  messages: LlmMessage[];
  temperature?: number;
  maxTokens?: number;
  enablePromptCaching?: boolean;
  signal?: AbortSignal;
}

export type LlmStreamChunk =
  | { type: "delta"; text: string }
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

function buildOpenAiMessages(messages: LlmMessage[]): unknown[] {
  return messages.map((msg) => {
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

  for await (const payload of parseSseStream(res.body)) {
    if (payload === "[DONE]") {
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
      | Array<{ delta?: { content?: string } }>
      | undefined;
    const text = choices?.[0]?.delta?.content;
    if (typeof text === "string" && text.length > 0) {
      yield { type: "delta", text };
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

  const input = req.messages
    .filter((m) => m.role !== "system")
    .map((msg) => {
      if (!msg.attachments || msg.attachments.length === 0) {
        return {
          role: msg.role,
          content: [
            {
              type: msg.role === "assistant" ? "output_text" : "input_text",
              text: msg.content,
            },
          ],
        };
      }
      const parts: unknown[] = [{ type: "input_text", text: msg.content }];
      for (const img of msg.attachments) {
        parts.push({
          type: "input_image",
          image_url: `data:${img.mimeType};base64,${img.base64Data}`,
        });
      }
      return { role: msg.role, content: parts };
    });

  const body: Record<string, unknown> = {
    model: req.profile.model,
    input,
    stream: true,
  };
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
    } else if (evtType === "response.completed") {
      const resp = evt["response"] as
        | {
            output_text?: string;
            output?: Array<{
              content?: Array<{ type?: string; text?: string }>;
            }>;
            usage?: {
              input_tokens?: number;
              output_tokens?: number;
              input_tokens_details?: { cached_tokens?: number };
            };
          }
        | undefined;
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

  const nonSystem = req.messages
    .filter((m) => m.role !== "system")
    .map((m) => {
      if (!m.attachments || m.attachments.length === 0) {
        return { role: m.role, content: m.content };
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
      return { role: m.role, content: blocks };
    });

  const payload: Record<string, unknown> = {
    model: req.profile.model,
    max_tokens: req.maxTokens ?? 2048,
    temperature: req.temperature ?? 0.3,
    stream: true,
    messages: nonSystem,
  };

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
    } else if (evtType === "content_block_delta") {
      const delta = evt["delta"] as { text?: string } | undefined;
      if (typeof delta?.text === "string" && delta.text.length > 0) {
        yield { type: "delta", text: delta.text };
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

  const contents = req.messages
    .filter((m) => m.role !== "system")
    .map((m) => {
      const parts: unknown[] = [{ text: m.content }];
      for (const img of m.attachments ?? []) {
        parts.push({
          inlineData: {
            mimeType: img.mimeType,
            data: img.base64Data,
          },
        });
      }
      return {
        role: m.role === "assistant" ? "model" : "user",
        parts,
      };
    });

  const body: Record<string, unknown> = {
    contents,
    generationConfig: {
      temperature: req.temperature ?? 0.3,
      ...(req.maxTokens ? { maxOutputTokens: req.maxTokens } : {}),
    },
  };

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
      | Array<{ content?: { parts?: Array<{ text?: string }> } }>
      | undefined;
    const parts = candidates?.[0]?.content?.parts ?? [];
    for (const part of parts) {
      if (typeof part.text === "string" && part.text.length > 0) {
        yield { type: "delta", text: part.text };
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

  async completeText(req: LlmCompletionRequest): Promise<{
    text: string;
    inputTokens: number;
    outputTokens: number;
    cachedInputTokens: number;
  }> {
    let text = "";
    let inputTokens = 0;
    let outputTokens = 0;
    let cachedInputTokens = 0;
    for await (const chunk of this.streamCompletion(req)) {
      if (chunk.type === "delta") {
        text += chunk.text;
      } else if (chunk.type === "usage") {
        inputTokens = chunk.inputTokens;
        outputTokens = chunk.outputTokens;
        cachedInputTokens = chunk.cachedInputTokens;
      }
    }
    return { text, inputTokens, outputTokens, cachedInputTokens };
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
