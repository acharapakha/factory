// A data module that imports pg; workflows must never reach it.
import pg from "pg";

export function count(): number {
  return new pg.Pool().totalCount;
}
