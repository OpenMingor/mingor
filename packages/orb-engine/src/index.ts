export * from "./types.js";
export {
  COMPANION_VARIANTS,
  ExpressiveCompanionTheme,
  type CompanionVariant,
} from "./themes/expressiveCompanion.js";
export { AuroraFluidTheme } from "./themes/auroraFluid.js";
export { MinimalHaloTheme } from "./themes/minimalHalo.js";

import { OrbThemeRegistry } from "./types.js";
import { ExpressiveCompanionTheme } from "./themes/expressiveCompanion.js";
import { AuroraFluidTheme } from "./themes/auroraFluid.js";
import { MinimalHaloTheme } from "./themes/minimalHalo.js";

export function createDefaultOrbRegistry(): OrbThemeRegistry {
  const registry = new OrbThemeRegistry();
  registry.register("mist-wisp", () => new ExpressiveCompanionTheme("mist-wisp"));
  registry.register(
    "obsidian-sprite",
    () => new ExpressiveCompanionTheme("obsidian-sprite"),
  );
  registry.register(
    "celadon-spirit",
    () => new ExpressiveCompanionTheme("celadon-spirit"),
  );
  registry.register("minimal-halo", () => new MinimalHaloTheme());
  registry.register("aurora-fluid", () => new AuroraFluidTheme());
  return registry;
}
