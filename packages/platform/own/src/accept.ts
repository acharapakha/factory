import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { type ListedOwn, listOwn } from "./store.ts";

const CONNECTOR_KINDS = ["work-source", "worker-runtime"] as const;
export type ConnectorKind = (typeof CONNECTOR_KINDS)[number];

async function readText(file: string): Promise<string> {
  return readFile(file, "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return "";
    throw new Error(`The own folder could not be accessed (${error.code}).`);
  });
}

async function connectorKind(root: string, name: string): Promise<ConnectorKind | undefined> {
  const text = await readText(join(root, "connectors", name, "connector.yaml"));
  const kind = /^kind:[ \t]*(\S+)[ \t]*$/m.exec(text)?.[1];
  return CONNECTOR_KINDS.find((known) => known === kind);
}

const acceptedFile = (root: string) => join(root, "accepted.yaml");

/** The digest that the user said yes to, by the name of the connector. A damaged line counts as no yes. */
async function readAccepted(root: string): Promise<Map<string, string>> {
  const lines = (await readText(acceptedFile(root))).matchAll(/^([a-z0-9-]+): (sha256:[0-9a-f]{64})$/gm);
  return new Map(Array.from(lines, ([, name = "", digest = ""]) => [name, digest]));
}

/** One connector as it is now, whether accepted or not. Its kind is undefined if `connector.yaml` names no known one. */
export async function findOwnConnector(root: string, name: string) {
  const entry = (await listOwn(root)).find((own) => own.kind === "connector" && own.name === name);
  return entry && { ...entry, connectorKind: await connectorKind(root, name) };
}

/** Stores the user's yes to the files with this digest. False, and nothing is stored, if the files have another one. */
export async function acceptOwn(root: string, name: string, digest: string): Promise<boolean> {
  if ((await findOwnConnector(root, name))?.digest !== digest) return false;
  const accepted = (await readAccepted(root)).set(name, digest);
  await writeFile(acceptedFile(root), Array.from(accepted, ([key, value]) => `${key}: ${value}\n`).join(""), {
    mode: 0o600,
  });
  return true;
}

/**
 * The connectors of this kind whose files are the ones that the user accepted, and the names of those that wait for a
 * yes. Whatever runs own code takes it only from `accepted`.
 */
export async function acceptedOwn(
  root: string,
  kind: ConnectorKind,
): Promise<{ readonly accepted: readonly ListedOwn[]; readonly waiting: readonly string[] }> {
  const entries = await listOwn(root);
  const digests = await readAccepted(root);
  const accepted: ListedOwn[] = [];
  const waiting: string[] = [];
  for (const entry of entries) {
    if (entry.kind !== "connector" || (await connectorKind(root, entry.name)) !== kind) continue;
    if (digests.get(entry.name) === entry.digest) accepted.push(entry);
    else waiting.push(entry.name);
  }
  return { accepted, waiting };
}
