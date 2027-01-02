import { constants } from "node:fs";
import { open } from "node:fs/promises";
import type { ProjectId } from "@acharapakha/factory-contracts";
import {
  environmentOfFile,
  isAllowedHost,
  sandboxNetworkOfDocument,
} from "@acharapakha/factory-features/projects/activities/host";
import { isMap, parseDocument } from "yaml";
import type { HostSettings } from "./runner.ts";

/** The proxy uses the same hostname grammar. */
export const isHostName = (name: string): boolean => isAllowedHost(name);

const MAX_FILE = 64 * 1024;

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

/** Read the owner's file before each new sandbox. A read or parse failure cannot restore an older grant. */
export async function sandboxNetwork(proxy: HostSettings["proxy"], projectId: ProjectId) {
  const path = proxy?.projectFile;
  if (!proxy || !path) return { hosts: proxy?.hosts ?? [] };
  const { doc } = await ownerFile(path, projectId);
  return sandboxNetworkOfDocument(doc, projectId, proxy.hosts);
}
