import type { activities } from "@fixture/features/session/activities";
import { db } from "@fixture/platform-db";

export const api = { db };

export type Session = typeof activities;
