/**
 * The closed error vocabulary every surface shares. Codes are kept verbatim from the designs that own them, mixed casing included. HTTP maps each code to a status (HTTP_STATUS in src/problems.ts); a Temporal activity failure carries the code as its ApplicationFailure type, so a workflow can branch on it.
 */
export type ProblemCode =
  | "unauthenticated"
  | "invalid_request"
  | "IDEMPOTENCY_CONFLICT"
  | "stale_revision"
  | "attempt_superseded"
  | "access_denied"
  | "project_required"
  | "unroutable"
  | "client_too_old"
  | "unsupported_version"
  | "cursor_expired"
  | "transcript_expired"
  | "MIGRATION_REQUIRED"
  | "runtime_revoked"
  | "AUTH_ISOLATION_UNSUPPORTED"
  | "quarantined"
  | "redacted"
  | "POLICY_STORE_UNAVAILABLE"
  | "FORBIDDEN_AGENT_CONFIG_WRITE"
  | "INVARIANT_FLOOR_VIOLATION"
  | "PRIVILEGED_KEY_UNCITED"
  | "SETTINGS_VALIDATION_FAILED"
  | "EMPTY_ACTIVE_BINDING"
  | "UNVERIFIED_CLOSING_EVIDENCE"
  | "validator_pending";
