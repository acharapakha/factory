import { expect } from "bun:test";
import { readFileSync } from "node:fs";
import {
  validateCommonPackDefaults,
  validatePolicyPreset,
  validateWorkTypePackEntry,
} from "@acharapakha/factory-contracts";
import { parse } from "yaml";
import type { SettingsHost } from "../src/activities/index.ts";

const pack = (path: string): unknown => parse(readFileSync(new URL(`../../../packs/${path}`, import.meta.url), "utf8"));
const common = pack("pack-core/defaults/common.yaml");
const preset = pack("pack-core/policy/presets/supervised.yaml");
const entry = pack("pack-ticket/work-types/ticket-first.yaml");
if (!(validateCommonPackDefaults(common) && validatePolicyPreset(preset) && validateWorkTypePackEntry(entry)))
  expect.unreachable();
/** A shipped work type. */
export const ticket = entry;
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
