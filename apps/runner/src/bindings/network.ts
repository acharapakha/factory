import type { ProjectId } from "@acharapakha/factory-contracts";
import {
  environmentOfFile,
  isAllowedHost,
  readOwnerFile,
  readSandboxNetwork,
} from "@acharapakha/factory-features/projects/activities/host";
import type { HostSettings } from "./runner.ts";

/** The proxy uses the same hostname grammar. */
export const isHostName = (name: string): boolean => isAllowedHost(name);

export async function savedEnvironment(path: string, projectId: string) {
  const { text } = await readOwnerFile(path, projectId);
  return environmentOfFile(text, projectId);
}

/** Read the owner's file before each new sandbox. A read or parse failure cannot restore an older grant. */
export async function sandboxNetwork(proxy: HostSettings["proxy"], projectId: ProjectId) {
  const path = proxy?.projectFile;
  if (!proxy || !path) return { hosts: proxy?.hosts ?? [] };
  const { hosts, npmRegistry } = await readSandboxNetwork(path, projectId, proxy.hosts);
  return { hosts, ...(npmRegistry && { npmRegistry }) };
}
