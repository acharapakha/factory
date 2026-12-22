// The export production loads; index.ts stays clean.
import pg from "pg";

export const pool = (): number => new pg.Pool().totalCount;
