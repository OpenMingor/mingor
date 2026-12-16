import { describe, expect, it } from "vitest";
import {
  DisplayNormalizedCoordSchema,
  MingorConfigSchema,
  NormalizedRectSchema,
  SidecarMessageSchema,
  createDefaultConfig,
} from "./index.js";

describe("@mingor/shared schemas", () => {
  it("produces a valid default config obeying Token & Privacy constraints", () => {
    const cfg = createDefaultConfig();
    const parsed = MingorConfigSchema.parse(cfg);
    expect(parsed.micTriggerMode).toBe("push_to_talk");
    expect(parsed.executionMode).toBe("auto");
    expect(parsed.outputMode).toBe("smart_follow");
    expect(parsed.costPolicy.keepRawVisualHistorySteps).toBeLessThanOrEqual(1);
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
