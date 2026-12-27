// Private entry for the live transaction proofs.
import { run } from "./runner.ts";
import { compile } from "./schema.ts";

export { recordActivityWith } from "./repositories/activity.ts";
export { openStore, type ProjectContext } from "./store.ts";
export { TransactionError, type Tx } from "./transaction.ts";

// Install just the steps a project could have had before this table was added.
export function installBefore(table: string, config: Parameters<typeof run>[1]) {
  const steps = compile();
  const index = steps.findIndex((step) => step.facts.some(([kind, name]) => kind === "table" && name === table));
  if (index < 1) throw new Error("Missing migration");
  return run(steps.slice(0, index), config);
}
