import type { Expansion } from "../schema.ts";
import { citations } from "./citations.ts";
import { items } from "./items.ts";
import { platform } from "./platform.ts";
import { settings } from "./settings.ts";

// Approvals and effects

import { approvals } from "./approvals.ts";
import { effects } from "./effects.ts";
import { stepUp } from "./step-up.ts";
export const migrations: readonly Expansion[] = [platform, settings, items, citations, approvals, stepUp, effects];
