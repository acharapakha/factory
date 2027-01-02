import { constants } from "node:fs";
import { open } from "node:fs/promises";
import type { ProjectId } from "@acharapakha/factory-contracts";
import { environmentOfFile, npmRegistryOf } from "@acharapakha/factory-features/projects/activities/host";
import { isMap, isScalar, isSeq, parseDocument } from "yaml";
import type { HostSettings } from "./runner.ts";

/** The proxy uses the same hostname grammar. */
export const isHostName = (name: string): boolean =>
  name.length <= 253 && /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(name);

const MAX_FILE = 64 * 1024;

const invalidRegistry = new Error("Cannot read the npm registry grant. Check npmRegistry in the owner file.");
const invalid = new Error(
  "Cannot read the project's internet (open or listed) or allowedHosts. Check the owner file and its permissions.",
);

async function ownerFile(path: string, projectId: string) {
  try {
    await using file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const info = await file.stat();
    // Legacy owner files can also be readable by others, but never writable.
    if (!info.isFile() || info.uid !== process.getuid?.() || (info.mode & 0o7777 & ~0o044) !== 0o600) throw invalid;
    if (info.size > MAX_FILE) throw invalid;
    const bytes = Buffer.alloc(MAX_FILE + 1);
    let used = 0;
    while (used < bytes.length) {
      const { bytesRead } = await file.read(bytes, used, bytes.length - used);
      if (!bytesRead) break;
      used += bytesRead;
    }
    if (used > MAX_FILE) throw invalid;
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, used));
    const doc = parseDocument(text, { prettyErrors: false, stringKeys: true });
    if (doc.errors.length || doc.warnings.length || !isMap(doc.contents) || doc.get("projectId") !== projectId)
      throw invalid;
    return { doc, text };
  } catch {
    throw invalid;
  }
}

export async function savedEnvironment(path: string, projectId: string) {
  const { text } = await ownerFile(path, projectId);
  return environmentOfFile(text, projectId);
}

function hostsOf(
  doc: Awaited<ReturnType<typeof ownerFile>>["doc"],
  fallback: readonly string[],
): readonly string[] | "any" {
  if (doc.has("internet")) {
    const internet = doc.get("internet", true);
    if (!isScalar(internet) || internet.tag || internet.anchor) throw invalid;
    if (internet.value === "open") return "any";
    if (internet.value !== "listed") throw invalid;
  }
  if (!doc.has("allowedHosts")) return fallback;
  const list = doc.get("allowedHosts", true);
  if (!isSeq(list) || list.tag || list.anchor) throw invalid;
  return list.items.map((item) => {
    if (!isScalar(item) || item.tag || item.anchor || typeof item.value !== "string" || !isHostName(item.value))
      throw invalid;
    return item.value;
  });
}

/** Use the launcher's pinned internet reach when present, or read the owner's file before each new sandbox. */
export async function sandboxNetwork(proxy: HostSettings["proxy"], projectId: ProjectId) {
  const pinned = proxy?.internet === "open" ? ("any" as const) : proxy?.internet === "listed" ? proxy.hosts : undefined;
  const path = proxy?.projectFile;
  if (!proxy || !path) return { hosts: pinned ?? proxy?.hosts ?? [] };
  const { doc } = await ownerFile(path, projectId);
  const hosts = pinned ?? hostsOf(doc, proxy.hosts);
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
