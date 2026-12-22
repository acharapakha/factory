import pg from "pg";

export async function flow(): Promise<number> {
  return new pg.Pool().totalCount;
}
