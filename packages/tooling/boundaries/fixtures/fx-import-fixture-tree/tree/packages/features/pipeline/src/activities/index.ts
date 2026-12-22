import { alpha } from "@fixture/domain/alpha";
import { db } from "@fixture/platform-db";
import { held } from "../../../../tooling/boundaries/fixtures/held.ts";

export const activities = { alpha, db };

export const used = held;
