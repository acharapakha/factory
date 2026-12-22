import { readFileSync } from "node:fs";

/** The `from.event.to` of every transition in a machine file of this package, sorted. */
export function machineRows(name: string): readonly string[] {
  const file: unknown = JSON.parse(readFileSync(new URL(`../machines/${name}.machine.json`, import.meta.url), "utf8"));
  if (typeof file !== "object" || file === null || !("transitions" in file) || !Array.isArray(file.transitions)) {
    throw new Error(`machines/${name}.machine.json has no transitions`);
  }
  return file.transitions
    .map((t: { readonly from: string; readonly event: string; readonly to: string }) => `${t.from}.${t.event}.${t.to}`)
    .sort();
}
