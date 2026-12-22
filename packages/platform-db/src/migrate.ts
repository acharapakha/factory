import { gate, inspect, run } from "./runner.ts";
import { compile, type Expansion, type Service } from "./schema.ts";

export type { Expansion } from "./schema.ts";

export function migrationPlan(expansions: readonly Expansion[] = []) {
  const steps = compile(expansions);
  return {
    checksums: steps.map((s) => s.checksum),
    inspect: (rows: readonly Record<string, unknown>[]) => inspect(steps, rows),
    run: (config: Parameters<typeof run>[1]) => run(steps, config),
    readiness: (role: Service) => gate(steps, role),
  };
}
