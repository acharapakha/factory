import type { CodeHostRepo, CodeHostResult } from "@acharapakha/factory-ports/code-host";
import { type Access, rejected, renewOnce } from "./access.ts";
import type { ReadSession } from "./facts.ts";
import { fail, type Reply } from "./http.ts";

export type Writer = (method: "POST" | "PATCH" | "PUT", path: string, body: unknown) => Promise<CodeHostResult<Reply>>;
export type OpenWriter = (
  repo: CodeHostRepo,
  permission: "merge" | "pr_write",
) => Promise<CodeHostResult<{ session: ReadSession; write: Writer; recheck: Access["recheck"] }>>;
export const precondition = (reason: string) =>
  fail({ kind: "precondition_failed", reason, expected: "approved", actual: "changed_or_unverified" });
export const violation = (rule: string) =>
  fail({ kind: "policy_violation", rule, reason: "GitHub policy refused the request" });
export const ambiguous = (operation: string) =>
  fail({ kind: "ambiguous", operation, reason: "GitHub write outcome unknown" });

/** How long after its start an operation may still send its write. The settle times in the manifest rely on it. */
const WRITE_WITHIN_MS = 120_000;

export function writeWith(writer: OpenWriter, now: () => number) {
  return async function run<T>(
    repo: CodeHostRepo,
    operation: "open_pr" | "update_pr" | "merge",
    act: (s: ReadSession, send: Writer) => Promise<CodeHostResult<T>>,
  ): Promise<CodeHostResult<T>> {
    const until = now() + WRITE_WITHIN_MS;
    return renewOnce(async () => {
      const access = await writer(repo, operation === "merge" ? "merge" : "pr_write");
      if (!access.ok) return access;
      const { session, write, recheck } = access.value;
      let dispatched = false;
      const send: Writer = async (method, path, body) => {
        if (session.invalidated()) return rejected[session.binding];
        const grant = await recheck?.();
        if (grant && !grant.ok) return grant;
        // Too late to send: by then an absence may already count as proof. Nobody has to know that nothing left.
        if (now() > until) return ambiguous(operation);
        dispatched = true;
        const result = await write(method, path, body);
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
      const result = await act(session, send);
      // Only a definitive rejection can retry a dispatched request. Re-run every precondition.
      if (!result.ok && (result.error.kind === "auth_failed" || (!dispatched && session.invalidated())))
        return rejected[session.binding];
      return result;
    });
  };
}
