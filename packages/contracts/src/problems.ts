// The error vocabulary as data: the HTTP status of every code, and the problem type URI. HTTP adapters
// answer with these; MCP returns the same Problem as a structured tool error, and a Temporal activity
// failure carries the code as its type.

import type { BootstrapProblem } from "../generated/types/bootstrap/BootstrapProblem.ts";
import type { ProblemCode } from "../generated/types/common/ProblemCode.ts";
import { validateBootstrapProblem } from "../generated/validators/bootstrap.js";

/** The named members of an open string enum, without its `(string & {})` catch-all. */
type Known<T> = T extends string ? (string extends T ? never : T) : never;

/** Every code a problem can carry today: the business codes and the named bootstrap codes. */
export type KnownProblemCode = ProblemCode | Known<BootstrapProblem["code"]>;

/**
 * The HTTP status of each code. `access_denied` is 404 for unknown and forbidden targets alike, so a
 * probe cannot tell them apart. `rate_limited` is reserved (429, RFC 6585 §4); nothing produces it yet.
 */
export const HTTP_STATUS = {
  unauthenticated: 401,
  login_unavailable: 503,
  invalid_request: 400,
  IDEMPOTENCY_CONFLICT: 409,
  stale_revision: 409,
  attempt_superseded: 409,
  access_denied: 404,
  project_required: 422,
  unroutable: 422,
  client_too_old: 410,
  unsupported_version: 400,
  cursor_expired: 410,
  transcript_expired: 410,
  MIGRATION_REQUIRED: 409,
  runtime_revoked: 409,
  AUTH_ISOLATION_UNSUPPORTED: 409,
  quarantined: 403,
  redacted: 403,
  POLICY_STORE_UNAVAILABLE: 503,
  FORBIDDEN_AGENT_CONFIG_WRITE: 403,
  INVARIANT_FLOOR_VIOLATION: 403,
  PRIVILEGED_KEY_UNCITED: 403,
  SETTINGS_VALIDATION_FAILED: 400,
  EMPTY_ACTIVE_BINDING: 409,
  UNVERIFIED_CLOSING_EVIDENCE: 422,
  validator_pending: 503,
  turn_lost: 503,
  rate_limited: 429,
  scan_timeout: 504,
} as const satisfies Readonly<Record<KnownProblemCode, number>>;

/** The `type` member of a problem with this code (RFC 9457 §3.1.1: a non-resolvable absolute URI). */
export function problemType<C extends string>(code: C): `urn:factory:problem:${C}` {
  return `urn:factory:problem:${code}`;
}

/** Every member of the frozen BootstrapProblem; the type check below fails if one is missing. */
const BOOTSTRAP_MEMBERS = [
  "type",
  "title",
  "status",
  "code",
  "retryable",
  "correlationId",
  "requestedMajor",
  "minimumSupportedMajor",
  "currentMajor",
  "family",
  "upgradeHint",
  "retryAfterMs",
] as const satisfies readonly (keyof BootstrapProblem)[];
type Missing = Exclude<keyof BootstrapProblem, (typeof BOOTSTRAP_MEMBERS)[number]>;
const allMembers: [Missing] extends [never] ? true : Missing = true;
void allMembers;

/**
 * Reads the bootstrap core of any problem body, of any major: the BootstrapProblem members it carries,
 * validated as a BootstrapProblem. Members the bootstrap does not know (a business Problem's message,
 * recovery and the like) are left out, so an old client can still show the code, title and upgrade
 * hint. Returns undefined when the body has no valid core.
 */
export function decodeProblemCore(body: unknown): BootstrapProblem | undefined {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return undefined;
  // Only the bootstrap members' own data properties are read: a getter on any member is never run.
  const core = Object.fromEntries(
    BOOTSTRAP_MEMBERS.flatMap((member): [string, unknown][] => {
      const own = Object.getOwnPropertyDescriptor(body, member);
      return own !== undefined && "value" in own ? [[member, own.value]] : [];
    }),
  );
  return validateBootstrapProblem(core) ? core : undefined;
}
