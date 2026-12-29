import { describe, expect, it } from "bun:test";
import type { ApprovalScope, ApprovalStepScope, PolicyApprovalRequest } from "@acharapakha/factory-contracts";
import { approvalScopeDigest, digest, stepScopeDigest } from "@acharapakha/factory-contracts/digest";
import type { Instant } from "@acharapakha/factory-contracts/kernel";
import { answerAutomatically, approvalActivities } from "@acharapakha/factory-features/human-desk/activities";
import { approvalApi, publicationApprovalHolds } from "@acharapakha/factory-features/human-desk/api";
import type { ProjectContext, Reads } from "@acharapakha/factory-platform-db";

const publish = ["git_push", "open_pr"];

function pendingApproval() {
  const scope = { projectId: "project", itemId: "item" } as PolicyApprovalRequest["scope"];
  const ctx: ProjectContext = { projectId: scope.projectId };
  const mark = { hits: [] };
  const bundle = {
    labels: { untrusted: false, sensitive: false, uSources: [], sSources: [] },
    items: [{ ref: { kind: "critical_mark" }, digest: digest(mark) }],
  };
  const stored = {
    state: { tag: "pending", scope: { kind: "gate", approvalId: "gate" } as ApprovalScope },
    waiter: { kind: "item", itemId: scope.itemId },
    bundle,
    bindingDigest: "",
  };
  const calls: string[] = [];
  let available = false;
  const readApproval = async () => stored as unknown as Awaited<ReturnType<Reads["approval"]>>;
  const read = {
    approval: async () => {
      calls.push("approval");
      return readApproval();
    },
    shipRecord: async () => null,
    effect: async () =>
      available ? { bindingDigest: stored.bindingDigest, body: { source: { published: { privatePaths: [] } } } } : null,
    item: async () => {
      calls.push("review");
      return null;
    },
    shipRecords: async () => {
      if (available) return [{ mark }];
      calls.push("rule");
      throw new Error("unavailable");
    },
    openQuestions: async () => [],
  } as unknown as Reads;
  return {
    ctx,
    scope,
    bundle,
    stored,
    calls,
    readApproval,
    readTogether: <T>(_ctx: ProjectContext, work: (read: Reads) => Promise<T>) => work(read),
    makeAvailable() {
      available = true;
      stored.bindingDigest = digest("binding");
    },
  };
}

describe("publication rule", () => {
  for (const [name, actions, rules, allowed] of [
    ["open", publish, [], true],
    ["old source without a path search", publish, [], false],
    ["changed binding", publish, [], false],
    ["update despite merge concerns", ["git_push", "update_pr"], ["sent_back", "owner_answer", "open_finding"], true],
    ["outside effect", publish, ["outside_effect"], false],
    ["withdrawal carried by the mark", publish, ["taken_back"], false],
    ["uncertain history", publish, ["earlier_answer_unknown"], false],
    ["sensitive", publish, [], false],
    ["revoked after approval", publish, [], false],
    ["missing bundle", publish, [], false],
    ["unreadable mark", publish, [], false],
    ["changed mark", publish, [], false],
    ["later question", publish, [], false],
    ["mixed", ["git_push", "merge"], [], false],
    ["merge", ["merge"], [], false],
    ["three steps", [...publish, "merge"], [], false],
    ["reversed", ["open_pr", "git_push"], [], false],
  ] as const) {
    it(`publication rule reads the stored scope and evidence for ${name}`, async () => {
      const mark = { hits: rules.map((rule) => ({ rule, reason: "Check.", subjects: ["change"], subjectCount: 1 })) };
      const published = { ticketNamed: [], ...(name !== "old source without a path search" && { privatePaths: [] }) };
      const read = {
        effect: async () => ({ bindingDigest: digest("binding"), body: { source: { published } } }),
        shipRecords: async () => [{ mark: name === "unreadable mark" ? {} : mark }],
        openQuestions: async () => (name === "later question" ? ["question"] : []),
      } as unknown as Reads;
      const sensitive = name === "sensitive";
      const stored = {
        bindingDigest: digest(name === "changed binding" ? "earlier" : "binding"),
        waiter: { kind: "item", itemId: "item" },
        state: {
          ...(name === "revoked after approval" ? { tag: "voided", cause: "revoked" } : { tag: "pending" }),
          scope: { kind: "gate", approvalId: "gate", steps: actions.map((action) => ({ action, operationKey: "op" })) },
        },
        bundle:
          name === "missing bundle"
            ? null
            : {
                labels: { untrusted: false, sensitive, uSources: [], sSources: sensitive ? ["private"] : [] },
                items: [{ ref: { kind: "critical_mark" }, digest: digest(name === "changed mark" ? "earlier" : mark) }],
              },
      } as unknown as NonNullable<Awaited<ReturnType<Reads["approval"]>>>;
      expect(await publicationApprovalHolds(read, stored)).toBe(allowed);
    });
  }

  it("a failed publication decision leaves the request pending even if reporting fails", async () => {
    const fail = async () => {
      throw new Error("unavailable");
    };
    const report = () => {
      throw new Error("offline");
    };
    let writes = 0;
    const store = async () => {
      writes++;
    };
    expect(await answerAutomatically({ report }, "gate", "publication rule", fail, store)).toBe("failed");
    expect(writes).toBe(0);
    expect(await answerAutomatically({ report }, "gate", "publication rule", async () => true, fail)).toBe("failed");
  });

  it("the API refuses a program calling itself publication-rule before consulting program eligibility", async () => {
    const f = pendingApproval();
    const owner = { kind: "human", actorId: "owner", instanceId: "local" } as const;
    const actor = {
      kind: "client",
      actorId: "client",
      instanceId: "local",
      onBehalfOf: "owner",
      via: "publication-rule",
    } as const;
    const caller = {
      projectId: f.ctx.projectId,
      principal: {
        kind: "client",
        actor,
        origin: "connector",
        verifiedOwnerChannel: false,
        principalScopeId: "client",
        sessionId: "session",
        accountId: "owner",
        clientId: "client",
      },
    } as const;
    const api = approvalApi({
      owner,
      passthrough: () => true,
      criticalPaths: () => [],
      approvalCode: () => false,
      stepUp: async () => null,
      servingBuild: "test",
      resolve: async () => ({ ok: true, value: f.ctx }),
      store: { isOwner: () => false, readApproval: f.readApproval, readTogether: f.readTogether },
    });
    const answer = await api.decide(caller, "gate", {
      commandId: "approve" as Parameters<typeof api.decide>[2]["commandId"],
      schemaId: "urn:factory:human-desk:SubmitApprovalDecision:1",
      payload: { decision: "approve", expectedDigest: digest("scope") },
    });
    expect(answer).toStrictEqual({ ok: false, error: "access_denied" });
    expect(f.calls).toStrictEqual([]);
  });

  it("only publication tries the rule and a failure waits for a repeat instead of asking the review", async () => {
    const f = pendingApproval();
    const actor = { kind: "service", instanceId: "local", actorId: "worker" } as const;
    const [activity] = approvalActivities({
      context: async () => f.ctx,
      actor,
      servingBuild: "test",
      clock: { now: () => 1 as Instant },
      reviewApproval: { criticalPaths: [] },
      report: (line) => f.calls.push(line.includes("publication rule") ? "reported" : line),
      store: {
        readTogether: f.readTogether,
        recordApproval: async (_, request) => {
          f.calls.push(request.operation);
          throw new Error("unknown outcome");
        },
      },
    });
    const evidenceDigest = digest(f.bundle);
    async function request(actions: readonly string[]) {
      const steps = actions.map((action) => {
        const step: Omit<ApprovalStepScope, "stepScopeDigest"> = {
          operationKey: "op",
          stepId: action,
          action,
          targetRef: { system: "host", object: "repo", revision: "base" },
          audience: digest("audience"),
          finalRepresentationDigest: digest(action),
          artifactRevision: "head",
          conditions:
            action === "merge"
              ? [
                  { variant: "base_precondition", parameters: { base: "base" } },
                  { variant: "ci_green", parameters: { head: "head" } },
                ]
              : [],
          evidenceDigest,
          maximumInvocations: 1,
        };
        return { ...step, stepScopeDigest: stepScopeDigest(step) };
      });
      const gate: Omit<ApprovalScope, "scopeDigest"> = {
        approvalId: "gate",
        kind: "gate",
        riskTier: "T3",
        approverEligibilityRef: "owner",
        actorRef: actor,
        policyRevision: "one",
        evidenceRefs: [],
        evidenceDigest,
        steps,
      };
      const approvalScope = { ...gate, scopeDigest: approvalScopeDigest(gate) };
      f.stored.state.scope = approvalScope;
      const ref = await activity.run({
        variant: "open",
        scope: f.scope,
        authorizationRef: "assessment",
        proposalRef: "op",
        approvalScope,
      });
      expect(ref.state).toBe("pending");
      expect(f.calls.splice(0, 2)).toStrictEqual(["approval", "approval"]);
      return f.calls.splice(0);
    }
    expect(await request(publish)).toStrictEqual(["rule", "reported"]);
    for (const actions of [["git_push", "merge"], ["merge"], [...publish, "merge"], ["open_pr", "git_push"]])
      expect(await request(actions)).toStrictEqual(["review"]);
    f.makeAvailable();
    expect(await request(publish)).toStrictEqual(["approval.publication", "reported"]);
    expect(await request(publish)).toStrictEqual(["approval.publication", "reported"]);
  });
});
