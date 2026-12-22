// The secret-store port: named secrets, read whole, written atomically, listed by name only.
// No imports: ports have no runtime dependencies. The only runtime values are the name grammar
// and the placeholder.

/**
 * A secret name: one or more segments joined by `/`, for example `provider/claude/main`.
 * A segment starts with a lower-case letter or digit and continues with lower-case letters, digits,
 * `.`, `_` or `-`, at most 128 characters. So no segment is empty, `.`, `..` or hidden, no name is
 * absolute, and two names never differ only by case (some file systems ignore case).
 * Names are not secret: they may appear in errors and logs.
 */
export type SecretName = string;

/** The grammar of {@link SecretName}, for connectors and callers that check a name before use. */
export const SECRET_NAME = /^[a-z0-9][a-z0-9._-]{0,127}(\/[a-z0-9][a-z0-9._-]{0,127})*$/;

/** What every rendering of a {@link Secret} prints instead of its value. */
export const SECRET_PLACEHOLDER = "[secret]";

/**
 * A secret value as `get` returns it. Only `reveal` and `revealText` give the value out:
 * `String()`, template literals and `util.inspect` print exactly {@link SECRET_PLACEHOLDER},
 * and `JSON.stringify` the placeholder as a JSON string, so a value that reaches a log line,
 * an error or a serialised object never shows.
 */
export interface Secret {
  /** A fresh copy of the bytes; changing it does not change the secret. */
  reveal(): Uint8Array;
  /** The bytes decoded as UTF-8. */
  revealText(): string;
  toString(): string;
  toJSON(): string;
}

/**
 * Why a call failed. No member ever carries a secret value.
 * - `invalid_name`: the name breaks the {@link SecretName} grammar; nothing was read or written.
 * - `not_found`: no secret has that name.
 * - `insecure`: the store's storage is not protected as the connector requires (owner, mode,
 *   a link, a wrong file type); the connector refuses rather than read or write through it.
 *   `path` is relative to the store and names no value.
 * - `io`: the storage failed (disk full, permission denied by the system); `message` names the cause.
 * - `unsupported`: the connector cannot run here (for example, a platform it does not support).
 */
export type SecretStoreError =
  | { readonly kind: "invalid_name"; readonly name: string }
  | { readonly kind: "not_found"; readonly name: SecretName }
  | { readonly kind: "insecure"; readonly path: string; readonly reason: string }
  | { readonly kind: "io"; readonly name: SecretName | null; readonly message: string }
  | { readonly kind: "unsupported"; readonly message: string };

/** The same shape as kernel's `Result`; ports have no runtime dependencies, so it is spelled out here. */
export type SecretStoreResult<T> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: SecretStoreError };

/** What a connector declares about itself. Every secret-store connector puts atomically. */
export interface SecretStoreCapabilities {
  readonly port: "secret-store";
  /** The connector's unit name, for example `connector-secrets-file`. */
  readonly connector: string;
  readonly atomicPut: true;
}

/** Whether the store can serve calls now. `reason` names a cause and never a value. */
export type SecretStoreHealth = { readonly status: "ok" } | { readonly status: "unavailable"; readonly reason: string };

export interface SecretStore {
  capabilities(): SecretStoreCapabilities;
  /** Checks the storage the way every call does, without reading or writing a secret. */
  health(): Promise<SecretStoreHealth>;
  /** The whole value stored under `name`. */
  get(name: SecretName): Promise<SecretStoreResult<Secret>>;
  /**
   * Stores `value` under `name`, replacing any earlier value. Atomic: a reader, or a crash,
   * sees the old value or the new one, never a mix or a partial value. When calls race, the
   * stored value is exactly one of theirs. After a failure the stored value is the old one or the
   * new one: an `io` error does not prove nothing was stored. A string is stored as its UTF-8 bytes.
   */
  put(name: SecretName, value: Uint8Array | string): Promise<SecretStoreResult<void>>;
  /** Every stored name, sorted; never a value. */
  list(): Promise<SecretStoreResult<readonly SecretName[]>>;
}
