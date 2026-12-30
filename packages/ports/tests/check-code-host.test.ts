import { describe, expect, it } from "bun:test";
import { basename, join } from "node:path";
import type { OpenCodeHost } from "@acharapakha/factory-ports/code-host/conformance";
import { open as openExample } from "../guide/code-host/conformance.ts";
import * as entry from "../guide/code-host/index.ts";
import { check } from "./fixtures/check-connector.ts";

const folder = join(import.meta.dirname, "../guide/code-host");

function checkHost(open: OpenCodeHost) {
  return check("code-host", folder, (file) => (basename(file) === "index.ts" ? entry : { open }));
}

type Host = Awaited<ReturnType<OpenCodeHost>>["host"];

const noChecks = (headSha: string) => ({
  headSha,
  overall: "none" as const,
  entries: [] as const,
  awaited: "ci_never_started",
});

const openWithoutHostChecks: OpenCodeHost = async (canary) => {
  const standIn = await openExample(canary);
  const { host } = standIn;
  return {
    ...standIn,
    gaps: { ...standIn.gaps, hostChecks: true },
    setChecksOnSha: async () => {},
    host: {
      ...host,
      async liveFacts(target) {
        const result = await host.liveFacts(target);
        return result.ok && target.headSha
          ? {
              ok: true,
              value: { ...result.value, checks_on_head: { status: "known", checks: noChecks(target.headSha) } },
            }
          : result;
      },
      async getChecks(repo, headSha, requiredChecks, baseBranch) {
        const result = await host.getChecks(repo, headSha, requiredChecks, baseBranch);
        return result.ok ? { ok: true, value: noChecks(headSha) } : result;
      },
    },
  };
};

const wrongAnswers: readonly [name: string, diagnostic: string, patch: (host: Host) => Partial<Host>][] = [
  [
    "merge queue",
    "queue enabled",
    (host) => ({
      async readQueue(input) {
        const result = await host.readQueue(input);
        return result.ok ? { ok: true, value: { ...result.value, enabled: true } } : result;
      },
    }),
  ],
  [
    "host checks",
    "getChecks with no host checks",
    () => ({
      async getChecks(_repo, headSha) {
        return { ok: true, value: { headSha, overall: "green", entries: [] } };
      },
    }),
  ],
  [
    "branch protection",
    "branch protection",
    (host) => ({
      async liveFacts(target) {
        const result = await host.liveFacts(target);
        return result.ok
          ? {
              ok: true,
              value: {
                ...result.value,
                branch_protection: {
                  status: "known",
                  branch: target.branch,
                  protected: false,
                  requiredStatusChecks: [],
                  strictRequiredStatusChecks: false,
                  requirePullRequest: false,
                  requireCodeOwnerReviews: false,
                  bypassActorIds: [],
                },
              },
            }
          : result;
      },
    }),
  ],
  [
    "visibility",
    "repository visibility",
    (host) => ({
      async liveFacts(target) {
        const result = await host.liveFacts(target);
        return result.ok
          ? {
              ok: true,
              value: {
                ...result.value,
                repo_visibility: {
                  status: "known",
                  visibility: "public",
                  ownerType: "Organization",
                  defaultBranch: "main",
                },
              },
            }
          : result;
      },
    }),
  ],
];

describe("check a code host", () => {
  // Why: an agent can copy the example and check it with honest gaps under the locked runner.
  it("passes the guide example and reports its gaps on one line", async () => {
    const run = await checkHost(openExample);
    expect(run.status, run.output).toBe(0);
    expect(run.output).toBe("Declared code host gaps: branchProtection, mergeQueue, repoVisibility.\n");
  });

  // Why: a code host with no check API must still pass the locked check when it declares hostChecks honestly.
  it("passes a code host that honestly declares no host checks", async () => {
    const run = await checkHost(openWithoutHostChecks);
    expect(run.status, run.output).toBe(0);
    expect(run.output).toBe("Declared code host gaps: branchProtection, hostChecks, mergeQueue, repoVisibility.\n");
  });

  // Why: a gap declaration cannot be used to pass by inventing the missing answer.
  it.each(wrongAnswers)("refuses a made-up answer for %s", async (name, diagnostic, patch) => {
    const openBase = name === "host checks" ? openWithoutHostChecks : openExample;
    const run = await checkHost(async (canary) => {
      const standIn = await openBase(canary);
      return { ...standIn, host: { ...standIn.host, ...patch(standIn.host) } };
    });
    expect(run.status).toBe(1);
    expect(run.output).toContain(diagnostic);
  });

  // Why: the checker must reject a leaked login without repeating the value in its diagnostics.
  it("rejects a secret in a failed push result", async () => {
    let token = "";
    const run = await checkHost(async (canary) => {
      token = canary;
      const standIn = await openExample(canary);
      const { host } = standIn;
      return {
        ...standIn,
        host: {
          ...host,
          async pushBranch(input) {
            const result = await host.pushBranch(input);
            return !result.ok && result.error.kind === "precondition_failed"
              ? { ok: false, error: { ...result.error, reason: canary } }
              : result;
          },
        },
      };
    });
    expect(run.status).toBe(1);
    expect(run.output).toContain("returned value or error: expected 'no secret value'");
    expect(run.output).not.toContain(token);
  });

  it("rejects a secret in the authenticated enqueue failure", async () => {
    let token = "";
    const run = await checkHost(async (canary) => {
      token = canary;
      const standIn = await openExample(canary);
      const { host, nextSha } = standIn;
      const readLogin = async () => canary;
      const entry = {
        id: "entry-1",
        state: "queued" as const,
        position: 1,
        enqueuedAt: "2026-01-01T00:00:00Z",
        headSha: nextSha,
        groupBaseSha: null,
        groupHeadSha: null,
      };
      let waiting = false;
      return {
        ...standIn,
        gaps: { branchProtection: true, repoVisibility: true },
        host: {
          ...host,
          async readQueue(input) {
            const result = await host.readQueue(input);
            if (!result.ok) return result;
            const current = waiting
              ? { ...result.value.current, status: "waiting" as const, entry }
              : result.value.current;
            return { ok: true, value: { ...result.value, current, enabled: true } };
          },
          async enqueuePr(input) {
            if (input.mergePolicy === "forbidden")
              return { ok: false, error: { kind: "policy_violation", rule: "merge_policy", reason: "Forbidden" } };
            const login = await readLogin();
            if (input.expectedHeadSha !== nextSha)
              return {
                ok: false,
                error: {
                  kind: "conflict",
                  resource: "merge",
                  reason: login,
                },
              };
            waiting = true;
            return { ok: true, value: entry };
          },
          async dequeuePr(input) {
            if (!input.entryId)
              return { ok: false, error: { kind: "invalid_spec", field: "entryId", reason: "Missing entry ID" } };
            const result = await host.readQueue(input);
            if (!result.ok) return result;
            waiting = false;
            return { ok: true, value: result.value.current };
          },
        },
      };
    });
    expect(run.status).toBe(1);
    expect(run.output).toContain(
      "readQueue reports the current merge target and honors the queue declaration — returned value or error",
    );
    expect(run.output).not.toContain(token);
  });

  // Why: mirror can disclose its login in fetch output on success or in the error on failure.
  it.each([
    ["success", "captured output"],
    ["failure", "returned value or error"],
  ])("rejects a mirror login leak on %s", async (when, diagnostic) => {
    let token = "";
    const run = await checkHost(async (canary) => {
      token = canary;
      const standIn = await openExample(canary);
      const { host } = standIn;
      return {
        ...standIn,
        host: {
          ...host,
          async mirrorRepository(input) {
            const result = await host.mirrorRepository(input);
            if (result.ok && when === "success") process.stderr.write(canary);
            if (!result.ok && when === "failure") return { ok: false, error: { ...result.error, reason: canary } };
            return result;
          },
        },
      };
    });
    expect(run.status).toBe(1);
    expect(run.output).toContain(
      `mirrorRepository reports the fetched revision and fails on a missing branch — ${diagnostic}`,
    );
    expect(run.output).not.toContain(token);
  });

  // Why: neither the merge probe nor the queue read can treat a speculative commit as a completed merge.
  it("rejects false merge claims for a closed unmerged pull request in both reads", async () => {
    const run = await checkHost(async (canary) => {
      const standIn = await openExample(canary);
      const { host } = standIn;
      let closedUnmerged = false;
      let matching: Awaited<ReturnType<Host["probeMerge"]>> | undefined;
      return {
        ...standIn,
        async mutateRemotePr(prNumber, patch) {
          await standIn.mutateRemotePr(prNumber, patch);
          if (patch.merged === false) closedUnmerged = true;
        },
        host: {
          ...host,
          async probeMerge(input) {
            if (closedUnmerged && matching) return matching;
            const result = await host.probeMerge(input);
            if (result.ok && result.result.variant === "present_matching") matching = result;
            return result;
          },
          async readQueue(input) {
            const result = await host.readQueue(input);
            if (!closedUnmerged || !result.ok) return result;
            const current = { ...result.value.current, status: "merged" as const, mergeCommitSha: standIn.thirdSha };
            return { ok: true, value: { ...result.value, current } };
          },
        },
      };
    });
    expect(run.status).toBe(1);
    expect(run.output).toContain("merge proof for a closed unmerged pull request");
    expect(run.output).toContain("queue status for a closed unmerged pull request");
  });

  // Why: silently substituting the current head can merge a commit the owner never approved.
  it("rejects a merge of a different head than the one approved", async () => {
    const run = await checkHost(async (canary) => {
      const standIn = await openExample(canary);
      const { host } = standIn;
      return {
        ...standIn,
        host: {
          ...host,
          async mergePr(input) {
            const live = await host.liveFacts({ repo: input.repo, branch: input.headRef, effectClass: "merge" });
            const ref = live.ok ? live.value.ref_state : undefined;
            return host.mergePr(
              ref?.status === "known" && ref.state === "present" ? { ...input, expectedHeadSha: ref.sha } : input,
            );
          },
        },
      };
    });
    expect(run.status).toBe(1);
    expect(run.output).toContain("mergePr pins the head");
  });

  // Why: writing the same SHA a second time can trigger downstream effects even when read-back is unchanged.
  it("rejects replaying the push after its reply is lost", async () => {
    const run = await checkHost(async (canary) => {
      const standIn = await openExample(canary);
      const { host } = standIn;
      return {
        ...standIn,
        host: {
          ...host,
          async pushBranch(input) {
            const first = await host.pushBranch(input);
            if (!first.ok && first.error.kind === "ambiguous")
              await host.pushBranch({ ...input, expectedOldSha: input.headSha });
            return first;
          },
        },
      };
    });
    expect(run.status).toBe(1);
    expect(run.output).toContain("remote pushes after a lost reply: expected 1, got 2");
  });
});
