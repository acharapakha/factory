import type { Id } from "../common/Id.ts";
import type { SettingsLayer } from "./SettingsLayer.ts";

/**
 * Where one resolved settings value came from.
 */
export interface SettingsKeyProvenance {
  layer: SettingsLayer;
  revision: number;
  mergeRule: "override" | "min" | "restrict" | "union_deny" | "set_union_minus_deny";
  widenGate: "none" | "t3" | "t3_citation";
  presetOrigin?: Id;
  grantRef?: Id;
}
