import { directory, inventory } from "./inspection.ts";
import { gate, inspect, run, verify } from "./runner.ts";
import { compile, type Expansion, type Service } from "./schema.ts";

export type { Expansion } from "./schema.ts";

export function migrationPlan(expansions: readonly Expansion[] = []) {
  const steps = compile(expansions);
  return {
    checksums: steps.map((s) => s.checksum),
    inspect: (rows: readonly Record<string, unknown>[]) => inspect(steps, rows),
    run: (config: Parameters<typeof run>[1]) => run(steps, config),
    /** Checks the exact installed schema and history in one read-only migrator session. */
    verify: (config: Parameters<typeof verify>[1]) => verify(steps, config),
    /** Checks whether this build matches or extends the installed schema without applying a step. */
    check: (config: Parameters<typeof verify>[1]) => verify(steps, config, { candidate: true }),
    directory: (config: Parameters<typeof verify>[1]) => directory(steps, config),
    /** Reads outstanding work under each project scope in the verified snapshot. */
    inventory: (config: Parameters<typeof verify>[1]) => inventory(steps, config),
    readiness: (role: Service) => gate(steps, role),
  };
}
