/** A single sealed test, relative to the repository bound by the host. */
export interface ReproductionTest {
  readonly path: string;
  readonly digest: string;
  readonly bytes: Uint8Array;
}

export interface UntrustedRedReport {
  readonly kind: "red";
  readonly baseRevision: string;
  readonly path: string;
  readonly testDigest: string;
  readonly runnerDigest: string;
  /** Untrusted even after checking the alphabet and scanning. */
  readonly name: string;
  /** Position of the assertion in the sealed file. */
  readonly line: number;
  readonly column: number;
}

export interface UntrustedGreenReport extends Omit<UntrustedRedReport, "kind"> {
  readonly kind: "green";
  readonly headRevision: string;
  /** Other changed paths under the test's package, relative to the repository. Treat as untrusted text. */
  readonly changedFiles: readonly string[];
}

export interface TestRefusal {
  readonly kind: "refused";
  readonly reason:
    | "invalid_test"
    | "test_present"
    | "test_changed"
    | "withheld"
    | "cancelled"
    | "cleanup_failed"
    | "timeout"
    | "inconclusive"
    | "already_passes"
    | "still_fails"
    | "proof_mismatch"
    | "unavailable";
}

/**
 * A report is a claim by untrusted code. It can fabricate the assertion and its outcome.
 * A red report may let the writer begin. Neither report replaces whole-diff review or approval.
 */
export interface TestRunner {
  /** Overlay a new test on a clean copy of this commit. */
  red(baseRevision: string, test: ReproductionTest, signal?: AbortSignal): Promise<UntrustedRedReport | TestRefusal>;
  /** Supply the stored red report. Run only the committed copy of its test. */
  green(
    red: UntrustedRedReport,
    headRevision: string,
    signal?: AbortSignal,
  ): Promise<UntrustedGreenReport | TestRefusal>;
}
