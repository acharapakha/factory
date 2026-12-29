import {
  type ChecksSummary,
  type CodeHostRepo,
  type CodeHostResult,
  HOST_REFUSED_MERGE,
  HOST_UNREADABLE,
} from "@acharapakha/factory-ports/code-host";
import { type Access, rejected, renewOnce } from "./access.ts";
import type { ReadSession } from "./facts.ts";
import { fail, type Reply } from "./http.ts";
import { WRITE_WITHIN_MS } from "./limits.ts";

export type Writer = (method: "POST" | "PATCH" | "PUT", path: string, body: unknown) => Promise<CodeHostResult<Reply>>;
export type OpenWriter = (
  repo: CodeHostRepo,
  permission: "merge" | "pr_write",
) => Promise<CodeHostResult<{ session: ReadSession; write: Writer; recheck: Access["recheck"] }>>;
export const precondition = (reason: string, seen: { readonly checks?: ChecksSummary } = {}) =>
  fail({ kind: "precondition_failed", reason, expected: "approved", actual: "changed_or_unverified", ...seen });
/** Nothing was sent, because something that has to be checked first couldn't be read. */
export const unreadable = () => precondition(HOST_UNREADABLE);
export const violation = (rule: string) =>
  fail({ kind: "policy_violation", rule, reason: "GitHub policy refused the request" });
export const ambiguous = (operation: string) =>
  fail({ kind: "ambiguous", operation, reason: "GitHub write outcome unknown" });

export function writeWith(writer: OpenWriter, now: () => number) {
  return async function run<T>(
    repo: CodeHostRepo,
    operation: "open_pr" | "update_pr" | "close_pr" | "merge" | "enqueue_pr" | "dequeue_pr",
    act: (s: ReadSession, send: Writer) => Promise<CodeHostResult<T>>,
  ): Promise<CodeHostResult<T>> {
    const queue = operation === "enqueue_pr" || operation === "dequeue_pr";
    const until = now() + WRITE_WITHIN_MS;
    return renewOnce(async () => {
      const access = await writer(repo, queue || operation === "merge" ? "merge" : "pr_write");
      if (!access.ok) return access;
      const { session, write, recheck } = access.value;
      let dispatched = false;
      const send: Writer = async (method, path, body) => {
        if (session.invalidated()) return rejected[session.binding];
        const grant = await recheck?.();
        if (grant && !grant.ok) return grant;
        // Too late to send: by then an absence may already count as proof. Nobody has to know that nothing left.
        if (now() > until) return queue ? precondition("write_deadline") : ambiguous(operation);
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
                resource: queue || operation === "merge" ? "merge" : "pr",
                reason: "GitHub rejected the revision",
              });
            case 400:
            case 404:
              return precondition("github_refused_write");
            case 405:
            case 422:
              return precondition(operation === "merge" ? HOST_REFUSED_MERGE : "github_refused_write");
          }
        }
        return ambiguous(operation);
      };
      const result = await act(session, send);
      // Only a definitive rejection can retry a dispatched request. Re-run every precondition.
      if (!result.ok && (result.error.kind === "auth_failed" || (!dispatched && session.invalidated())))
        return rejected[session.binding];
      if (queue && !dispatched && !result.ok && result.error.kind === "precondition_failed")
        return fail({ ...result.error, notSent: true });
      return result;
    });
  };
}
