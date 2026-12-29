import { rmSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { acceptedOwn, type ConnectorKind } from "./accept.ts";

export async function loadOwnConnectors<T extends { readonly id: string }>(
  root: string,
  kind: ConnectorKind,
  builtInIds: ReadonlySet<string>,
  parse: (value: unknown) => T | undefined,
  loadedIds?: ReadonlySet<string>,
): Promise<{ entries: T[]; problems: Map<string, string>; scanProblem?: string }> {
  const entries: T[] = [];
  const problems = new Map<string, string>();
  const unavailable = (name: string) => `Own connector ${name} could not be loaded.`;
  const output = { entries, problems };
  const scanned = await acceptedOwn(root, kind).catch(() => undefined);
  if (!scanned) return { ...output, scanProblem: "The own connectors folder could not be read." };
  const { waiting, refused } = scanned;
  const accepted = scanned.accepted.filter(({ name }) => !loadedIds?.has(name));
  for (const name of waiting)
    problems.set(name, `Own connector ${name} is waiting for acceptance until you run factory.ts own accept ${name}.`);
  for (const name of refused) problems.set(name, unavailable(name));
  if (!accepted.length) return output;

  const copies = await mkdtemp(join(tmpdir(), "factory-own-load-")).catch(() => undefined);
  if (!copies) {
    for (const { name } of accepted) problems.set(name, unavailable(name));
    return output;
  }
  for (const { name, files } of accepted) {
    if (builtInIds.has(name)) {
      problems.set(name, `Own connector ${name} uses the name of a built-in connector.`);
      continue;
    }
    const copy = join(copies, name);
    try {
      for (const { path, bytes, executable } of files) {
        const destination = join(copy, path);
        await mkdir(dirname(destination), { recursive: true, mode: 0o700 });
        await writeFile(destination, bytes, { mode: executable ? 0o700 : 0o600 });
      }
      const exported: { connector?: unknown } = await import(pathToFileURL(join(copy, "index.ts")).href);
      const entry = parse(exported.connector);
      if (!entry) problems.set(name, `Own connector ${name} has an invalid connector export.`);
      else if (entry.id !== name) problems.set(name, `Own connector ${name} must use its folder name as its id.`);
      else {
        entries.push(entry);
        continue;
      }
    } catch {
      // An import error may contain arbitrary text from the connector.
      problems.set(name, unavailable(name));
    }
    await rm(copy, { recursive: true, force: true }).catch(() => {});
  }
  // Keep the accepted files available for relative imports made later by the reader.
  if (entries.length) process.once("exit", () => rmSync(copies, { recursive: true, force: true }));
  else await rm(copies, { recursive: true, force: true }).catch(() => {});
  return output;
}
