// The artifact-store port: per-project, content-addressed binary artifacts keyed by SHA-256.
// No imports: ports have no runtime dependencies.

/** RFC 9562 lowercase UUID grammar for project directories. */
export const ARTIFACT_PROJECT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Content-addressed SHA-256 digest grammar: `sha256:<64 lowercase hex digits>`. */
export const ARTIFACT_DIGEST = /^sha256:[0-9a-f]{64}$/;

/** Metadata returned after an artifact is privately written, verified and published. */
export interface ArtifactRef {
  readonly projectId: string;
  readonly digest: string;
  readonly size: number;
}

/**
 * Why an artifact-store call failed.
 * - `invalid_project`: `projectId` is not a lowercase RFC 9562 UUID; nothing was read or written.
 * - `invalid_digest`: `digest` is not `sha256:<64 lowercase hex>`; nothing was read or written.
 * - `digest_mismatch`: bytes did not match the expected or stored digest.
 * - `not_found`: no artifact with that digest exists in that project.
 * - `insecure`: storage containment or permissions failed (symlink, hard link, swap, unsafe root).
 * - `io`: underlying storage failure.
 * - `unsupported`: platform or operation is not supported by this connector.
 */
export type ArtifactStoreError =
  | { readonly kind: "invalid_project"; readonly projectId: string }
  | { readonly kind: "invalid_digest"; readonly digest: string }
  | { readonly kind: "digest_mismatch"; readonly expected: string; readonly actual: string }
  | { readonly kind: "not_found"; readonly projectId: string; readonly digest: string }
  | { readonly kind: "insecure"; readonly path: string; readonly reason: string }
  | { readonly kind: "io"; readonly message: string }
  | { readonly kind: "unsupported"; readonly message: string };

/** Same shape as kernel `Result`; ports have no runtime dependencies. */
export type ArtifactStoreResult<T> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: ArtifactStoreError };

/** Static declarations of an artifact-store connector. */
export interface ArtifactStoreCapabilities {
  readonly port: "artifact-store";
  readonly connector: string;
  readonly contentAddressed: true;
  readonly atomicPublish: true;
}

/** Whether the store root is ready to serve calls. */
export type ArtifactStoreHealth =
  { readonly status: "ok" } | { readonly status: "unavailable"; readonly reason: string };

/** Per-project content-addressed binary store. Deletion is intentionally absent in v1. */
export interface ArtifactStore {
  capabilities(): ArtifactStoreCapabilities;
  health(): Promise<ArtifactStoreHealth>;
  /**
   * Stores `bytes` under `projectId` at its SHA-256 digest. Writes privately first, verifies
   * the digest (and `expectedDigest` when provided), then publishes atomically.
   */
  put(projectId: string, bytes: Uint8Array, expectedDigest?: string): Promise<ArtifactStoreResult<ArtifactRef>>;
  /**
   * Reads the artifact for `projectId` and `digest`, re-verifying its SHA-256 digest before
   * returning the bytes. An identical digest in another project yields `not_found`.
   */
  get(projectId: string, digest: string): Promise<ArtifactStoreResult<Uint8Array>>;
  /** Reports whether `digest` is published for `projectId`. */
  has(projectId: string, digest: string): Promise<ArtifactStoreResult<boolean>>;
}
