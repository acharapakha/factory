type TransactionCode = "not_found" | "unavailable" | "conflict" | "rejected" | "uncertain";

/** Refusals that the caller's own request or the stored state decides. The same call gets the same answer. */
export type RefusalCode =
  | "invalid_request"
  | "attempt_superseded"
  | "runtime_revoked"
  | "EMPTY_ACTIVE_BINDING"
  | "stale_revision"
  | "IDEMPOTENCY_CONFLICT"
  | "operation_already_started"
  | "scope_mismatch"
  | "invocation_conflict"
  | "unknown_approval"
  | "approval_conflict"
  | "approval_incomplete"
  | "lock_order"
  | "late_answer"
  | "digest_mismatch"
  | "ineligible_approver"
  | "step_up_required"
  | "invalid_transition"
  | "challenge_closed"
  | "challenge_expired"
  | "invalid_input"
  | "invalid_code"
  | "unavailable";

/** What storage throws. `final` means that repeating the call cannot help. Otherwise repeat it with the same identity. */
export abstract class StorageError extends Error {
  abstract readonly code: string;
  abstract readonly final: boolean;
}

/** `detail` is fixed text for a log. It never quotes a stored value. */
export class StorageRefusal extends StorageError {
  readonly code: RefusalCode;
  readonly final = true;
  constructor(code: RefusalCode, detail?: string) {
    super(detail ? `${code}: ${detail}` : code);
    this.name = "StorageRefusal";
    this.code = code;
  }
}

/** An update of the factory has begun, so no agent's turn may begin. The same call succeeds once the update is over. */
export class UpdateBegun extends StorageError {
  readonly code = "update_begun";
  readonly final = false;
  constructor() {
    super("update_begun: no turn begins until the update of the factory is over");
    this.name = "UpdateBegun";
  }
}

/**
 * - `not_found`: the target is missing or the caller may not open it.
 * - `unavailable`: no verified connection, a check before the callback failed, the connection was lost before COMMIT,
 *   or the database ran out of time, memory or disk. Nothing was committed.
 * - `conflict`: a lock timeout, deadlock or serialization failure. Retry the whole call.
 * - `rejected`: a statement or a transaction rule failed. Everything rolled back.
 * - `uncertain`: the reply to COMMIT was lost. Retry with the same identity.
 */
export class TransactionError extends StorageError {
  readonly code: TransactionCode;
  readonly final: boolean;
  /** The driver's or the system's own code, such as `53300` or `ECONNREFUSED`, for a log. It never quotes anything. */
  readonly driverCode: string | undefined;
  constructor(code: TransactionCode, driverCode?: string) {
    super(`Transaction ${code}`);
    this.name = "TransactionError";
    this.code = code;
    this.driverCode = driverCode;
    this.final = code === "not_found" || code === "rejected";
  }
}

/**
 * - `busy`: another setup is running.
 * - `lock_lost`: the connection that kept other setups out is gone, so this one stops.
 * - `not_owner`: the installation or the project belongs to another login.
 * - `identity_closed`: access of the owner or a service was closed. Setup never opens it again.
 * - `ticket_open`: the file changed while a ticket is at work. `subject` is the ticket, if it can be named.
 * - `fixed_part`: tickets were started, and the file changed something that they rest on. `subject` is that part.
 * - `loosened`: tickets were started, and the changed file loosens the setting `subject`, which needs the owner's proof.
 * - `not_available`: a reserved, suspended or archived project, or one that was made another way.
 * - `incomplete`: a stored result is missing, so the project can't become active.
 */
export class ProvisionError extends Error {
  readonly code:
    | "busy"
    | "lock_lost"
    | "invalid"
    | "not_owner"
    | "identity_closed"
    | "archive_blocked"
    | "user_denied"
    | "user_changed"
    | "ticket_open"
    | "fixed_part"
    | "loosened"
    | "not_available"
    | "incomplete";
  readonly subject: string | undefined;
  constructor(code: ProvisionError["code"], subject?: string) {
    super(`Project setup ${code}`);
    this.name = "ProvisionError";
    this.code = code;
    this.subject = subject;
  }
}
