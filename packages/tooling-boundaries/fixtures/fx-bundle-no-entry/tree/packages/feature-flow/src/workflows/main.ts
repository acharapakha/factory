// The zone's code sits outside index.ts, where C7 would never bundle it.
import pg from "pg";

export async function flow(): Promise<number> {
  return new pg.Pool().totalCount;
}
