import { type BigIntStats, constants } from "node:fs";
import { open } from "node:fs/promises";
import type { ProjectId } from "@acharapakha/factory-contracts";
import { type Document, isMap, isScalar, isSeq, LineCounter, parseDocument } from "yaml";
import { isAllowedHost, npmRegistryOf } from "../../switches.ts";

const MAX_FILE = 64 * 1024;

const invalidRegistry = new Error("Cannot read the npm registry grant. Check npmRegistry in the owner file.");
const invalid = new Error(
  "Cannot read the project's internet (open or listed) or allowedHosts. Check the owner file and its permissions.",
);

export type OwnerProjectFileRead =
  | { readonly state: "missing" }
  | { readonly state: "unreadable" }
  | {
      readonly state: "read";
      readonly doc: Document;
      readonly lines: LineCounter;
      readonly text: string;
      readonly stat: BigIntStats;
      readonly projectId: unknown;
    };

export async function readOwnerProjectFile(path: string): Promise<OwnerProjectFileRead> {
  let file: Awaited<ReturnType<typeof open>>;
  try {
    file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") return { state: "missing" };
    return { state: "unreadable" };
  }
  try {
    await using handle = file;
    const stat = await handle.stat({ bigint: true });
    // Legacy owner files can also be readable by others, but never writable.
    if (
      !stat.isFile() ||
      Number(stat.uid) !== process.getuid?.() ||
      (Number(stat.mode) & 0o7777 & ~0o044) !== 0o600 ||
      stat.size > BigInt(MAX_FILE)
    )
      return { state: "unreadable" };
    const bytes = Buffer.alloc(MAX_FILE + 1);
    let used = 0;
    while (used < bytes.length) {
      const { bytesRead } = await handle.read(bytes, used, bytes.length - used);
      if (!bytesRead) break;
      used += bytesRead;
    }
    if (used > MAX_FILE) return { state: "unreadable" };
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, used));
    const lines = new LineCounter();
    const doc = parseDocument(text, { lineCounter: lines, prettyErrors: false, stringKeys: true });
    const validRoot = !doc.errors.length && !doc.warnings.length && isMap(doc.contents);
    return {
      state: "read",
      doc,
      lines,
      text,
      stat,
      projectId: validRoot ? doc.get("projectId") : undefined,
    };
  } catch {
    return { state: "unreadable" };
  }
}

function hostsOf(doc: Document, fallback: readonly string[] | undefined): readonly string[] | "any" {
  if (doc.has("internet")) {
    const internet = doc.get("internet", true);
    if (!isScalar(internet) || internet.tag || internet.anchor) throw invalid;
    if (internet.value === "open") return "any";
    if (internet.value !== "listed") throw invalid;
  }
  if (!doc.has("allowedHosts")) {
    if (!fallback) throw invalid;
    return fallback;
  }
  const list = doc.get("allowedHosts", true);
  if (!isSeq(list) || list.tag || list.anchor) throw invalid;
  return list.items.map((item) => {
    if (!isScalar(item) || item.tag || item.anchor || typeof item.value !== "string" || !isAllowedHost(item.value))
      throw invalid;
    return item.value;
  });
}

export function sandboxNetworkOfDocument(
  opened: OwnerProjectFileRead,
  projectId: ProjectId,
  fallback: readonly string[] | undefined,
) {
  if (opened.state !== "read" || opened.projectId !== projectId) throw invalid;
  const { doc } = opened;
  const hosts = hostsOf(doc, fallback);
  if (!doc.has("npmRegistry")) return { hosts };
  const registry = doc.get("npmRegistry", true);
  if (!isMap(registry) || registry.tag || registry.anchor) throw invalidRegistry;
  const entries = registry.items.map(({ key, value }) => {
    if (
      !isScalar(key) ||
      key.tag ||
      key.anchor ||
      typeof key.value !== "string" ||
      !isScalar(value) ||
      value.tag ||
      value.anchor
    )
      throw invalidRegistry;
    return [key.value, value.value];
  });
  const npmRegistry = npmRegistryOf(Object.fromEntries(entries));
  if (!npmRegistry || doc.getIn(["environment", "run"]) === "machine") throw invalidRegistry;
  return { hosts, npmRegistry };
}

export async function readOwnerFile(path: string, projectId: string) {
  const opened = await readOwnerProjectFile(path);
  if (opened.state !== "read" || opened.projectId !== projectId) throw invalid;
  return { doc: opened.doc, text: opened.text };
}

/** Read the owner's file before each new sandbox. A read or parse failure cannot restore an older grant. */
export async function readSandboxNetwork(path: string, projectId: ProjectId, fallback: readonly string[] | undefined) {
  const opened = await readOwnerProjectFile(path);
  return sandboxNetworkOfDocument(opened, projectId, fallback);
}
