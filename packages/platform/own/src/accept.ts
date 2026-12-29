import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import { join } from "node:path";
import { filesDigest, type ListedOwn, readDiskFiles, readOwnDigest, withOwnListing, withOwnLock } from "./store.ts";

const CONNECTOR_KINDS = ["work-source", "worker-runtime"] as const;
export type ConnectorKind = (typeof CONNECTOR_KINDS)[number];

async function readText(file: string): Promise<string> {
  return fs.readFile(file, "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return "";
    throw new Error(`The own folder could not be accessed (${error.code}).`);
  });
}

async function connectorKind(folder: string): Promise<ConnectorKind | undefined> {
  const text = await readText(join(folder, "connector.yaml"));
  const kind = /^kind:[ \t]*(\S+)[ \t]*$/m.exec(text)?.[1];
  return CONNECTOR_KINDS.find((known) => known === kind);
}

const acceptedFile = (root: string) => join(root, "accepted.yaml");

/** The digest that the user said yes to, keyed by entry. A damaged line counts as no yes. */
async function readAccepted(root: string): Promise<Map<string, string>> {
  const lines = (await readText(acceptedFile(root))).matchAll(/^((?:tool\/)?[a-z0-9-]+): (sha256:[0-9a-f]{64})$/gm);
  return new Map(Array.from(lines, ([, name = "", digest = ""]) => [name, digest]));
}

/** One connector and its kind, optionally measured from a copy in the caller's private folder. */
export async function findOwnConnector(root: string, name: string, copyTo?: string) {
  return withOwnListing(root, async (entries) => {
    const entry = entries.find((own) => own.kind === "connector" && own.name === name);
    if (!entry) return undefined;
    const folder = join(root, "connectors", name);
    if (copyTo === undefined) return { ...entry, connectorKind: await connectorKind(folder) };
    await fs.cp(folder, copyTo, { recursive: true, force: false, errorOnExist: true });
    const files = await readDiskFiles(copyTo, true);
    if (!files) return undefined;
    return { ...entry, digest: filesDigest(files), connectorKind: await connectorKind(copyTo) };
  });
}

const approvalKey = (kind: "connector" | "tool", name: string) => (kind === "tool" ? `tool/${name}` : name);

/** Stores the user's yes to the files with this digest. False, and nothing is stored, if the files have another one. */
export async function acceptOwn(
  root: string,
  name: string,
  digest: string,
  kind: "connector" | "tool" = "connector",
): Promise<boolean> {
  const stored = await withOwnLock(
    root,
    async () => {
      const accepted = (await readAccepted(root)).set(approvalKey(kind, name), digest);
      const file = acceptedFile(root);
      const temporary = `${file}.${randomUUID()}.tmp`;
      try {
        await fs.writeFile(temporary, Array.from(accepted, ([key, value]) => `${key}: ${value}\n`).join(""), {
          flag: "wx",
          mode: 0o600,
        });
        if ((await readOwnDigest(root, kind, name)) !== digest) return false;
        await fs.rename(temporary, file);
        return true;
      } finally {
        await fs.rm(temporary, { force: true });
      }
    },
    { waitForLock: true },
  );
  return stored ?? false;
}

/**
 * The entries of this kind whose files are the ones that the user accepted, and the names of those that wait for a
 * yes. Whatever runs own code takes it only from `accepted`. Many runs ask at the same time, so it waits for the lock.
 */
export async function acceptedOwn(
  root: string,
  kind: ConnectorKind | "tool",
): Promise<{ readonly accepted: readonly ListedOwn[]; readonly waiting: readonly string[] }> {
  return (
    (await withOwnListing(
      root,
      async (entries) => {
        const digests = await readAccepted(root);
        const accepted: ListedOwn[] = [];
        const waiting: string[] = [];
        for (const entry of entries) {
          const matches =
            kind === "tool"
              ? entry.kind === "tool"
              : entry.kind === "connector" && (await connectorKind(join(root, "connectors", entry.name))) === kind;
          if (!matches) continue;
          if (digests.get(approvalKey(kind === "tool" ? "tool" : "connector", entry.name)) === entry.digest)
            accepted.push(entry);
          else waiting.push(entry.name);
        }
        return { accepted, waiting };
      },
      "approvals",
    )) ?? { accepted: [], waiting: [] }
  );
}
