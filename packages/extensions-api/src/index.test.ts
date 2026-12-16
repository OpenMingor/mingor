import { describe, expect, it } from "vitest";
import { ExtensionRegistry } from "./index.js";

describe("@mingor/extensions-api", () => {
  it("starts clean with zero proprietary providers registered", () => {
    const registry = new ExtensionRegistry();
    expect(registry.authProvider).toBeUndefined();
    expect(registry.modelGateway).toBeUndefined();
    expect(registry.sandboxDriver).toBeUndefined();
  });
});
