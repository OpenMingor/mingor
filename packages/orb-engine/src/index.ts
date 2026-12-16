export * from "./types.js";
export { AuroraFluidTheme } from "./themes/auroraFluid.js";
export { MinimalHaloTheme } from "./themes/minimalHalo.js";

import { OrbThemeRegistry } from "./types.js";
import { AuroraFluidTheme } from "./themes/auroraFluid.js";
import { MinimalHaloTheme } from "./themes/minimalHalo.js";

export function createDefaultOrbRegistry(): OrbThemeRegistry {
  const registry = new OrbThemeRegistry();
  registry.register("aurora-fluid", () => new AuroraFluidTheme());
  registry.register("minimal-halo", () => new MinimalHaloTheme());
  return registry;
}
