type RefusalCode = "invalid_request" | "attempt_superseded" | "stale_revision" | "IDEMPOTENCY_CONFLICT";

/** A final answer. `code` is a declared failure of the activity contracts. A `TransactionError` may be retried. */
export class StorageRefusal extends Error {
  readonly code: RefusalCode;
  constructor(code: RefusalCode, detail?: string) {
    super(detail ? `${code}: ${detail}` : code);
    this.name = "StorageRefusal";
    this.code = code;
  }
}
export function invalid(detail: string): never {
  throw new StorageRefusal("invalid_request", detail);
}
export function superseded(detail?: string): never {
  throw new StorageRefusal("attempt_superseded", detail);
}
export function stale(detail?: string): never {
  throw new StorageRefusal("stale_revision", detail);
}
export function conflict(detail?: string): never {
  throw new StorageRefusal("IDEMPOTENCY_CONFLICT", detail);
}
