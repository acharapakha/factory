import type { CodeHostRepo, CodeHostResult } from "@acharapakha/factory-ports/code-host";
import type { OpenReadSession, ReadSession } from "./facts.ts";
import { authFailed, fail, type Reply } from "./http.ts";

export type Writer = (method: "POST" | "PATCH" | "PUT", path: string, body: unknown) => Promise<CodeHostResult<Reply>>;
export type OpenWriter = (repo: CodeHostRepo, permission: "merge" | "pr_write") => Promise<CodeHostResult<Writer>>;
export const precondition = (reason: string) =>
  fail({ kind: "precondition_failed", reason, expected: "approved", actual: "changed_or_unverified" });
export const violation = (rule: string) =>
  fail({ kind: "policy_violation", rule, reason: "GitHub policy refused the request" });
export const ambiguous = (operation: string) =>
  fail({ kind: "ambiguous", operation, reason: "GitHub write outcome unknown" });

export function writeWith(open: OpenReadSession, writer: OpenWriter) {
  return async function run<T>(
    repo: CodeHostRepo,
    operation: "open_pr" | "update_pr" | "merge",
    act: (s: ReadSession, send: Writer) => Promise<CodeHostResult<T>>,
  ): Promise<CodeHostResult<T>> {
    for (let i = 0; i < 2; i++) {
      const access = await writer(repo, operation === "merge" ? "merge" : "pr_write");
      if (!access.ok) return access;
      const session = await open(repo);
      if (!session.ok) return session;
      let dispatched = false;
      const send: Writer = async (method, path, body) => {
        if (session.value.invalidated()) return authFailed("Installation token invalidated");
        dispatched = true;
        const result = await access.value(method, path, body);
        if (
          result.ok ||
          result.error.kind === "auth_failed" ||
          result.error.kind === "permission_denied" ||
          result.error.kind === "ambiguous"
        )
          return result;
        if (result.error.kind === "unavailable") {
          switch (result.error.statusCode) {
            case 409:
              return fail({
                kind: "conflict",
                resource: operation === "merge" ? "merge" : "pr",
                reason: "GitHub rejected the revision",
              });
            case 400:
            case 404:
            case 405:
            case 422:
              return precondition("github_refused_write");
          }
        }
        return ambiguous(operation);
      };
      const result = await act(session.value, send);
      // Only a definitive rejection can retry a dispatched request. Re-run every precondition.
      if (!result.ok && (result.error.kind === "auth_failed" || (!dispatched && session.value.invalidated()))) continue;
      return result;
    }
    return authFailed("Installation token rejected after refresh");
  };
}
