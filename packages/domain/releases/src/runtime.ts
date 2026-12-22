// Which runtime a stage traversal runs on. Pure: the caller supplies the candidates, the
// revocations and the item's follow policy as recorded data; nothing here reads a pointer.

import { err, ok, type Result } from "@acharapakha/factory-contracts/kernel";

export type Cohort = { readonly channel: "stable" } | { readonly channel: "canary"; readonly experimentId: string };

/** `promoted`: the newest eligible runtime; `pinned`: the runtime admitted with the item, and no other. */
export type FollowPolicy =
  { readonly kind: "promoted" } | { readonly kind: "pinned"; readonly runtimeManifestRef: string };

/** A promoted runtime set as the registry records it. */
export interface RuntimeCandidate {
  readonly runtimeManifestRef: string;
  readonly cohort: Cohort;
  /** Digests of every component in the set's closure. */
  readonly digests: readonly string[];
  /** Evidence that the set is compatible with this item; absent when untested. */
  readonly compatibilityEvidenceRef?: string;
}

export interface RuntimeQuery {
  readonly cohort: Cohort;
  readonly follow: FollowPolicy;
  /** Newest promotion first. */
  readonly candidates: readonly RuntimeCandidate[];
  readonly revokedDigests: readonly string[];
}

export interface RuntimeChoice {
  readonly runtimeManifestRef: string;
  readonly compatibilityEvidenceRef: string;
}

/**
 * `runtime_revoked`: a set could serve the item but every such set holds a revoked component;
 * `no_eligible_runtime`: no set could serve it at all.
 */
export interface NoRuntime {
  readonly reason: "runtime_revoked" | "no_eligible_runtime";
}

const sameCohort = (a: Cohort, b: Cohort): boolean =>
  a.channel === "stable" ? b.channel === "stable" : b.channel === "canary" && a.experimentId === b.experimentId;

/**
 * The runtime for a stage traversal: the first candidate of the item's cohort with compatibility
 * evidence that the follow policy allows and that holds no revoked digest. A stable item never
 * joins a canary, and a canary item stays in its own experiment.
 */
export function resolveRuntime(query: RuntimeQuery): Result<RuntimeChoice, NoRuntime> {
  const { follow } = query;
  const revoked = new Set(query.revokedDigests);
  let servedButRevoked = false;
  for (const { runtimeManifestRef, cohort, digests, compatibilityEvidenceRef } of query.candidates) {
    if (!sameCohort(query.cohort, cohort) || compatibilityEvidenceRef === undefined) continue;
    if (follow.kind === "pinned" && follow.runtimeManifestRef !== runtimeManifestRef) continue;
    if (digests.some((digest) => revoked.has(digest))) {
      servedButRevoked = true;
      continue;
    }
    return ok({ runtimeManifestRef, compatibilityEvidenceRef });
  }
  return err({ reason: servedButRevoked ? "runtime_revoked" : "no_eligible_runtime" });
}
