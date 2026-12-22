import { createRequire } from "node:module";
import { alpha } from "@fixture/domain/alpha";
import { db } from "@fixture/platform-db";

export const activities = { alpha, db };

export const load = createRequire(import.meta.url);
