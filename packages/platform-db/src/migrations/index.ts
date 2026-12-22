import type { Expansion } from "../schema.ts";
import { capacity } from "./capacity.ts";
import { citations } from "./citations.ts";
import { items } from "./items.ts";
import { platform } from "./platform.ts";
import { releases } from "./releases.ts";
import { settings } from "./settings.ts";
export const migrations: readonly Expansion[] = [platform, settings, items, citations, releases, capacity];
