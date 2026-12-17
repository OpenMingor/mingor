import { describe, expect, it } from "vitest";
import {
  ActionOverlayEventSchema,
  DisplayNormalizedCoordSchema,
  MingorConfigSchema,
  MingorSkillSchema,
  NormalizedRectSchema,
  PROVIDER_PRESETS,
  PipUserInputSchema,
  SecretStorageModeSchema,
  SentenceChunker,
  SidecarMessageSchema,
  classifySteeringIntent,
  createDefaultConfig,
  getProviderPreset,
} from "./index.js";

describe("@mingor/shared schemas", () => {
  it("produces a valid default config obeying Token & Privacy constraints", () => {
    const cfg = createDefaultConfig();
    const parsed = MingorConfigSchema.parse(cfg);
    expect(parsed.micTriggerMode).toBe("push_to_talk");
    expect(parsed.language).toBe("auto");
    expect(parsed.executionMode).toBe("auto");
    expect(parsed.outputMode).toBe("smart_follow");
    expect(parsed.orbThemeId).toBe("mist-wisp");
    expect(parsed.companionBehavior.eyeTracking).toBe(true);
    expect(parsed.companionBehavior.audioResonance).toBe(true);
    expect(parsed.companionBehavior.idleSleepMinutes).toBe(5);
    expect(parsed.costPolicy.keepRawVisualHistorySteps).toBeLessThanOrEqual(1);
    expect(parsed.modelRouting.simpleMode).toBe(true);
    expect(parsed.modelRouting.decisionPlaneMode).toBe("auto_fallback");
    expect(parsed.voiceEngine.enableBargeIn).toBe(true);
    expect(parsed.voiceEngine.sttMode).toBe("system_browser");
    expect(parsed.voiceEngine.ttsMode).toBe("system_speech");
    expect(parsed.secretStorageMode).toBe("local_encrypted");
    expect(SecretStorageModeSchema.parse("local_encrypted")).toBe("local_encrypted");
    expect(SecretStorageModeSchema.parse("system_keychain")).toBe("system_keychain");
    expect(() => SecretStorageModeSchema.parse("plaintext")).toThrow();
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

  it("splits streaming text into low-latency spoken clauses and strips Markdown", () => {
    const chunker = new SentenceChunker();
    expect(chunker.push("你好，我马上")).toEqual([]);
    const fastFirst = chunker.push("帮你打开浏览器查机票，");
    expect(fastFirst).toEqual(["你好，我马上帮你打开浏览器查机票，"]);

    const second = chunker.push("请稍等。");
    expect(second).toEqual(["请稍等。"]);

    const md = chunker.push("**已完成** `[点击查看](https://example.com)` 全部任务！");
    expect(md[0]).not.toContain("**");
    expect(chunker.flush()).toBeNull();
  });

  it("validates Browser PiP normalized inputs and deterministic Skill schemas", () => {
    const click = PipUserInputSchema.parse({
      kind: "click",
      nx: 0.5,
      ny: 0.25,
    });
    expect(click.kind).toBe("click");

    expect(() =>
      PipUserInputSchema.parse({ kind: "click", nx: 1.5, ny: 0.2 }),
    ).toThrow();

    const skill = MingorSkillSchema.parse({
      id: "daily-news",
      name: "每日科技头条汇总",
      triggerPhrases: ["查今天科技新闻", "每日头条"],
      description: "在虚拟小窗打开科技新闻站并抓取头条",
      steps: [{ kind: "browser_navigate", url: "https://news.ycombinator.com" }],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
    expect(skill.replayCount).toBe(0);
  });

  it("classifies short abort voice commands vs live mid-flight course corrections", () => {
    expect(classifySteeringIntent("停下")).toBe("abort");
    expect(classifySteeringIntent("算了！")).toBe("abort");
    expect(classifySteeringIntent("stop")).toBe("abort");
    expect(classifySteeringIntent("never mind")).toBe("abort");

    expect(classifySteeringIntent("停一下，改成明天下午")).toBe("steer");
    expect(classifySteeringIntent("不用 Safari，换成 Chrome")).toBe("steer");
    expect(classifySteeringIntent("actually switch to Notes")).toBe("steer");
    expect(classifySteeringIntent("帮我多查一下高铁票")).toBe("steer");
  });

  it("validates ActionOverlayEvent contract and defaults showActionOverlay to true", () => {
    const cfg = createDefaultConfig();
    expect(cfg.showActionOverlay).toBe(true);

    const parsed = ActionOverlayEventSchema.parse({
      id: "click-1",
      kind: "click",
      nx: 0.45,
      ny: 0.62,
      label: "Click",
      button: "left",
      count: 1,
      timestamp: Date.now(),
    });
    expect(parsed.durationMs).toBe(1500);

    expect(() =>
      ActionOverlayEventSchema.parse({
        id: "bad-1",
        kind: "click",
        nx: 1.5,
        ny: 0.5,
        label: "Click",
        timestamp: Date.now(),
      }),
    ).toThrow();
  });
});
