import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { validateCommonPackDefaults, validatePolicyPreset } from "@acharapakha/factory-contracts";
import { parse } from "yaml";
import type { SettingsHost } from "../src/activities/index.ts";

const core = (path: string): unknown =>
  parse(readFileSync(new URL(`../../../packs/pack-core/${path}`, import.meta.url), "utf8"));
const common = core("defaults/common.yaml");
const preset = core("policy/presets/supervised.yaml");
assert.ok(validateCommonPackDefaults(common) && validatePolicyPreset(preset));
const disabled = { adapter: "disabled", image: "disabled" };

/** The shipped pack on a machine with no provider installed. */
export const defaults: SettingsHost["defaults"] = {
  host: {
    providers: { claude: disabled, codex: disabled, agy: disabled },
    capabilities: [],
    artifactsRoot: "/tmp/artifacts",
    localDecisionEndpoint: "http://localhost",
    localDecisionModel: "test",
  },
  pack: { common, presets: [preset] },
};
