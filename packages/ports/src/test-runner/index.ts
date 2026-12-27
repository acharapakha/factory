/** A single sealed test, relative to the repository bound by the host. */
export interface ReproductionTest {
  readonly path: string;
  readonly digest: string;
  readonly bytes: Uint8Array;
}

export interface RedProof {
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

export interface GreenProof extends Omit<RedProof, "kind"> {
  readonly kind: "green";
  readonly headRevision: string;
}

export interface TestRefusal {
  readonly kind: "refused";
  readonly reason:
    | "invalid_test"
    | "test_present"
    | "test_changed"
    | "withheld"
    | "timeout"
    | "inconclusive"
    | "already_passes"
    | "still_fails"
    | "proof_mismatch"
    | "unavailable";
}

export interface TestRunner {
  /** Overlay a new test on a clean copy of this commit. */
  red(baseRevision: string, test: ReproductionTest): Promise<RedProof | TestRefusal>;
  /** Supply a trusted red proof. Run only the committed copy of its test. */
  green(red: RedProof, headRevision: string): Promise<GreenProof | TestRefusal>;
}
