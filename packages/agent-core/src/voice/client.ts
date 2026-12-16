import type { VoiceEngineConfig } from "@mingor/shared";

export interface TranscribeRequest {
  audioBase64: string;
  mimeType: string;
  voiceConfig: VoiceEngineConfig;
  apiKey?: string;
  signal?: AbortSignal;
}

export interface TranscribeResult {
  text: string;
  latencyMs: number;
}

export interface SynthesizeRequest {
  text: string;
  voiceConfig: VoiceEngineConfig;
  apiKey?: string;
  signal?: AbortSignal;
}

export interface SynthesizeResult {
  audioBase64: string;
  mimeType: string;
  latencyMs: number;
}

function trimTrailingSlash(url: string): string {
  return url.replace(/\/+$/, "");
}

function extensionForMime(mime: string): string {
  if (mime.includes("wav")) return "wav";
  if (mime.includes("ogg")) return "ogg";
  if (mime.includes("mp4") || mime.includes("m4a")) return "m4a";
  if (mime.includes("mpeg") || mime.includes("mp3")) return "mp3";
  return "webm";
}

/**
 * OpenAI-compatible STT (/audio/transcriptions) & TTS (/audio/speech) client.
 * Works with OpenAI, Groq Whisper Turbo, SiliconFlow SenseVoice/CosyVoice,
 * and self-hosted local whisper.cpp / sherpa-onnx / Kokoro-FastAPI servers.
 */
export class VoiceApiClient {
  async transcribe(req: TranscribeRequest): Promise<TranscribeResult> {
    const started = performance.now();
    const baseUrl = trimTrailingSlash(
      req.voiceConfig.sttBaseUrl ?? "https://api.openai.com/v1",
    );
    const endpoint = `${baseUrl}/audio/transcriptions`;

    const binary = Buffer.from(req.audioBase64, "base64");
    const ext = extensionForMime(req.mimeType);
    const form = new FormData();
    form.append(
      "file",
      new Blob([binary], { type: req.mimeType }),
      `utterance.${ext}`,
    );
    form.append("model", req.voiceConfig.sttModel);
    if (req.voiceConfig.sttLanguage) {
      form.append("language", req.voiceConfig.sttLanguage.split("-")[0] ?? "zh");
    }

    const headers: Record<string, string> = {};
    if (req.apiKey && req.apiKey.trim().length > 0) {
      headers["Authorization"] = `Bearer ${req.apiKey.trim()}`;
    }

    const res = await fetch(endpoint, {
      method: "POST",
      headers,
      body: form,
      signal: req.signal,
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => res.statusText);
      throw new Error(`STT request failed (${res.status}): ${errText.slice(0, 260)}`);
    }

    const payload = (await res.json()) as { text?: string };
    return {
      text: (payload.text ?? "").trim(),
      latencyMs: Math.round(performance.now() - started),
    };
  }

  async synthesize(req: SynthesizeRequest): Promise<SynthesizeResult> {
    const started = performance.now();
    const baseUrl = trimTrailingSlash(
      req.voiceConfig.ttsBaseUrl ?? "https://api.openai.com/v1",
    );
    const endpoint = `${baseUrl}/audio/speech`;

    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (req.apiKey && req.apiKey.trim().length > 0) {
      headers["Authorization"] = `Bearer ${req.apiKey.trim()}`;
    }

    const res = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model: req.voiceConfig.ttsModel,
        input: req.text,
        voice: req.voiceConfig.ttsVoice,
        speed: req.voiceConfig.ttsSpeed,
        response_format: "mp3",
      }),
      signal: req.signal,
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => res.statusText);
      throw new Error(`TTS request failed (${res.status}): ${errText.slice(0, 260)}`);
    }

    const arrayBuf = await res.arrayBuffer();
    const mimeType = res.headers.get("content-type") ?? "audio/mpeg";
    return {
      audioBase64: Buffer.from(arrayBuf).toString("base64"),
      mimeType,
      latencyMs: Math.round(performance.now() - started),
    };
  }
}
