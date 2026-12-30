import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import { join } from "node:path";
import {
  filesDigest,
  type ListedOwn,
  lstatOrUndefined,
  NAME,
  type NormalizedFile,
  readDiskFiles,
  readOwnDigest,
  withOwnListing,
  withOwnLock,
} from "./store.ts";

type Git = Parameters<typeof withOwnListing>[3];
const CONNECTOR_KINDS = ["work-source", "worker-runtime", "code-host"] as const;
export type ConnectorKind = (typeof CONNECTOR_KINDS)[number];

async function readText(file: string): Promise<string> {
  return fs.readFile(file, "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return "";
    throw new Error(`The own folder could not be accessed (${error.code}).`);
  });
}

function kindFromText(text: string): ConnectorKind | undefined {
  const kind = /^kind:[ \t]*(\S+)[ \t]*$/m.exec(text)?.[1];
  return CONNECTOR_KINDS.find((known) => known === kind);
}

const connectorKind = async (folder: string) => kindFromText(await readText(join(folder, "connector.yaml")));

const acceptedFile = (root: string) => join(root, "accepted.yaml");

/** The digest that the user said yes to, keyed by entry. A damaged line counts as no yes. */
async function readAccepted(root: string): Promise<Map<string, string>> {
  const file = acceptedFile(root);
  const stat = await lstatOrUndefined(file);
  if (stat && !stat.isFile()) throw new Error("The own approvals must be a regular file.");
  const lines = (await readText(file)).matchAll(/^((?:tool\/)?[a-z0-9-]+): (sha256:[0-9a-f]{64})$/gm);
  return new Map(Array.from(lines, ([, name = "", digest = ""]) => [name, digest]));
}

/** One connector and its kind, optionally measured from a copy in the caller's private folder. */
export async function findOwnConnector(root: string, name: string, copyTo?: string, git?: Git) {
  return withOwnListing(
    root,
    async (entries) => {
      const entry = entries.find((own) => own.kind === "connector" && own.name === name);
      if (!entry) return undefined;
      const folder = join(root, "connectors", name);
      if (copyTo === undefined) return { ...entry, connectorKind: await connectorKind(folder) };
      await fs.cp(folder, copyTo, { recursive: true, force: false, errorOnExist: true });
      const files = await readDiskFiles(copyTo, true);
      if (!files) return undefined;
      return { ...entry, digest: filesDigest(files), connectorKind: await connectorKind(copyTo) };
    },
    "all",
    git,
  );
}

const approvalKey = (kind: "connector" | "tool", name: string) => (kind === "tool" ? `tool/${name}` : name);

/** Stores the user's yes to the files with this digest. False, and nothing is stored, if the files have another one. */
export async function acceptOwn(
  root: string,
  name: string,
  digest: string,
  kind: "connector" | "tool" = "connector",
  git?: Git,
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
    { waitForLock: true, execute: git },
  );
  return stored ?? false;
}

/**
 * The entries of this kind whose files are the ones that the user accepted, and the names of those that wait for a
 * yes. Whatever runs own code takes it only from `accepted`. Only tools wait for the lock.
 */
export function acceptedOwn(root: string, kind: ConnectorKind): ReturnType<typeof acceptedConnectors>;
export function acceptedOwn(root: string, kind: "tool", git?: Git): ReturnType<typeof acceptedTools>;
export function acceptedOwn(
  root: string,
  kind: ConnectorKind | "tool",
): ReturnType<typeof acceptedConnectors | typeof acceptedTools>;
export function acceptedOwn(root: string, kind: ConnectorKind | "tool", git?: Git) {
  return kind === "tool" ? acceptedTools(root, git) : acceptedConnectors(root, kind);
}

async function acceptedConnectors(root: string, kind: ConnectorKind) {
  const accepted: { name: string; digest: string; files: NormalizedFile[] }[] = [];
  const waiting: string[] = [];
  const refused: string[] = [];
  const result = { accepted, waiting, refused };
  const folder = join(root, "connectors");
  for (const path of [root, folder]) {
    const stat = await lstatOrUndefined(path);
    if (!stat) return result;
    if (!stat.isDirectory()) throw new Error("The own connector path must be a regular folder.");
  }

  // Approvals are replaced atomically. Check the same bytes the loader will use.
  const digests = await readAccepted(root);
  for (const name of (await fs.readdir(folder)).sort()) {
    if (!NAME.test(name)) continue;
    try {
      const files = await readDiskFiles(join(folder, name), true);
      const manifest = files?.find(({ path }) => path === "connector.yaml");
      if (!files || !manifest || kindFromText(manifest.bytes.toString("utf8")) !== kind) continue;
      const digest = filesDigest(files);
      if (digests.get(name) === digest) accepted.push({ name, digest, files });
      else waiting.push(name);
    } catch {
      refused.push(name);
    }
  }
  return result;
}

async function acceptedTools(
  root: string,
  git?: Git,
): Promise<{ readonly accepted: readonly ListedOwn[]; readonly waiting: readonly string[] }> {
  return (
    (await withOwnListing(
      root,
      async (entries) => {
        const digests = await readAccepted(root);
        const accepted: ListedOwn[] = [];
        const waiting: string[] = [];
        for (const entry of entries) {
          if (digests.get(approvalKey("tool", entry.name)) === entry.digest) accepted.push(entry);
          else waiting.push(entry.name);
        }
        return { accepted, waiting };
      },
      "tools",
      git,
    )) ?? { accepted: [], waiting: [] }
  );
}
