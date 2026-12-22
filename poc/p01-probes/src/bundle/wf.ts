// A workflow file that reaches a domain through a workspace symlink + exports map, and pg type-only.
import type { PoolConfig } from "pg";
import { wf } from "@acharapakha/factory-feature-x/workflows";
export async function probe(cfg?: PoolConfig): Promise<number> {
  return (await wf()) + (cfg ? 1 : 0);
}
