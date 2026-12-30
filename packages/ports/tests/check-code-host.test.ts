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
  // Why: an agent can copy the example and check it with all four honest gaps under the locked runner.
  it("passes the guide example and reports its gaps on one line", async () => {
    const run = await checkHost(openExample);
    expect(run.status, run.output).toBe(0);
    expect(run.output).toBe("Declared code host gaps: branchProtection, hostChecks, mergeQueue, repoVisibility.\n");
  });

  // Why: a gap declaration cannot be used to pass by inventing the missing answer.
  it.each(wrongAnswers)("refuses a made-up answer for %s", async (_name, diagnostic, patch) => {
    const run = await checkHost(async (canary) => {
      const standIn = await openExample(canary);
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
