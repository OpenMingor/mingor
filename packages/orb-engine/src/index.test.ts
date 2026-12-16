import { describe, expect, it } from "vitest";
import { createDefaultOrbRegistry } from "./index.js";

describe("@mingor/orb-engine", () => {
  it("registers expressive 3D companion forms with Mist Wisp as default and safe fallback", () => {
    const registry = createDefaultOrbRegistry();
    const list = registry.list();
    expect(list.map((t) => t.id)).toEqual([
      "mist-wisp",
      "obsidian-sprite",
      "celadon-spirit",
      "minimal-halo",
      "aurora-fluid",
    ]);
    expect(registry.create("mist-wisp").chineseName).toBe("云墨小幽灵");
    expect(registry.create("obsidian-sprite").chineseName).toBe("黑曜灵珠");
    expect(registry.create("celadon-spirit").chineseName).toBe("青瓷琉璃灵");
    expect(registry.create("aurora-fluid").rendererType).toBe("webgl2");
    expect(registry.create("minimal-halo").rendererType).toBe("canvas2d");
    expect(registry.create("unknown-skin").id).toBe("mist-wisp");
  });
});
