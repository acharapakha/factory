import { gate } from "./runner.ts";
import { compile, type Service } from "./schema.ts";

export function readiness(role: Service) {
  return gate(compile(), role);
}

export type { ProjectContext } from "./bindings.ts";
export { listPositions, openRepositories, readLedger, recordActivity } from "./repositories/activity.ts";
export type { Artifact, LedgerEntry } from "./repositories/evidence.ts";
export type { Intent } from "./repositories/outbox.ts";
export { acceptCommand } from "./repositories/receipts.ts";
