import type { CodeHostGrantedPermissions, CodeHostResult } from "@acharapakha/factory-ports/code-host";
import type { Reply } from "./http.ts";

export type PermissionSet = "read" | "push" | "pr_write" | "merge";

export interface Access {
  readonly token: { reveal(): string };
  readonly grantedPermissions: CodeHostGrantedPermissions;
  recheck?(): Promise<CodeHostResult<CodeHostGrantedPermissions>>;
  invalidated(): boolean;
  send(
    url: string,
    method: "GET" | "GET_LOG" | "POST" | "PATCH" | "PUT",
    body?: unknown,
  ): Promise<CodeHostResult<Reply>>;
}

// Only a definitive rejection can restart the entire operation, including its access proofs.
function rejection(reason: string) {
  return Object.freeze({ ok: false, error: Object.freeze({ kind: "auth_failed", reason }) } as const);
}
export const rejected = {
  gh: rejection("Run gh auth login for the configured host and account."),
  installation: rejection("Installation token rejected after refresh"),
};
export async function renewOnce<T>(attempt: () => Promise<CodeHostResult<T>>): Promise<CodeHostResult<T>> {
  const result = await attempt();
  return result === rejected.gh || result === rejected.installation ? attempt() : result;
}
