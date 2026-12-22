import { step } from "@fixture/domain/alpha";
import type { PoolConfig } from "pg";

export type Config = PoolConfig;

export async function flow(at: number): Promise<number> {
  return step({ at });
}
