// A workflow file that imports pg directly.
import pg from "pg";

export async function direct(): Promise<number> {
  const pool = new pg.Pool();
  return pool.totalCount;
}
