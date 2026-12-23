import { StorageRefusal } from "../errors.ts";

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
