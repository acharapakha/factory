// The ship stage of WorkItemWorkflow, from its plan to the recorded merge. In a file and so a process of its own: the
// SDK keeps memory for every worker, and one process has not enough for all tests of the workflow.

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import type { ReleaseRevoked, TransitionRecordRequest } from "@acharapakha/factory-contracts";
import { ApplicationFailure } from "@temporalio/workflow";
import type { WorkItemSnapshot } from "../src/workflows/index.ts";
import type { Fakes } from "./contract-checks.ts";
import {
  ACCEPTED,
  AT,
  approvalScope,
  DIGEST,
  type Item,
  Lab,
  OTHER_DIGEST,
  PROJECT,
  SHIP,
  STEP_DIGESTS,
  shipPlan,
  shippedType,
  stage,
  targetOf,
  task,
} from "./harness.ts";

const running = (count: number) => (state: WorkItemSnapshot) => state.heldTurnSlots === count;
const approvalPending = (state: WorkItemSnapshot) => state.approval?.state === "pending";

const records = (item: Item) => item.inputs("pipeline.recordTransition.v1") as TransitionRecordRequest[];

const revocation: ReleaseRevoked = {
  revocationId: "revo-1",
  componentDigest: DIGEST,
  scope: { projectId: PROJECT },
  effectiveAt: AT,
  affectedManifestRefs: ["rt-1"],
};

describe("the ship stage", () => {
  let lab: Lab;
  before(async () => {
    lab = await Lab.open();
  });
  after(() => lab.env.teardown());

  const stagePlans = { build: stage(task("t1")), ship: SHIP };

  // Why: the whole path to delivery: only the matching approval opens dispatch, each step is probed, and the
  // acceptance is stored. The waits before it prove what does not count as an approval.
  test("delivers after the matching approval, one probe a step and a stored acceptance", async () => {
    await lab.item({ stagePlans }, {}, async (item) => {
      await item.until("approval pending", approvalPending);
      await item.resolveApproval("approved", { approvalId: "appr-other" });
      await item.resolveApproval("approved", { scopeDigest: OTHER_DIGEST });
      await assert.rejects(item.command({ variant: "approve", approvalId: "appr-1" }));
      await item.sleep("2 days");
      const waiting = await item.state();
      assert.equal(waiting.approval?.state, "pending");
      assert.equal(waiting.heldTurnSlots, 0);
      assert.equal(item.inputs("effect.dispatch.v1").length, 0);
      await item.resolveApproval("approved");
      assert.equal((await item.result()).item.tag, "closed");
      const effects = item.calls.map(({ name }) => name).filter((name) => /^(effect|gate|approval)\./.test(name));
      assert.deepEqual(effects, [
        "gate.planShip.v1",
        "effect.propose.v1",
        "gate.assess.v1",
        "approval.request.v1",
        "effect.dispatch.v1",
        "effect.probe.v1",
        "effect.dispatch.v1",
        "effect.probe.v1",
        "effect.dispatch.v1",
        "effect.probe.v1",
        "gate.recordAccepted.v1",
      ]);
      const approvals = (item.inputs("effect.dispatch.v1") as { approval: unknown }[]).map((d) => d.approval);
      const digests = Object.values(STEP_DIGESTS);
      assert.deepEqual(
        approvals,
        digests.map((stepScopeDigest) => ({ approvalId: "appr-1", stepScopeDigest })),
      );
    });
  });

  // Why: when the base moves the approval is void; the gate must be asked again and only the new one counts.
  test("a void before dispatch goes back to the gate with the old approval named", async () => {
    await lab.item({ stagePlans }, {}, async (item) => {
      await item.until("approval pending", approvalPending);
      await item.resolveApproval("voided", { voidCause: "target_changed" });
      await item.until("next approval", ({ approval }) => approval?.approvalId === "appr-1-next");
      await item.resolveApproval("approved");
      assert.equal(item.inputs("effect.dispatch.v1").length, 0);
      await item.resolveApproval("approved", { approvalId: "appr-1-next" });
      assert.equal((await item.result()).item.tag, "closed");
    });
  });

  // Why: the broker can see a withdrawal before the workflow hears of it. The change must come back as a new question.
  test("an approval taken back right before the first step is asked for again", async () => {
    let refusals = 0;
    const dispatch: Fakes["effect.dispatch.v1"] = async (request) => {
      const { operationId, stepId, approval } = request;
      if (approval?.approvalId !== "appr-1")
        return { operationId, stepId, receiptState: "observed", observationRefs: [] };
      refusals += 1;
      return { operationId, stepId, receiptState: "denied", observationRefs: [], recoveryRef: "approval_withdrawn" };
    };
    await lab.item({ stagePlans: { ship: SHIP } }, { "effect.dispatch.v1": dispatch }, async (item) => {
      await item.until("approval pending", approvalPending);
      await item.resolveApproval("approved");
      await item.until("refused", () => refusals === 1);
      await item.resolveApproval("voided", { voidCause: "revoked" });
      await item.until("asked again", ({ approval }) => approval?.approvalId === "appr-1-next");
      await item.resolveApproval("approved", { approvalId: "appr-1-next" });
      assert.equal((await item.result()).item.tag, "closed");
      assert.equal(refusals, 1);
    });
  });

  // Why: a gate assessed on a revoked runtime proves nothing. Its approval must not ship the item.
  test("a revocation while the owner decides drops the approval and asks again", async () => {
    const stages = { ship: SHIP };
    await lab.item({ stagePlans: stages }, {}, async (item) => {
      await item.until("approval pending", approvalPending);
      await item.signal("pipeline.runtimeRevoked.v1", revocation);
      await item.until("asked again", ({ approval }) => approval?.approvalId === "appr-1-next");
      assert.equal(item.inputs("releases.resolveRuntime.v1").length, 2);
      await item.resolveApproval("approved");
      assert.equal((await item.state()).approval?.state, "pending");
      await item.resolveApproval("approved", { approvalId: "appr-1-next" });
      assert.equal((await item.result()).item.tag, "closed");
    });
  });

  // Why: the contract only bars the last approval. An older void one must not come back to life either.
  test("an approval that was void once is never asked for again", async () => {
    const ids = ["appr-1", "appr-2", "appr-1"];
    const assess = async () =>
      ({
        variant: "owner_required",
        assessmentRef: "assess-1",
        reasons: ["one_way_door"],
        approvalScope: approvalScope(ids.shift() ?? "appr-9"),
      }) as const;
    await lab.item({ stagePlans: { ship: SHIP } }, { "gate.assess.v1": assess as never }, async (item) => {
      for (const approvalId of ["appr-1", "appr-2"]) {
        await item.until("pending", ({ approval }) => approval?.approvalId === approvalId);
        await item.resolveApproval("voided", { approvalId, voidCause: "target_changed" });
      }
      assert.equal((await item.result()).lastEscalation, "approval_reused");
    });
  });

  /**
   * A repository with its broker and gate. A test commits to it and moves its base; `ci` is what each ask for the
   * merge finds, the last one for good. An attempt has one answer, `lose` drops that many answers of a step.
   */
  const codeHost = (ci: readonly ("pending" | "green" | "red")[], lose: Record<string, number> = {}) => {
    const host = { head: 1, base: 1, sent: [] as string[], checks: [...ci], lose };
    const answers = new Map<string, "observed" | "proposed" | "denied">();
    const approvals = new Map<string, string>();
    const denied = new Map<string, "ci_failed" | "head_moved">();
    let probes = 0;
    const plannedOn = () => (host.base === 1 ? `${host.head}` : `${host.head}.${host.base}`);
    const merge = (operationKey: string) => {
      if (operationKey !== `op-key-${plannedOn()}`) {
        denied.set(operationKey, "head_moved");
        return "denied";
      }
      const check = host.checks.length > 1 ? host.checks.shift() : host.checks[0];
      if (check === "red") denied.set(operationKey, "ci_failed");
      return check === "pending" ? "proposed" : check === "red" ? "denied" : "observed";
    };
    const fakes: Fakes = {
      "gate.planShip.v1": async (request) => shipPlan(request, plannedOn()),
      "approval.request.v1": async (request) => {
        assert.ok(request.variant === "open");
        const { approvalId, scopeDigest, steps } = request.approvalScope;
        approvals.set(approvalId, steps[0]?.operationKey ?? "");
        return { approvalId, scopeDigest, state: "pending" };
      },
      "effect.dispatch.v1": async ({ operationId, operationKey, stepId, dispatchAttemptId, approval }) => {
        let receiptState = answers.get(dispatchAttemptId);
        if (receiptState === undefined) {
          const covered = approval?.stepScopeDigest === STEP_DIGESTS[stepId];
          if (!approval || !covered || approvals.get(approval.approvalId) !== operationKey) receiptState = "denied";
          else receiptState = stepId === "merge" ? merge(operationKey) : "observed";
          if (receiptState === "observed") host.sent.push(`${operationKey} ${stepId}`);
          answers.set(dispatchAttemptId, receiptState);
        }
        if ((host.lose[stepId] ?? 0) > 0) {
          host.lose[stepId] = (host.lose[stepId] ?? 0) - 1;
          throw new Error("connection lost");
        }
        return { operationId, stepId, receiptState, observationRefs: [] };
      },
      "effect.probe.v1": async ({ stepId }) => {
        probes += 1;
        assert.ok(
          host.sent.some((sent) => sent.endsWith(` ${stepId}`)),
          "only a sent step is probed",
        );
        return { variant: "present_matching", targetRef: targetOf(stepId), evidenceRef: `ev-${probes}` };
      },
      "gate.assess.v1": async ({ operationKey, previousApprovalId }) => {
        const assessmentRef = `assess-${operationKey}`;
        const reasonCode = denied.get(operationKey);
        if (reasonCode !== undefined) return { variant: "failed", assessmentRef, reasonCode } as const;
        const approvalId = previousApprovalId ? `${previousApprovalId}-next` : operationKey.replace("op-key", "appr");
        const scope = approvalScope(approvalId, undefined, operationKey);
        return { variant: "owner_required", assessmentRef, reasons: ["evidence_missing"], approvalScope: scope };
      },
    };
    return { host, fakes };
  };
  const awaitingCi = ({ shipPhase }: WorkItemSnapshot) => shipPhase === "awaiting_ci";
  const approve = async (item: Item, approvalId: string) => {
    await item.until(`${approvalId} pending`, (s) => approvalPending(s) && s.approval?.approvalId === approvalId);
    await item.resolveApproval("approved", { approvalId });
  };
  const PREPARED = ["op-key-1 push", "op-key-1 pr"];
  const MERGED = [...PREPARED, "op-key-1 merge"];

  // Why: a lost answer says nothing about the step. Asking with the same attempt ID gets the recorded answer; a new
  // ID could send twice, and a probe of a merge that waits for CI would never find anything.
  test("a dispatch whose answer is lost is asked again as the same attempt", async () => {
    const { host, fakes } = codeHost(["pending", "green"], { push: 1, merge: 2 });
    await lab.item({ stagePlans }, fakes, async (item) => {
      await approve(item, "appr-1");
      assert.equal((await item.result()).item.tag, "closed");
      assert.deepEqual(host.sent, MERGED);
      const asks = item.inputs("effect.dispatch.v1") as { stepId: string; dispatchAttemptId: string }[];
      const attempts = (stepId: string) =>
        asks.filter((ask) => ask.stepId === stepId).map(({ dispatchAttemptId }) => dispatchAttemptId);
      assert.deepEqual([attempts("push").length, new Set(attempts("push")).size], [2, 1]);
      assert.deepEqual([attempts("merge").length, new Set(attempts("merge")).size], [4, 2]);
    });
  });

  // Why: the database can be gone for a while just when the merge is done. The item must not end before GitHub is asked.
  test("a merge whose answers get lost for an hour is still found", async () => {
    const { host, fakes } = codeHost(["green"], { merge: 60 });
    await lab.item({ stagePlans }, fakes, async (item) => {
      await approve(item, "appr-1");
      assert.equal((await item.result()).item.tag, "closed");
      assert.deepEqual(host.sent, MERGED);
    });
  });

  // Why: an unclear step is settled only by evidence. A probe answer that got lost must not make the next one useless,
  // so the reconciliation names the evidence that did arrive.
  test("an unclear step is reconciled with the evidence that arrived, after lost and empty probes", async () => {
    const { host, fakes } = codeHost(["green"]);
    const { "effect.dispatch.v1": dispatch, "effect.probe.v1": probe } = fakes;
    assert.ok(dispatch && probe);
    let probed = 0;
    const unclear: Fakes = {
      ...fakes,
      "effect.dispatch.v1": async (request) => {
        const answer = await dispatch(request);
        return request.stepId === "push" ? { ...answer, receiptState: "uncertain" } : answer;
      },
      "effect.probe.v1": async (request) => {
        const answer = await probe(request);
        probed += 1;
        if (probed === 1) return { code: "unavailable", retryable: true };
        if (probed < 8) throw new Error("connection lost");
        return answer;
      },
    };
    await lab.item({ stagePlans }, unclear, async (item) => {
      await approve(item, "appr-1");
      assert.equal((await item.result()).item.tag, "closed");
      assert.deepEqual(host.sent, MERGED);
      const evidence = (item.inputs("effect.reconcile.v1") as { probeEvidenceRef: string }[]).map(
        ({ probeEvidenceRef }) => probeEvidenceRef,
      );
      assert.deepEqual(evidence, ["ev-8"]);
    });
  });

  // Why: CI starts only once the pull request is open. Its wait must neither end the item nor send anything twice,
  // also when the approval is reported again meanwhile, and the owner must see what is waited for and how long.
  test("the merge waits for CI under the same approval and is sent once", async () => {
    const { host, fakes } = codeHost(["pending", "pending", "pending", "green"]);
    await lab.item({ stagePlans }, fakes, async (item) => {
      await approve(item, "appr-1");
      const { ciWaitUntil } = await item.until("waiting for CI", awaitingCi);
      const now = await item.now();
      assert.ok(ciWaitUntil !== null && ciWaitUntil > now && ciWaitUntil <= now + 2 * 60 * 60_000);
      await item.resolveApproval("approved");
      await item.resolveApproval("approved");
      await item.resolveApproval("denied");
      assert.equal((await item.result()).item.tag, "closed");
      assert.deepEqual(host.sent, MERGED);
      const asks = item.inputs("effect.dispatch.v1") as { dispatchAttemptId: string }[];
      assert.equal(new Set(asks.map(({ dispatchAttemptId }) => dispatchAttemptId)).size, 6);
      assert.equal(item.inputs("approval.request.v1").length, 1);
      assert.equal((await item.state()).ciWaitUntil, null);
    });
  });

  // Why: a work type may send the item back to work. The old approval must then ship nothing: the new commit is
  // planned under a new key and approved again.
  test("after red CI a new commit needs a new approval", async () => {
    const { host, fakes } = codeHost(["pending", "red", "green"]);
    const held = { build: stage(task("t1", "held")), ship: SHIP };
    await lab.item({ stagePlans: held }, fakes, async (item) => {
      await item.until("building", running(1));
      await item.finishRun("t1");
      await approve(item, "appr-1");
      await item.until("waiting for CI", awaitingCi);
      await item.sleep("1 minute");
      await item.until("building again", running(1));
      host.head = 2;
      await item.finishRun("t1");
      await item.until("asked again", (s) => approvalPending(s) && s.approval?.approvalId === "appr-2");
      await item.resolveApproval("approved");
      assert.deepEqual(host.sent, PREPARED);
      await item.resolveApproval("approved", { approvalId: "appr-2" });
      assert.equal((await item.result()).item.tag, "closed");
      assert.deepEqual(host.sent, [...PREPARED, "op-key-2 push", "op-key-2 pr", "op-key-2 merge"]);
    });
  });

  // Why: the same commit on another base is another merge, so the approval of the first must not carry it.
  test("a base that moved before anything was sent needs a new operation and approval", async () => {
    const { host, fakes } = codeHost(["green"]);
    await lab.item({ stagePlans }, fakes, async (item) => {
      await item.until("approval pending", approvalPending);
      host.base = 2;
      await item.resolveApproval("voided", { voidCause: "target_changed" });
      await item.until("asked again", (s) => approvalPending(s) && s.approval?.approvalId === "appr-1.2");
      await item.resolveApproval("approved");
      assert.deepEqual(host.sent, []);
      await item.resolveApproval("approved", { approvalId: "appr-1.2" });
      assert.equal((await item.result()).item.tag, "closed");
      assert.deepEqual(host.sent, ["op-key-1.2 push", "op-key-1.2 pr", "op-key-1.2 merge"]);
    });
  });

  // Why: this is the type real tickets run with. Whatever makes the approved change unfit must end the item with
  // that exact reason, never merge, and never start a run that isn't told what was wrong.
  describe("the shipped type without a validator", () => {
    const { entry, stagePlans } = shippedType("ticket-first");
    const given = { stagePlans, workDefinition: entry.definition };
    const endsWith = async (item: Item, reason: string) => {
      const { item: end, lastEscalation } = await item.result();
      assert.partialDeepStrictEqual(end, { tag: "failed", reasonRef: reason });
      assert.equal(lastEscalation, reason);
      // The owner reads the stored end, not the workflow.
      assert.partialDeepStrictEqual(records(item).at(-1), { toState: "failed", reasonRef: reason });
      assert.equal((await item.runStarts()).length, 1);
    };

    test("ships after approval and green CI", async () => {
      const { host, fakes } = codeHost(["pending", "green"]);
      await lab.item(given, fakes, async (item) => {
        await approve(item, "appr-1");
        assert.equal((await item.result()).item.tag, "closed");
        assert.deepEqual(host.sent, MERGED);
        // The wait is stored when it begins and gone once the merge was sent, not only at the end.
        const waits = records(item).map(({ toState, ciWaitUntil }) => [toState, ciWaitUntil !== undefined]);
        assert.deepEqual(waits.slice(-4), [
          ["running", true],
          ["running", false],
          ["delivered", false],
          ["closed", false],
        ]);
      });
    });

    for (const [name, ci, reason] of [
      ["red CI", ["pending", "red"], "ci_failed"],
      ["CI that never ends", ["pending"], "ci_wait_exhausted"],
    ] as const) {
      test(`${name} ends it unmerged`, async () => {
        const { host, fakes } = codeHost(ci);
        await lab.item(given, fakes, async (item) => {
          await approve(item, "appr-1");
          await endsWith(item, reason);
          assert.deepEqual(host.sent, PREPARED);
          // Two steps, then the merge asked for at once and every minute, but not at the limit itself.
          if (reason === "ci_wait_exhausted") assert.equal(item.inputs("effect.dispatch.v1").length, 122);
          assert.equal(records(item).filter(({ ciWaitUntil }) => ciWaitUntil !== undefined).length, 1);
        });
      });
    }

    // Why: a check that is run again right after the denial is no longer red when the gate looks.
    test("a denial for a failed check ends it with the broker's reason, whatever the gate sees later", async () => {
      const { host, fakes } = codeHost(["green"]);
      const { "effect.dispatch.v1": dispatch } = fakes;
      assert.ok(dispatch);
      const denying: Fakes = {
        ...fakes,
        "effect.dispatch.v1": async (request) => {
          if (request.stepId !== "merge") return dispatch(request);
          const { operationId, stepId } = request;
          const recoveryRef = "ci_failed:unit_test";
          return { operationId, stepId, receiptState: "denied", recoveryRef, observationRefs: [] };
        },
      };
      await lab.item(given, denying, async (item) => {
        await approve(item, "appr-1");
        await endsWith(item, "ci_failed:unit_test");
        assert.deepEqual(host.sent, PREPARED);
      });
    });

    // Why: the owner has to change something else after each of them than after a refusal of the code host. The code of
    // the assessment would tell nothing about either.
    const nothing = { variant: "failed", assessmentRef: "assess-2", reasonCode: "inputs_unbound" } as const;
    const refused = () => Promise.reject(ApplicationFailure.nonRetryable("refused", "invalid_request"));
    for (const [reason, end, again] of [
      ["access_withdrawn", "access_withdrawn", async () => nothing],
      ["policy_changed", "policy_changed", async () => nothing],
      ["approval_outdated", "approval_outdated", async () => nothing],
      ["approval_outdated", "approval_outdated", refused],
      ["approval_outdated", "head_moved", async () => ({ ...nothing, reasonCode: "head_moved" }) as const],
      [undefined, "merge_refused", async () => nothing],
      [undefined, "gate_not_assessed", refused],
    ] as const) {
      const gate = again === refused ? "no assessment" : "an assessment";
      test(`a merge denied with ${reason ?? "no reason"} and ${gate} ends it as ${end}`, async () => {
        const { host, fakes } = codeHost(["green"]);
        const { "effect.dispatch.v1": dispatch, "gate.assess.v1": assess } = fakes;
        assert.ok(dispatch && assess);
        const denying: Fakes = {
          ...fakes,
          "effect.dispatch.v1": async (request) => {
            if (request.stepId !== "merge") return dispatch(request);
            const { operationId, stepId } = request;
            const recoveryRef = reason === undefined ? {} : { recoveryRef: reason };
            return { operationId, stepId, receiptState: "denied", ...recoveryRef, observationRefs: [] };
          },
          "gate.assess.v1": async (request) => (host.sent.length === 0 ? assess(request) : again()),
        };
        await lab.item(given, denying, async (item) => {
          await approve(item, "appr-1");
          await endsWith(item, end);
          assert.deepEqual(host.sent, PREPARED);
        });
      });
    }

    // A busy host says nothing about the change. The step goes out as soon as the host answers again.
    for (const [step, before] of [
      ["push", 0],
      ["pr", 1],
      ["merge", 2],
    ] as const) {
      for (const back of [true, false]) {
        test(`a host that can't be read before ${step} ${back ? "only delays it" : "ends it with that reason"}`, async () => {
          const { host, fakes } = codeHost(["green"]);
          const { "effect.dispatch.v1": dispatch } = fakes;
          assert.ok(dispatch);
          let asked = 0;
          const busy: Fakes = {
            ...fakes,
            "effect.dispatch.v1": async (request) => {
              if (request.stepId !== step || (back && ++asked > 3)) return dispatch(request);
              const { operationId, stepId } = request;
              const observationRefs: string[] = [];
              return { operationId, stepId, receiptState: "proposed", recoveryRef: "host_unreadable", observationRefs };
            },
          };
          await lab.item(given, busy, async (item) => {
            await approve(item, "appr-1");
            if (back) {
              assert.equal((await item.result()).item.tag, "closed");
              assert.equal(asked, 4);
              assert.equal(item.inputs("approval.request.v1").length, 1);
            } else await endsWith(item, "host_unreadable");
            assert.equal(host.sent.length, back ? 3 : before);
          });
        });
      }
    }

    // The same before the approval, and when the gate is asked why a merge was denied.
    for (const [name, ci] of [
      ["effect.propose.v1", "green"],
      ["gate.assess.v1", "green"],
      ["gate.assess.v1", "red"],
    ] as const) {
      for (const back of [true, false]) {
        const when = `during ${name}${ci === "red" ? " after a denial" : ""}`;
        test(`a host that can't be read ${when} ${back ? "only delays it" : "ends it with that reason"}`, async () => {
          const { host, fakes } = codeHost([ci]);
          let late = 0;
          const hiccup = () => {
            if ((ci === "red" && host.sent.length === 0) || (back && late >= 7)) return;
            late += 1;
            throw ApplicationFailure.nonRetryable("not now", "host_unreadable");
          };
          const { "gate.assess.v1": assess } = fakes;
          assert.ok(assess);
          const busy: Fakes = {
            ...fakes,
            "effect.propose.v1": async () => {
              if (name === "effect.propose.v1") hiccup();
              return { proposalId: "prop-1", operationId: "opn-1", disposition: "allowed", permittedNextSteps: [] };
            },
            "gate.assess.v1": async (request) => {
              if (name === "gate.assess.v1") hiccup();
              return assess(request);
            },
          };
          await lab.item(given, busy, async (item) => {
            // Seven hiccups take seven minutes before the approval is even asked for.
            if (back && ci === "green") await item.sleep("10 minutes");
            if (back || ci === "red") await approve(item, "appr-1");
            if (!back) await endsWith(item, "host_unreadable");
            else if (ci === "red") await endsWith(item, "ci_failed");
            else assert.equal((await item.result()).item.tag, "closed");
            assert.equal(item.inputs("approval.request.v1").length, back || ci === "red" ? 1 : 0);
            if (back) assert.equal(late, 7);
          });
        });
      }
    }

    // The owner must learn that CI never ran at all, but not when a check did appear and only was too slow.
    for (const appears of [false, true]) {
      test(`a commit ${appears ? "whose first check is late and slow" : "without any check"} ends it unmerged`, async () => {
        const { host, fakes } = codeHost(["pending"]);
        const { "effect.dispatch.v1": dispatch } = fakes;
        assert.ok(dispatch);
        let asked = 0;
        const silent: Fakes = {
          ...fakes,
          "effect.dispatch.v1": async (request) => {
            const answer = await dispatch(request);
            if (request.stepId !== "merge") return answer;
            asked += 1;
            return appears && asked > 1 ? answer : { ...answer, recoveryRef: "ci_never_started" };
          },
        };
        await lab.item(given, silent, async (item) => {
          await approve(item, "appr-1");
          await endsWith(item, appears ? "ci_wait_exhausted" : "ci_never_started");
          assert.equal(asked, 120);
          assert.deepEqual(host.sent, PREPARED);
        });
      });
    }

    for (const reported of [false, true]) {
      test(`a base branch that moved ends it unmerged, ${reported ? "at once when reported" : "at the next ask"}`, async () => {
        const { host, fakes } = codeHost(["pending", "green"]);
        await lab.item(given, fakes, async (item) => {
          await approve(item, "appr-1");
          await item.until("waiting for CI", awaitingCi);
          host.base = 2;
          if (reported) {
            await item.resolveApproval("voided", { voidCause: "target_changed" });
            // `until` lets no timer fire, so the void alone ended the wait.
            await item.until("over", (s) => s.item.tag === "failed");
          }
          await endsWith(item, "head_moved");
          assert.deepEqual(host.sent, PREPARED);
        });
      });
    }

    // Why: neither a wait nor another approval can help then, and "a step was refused" would tell the owner nothing.
    for (const [step, before] of [
      ["push", 0],
      ["pr", 1],
      ["merge", 2],
    ] as const) {
      test(`a target branch that moved before ${step} ends it with that reason`, async () => {
        const { host, fakes } = codeHost(["green"]);
        const { "effect.dispatch.v1": dispatch } = fakes;
        assert.ok(dispatch);
        const moved: Fakes = {
          ...fakes,
          "effect.dispatch.v1": async (request) => {
            if (request.stepId !== step) return dispatch(request);
            const { operationId, stepId } = request;
            return { operationId, stepId, receiptState: "denied", recoveryRef: "base_moved", observationRefs: [] };
          },
        };
        await lab.item(given, moved, async (item) => {
          await approve(item, "appr-1");
          await endsWith(item, "base_moved");
          assert.equal(host.sent.length, before);
          assert.equal(item.inputs("approval.request.v1").length, 1);
        });
      });
    }

    test("without a commit no approval is asked for", async () => {
      const none = () => Promise.reject(ApplicationFailure.create({ message: "no head", type: "stale_revision" }));
      await lab.item(given, { "gate.planShip.v1": none }, async (item) => {
        await endsWith(item, "nothing_to_ship");
        assert.equal(item.inputs("gate.planShip.v1").length, 1);
        assert.equal(item.inputs("approval.request.v1").length, 0);
      });
    });
  });

  // Why: a cancel takes the right to merge away. The owner who cancelled must not read that the item failed for it.
  test("a cancel that makes the broker deny the merge still ends as cancelled", async () => {
    const { host, fakes } = codeHost(["green"]);
    const { "effect.dispatch.v1": dispatch } = fakes;
    assert.ok(dispatch);
    const [asked, answered] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
    const denying: Fakes = {
      ...fakes,
      "effect.dispatch.v1": async (request) => {
        if (request.stepId !== "merge") return dispatch(request);
        asked.resolve();
        await answered.promise;
        const { operationId, stepId } = request;
        return {
          operationId,
          stepId,
          receiptState: "denied",
          recoveryRef: "access_withdrawn",
          observationRefs: [],
        };
      },
    };
    await lab.item({ stagePlans }, denying, async (item) => {
      await approve(item, "appr-1");
      await asked.promise;
      const key = crypto.randomUUID();
      const cancelled = item.command({ variant: "cancel" }, key);
      await item.until("cancel accepted", ({ commands }) => Object.hasOwn(commands, key));
      answered.resolve();
      await cancelled;
      assert.equal((await item.result()).item.tag, "cancelled");
      assert.deepEqual(host.sent, PREPARED);
    });
  });

  // Why: whoever takes the approval back during the wait must be obeyed at once, before the next ask.
  for (const end of ["void", "cancel"] as const) {
    test(`a ${end} during the wait for CI ends it at once`, async () => {
      const { host, fakes } = codeHost(["pending", "green"]);
      await lab.item({ stagePlans }, fakes, async (item) => {
        await approve(item, "appr-1");
        await item.until("waiting for CI", awaitingCi);
        if (end === "cancel") await item.command({ variant: "cancel" });
        else await item.resolveApproval("voided", { voidCause: "revoked" });
        const over = end === "cancel" ? "cancelled" : "failed";
        await item.until("over", (s) => s.item.tag === over);
        const reason = end === "cancel" ? "cancelled_with_ship_operation_in_progress" : "approval_lost_midway";
        assert.equal((await item.result()).lastEscalation, reason);
        assert.partialDeepStrictEqual(records(item).at(-1), { toState: over, reasonRef: reason });
        assert.deepEqual(host.sent, PREPARED);
      });
    });
  }

  // Why: a step that was sent may have changed the repository. A cancel must not end the item before that is known, and
  // nothing further may be sent. A change that was merged is delivered or failed: "cancelled" would hide it.
  for (const [stepId, accepted, end, reason, sent] of [
    ["push", true, "cancelled", "cancelled_with_ship_operation_in_progress", ["op-key-1 push"]],
    ["merge", true, "closed", null, MERGED],
    ["merge", false, "failed", "acceptance_not_recorded", MERGED],
  ] as const) {
    test(`a cancel while the ${stepId} is being sent waits for its proof and ends as ${end}`, async () => {
      const { host, fakes } = codeHost(["green"]);
      const { "effect.dispatch.v1": dispatch, "effect.probe.v1": probe } = fakes;
      assert.ok(dispatch && probe);
      const sending = Promise.withResolvers<void>();
      const answered = Promise.withResolvers<void>();
      let probes = 0;
      const slow: Fakes = {
        ...fakes,
        "effect.dispatch.v1": async (request) => {
          const answer = await dispatch(request);
          if (request.stepId !== stepId) return answer;
          sending.resolve();
          await answered.promise;
          return answer;
        },
        "effect.probe.v1": async (request) => {
          if (request.stepId === stepId) probes += 1;
          return request.stepId === stepId && probes === 1 ? { code: "unavailable", retryable: true } : probe(request);
        },
        ...(!accepted && {
          "gate.recordAccepted.v1": () => Promise.reject(ApplicationFailure.nonRetryable("refused", "access_denied")),
        }),
      };
      await lab.item({ stagePlans }, slow, async (item) => {
        await approve(item, "appr-1");
        await sending.promise;
        const key = crypto.randomUUID();
        const cancelled = item.command({ variant: "cancel" }, key);
        await item.until("cancel accepted", ({ commands }) => Object.hasOwn(commands, key));
        answered.resolve();
        await cancelled;
        const { item: last, lastEscalation } = await item.result();
        assert.deepEqual([last.tag, lastEscalation], [end, reason]);
        const states = records(item).map(({ toState }) => toState);
        const over = end === "closed" ? ["delivered", "closed"] : [end];
        assert.deepEqual(states.slice(states.indexOf("stopping")), ["stopping", ...over]);
        assert.equal(records(item).at(-1)?.reasonRef, reason ?? undefined);
        assert.deepEqual(host.sent, sent);
        assert.equal(probes, 2);
        assert.equal(item.inputs("gate.recordAccepted.v1").length, stepId === "merge" ? 1 : 0);
      });
    });
  }

  /** The sender of the pull request dies before the call. As the real broker does, the probe asks for one at 5 minutes. */
  const neverLeft = (host: ReturnType<typeof codeHost>["host"], fakes: Fakes) => {
    const { "effect.dispatch.v1": dispatch, "effect.probe.v1": probe } = fakes;
    assert.ok(dispatch && probe);
    const asked: number[] = [];
    const waiting = Promise.withResolvers<void>();
    const all: Fakes = {
      ...fakes,
      "effect.dispatch.v1": async (request) => {
        if (request.stepId !== "pr") return dispatch(request);
        asked.push(await lab.env.currentTimeMs());
        if (asked.length > 1) return dispatch(request);
        const { operationId, stepId } = request;
        return { operationId, stepId, receiptState: "uncertain", observationRefs: [] };
      },
      "effect.probe.v1": async (request) => {
        if (request.stepId !== "pr" || host.sent.includes("op-key-1 pr")) return probe(request);
        waiting.resolve();
        const left = (asked[0] ?? 0) + 5 * 60_000 - (await lab.env.currentTimeMs());
        if (left > 0 && left < 2 * 60_000)
          throw ApplicationFailure.create({ type: "absence_not_settled", nextRetryDelay: left });
        return { variant: "absent", authoritative: left <= 0, observedAt: AT, evidenceRef: "ev-none" };
      },
    };
    return { all, asked, waiting: waiting.promise };
  };

  // Why: a call that never left used to hold the item for two hours and then reach the owner. It must go out once the
  // broker has proved the absence, at that moment, as a new attempt and without a new question to the owner.
  test("a step that never left is sent once its absence is proved", async () => {
    const { host, fakes } = codeHost(["green"]);
    const { all, asked } = neverLeft(host, fakes);
    await lab.item({ stagePlans }, all, async (item) => {
      await approve(item, "appr-1");
      assert.equal((await item.result()).item.tag, "closed");
      assert.deepEqual(host.sent, MERGED);
      const [first = 0, second = 0] = asked;
      assert.equal(asked.length, 2);
      assert.ok(second - first >= 5 * 60_000 && second - first < 5.5 * 60_000, `sent again after ${second - first} ms`);
      const tries = (item.inputs("effect.dispatch.v1") as { stepId: string; dispatchAttemptId: string }[])
        .filter(({ stepId }) => stepId === "pr")
        .map(({ dispatchAttemptId }) => dispatchAttemptId);
      assert.equal(new Set(tries).size, 2);
      assert.equal(item.inputs("approval.request.v1").length, 1);
    });
  });

  // Why: a merge whose call got lost near the end of its time would otherwise get two more hours.
  test("a step that never left keeps the end of its wait", async () => {
    const { host, fakes } = codeHost(["pending"]);
    const { "effect.dispatch.v1": dispatch, "effect.probe.v1": probe } = fakes;
    assert.ok(dispatch && probe);
    let asked = 0;
    const stored: unknown[] = [];
    let shipping: Item | undefined;
    const lost: Fakes = {
      ...fakes,
      "effect.dispatch.v1": async (request) => {
        const answer = await dispatch(request);
        if (request.stepId !== "merge") return answer;
        asked += 1;
        // Every ask but the first finds the end stored, because the broker reads it there.
        stored.push(shipping && records(shipping).at(-1)?.ciWaitUntil);
        return asked === 60 ? { ...answer, receiptState: "uncertain" } : { ...answer, recoveryRef: "ci_never_started" };
      },
      "effect.probe.v1": async (request) =>
        request.stepId === "merge"
          ? { variant: "absent", authoritative: true, observedAt: AT, evidenceRef: "ev-none" }
          : probe(request),
    };
    await lab.item({ stagePlans }, lost, async (item) => {
      shipping = item;
      await approve(item, "appr-1");
      assert.equal((await item.result()).lastEscalation, "ci_never_started");
      assert.ok(asked > 60 && asked <= 121, `asked ${asked} times`);
      const [first, end, ...later] = stored;
      assert.deepEqual([first, typeof end], [undefined, "string"]);
      assert.ok(later.every((at) => at === end));
      assert.deepEqual(host.sent, PREPARED);
    });
  });

  // Why: the second send needs the same consent as the first. Whoever took it back during the wait must be obeyed.
  for (const [change, end, reason, sent] of [
    ["cancel", "cancelled", "cancelled_with_ship_operation_in_progress", ["op-key-1 push"]],
    ["void", "failed", "approval_lost_midway", ["op-key-1 push"]],
    ["pause", "closed", null, MERGED],
  ] as const) {
    test(`a ${change} while an absence is being proved ends as ${end}`, async () => {
      const { host, fakes } = codeHost(["green"]);
      const { all, waiting } = neverLeft(host, fakes);
      await lab.item({ stagePlans }, all, async (item) => {
        await approve(item, "appr-1");
        await waiting;
        if (change === "void") await item.resolveApproval("voided", { voidCause: "revoked" });
        else await item.command({ variant: change });
        if (change === "pause") {
          await item.sleep("10 minutes");
          assert.deepEqual(host.sent, ["op-key-1 push"]);
          await item.command({ variant: "resume" });
        }
        const { item: last, lastEscalation } = await item.result();
        assert.deepEqual([last.tag, lastEscalation], [end, reason]);
        assert.deepEqual(host.sent, sent);
      });
    });
  }

  // Why: a pause must hold the merge back even when CI turns green meanwhile. A resume lets it go on, but not past
  // the limit of the wait: by then nobody may expect a merge any more.
  for (const [length, end, sent] of [
    ["10 minutes", null, MERGED],
    ["3 hours", "ci_wait_exhausted", PREPARED],
  ] as const) {
    test(`a pause of ${length} during the wait for CI ${end === null ? "holds the merge" : "ends in no merge"}`, async () => {
      const { host, fakes } = codeHost(["pending", "green"]);
      await lab.item({ stagePlans }, fakes, async (item) => {
        await approve(item, "appr-1");
        await item.until("waiting for CI", awaitingCi);
        await item.command({ variant: "pause" });
        await item.sleep(length);
        assert.deepEqual(host.sent, PREPARED);
        await item.command({ variant: "resume" });
        assert.equal((await item.result()).lastEscalation, end);
        assert.deepEqual(host.sent, sent);
      });
    });
  }

  // Why: the owner who paused must see at once that the change can no longer be merged, not only after the resume.
  test("a void while paused is noticed at once", async () => {
    const { host, fakes } = codeHost(["pending", "green"]);
    await lab.item({ stagePlans }, fakes, async (item) => {
      await approve(item, "appr-1");
      await item.until("waiting for CI", awaitingCi);
      await item.command({ variant: "pause" });
      await item.resolveApproval("voided", { voidCause: "revoked" });
      const { item: paused } = await item.until("noticed", ({ shipPhase }) => shipPhase === "escalated");
      assert.equal(paused.tag, "paused");
      await item.command({ variant: "resume" });
      assert.equal((await item.result()).lastEscalation, "approval_lost_midway");
      assert.deepEqual(host.sent, PREPARED);
    });
  });

  // Why: each revoked approval is asked for anew, which must not go on for ever and grow the history without end.
  test("an approval revoked again and again stops the item", async () => {
    await lab.item({ stagePlans: { ship: SHIP } }, {}, async (item) => {
      for (let asked = 1; asked <= 20; asked += 1) {
        const { approval } = await item.until(
          `approval ${asked}`,
          (s) => approvalPending(s) && s.usedApprovals.length === asked,
        );
        await item.resolveApproval("voided", { approvalId: approval?.approvalId ?? "", voidCause: "revoked" });
      }
      assert.equal((await item.result()).lastEscalation, "approvals_exhausted");
      assert.equal(item.inputs("approval.request.v1").length, 20);
    });
  });

  // Why: an item that continued before a field existed must go on, not wait on the missing field.
  test("a state carried on without the newer fields still ships", async () => {
    const { host, fakes } = codeHost(["green"]);
    const given = { stagePlans: { build: stage(task("t1")), check: stage(task("t2")), ship: SHIP } };
    // The item goes on from a state that storage has left behind, which no real item does.
    let revision = 0;
    const record: Fakes["pipeline.recordTransition.v1"] = async ({ itemId }) => {
      revision += 1;
      return { itemId, revision, recordedAt: AT };
    };
    const all = { ...fakes, "pipeline.recordTransition.v1": record };
    await lab.item({ ...given, historySoftLimit: 1 }, all, async (item) => {
      await item.called("approval.request.v1");
      await item.until("approval pending", approvalPending);
      await item.command({ variant: "cancel" });
      await item.result();
      const shipped = await item.continueAgain((state) => {
        for (const field of ["shipPhase", "ciWaitUntil", "unfinishable", "releasedCheckIns"]) delete state[field];
      });
      await item.called("approval.request.v1", 2);
      await item.until("asked by the second one", (s) => approvalPending(s) && s.item.tag === "running");
      await item.resolveApproval("approved");
      assert.equal((await shipped.result()).item.tag, "closed");
      assert.deepEqual(host.sent, MERGED);
    });
  });

  // Why: a no, or no answer in time, must end the item without anything having left the factory.
  for (const [state, reason] of [
    ["denied", "rejected"],
    ["expired", "approval_expired"],
  ] as const) {
    test(`an approval that is ${state} ships nothing`, async () => {
      await lab.item({ stagePlans }, {}, async (item) => {
        await item.until("approval pending", approvalPending);
        await item.resolveApproval(state);
        await item.resolveApproval("approved");
        const { item: end, lastEscalation } = await item.result();
        assert.deepEqual([end.tag, lastEscalation], ["failed", reason]);
        assert.equal(item.inputs("effect.dispatch.v1").length, 0);
      });
    });
  }

  // Why: a plan that is refused or cannot be carried out must stop the item before anything is proposed.
  const badPlans: readonly { name: string; plan: NonNullable<Fakes["gate.planShip.v1"]>; reason: string }[] = [
    {
      name: "is refused",
      plan: () => Promise.reject(ApplicationFailure.nonRetryable("no", "access_denied")),
      reason: "ship_not_planned",
    },
    {
      name: "has an effect the type does not permit",
      plan: async (request) => {
        const { proposal, mergeStepId } = shipPlan(request);
        return { proposal: { ...proposal, effectClass: "deploy" }, mergeStepId };
      },
      reason: "ship_plan_effect_not_permitted",
    },
  ];
  for (const { name, plan, reason } of badPlans) {
    test(`a plan that ${name} stops the item`, async () => {
      await lab.item({ stagePlans }, { "gate.planShip.v1": plan }, async (item) => {
        const { item: end, lastEscalation } = await item.result();
        assert.deepEqual([end.tag, lastEscalation], ["failed", reason]);
        assert.equal(item.inputs("effect.propose.v1").length, 0);
      });
    });
  }

  // Why: each piece of proof is needed. Without any one of them the item must fail with its reason, not deliver.
  const missing: readonly { name: string; fakes: Fakes; reason: string }[] = [
    {
      name: "the gate passes without an owner",
      fakes: { "gate.assess.v1": async () => ({ variant: "passed", assessmentRef: "assess-1" }) as const },
      reason: "no_approval",
    },
    {
      name: "the broker denies the dispatch",
      fakes: {
        "effect.dispatch.v1": async ({ operationId, stepId }) => ({
          operationId,
          stepId,
          receiptState: "denied",
          observationRefs: [],
        }),
      },
      reason: "operation_refused",
    },
    {
      name: "a step before the merge can never be sent",
      fakes: {
        "effect.dispatch.v1": async ({ operationId, stepId }) => ({
          operationId,
          stepId,
          receiptState: "proposed",
          observationRefs: [],
        }),
      },
      reason: "ci_wait_exhausted",
    },
    {
      name: "the broker never answers",
      fakes: { "effect.dispatch.v1": async () => Promise.reject(new Error("connection lost")) },
      reason: "dispatch_unanswered",
    },
    {
      name: "the broker refuses the call",
      fakes: {
        "effect.dispatch.v1": async () => Promise.reject(ApplicationFailure.create({ type: "access_denied" })),
      },
      reason: "dispatch_access_denied",
    },
    {
      name: "the probe finds something else",
      fakes: {
        "effect.probe.v1": async () =>
          ({ variant: "present_conflicting", targetRef: targetOf("push"), differenceRef: "diff-1" }) as const,
      },
      reason: "operation_needs_owner",
    },
    {
      name: "the probe proves another target",
      fakes: {
        "effect.probe.v1": async () => ({ variant: "present_matching", targetRef: "tgt-2", evidenceRef: "ev-1" }),
      },
      reason: "operation_needs_owner",
    },
    {
      name: "the reconciliation is of another step",
      fakes: {
        "effect.dispatch.v1": async ({ operationId, stepId }) => ({
          operationId,
          stepId,
          receiptState: "uncertain",
          observationRefs: [],
        }),
        "effect.reconcile.v1": async ({ operationId }) => ({
          operationId,
          stepId: "other",
          receiptState: "verified",
          observationRefs: [],
          completionEvidenceRef: "ev-probe",
        }),
      },
      reason: "operation_needs_owner",
    },
    {
      name: "the acceptance is not stored",
      fakes: {
        // An answer that breaks its contract is a failed call.
        "gate.recordAccepted.v1": async () => ({}) as never,
      },
      reason: "acceptance_not_recorded",
    },
    {
      name: "the stored acceptance is of another approval",
      fakes: {
        "gate.recordAccepted.v1": async () => ({ ...ACCEPTED, integrityDecisionRef: "appr-0" }),
      },
      reason: "acceptance_not_recorded",
    },
  ];
  for (const { name, fakes, reason } of missing) {
    test(`does not deliver when ${name}`, async () => {
      await lab.item({ stagePlans }, fakes, async (item) => {
        if (reason !== "no_approval") {
          await item.until("approval pending", approvalPending);
          await item.resolveApproval("approved");
        }
        const { item: end, lastEscalation } = await item.result();
        assert.equal(end.tag, "failed");
        assert.equal(lastEscalation, reason);
        // A step nobody knows to be sent is not probed, and its request keeps its attempt ID.
        if (reason.startsWith("dispatch_")) assert.equal(item.inputs("effect.probe.v1").length, 0);
        const asks = item.inputs("effect.dispatch.v1");
        if (reason === "dispatch_unanswered") assert.deepEqual(asks, Array(125).fill(asks[0]));
        if (reason === "dispatch_access_denied") assert.equal(asks.length, 1);
      });
    });
  }
});
