import type { Expansion } from "../schema.ts";
import { assemblies } from "./assemblies.ts";
import { capacity } from "./capacity.ts";
import { channel } from "./channel.ts";
import { citations } from "./citations.ts";
import { intakes } from "./intakes.ts";
import { items } from "./items.ts";
import { platform } from "./platform.ts";
import { relay } from "./relay.ts";
import { releases } from "./releases.ts";
import { runEvidence } from "./run-evidence.ts";
import { runs } from "./runs.ts";
import { settings } from "./settings.ts";

export const migrations: readonly Expansion[] = [
  platform,
  settings,
  items,
  citations,
  runs,
  assemblies,
  channel,
  releases,
  capacity,
  runEvidence,
  relay,
  intakes,
];
