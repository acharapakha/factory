// Checked list of factory security promises mapped to the decisive CI tests that prove each one.

export type CiJob = "package" | "isolation" | "images";

export interface PromiseTest {
  readonly job: CiJob;
  readonly file: string;
  readonly test: string;
}

export interface SecurityPromise {
  readonly id: string;
  readonly promise: string;
  readonly tests: readonly PromiseTest[];
  readonly openGap?: { readonly reason: string };
}

const t = (job: CiJob, file: string, test: string): PromiseTest => ({ job, file, test });
const entry = (id: string, promise: string, tests: readonly PromiseTest[]): SecurityPromise => ({ id, promise, tests });

export const SECURITY_PROMISES: readonly SecurityPromise[] = [
  entry("agent-cannot-read-host", "The agent cannot read the host", [
    t(
      "package",
      "packages/connectors/runtime-claude/tests/check.test.ts",
      "a closed program passes, with evidence the contract accepts, and may then start",
    ),
    t("images", "images/test/sandbox.test.ts", "the profile holds from inside the container"),
  ]),
  entry("no-provider-login", "No provider login in a container, in factory storage, or in workflow history", [
    t(
      "package",
      "packages/ports/tests/container-runtime.test.ts",
      "enforces policy_violation and invalid_spec guards across create, image trust, env allowlist, exec and exit",
    ),
    t(
      "package",
      "packages/features/session/tests/output.test.ts",
      "a split encoded login is confined to private quarantine",
    ),
    t(
      "package",
      "packages/features/session/tests/host-history.test.ts",
      "replayed workflow history carries the binding hash and no bearer, login, path or text",
    ),
  ]),
  entry("network-only-through-proxy", "Sandbox network traffic goes only through the proxy and only to allowed hosts", [
    t(
      "package",
      "apps/proxy/tests/tunnels.test.ts",
      "everything but a listed host on port 443 is refused before a lookup",
    ),
    t("images", "images/test/proxy.test.ts", "no other host, no direct connection and no outside name"),
  ]),
  entry("invalid-run-token-refused", "A run token that is old, replaced, or unknown is refused", [
    t(
      "package",
      "packages/features/gateway/tests/http.test.ts",
      "bootstrap refuses missing, unknown, superseded and unavailable credentials separately",
    ),
    t(
      "isolation",
      "packages/features/gateway/tests/store.postgres.ts",
      "a revoked, replaced or expired token is refused at the next call",
    ),
  ]),
  entry("approval-covers-one-commit", "An approval covers exactly one commit", [
    t(
      "package",
      "packages/contracts/tests/approval-scope.test.ts",
      "approvalScopeDigest rejects short action: merge missing bindings and mismatched or missing ship heads",
    ),
    t(
      "package",
      "packages/features/pipeline/tests/ship-stage.test.ts",
      "after red CI a new commit needs a new approval",
    ),
  ]),
  entry("agent-cannot-approve", "An agent cannot approve", [
    t(
      "isolation",
      "apps/api/tests/approvals.postgres.ts",
      "with the code switched off only the owner's own login approves, once and exactly what was shown",
    ),
    t(
      "isolation",
      "apps/api/tests/approvals.postgres.ts",
      "what a reviewer said changes nothing about who may approve",
    ),
  ]),
  entry("untrusted-text-quoted", "Untrusted text is quoted and never followed", [
    t("package", "packages/features/intake/tests/ticket.test.ts", "read one ticket and preserve its sources"),
    t(
      "package",
      "packages/features/session/tests/workspace-tools.test.ts",
      "output is framed as untrusted, and can't end its own frame",
    ),
  ]),
  entry("project-isolation", "One project cannot read another project's data", [
    t(
      "isolation",
      "packages/platform-db/tests/postgres.ts",
      "raw service SQL enforces visibility, write checks and complete references",
    ),
    t(
      "isolation",
      "packages/platform/bus/tests/nats.ts",
      "each project receives only its own wake on a shared subject",
    ),
    t(
      "isolation",
      "packages/features/gateway/tests/store.postgres.ts",
      "a run cannot read, cite or follow what belongs to another item or project",
    ),
  ]),
  entry("secret-pattern-stops-change", "A secret pattern in a change stops it", [
    t(
      "package",
      "packages/platform/scan/tests/scan.test.ts",
      "a gitleaks:allow comment in the input does not hide a token",
    ),
    t(
      "package",
      "packages/features/session/tests/push.test.ts",
      "scanner hits quarantine the full history and request containment even on storage failure",
    ),
  ]),
];
