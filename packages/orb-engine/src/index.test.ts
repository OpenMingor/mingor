import { describe, expect, it } from "vitest";
import { createDefaultOrbRegistry } from "./index.js";

describe("@mingor/orb-engine", () => {
  it("registers Aurora Fluid and Minimal Halo themes and falls back safely", () => {
    const registry = createDefaultOrbRegistry();
    const list = registry.list();
    expect(list.map((t) => t.id)).toEqual(["aurora-fluid", "minimal-halo"]);
    expect(registry.create("aurora-fluid").rendererType).toBe("webgl2");
    expect(registry.create("minimal-halo").rendererType).toBe("canvas2d");
    expect(registry.create("unknown-skin").id).toBe("aurora-fluid");
  });
});
