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

function detectAudioMimeType(buf: Buffer, headerMime: string | null): string {
  if (
    headerMime &&
    headerMime.toLowerCase().startsWith("audio/") &&
    !headerMime.includes("octet-stream")
  ) {
    return headerMime.split(";")[0]!.trim();
  }
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString("ascii") === "RIFF" &&
    buf.subarray(8, 12).toString("ascii") === "WAVE"
  ) {
    return "audio/wav";
  }
  if (buf.length >= 4 && buf.subarray(0, 4).toString("ascii") === "OggS") {
    return "audio/ogg";
  }
  if (buf.length >= 4 && buf.subarray(0, 4).toString("ascii") === "fLaC") {
    return "audio/flac";
  }
  return "audio/mpeg";
}

function buildAudioEndpoints(baseUrl: string, suffix: string): string[] {
  const clean = trimTrailingSlash(baseUrl);
  const urls = [`${clean}${suffix}`];
  if (!/\/v\d+$/.test(clean)) {
    urls.push(`${clean}/v1${suffix}`);
  }
  return urls;
}

/**
 * OpenAI-compatible STT (/audio/transcriptions) & TTS (/audio/speech) client.
 * Works with OpenAI, Groq Whisper Turbo, SiliconFlow SenseVoice/CosyVoice,
 * and self-hosted local whisper.cpp / sherpa-onnx / Kokoro-FastAPI servers.
 */
export class VoiceApiClient {
  async transcribe(req: TranscribeRequest): Promise<TranscribeResult> {
    const started = performance.now();
    const endpoints = buildAudioEndpoints(
      req.voiceConfig.sttBaseUrl ?? "https://api.openai.com/v1",
      "/audio/transcriptions",
    );

    const binary = Buffer.from(req.audioBase64, "base64");
    const ext = extensionForMime(req.mimeType);
    const headers: Record<string, string> = {};
    if (req.apiKey && req.apiKey.trim().length > 0) {
      headers["Authorization"] = `Bearer ${req.apiKey.trim()}`;
    }

    let res: Response | null = null;
    let lastErr = "STT request failed";
    for (let i = 0; i < endpoints.length; i += 1) {
      const form = new FormData();
      form.append(
        "file",
        new Blob([binary], { type: req.mimeType }),
        `utterance.${ext}`,
      );
      form.append("model", req.voiceConfig.sttModel);
      if (req.voiceConfig.sttLanguage) {
        form.append(
          "language",
          req.voiceConfig.sttLanguage.split("-")[0] ?? "zh",
        );
      }

      const attempt = await fetch(endpoints[i]!, {
        method: "POST",
        headers,
        body: form,
        signal: req.signal,
      });
      if (attempt.ok) {
        res = attempt;
        break;
      }
      const errText = await attempt.text().catch(() => attempt.statusText);
      lastErr = `STT request failed (${attempt.status}): ${errText.slice(0, 260)}`;
      if (attempt.status === 404 && i + 1 < endpoints.length) {
        continue;
      }
      throw new Error(lastErr);
    }

    if (!res) {
      throw new Error(lastErr);
    }

    const payload = (await res.json()) as { text?: string };
    return {
      text: (payload.text ?? "").trim(),
      latencyMs: Math.round(performance.now() - started),
    };
  }

  async synthesize(req: SynthesizeRequest): Promise<SynthesizeResult> {
    const started = performance.now();
    const endpoints = buildAudioEndpoints(
      req.voiceConfig.ttsBaseUrl ?? "https://api.openai.com/v1",
      "/audio/speech",
    );

    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (req.apiKey && req.apiKey.trim().length > 0) {
      headers["Authorization"] = `Bearer ${req.apiKey.trim()}`;
    }

    const bodyJson = JSON.stringify({
      model: req.voiceConfig.ttsModel,
      input: req.text,
      voice: req.voiceConfig.ttsVoice,
      speed: req.voiceConfig.ttsSpeed,
      response_format: "mp3",
    });

    let res: Response | null = null;
    let lastErr = "TTS request failed";
    for (let i = 0; i < endpoints.length; i += 1) {
      const attempt = await fetch(endpoints[i]!, {
        method: "POST",
        headers,
        body: bodyJson,
        signal: req.signal,
      });
      if (attempt.ok) {
        res = attempt;
        break;
      }
      const errText = await attempt.text().catch(() => attempt.statusText);
      lastErr = `TTS request failed (${attempt.status}): ${errText.slice(0, 260)}`;
      if (attempt.status === 404 && i + 1 < endpoints.length) {
        continue;
      }
      throw new Error(lastErr);
    }

    if (!res) {
      throw new Error(lastErr);
    }

    const buf = Buffer.from(await res.arrayBuffer());
    const mimeType = detectAudioMimeType(buf, res.headers.get("content-type"));
    return {
      audioBase64: buf.toString("base64"),
      mimeType,
      latencyMs: Math.round(performance.now() - started),
    };
  }
}
