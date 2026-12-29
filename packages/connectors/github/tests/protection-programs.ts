import { execFileSync } from "node:child_process";
import { readConfig } from "./protection-audit.ts";

export function configuredProtection(env: Parameters<typeof readConfig>[0]) {
  return readConfig(env, execFileSync);
}
