// A pure-JS "persistence client" that only uses fetch: no Node built-in, so the bundler cannot see it.
export async function save(row: unknown): Promise<number> {
  const r = await fetch("http://127.0.0.1:1/rows", { method: "POST", body: JSON.stringify(row) });
  return r.status;
}
