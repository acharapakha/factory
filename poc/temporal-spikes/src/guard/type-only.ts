// Control: a type-only import of pg is erased and must bundle.
import type { PoolConfig } from "pg";

export async function typeOnly(config: PoolConfig): Promise<string> {
  return String(config.max ?? 0);
}
