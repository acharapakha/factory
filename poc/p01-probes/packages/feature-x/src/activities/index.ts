import pg from "pg";
export async function load(): Promise<number> {
  const c = new pg.Client();
  await c.connect();
  return 1;
}
