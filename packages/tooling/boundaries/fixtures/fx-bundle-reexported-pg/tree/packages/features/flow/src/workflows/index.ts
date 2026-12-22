import { Pool } from "./db.ts";

export async function flow(): Promise<number> {
  return new Pool().totalCount;
}
