import { describe, expect, it } from "vitest";
import {
  DisplayNormalizedCoordSchema,
  MingorConfigSchema,
  NormalizedRectSchema,
  PROVIDER_PRESETS,
  SidecarMessageSchema,
  createDefaultConfig,
  getProviderPreset,
} from "./index.js";

describe("@mingor/shared schemas", () => {
  it("produces a valid default config obeying Token & Privacy constraints", () => {
    const cfg = createDefaultConfig();
    const parsed = MingorConfigSchema.parse(cfg);
    expect(parsed.micTriggerMode).toBe("push_to_talk");
    expect(parsed.executionMode).toBe("auto");
    expect(parsed.outputMode).toBe("smart_follow");
    expect(parsed.costPolicy.keepRawVisualHistorySteps).toBeLessThanOrEqual(1);
    expect(parsed.modelRouting.simpleMode).toBe(true);
    expect(parsed.modelRouting.decisionPlaneMode).toBe("auto_fallback");
    expect(parsed.voiceEngine.enableBargeIn).toBe(true);
    expect(parsed.voiceEngine.sttMode).toBe("system_browser");
    expect(parsed.voiceEngine.ttsMode).toBe("system_speech");
  });

  it("includes domestic, global, and key-free local Ollama provider presets", () => {
    expect(PROVIDER_PRESETS.length).toBeGreaterThanOrEqual(10);
    expect(getProviderPreset("ollama").requiresApiKey).toBe(false);
    expect(getProviderPreset("deepseek").region).toBe("domestic");
    expect(getProviderPreset("anthropic").protocol).toBe("anthropic");
    expect(getProviderPreset("gemini").protocol).toBe("gemini");
  });

  it("rejects out-of-range multi-display normalized coordinates", () => {
    expect(() =>
      DisplayNormalizedCoordSchema.parse({
        displayId: "display-1",
        nx: 1.2,
        ny: 0.5,
      }),
    ).toThrow();

    expect(() =>
      NormalizedRectSchema.parse({
        displayId: "display-1",
        x: 0.8,
        y: 0.2,
        width: 0.4,
        height: 0.3,
      }),
    ).toThrow();
  });

  it("enforces minimum 32-char token on sidecar auth handshake", () => {
    expect(() =>
      SidecarMessageSchema.parse({
        type: "auth",
        sessionToken: "short-token",
        clientId: "desktop",
      }),
    ).toThrow();

    const valid = SidecarMessageSchema.parse({
      type: "auth",
      sessionToken: "a".repeat(64),
      clientId: "desktop",
    });
    expect(valid.type).toBe("auth");
  });
});
