import type { Expansion } from "../schema.ts";
import { platform } from "./platform.ts";
export const migrations: readonly Expansion[] = [platform];
