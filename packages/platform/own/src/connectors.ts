import { rmSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { acceptedOwn, type ConnectorKind, findOwnConnector } from "./accept.ts";

export async function loadOwnConnectors<T extends { readonly id: string }>(
  root: string,
  kind: ConnectorKind,
  builtInIds: ReadonlySet<string>,
  parse: (value: unknown) => T | undefined,
) {
  const { accepted, waiting } = await acceptedOwn(root, kind);
  const awaiting = (name: string) =>
    `Own connector ${name} is waiting for acceptance until you run factory.ts own accept ${name}.`;
  const problems = new Map(waiting.map((name) => [name, awaiting(name)]));
  const entries: T[] = [];
  if (!accepted.length) return { entries, problems };

  const copies = await mkdtemp(join(tmpdir(), "factory-own-load-"));
  // Keep the accepted files available for relative imports made later by the reader.
  process.once("exit", () => rmSync(copies, { recursive: true, force: true }));
  for (const { name, digest } of accepted) {
    if (builtInIds.has(name)) {
      problems.set(name, `Own connector ${name} uses the name of a built-in connector.`);
      continue;
    }
    const copy = join(copies, name);
    try {
      // The files can change after listing, including while they are being copied.
      const current = await findOwnConnector(root, name, copy);
      if (current?.digest !== digest) {
        problems.set(name, awaiting(name));
      } else {
        const exported: { connector?: unknown } = await import(pathToFileURL(join(copy, "index.ts")).href);
        const entry = parse(exported.connector);
        if (!entry) problems.set(name, `Own connector ${name} has an invalid connector export.`);
        else if (entry.id !== name) problems.set(name, `Own connector ${name} must use its folder name as its id.`);
        else {
          entries.push(entry);
          continue;
        }
      }
    } catch {
      // An import error may contain arbitrary text from the connector.
      problems.set(name, `Own connector ${name} could not be loaded.`);
    }
    await rm(copy, { recursive: true, force: true });
  }
  return { entries, problems };
}
