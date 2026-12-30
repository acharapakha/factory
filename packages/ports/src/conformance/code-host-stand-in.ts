// What a stand-in of a code host has to offer the suite.

import type { CheckEntry, CodeHost, CodeHostGaps, CodeHostRepo, GitObjectId, MergeQueue } from "../code-host/index.ts";

export type ConformanceProbeFaultKind = "timeout" | "upstream_unavailable";
export type ConformanceWriteTimeoutTarget = "push_branch" | "open_pr" | "update_pr" | "merge_pr";

/** A fresh, isolated code-host connector harness for one conformance case. */
export interface CodeHostFixture {
  readonly host: CodeHost;
  readonly gaps?: CodeHostGaps;
  readonly repo: CodeHostRepo;
  readonly mirrorPath: string;
  readonly baseSha: GitObjectId;
  readonly nextSha: GitObjectId;
  readonly secondSha: GitObjectId;
  readonly thirdSha: GitObjectId;
  /**
   * Secret values configured inside the connector (such as private key material or installation tokens). Conformance checks that none ever appears in output, receipts, probes or errors.
   */
  readonly canarySecrets: readonly (string | Uint8Array)[];
  readonly observePr: (prNumber: number) => Promise<{
    readonly state: "open" | "closed";
    readonly merged: boolean;
    readonly comments: readonly { readonly body: string }[];
  }>;
  readonly setChecksOnSha: (sha: GitObjectId, checks: readonly CheckEntry[]) => Promise<void>;
  readonly mutateRemotePr: (
    prNumber: number,
    patch: {
      readonly title?: string;
      readonly body?: string;
      readonly headSha?: GitObjectId;
      readonly baseRef?: string;
      readonly baseSha?: GitObjectId;
      readonly merged?: boolean;
      readonly mergeCommitSha?: GitObjectId | null;
      readonly firstParentSha?: GitObjectId | null;
    },
  ) => Promise<void>;
  /** Injects a one-shot failure on the next probe call; the connector must return a `CodeHostProbeFailure`, never `absent`. */
  readonly injectNextProbeFailure: (kind: ConformanceProbeFaultKind) => Promise<void>;
  /**
   * Simulates a lost write response on the next call to `target`: the remote mutation commits,
   * then the transport times out so the connector must return an uncertain error reconcilable by probe.
   */
  readonly injectNextWriteTimeout: (target: ConformanceWriteTimeoutTarget) => Promise<void>;
  /** Returns how many remote merge mutations executed in this harness, detecting repeated merges that reuse one SHA. */
  readonly getMergeMutationCount: () => Promise<number>;
  /** Count actual remote pushes, including retries with the same SHA. */
  readonly getPushMutationCount: () => Promise<number>;
  readonly dispose: () => Promise<void>;
}

export interface ConformanceCodeHost extends CodeHostFixture {
  /** Serves the fixture repository from a local Git repository, when a fixture supports real Git. */
  readonly serveRepository: (folder: string) => Promise<void>;
}

/** Stand-in for the locked checker. All operations, including the mirror, run in memory. */
export interface CodeHostStandIn extends CodeHostFixture {
  readonly host: CodeHost & MergeQueue;
  /** A change made on the remote to the branch that the mirror fetches. */
  readonly setRemoteRef: (branch: string, revision: GitObjectId | null) => Promise<void>;
}
export type OpenCodeHost = (canary: string) => Promise<CodeHostStandIn>;
