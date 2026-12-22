import type { Expansion } from "../schema.ts";
import { citations } from "./citations.ts";
import { items } from "./items.ts";
import { platform } from "./platform.ts";
import { settings } from "./settings.ts";
export const migrations: readonly Expansion[] = [platform, settings, items, citations];

import { assemblies } from "./assemblies.ts";
import { channel } from "./channel.ts";
import { runs } from "./runs.ts";

export const sessionMigrations: readonly Expansion[] = [runs, assemblies, channel];
