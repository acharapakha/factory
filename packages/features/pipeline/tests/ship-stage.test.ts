// The ship stage of WorkItemWorkflow, from its plan to the recorded merge.

import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import type { ReleaseRevoked, TransitionRecordRequest } from "@acharapakha/factory-contracts";
import { ApplicationFailure } from "@temporalio/workflow";
import type { WorkItemSnapshot } from "../src/workflows/index.ts";
import { approvalPending, approve, codeHost } from "./code-host.ts";
import type { Fakes } from "./contract-checks.ts";
import {
  ANOTHER_RUNTIME,
  AT,
  approvalScope,
  DIGEST,
  type Item,
  Lab,
  OTHER_DIGEST,
  PROJECT,
  SHIP,
  shippedType,
  stage,
  stepDigest,
  task,
} from "./harness.ts";

const running = (count: number) => (state: WorkItemSnapshot) => state.heldTurnSlots === count;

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
  beforeEach(async () => {
    lab = await Lab.legacy();
  });
  afterEach(() => lab.env.teardown());

  const stagePlans = { build: stage(task("t1")), ship: SHIP };

  // Why: the whole path to delivery: only the matching approval opens dispatch, each step is probed, and the
  // acceptance is stored. The waits before it prove what does not count as an approval.
  it("delivers after the matching approval, one probe a step and a stored acceptance", async () => {
    await lab.item({ stagePlans }, {}, async (item) => {
      await item.until("approval pending", approvalPending);
      await item.resolveApproval("approved", { approvalId: "appr-other" });
      await item.resolveApproval("approved", { scopeDigest: OTHER_DIGEST });
      await expect(item.command({ variant: "approve", approvalId: "appr-1" })).rejects.toThrow();
      await item.sleep("2 days");
      const waiting = await item.state();
      if (waiting.approval?.state !== "pending") expect.unreachable();
      if (waiting.heldTurnSlots !== 0) expect.unreachable();
      if (item.inputs("effect.dispatch.v1").length !== 0) expect.unreachable();
      await item.resolveApproval("approved");
      if ((await item.result()).item.tag !== "closed") expect.unreachable();
      const effects = item.calls
        .map(({ name }) => name)
        .filter((name) => /^(effect|gate|approval\.request)\./.test(name));
      expect(effects).toStrictEqual([
        "gate.planPublication.v1",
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
        "gate.verifyMain.v1",
      ]);
      const approvals = (item.inputs("effect.dispatch.v1") as { approval: unknown }[]).map((d) => d.approval);
      const digests = ["push", "pr", "merge"].map((stepId) => stepDigest(stepId));
      expect(approvals).toStrictEqual(digests.map((stepScopeDigest) => ({ approvalId: "appr-1", stepScopeDigest })));
    });
  });

  // Why: a void decision stays void even when the target moves.
  it("a void before dispatch goes back to the gate with the old approval named", async () => {
    await lab.item({ stagePlans }, {}, async (item) => {
      await item.until("approval pending", approvalPending);
      await item.resolveApproval("voided", { voidCause: "target_changed" });
      await item.until("next approval", ({ approval }) => approval?.approvalId === "appr-1-next");
      await item.resolveApproval("approved");
      if (item.inputs("effect.dispatch.v1").length !== 0) expect.unreachable();
      await item.resolveApproval("approved", { approvalId: "appr-1-next" });
      if ((await item.result()).item.tag !== "closed") expect.unreachable();
    });
  });

  // Why: the broker can see a withdrawal before the workflow hears of it. The change must come back as a new question.
  it("an approval taken back right before the first step is asked for again", async () => {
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
      if ((await item.result()).item.tag !== "closed") expect.unreachable();
      if (refusals !== 1) expect.unreachable();
    });
  });

  // Why: a gate assessed on a revoked runtime proves nothing. Its approval must not ship the item.
  it("a revocation while the owner decides drops the approval and asks again", async () => {
    const stages = { ship: SHIP };
    await lab.item({ stagePlans: stages }, ANOTHER_RUNTIME, async (item) => {
      await item.until("approval pending", approvalPending);
      await item.signal("pipeline.runtimeRevoked.v1", revocation);
      await item.until("asked again", ({ approval }) => approval?.approvalId === "appr-1-next");
      if (item.inputs("releases.resolveRuntime.v1").length !== 2) expect.unreachable();
      await item.resolveApproval("approved");
      if ((await item.state()).approval?.state !== "pending") expect.unreachable();
      await item.resolveApproval("approved", { approvalId: "appr-1-next" });
      if ((await item.result()).item.tag !== "closed") expect.unreachable();
    });
  });

  // Why: an older void approval must never come back to life.
  it("an approval that was void once is never asked for again", async () => {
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
      if ((await item.result()).lastEscalation !== "approval_reused") expect.unreachable();
    });
  });

  const awaitingCi = ({ shipPhase }: WorkItemSnapshot) => shipPhase === "awaiting_ci";
  const PREPARED = ["op-key-1 push", "op-key-1 pr"];
  const MERGED = [...PREPARED, "op-key-1 merge"];

  // Why: a lost answer says nothing about the step. Asking with the same attempt ID gets the recorded answer; a new
  // ID could send twice, and a probe of a merge that waits for CI would never find anything.
  it("a dispatch whose answer is lost is asked again as the same attempt", async () => {
    const { host, fakes } = codeHost(["pending", "green"], { push: 1, merge: 2 });
    await lab.item({ stagePlans }, fakes, async (item) => {
      await approve(item, "appr-1");
      if ((await item.result()).item.tag !== "closed") expect.unreachable();
      expect(host.sent).toStrictEqual(MERGED);
      const asks = item.inputs("effect.dispatch.v1") as { stepId: string; dispatchAttemptId: string }[];
      const attempts = (stepId: string) =>
        asks.filter((ask) => ask.stepId === stepId).map(({ dispatchAttemptId }) => dispatchAttemptId);
      expect([attempts("push").length, new Set(attempts("push")).size]).toStrictEqual([2, 1]);
      expect([attempts("merge").length, new Set(attempts("merge")).size]).toStrictEqual([4, 2]);
    });
  });

  // Why: the database can be gone for a while just when the merge is done. The item must not end before GitHub is asked.
  it("a merge whose answers get lost for an hour is still found", async () => {
    const { host, fakes } = codeHost(["green"], { merge: 60 });
    await lab.item({ stagePlans }, fakes, async (item) => {
      await approve(item, "appr-1");
      if ((await item.result()).item.tag !== "closed") expect.unreachable();
      expect(host.sent).toStrictEqual(MERGED);
    });
  });

  // Why: an unclear step is settled only by evidence. A probe answer that got lost must not make the next one useless,
  // so the reconciliation names the evidence that did arrive.
  it("an unclear step is reconciled with the evidence that arrived, after lost and empty probes", async () => {
    const { host, fakes } = codeHost(["green"]);
    const { "effect.dispatch.v1": dispatch, "effect.probe.v1": probe } = fakes;
    if (!(dispatch && probe)) expect.unreachable();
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
      if ((await item.result()).item.tag !== "closed") expect.unreachable();
      expect(host.sent).toStrictEqual(MERGED);
      const evidence = (item.inputs("effect.reconcile.v1") as { probeEvidenceRef: string }[]).map(
        ({ probeEvidenceRef }) => probeEvidenceRef,
      );
      expect(evidence).toStrictEqual(["ev-8"]);
    });
  });

  // Why: CI starts only once the pull request is open. Its wait must neither end the item nor send anything twice,
  // also when the approval is reported again meanwhile, and the owner must see what is waited for and how long.
  it("the merge waits for CI under the same approval and is sent once", async () => {
    const { host, fakes } = codeHost(["pending", "pending", "pending", "green"]);
    await lab.item({ stagePlans }, fakes, async (item) => {
      await approve(item, "appr-1");
      const { ciWaitUntil } = await item.until("waiting for CI", awaitingCi);
      const now = await item.now();
      if (!(ciWaitUntil !== null && ciWaitUntil > now && ciWaitUntil <= now + 2 * 60 * 60_000)) expect.unreachable();
      await item.resolveApproval("approved");
      await item.resolveApproval("approved");
      await item.resolveApproval("denied");
      if ((await item.result()).item.tag !== "closed") expect.unreachable();
      expect(host.sent).toStrictEqual(MERGED);
      const asks = item.inputs("effect.dispatch.v1") as { dispatchAttemptId: string }[];
      if (new Set(asks.map(({ dispatchAttemptId }) => dispatchAttemptId)).size !== 6) expect.unreachable();
      if (item.inputs("approval.request.v1").length !== 1) expect.unreachable();
      if ((await item.state()).ciWaitUntil !== null) expect.unreachable();
    });
  });

  // Why: the ticket is finished and only a person can change what holds it. The two hours for CI must not end it, and
  // the wait for CI begins anew when it goes on.
  it("a merge that is held for its approval outlasts the wait for CI and then goes on", async () => {
    const { host, fakes } = codeHost(["pending", "green"]);
    const { "effect.dispatch.v1": dispatch } = fakes;
    if (!dispatch) expect.unreachable();
    const DAY = 24 * 60 * 60_000;
    const asked: { readonly id: string; readonly at: number }[] = [];
    let clock = async () => 0;
    const holding: Fakes = {
      ...fakes,
      "effect.dispatch.v1": async (request) => {
        const { operationId, stepId, dispatchAttemptId } = request;
        // The first look finds CI at work, and the approval stops counting after it.
        const later = stepId === "merge" && host.checks.length === 1 && asked.length < 30;
        // The held attempt never sends. It only says that the hold is over.
        const over = asked.some(({ id }) => id === dispatchAttemptId);
        if (!later && over) return { operationId, stepId, receiptState: "proposed", observationRefs: [] };
        if (!later) return dispatch(request);
        asked.push({ id: dispatchAttemptId, at: await clock() });
        return { operationId, stepId, receiptState: "proposed", recoveryRef: "approval_held", observationRefs: [] };
      },
    };
    await lab.item({ stagePlans }, holding, async (item) => {
      clock = () => item.now();
      await approve(item, "appr-1");
      await item.until("waiting for CI", (s) => awaitingCi(s) && s.ciWaitUntil !== null);
      await item.sleep("1 minute");
      await item.until("held", (s) => awaitingCi(s) && s.ciWaitUntil === null);
      if ((await item.result()).item.tag !== "closed") expect.unreachable();
      // It is one attempt, asked about every hour of the first day and then once a day, so that nothing piles up.
      if (asked.length !== 30) expect.unreachable();
      if (new Set(asked.map(({ id }) => id)).size !== 1) expect.unreachable();
      const days = ((asked.at(-1)?.at ?? 0) - (asked[0]?.at ?? 0)) / DAY;
      if (Math.round(days * 10) / 10 !== 6) expect.unreachable();
      expect(host.sent).toStrictEqual(MERGED);
      if (item.inputs("approval.request.v1").length !== 1) expect.unreachable();
    });
  });

  // Why: a work type may send the item back to work. The old approval must then ship nothing: the new commit is
  // planned under a new key and approved again.
  it("after red CI a new commit needs a new approval", async () => {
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
      await item.until("asked again", (s) => approvalPending(s) && s.approval?.approvalId === "appr-1-next");
      await item.resolveApproval("approved");
      expect(host.sent).toStrictEqual(PREPARED);
      await approve(item, "appr-1-next");
      if ((await item.result()).item.tag !== "closed") expect.unreachable();
      expect(host.sent).toStrictEqual([...PREPARED, "op-key-2 push", "op-key-2 pr", "op-key-2 merge"]);
      // Each pass is stored as an entry of its own, so whoever counts them sees the return.
      const entries = records(item).flatMap(({ enteredStage }) => enteredStage ?? []);
      expect(entries.map(({ stageId }) => stageId)).toStrictEqual(["build", "ship", "build", "ship"]);
      if (new Set(entries.map(({ traversalId }) => traversalId)).size !== 4) expect.unreachable();
    });
  });

  // Why: a target move without a proof cannot carry a void approval.
  it("a void approval before anything was sent needs a new decision on the moved base", async () => {
    const { host, fakes } = codeHost(["green"]);
    await lab.item({ stagePlans }, fakes, async (item) => {
      await item.until("approval pending", approvalPending);
      host.base = 2;
      await item.resolveApproval("voided", { voidCause: "target_changed" });
      await item.until("asked again", (s) => approvalPending(s) && s.approval?.approvalId === "appr-1-next");
      await item.resolveApproval("approved");
      expect(host.sent).toStrictEqual([]);
      await approve(item, "appr-1-next");
      if ((await item.result()).item.tag !== "closed") expect.unreachable();
      expect(host.sent).toStrictEqual(["op-key-1.2 push", "op-key-1.2 pr", "op-key-1.2 merge"]);
    });
  });

  // Why: this is the type real tickets run with. Whatever makes the approved change unfit must end the item with
  // that exact reason, never merge, and never start a run that isn't told what was wrong.
  describe("the shipped type without a validator", () => {
    const { entry, stagePlans } = shippedType("ticket-first");
    const given = { stagePlans, workDefinition: entry.definition };
    const endsWith = async (item: Item, reason: string) => {
      const { item: end, lastEscalation } = await item.result();
      expect(end).toMatchObject({ tag: "failed", reasonRef: reason });
      if (lastEscalation !== reason) expect.unreachable();
      // The owner reads the stored end, not the workflow.
      expect(records(item).at(-1)).toMatchObject({ toState: "failed", reasonRef: reason });
      if ((await item.runStarts()).length !== 1) expect.unreachable();
    };

    it("ships after approval and green CI", async () => {
      const { host, fakes } = codeHost(["pending", "green"]);
      await lab.item(given, fakes, async (item) => {
        await approve(item, "appr-1");
        if ((await item.result()).item.tag !== "closed") expect.unreachable();
        expect(host.sent).toStrictEqual(MERGED);
        // The wait is stored when it begins and gone once the merge was sent, not only at the end.
        const waits = records(item).map(({ toState, ciWaitUntil }) => [toState, ciWaitUntil !== undefined]);
        expect(waits.slice(-4)).toStrictEqual([
          ["running", true],
          ["running", false],
          ["delivered", false],
          ["closed", false],
        ]);
      });
    });

    for (const [name, ci, reason] of [
      ["red CI", ["pending", "red"], "ci_log_withheld"],
      ["CI that never ends", ["pending"], "ci_wait_exhausted"],
    ] as const) {
      it(`${name} ends it unmerged`, async () => {
        const { host, fakes } = codeHost(ci);
        const gate: Fakes = {
          ...fakes,
          "gate.returnCi.v1": async () => ({ variant: "ineligible", reason: "ci_log_withheld" }),
        };
        await lab.item(given, gate, async (item) => {
          await approve(item, "appr-1");
          await endsWith(item, reason);
          expect(host.sent).toStrictEqual(PREPARED);
          // Two steps, then the merge asked for at once and every minute, but not at the limit itself.
          if (reason === "ci_wait_exhausted")
            if (item.inputs("effect.dispatch.v1").length !== 122) expect.unreachable();
          if (records(item).filter(({ ciWaitUntil }) => ciWaitUntil !== undefined).length !== 1) expect.unreachable();
        });
      });
    }

    // Why: a check that is run again right after the denial is no longer red when the gate looks.
    it("a named failed check uses the denied attempt even if the check has since changed", async () => {
      const { host, fakes } = codeHost(["green"]);
      const { "effect.dispatch.v1": dispatch } = fakes;
      if (!dispatch) expect.unreachable();
      const denying: Fakes = {
        ...fakes,
        "effect.dispatch.v1": async (request) => {
          if (request.stepId !== "merge") return dispatch(request);
          const { operationId, stepId } = request;
          const recoveryRef = "ci_failed:unit_test";
          return { operationId, stepId, receiptState: "denied", recoveryRef, observationRefs: [] };
        },
        "gate.returnCi.v1": async () => ({ variant: "ineligible", reason: "ci_evidence_changed" }),
      };
      await lab.item(given, denying, async (item) => {
        await approve(item, "appr-1");
        await endsWith(item, "ci_evidence_changed");
        if (item.inputs("gate.assess.v1").length !== 1) expect.unreachable();
        expect(host.sent).toStrictEqual(PREPARED);
      });
    });

    // Why: the owner has to change something else after each of them than after a refusal of the code host. The code of
    // the assessment would tell nothing about either.
    const nothing = { variant: "failed", assessmentRef: "assess-2", reasonCode: "inputs_unbound" } as const;
    const refused = () => Promise.reject(ApplicationFailure.nonRetryable("refused", "invalid_request"));
    const laterRed = async () => ({ ...nothing, reasonCode: "ci_failed" }) as const;
    for (const [reason, end, again] of [
      ["access_withdrawn", "access_withdrawn", async () => nothing],
      ["policy_changed", "policy_changed", async () => nothing],
      ["operation_refused:host_refused_merge", "operation_refused:host_refused_merge", laterRed],
      ["ci_dispatch_exhausted", "ci_dispatch_exhausted", async () => nothing],
      // A failure that appeared after a refusal cannot explain it.
      [undefined, "merge_refused", laterRed],
      ["approval_outdated", "approval_outdated", laterRed],
      ["approval_outdated", "approval_outdated", async () => nothing],
      ["approval_outdated", "approval_outdated", refused],
      ["approval_outdated", "head_moved", async () => ({ ...nothing, reasonCode: "head_moved" }) as const],
      [undefined, "merge_refused", async () => nothing],
      [undefined, "gate_not_assessed", refused],
    ] as const) {
      const gate = again === refused ? "no assessment" : again === laterRed ? "a later failure" : "an assessment";
      it(`a merge denied with ${reason ?? "no reason"} and ${gate} ends it as ${end}`, async () => {
        const { host, fakes } = codeHost(["green"]);
        const { "effect.dispatch.v1": dispatch, "gate.assess.v1": assess } = fakes;
        if (!(dispatch && assess)) expect.unreachable();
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
          if (reason === "ci_dispatch_exhausted" || reason?.startsWith("operation_refused:"))
            if (item.inputs("gate.assess.v1").length !== 1) expect.unreachable();
          expect(host.sent).toStrictEqual(PREPARED);
        });
      });
    }

    // A busy host says nothing about the change. The step goes out as soon as the host answers again.
    for (const [step, beforeAll] of [
      ["push", 0],
      ["pr", 1],
      ["merge", 2],
    ] as const) {
      for (const back of [true, false]) {
        it(`a host that can't be read before ${step} ${back ? "only delays it" : "ends it with that reason"}`, async () => {
          const { host, fakes } = codeHost(["green"]);
          const { "effect.dispatch.v1": dispatch } = fakes;
          if (!dispatch) expect.unreachable();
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
              if ((await item.result()).item.tag !== "closed") expect.unreachable();
              if (asked !== 4) expect.unreachable();
              if (item.inputs("approval.request.v1").length !== 1) expect.unreachable();
            } else await endsWith(item, "host_unreadable");
            expect(host.sent.length).toBe(back ? 3 : beforeAll);
          });
        });
      }
    }

    // The same before the approval, and when the gate is asked why a merge was denied.
    for (const [name, ci] of [
      ["gate.planShip.v1", "green"],
      ["effect.propose.v1", "green"],
      ["gate.assess.v1", "green"],
      ["gate.assess.v1", "refused"],
    ] as const) {
      for (const back of [true, false]) {
        const when = `during ${name}${ci === "refused" ? " after a denial" : ""}`;
        it(`a host that can't be read ${when} ${back ? "only delays it" : "ends it with that reason"}`, async () => {
          const { host, fakes } = codeHost([ci]);
          let late = 0;
          const hiccup = () => {
            if ((ci === "refused" && host.sent.length === 0) || (back && late >= 7)) return;
            late += 1;
            throw ApplicationFailure.nonRetryable("not now", "host_unreadable");
          };
          const { "gate.planShip.v1": plan, "gate.assess.v1": assess } = fakes;
          if (!(plan && assess)) expect.unreachable();
          const busy: Fakes = {
            ...fakes,
            "gate.planShip.v1": async (request) => {
              if (name === "gate.planShip.v1") hiccup();
              return plan(request);
            },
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
            if (back || ci === "refused") await approve(item, "appr-1");
            if (!back) await endsWith(item, "host_unreadable");
            else if (ci === "refused") await endsWith(item, "merge_refused");
            else if ((await item.result()).item.tag !== "closed") expect.unreachable();
            expect(item.inputs("approval.request.v1").length).toBe(back || ci === "refused" ? 1 : 0);
            if (back) if (late !== 7) expect.unreachable();
            if (name === "gate.planShip.v1") {
              const plans = item.inputs(name);
              expect(plans.length).toBe(back ? 8 : 121);
              for (const request of plans) expect(request).toStrictEqual(plans[0]);
            }
          });
        });
      }
    }

    // The owner must learn that CI never ran at all, but not when a check did appear and only was too slow.
    for (const appears of [false, true]) {
      it(`a commit ${appears ? "whose first check is late and slow" : "without any check"} ends it unmerged`, async () => {
        const { host, fakes } = codeHost(["pending"]);
        const { "effect.dispatch.v1": dispatch } = fakes;
        if (!dispatch) expect.unreachable();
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
          if (asked !== 120) expect.unreachable();
          expect(host.sent).toStrictEqual(PREPARED);
        });
      });
    }

    for (const reported of [false, true]) {
      it(`a base branch that moved ends it unmerged, ${reported ? "at once when reported" : "at the next ask"}`, async () => {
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
          expect(host.sent).toStrictEqual(PREPARED);
        });
      });
    }

    // Why: neither a wait nor another approval can help then, and "a step was refused" would tell the owner nothing.
    for (const [step, sends, reason] of [
      ["push", 0, "base_moved"],
      ["pr", 1, "base_moved"],
      ["merge", 2, "base_moved_after_push"],
    ] as const) {
      it(`a base_moved refusal at ${step} ends the item with ${reason}`, async () => {
        const { host, fakes } = codeHost(["green"]);
        const { "effect.dispatch.v1": dispatch } = fakes;
        if (!dispatch) expect.unreachable();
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
          await endsWith(item, reason);
          expect(host.sent.length).toBe(sends);
          if (item.inputs("approval.request.v1").length !== 1) expect.unreachable();
        });
      });
    }

    // Both planning and proposal read the commit range. Only the proposal checks the pull request itself.
    for (const [name, reason] of [
      ["gate.planShip.v1", "non_fast_forward"],
      ["effect.propose.v1", "non_fast_forward"],
      ["effect.propose.v1", "pr_representation_changed"],
      ["effect.propose.v1", "unknown_pr"],
    ] as const) {
      it(`${name} ends a returned change with ${reason} before approval`, async () => {
        const refused = () => Promise.reject(ApplicationFailure.nonRetryable("refused", "invalid_request", reason));
        await lab.item(given, { [name]: refused }, async (item) => {
          await endsWith(item, reason);
          if (item.inputs(name).length !== 1) expect.unreachable();
          if (item.inputs("approval.request.v1").length !== 0) expect.unreachable();
        });
      });
    }

    it("without a commit no approval is asked for", async () => {
      const none = () => Promise.reject(ApplicationFailure.create({ message: "no head", type: "stale_revision" }));
      await lab.item(given, { "gate.planShip.v1": none }, async (item) => {
        await endsWith(item, "nothing_to_ship");
        if (item.inputs("gate.planShip.v1").length !== 1) expect.unreachable();
        if (item.inputs("approval.request.v1").length !== 0) expect.unreachable();
      });
    });
  });

  // Why: a cancel takes the right to merge away. The owner who cancelled must not read that the item failed for it.
  it("a cancel that makes the broker deny the merge still ends as cancelled", async () => {
    const { host, fakes } = codeHost(["green"]);
    const { "effect.dispatch.v1": dispatch } = fakes;
    if (!dispatch) expect.unreachable();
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
      if ((await item.result()).item.tag !== "cancelled") expect.unreachable();
      expect(host.sent).toStrictEqual(PREPARED);
    });
  });

  // Why: whoever takes the approval back during the wait must be obeyed at once, before the next ask.
  for (const end of ["void", "cancel"] as const) {
    it(`a ${end} during the wait for CI ends it at once`, async () => {
      const { host, fakes } = codeHost(["pending", "green"]);
      await lab.item({ stagePlans }, fakes, async (item) => {
        await approve(item, "appr-1");
        await item.until("waiting for CI", awaitingCi);
        if (end === "cancel") await item.command({ variant: "cancel" });
        else await item.resolveApproval("voided", { voidCause: "revoked" });
        const over = end === "cancel" ? "cancelled" : "failed";
        await item.until("over", (s) => s.item.tag === over);
        const reason = end === "cancel" ? "cancelled_with_ship_operation_in_progress" : "approval_lost_midway";
        if ((await item.result()).lastEscalation !== reason) expect.unreachable();
        expect(records(item).at(-1)).toMatchObject({ toState: over, reasonRef: reason });
        expect(host.sent).toStrictEqual(PREPARED);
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
    it(`a cancel while the ${stepId} is being sent waits for its proof and ends as ${end}`, async () => {
      const { host, fakes } = codeHost(["green"]);
      const { "effect.dispatch.v1": dispatch, "effect.probe.v1": probe } = fakes;
      if (!(dispatch && probe)) expect.unreachable();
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
        expect([last.tag, lastEscalation]).toStrictEqual([end, reason]);
        const states = records(item).map(({ toState }) => toState);
        const over = end === "closed" ? ["delivered", "closed"] : [end];
        expect<unknown>(states.slice(states.indexOf("stopping"))).toStrictEqual(["stopping", ...over]);
        expect(records(item).at(-1)?.reasonRef).toBe(reason ?? undefined);
        expect<unknown>(host.sent).toStrictEqual(sent);
        if (probes !== 2) expect.unreachable();
        expect(item.inputs("gate.recordAccepted.v1").length).toBe(stepId === "merge" ? 1 : 0);
      });
    });
  }

  /** The sender of the pull request dies before the call. As the real broker does, the probe asks for one at 5 minutes. */
  const neverLeft = (host: ReturnType<typeof codeHost>["host"], fakes: Fakes) => {
    const { "effect.dispatch.v1": dispatch, "effect.probe.v1": probe } = fakes;
    if (!(dispatch && probe)) expect.unreachable();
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
  it("a step that never left is sent once its absence is proved", async () => {
    const { host, fakes } = codeHost(["green"]);
    const { all, asked } = neverLeft(host, fakes);
    await lab.item({ stagePlans }, all, async (item) => {
      await approve(item, "appr-1");
      if ((await item.result()).item.tag !== "closed") expect.unreachable();
      expect(host.sent).toStrictEqual(MERGED);
      const [first = 0, second = 0] = asked;
      if (asked.length !== 2) expect.unreachable();
      if (!(second - first >= 5 * 60_000 && second - first < 5.5 * 60_000))
        expect.unreachable(`sent again after ${second - first} ms`);
      const tries = (item.inputs("effect.dispatch.v1") as { stepId: string; dispatchAttemptId: string }[])
        .filter(({ stepId }) => stepId === "pr")
        .map(({ dispatchAttemptId }) => dispatchAttemptId);
      if (new Set(tries).size !== 2) expect.unreachable();
      if (item.inputs("approval.request.v1").length !== 1) expect.unreachable();
    });
  });

  // Why: a merge whose call got lost near the end of its time would otherwise get two more hours.
  it("a step that never left keeps the end of its wait", async () => {
    const { host, fakes } = codeHost(["pending"]);
    const { "effect.dispatch.v1": dispatch, "effect.probe.v1": probe } = fakes;
    if (!(dispatch && probe)) expect.unreachable();
    let asked = 0;
    const stored: unknown[] = [];
    let shipping: Item | undefined;
    const lost: Fakes = {
      ...fakes,
      "effect.dispatch.v1": async (request) => {
        const answer = await dispatch(request);
        if (request.stepId !== "merge") return answer;
        asked += 1;
        // Every ask finds the end stored, because the broker reads it there.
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
      if ((await item.result()).lastEscalation !== "ci_never_started") expect.unreachable();
      if (!(asked > 60 && asked <= 121)) expect.unreachable(`asked ${asked} times`);
      const [end, ...later] = stored;
      expect(typeof end).toBe("string");
      if (!later.every((at) => at === end)) expect.unreachable();
      expect(host.sent).toStrictEqual(PREPARED);
    });
  });

  // Why: the second send needs the same consent as the first. Whoever took it back during the wait must be obeyed.
  for (const [change, end, reason, sent] of [
    ["cancel", "cancelled", "cancelled_with_ship_operation_in_progress", ["op-key-1 push"]],
    ["void", "failed", "approval_lost_midway", ["op-key-1 push"]],
    ["pause", "closed", null, MERGED],
  ] as const) {
    it(`a ${change} while an absence is being proved ends as ${end}`, async () => {
      const { host, fakes } = codeHost(["green"]);
      const { all, waiting } = neverLeft(host, fakes);
      await lab.item({ stagePlans }, all, async (item) => {
        await approve(item, "appr-1");
        await waiting;
        if (change === "void") await item.resolveApproval("voided", { voidCause: "revoked" });
        else await item.command({ variant: change });
        if (change === "pause") {
          await item.sleep("10 minutes");
          expect(host.sent).toStrictEqual(["op-key-1 push"]);
          await item.command({ variant: "resume" });
        }
        const { item: last, lastEscalation } = await item.result();
        expect([last.tag, lastEscalation]).toStrictEqual([end, reason]);
        expect<unknown>(host.sent).toStrictEqual(sent);
      });
    });
  }

  // Why: the host merges a queued change on its own. A paused item doesn't end, so only the stage can have it taken out.
  it("a withdrawn approval has a queued change taken out, also while paused", async () => {
    const { fakes } = codeHost(["green"]);
    const dispatch = fakes["effect.dispatch.v1"];
    if (!dispatch) expect.unreachable();
    let merges = 0;
    const queued: Fakes = {
      ...fakes,
      "effect.dispatch.v1": async (request) => {
        if (request.stepId !== "merge") return dispatch(request);
        merges++;
        const { operationId, stepId } = request;
        return { operationId, stepId, receiptState: "proposed", recoveryRef: "in_merge_queue", observationRefs: [] };
      },
    };
    await lab.item({ stagePlans }, queued, async (item) => {
      await approve(item, "appr-1");
      await item.until("queued", awaitingCi);
      await item.command({ variant: "pause" });
      const beforeAll = merges;
      await item.resolveApproval("voided", { voidCause: "revoked" });
      await item.until("asked once more", () => merges === beforeAll + 1);
      await item.command({ variant: "resume" });
      if ((await item.result()).lastEscalation !== "approval_lost_midway") expect.unreachable();
      expect(merges).toBe(beforeAll + 1);
    });
  });

  for (const result of ["merged", "removed", "unconfirmed"] as const) {
    it(`a pause before the first queue answer still settles expiry as ${result}`, async () => {
      const sent = Promise.withResolvers<void>();
      const reply = Promise.withResolvers<void>();
      const { fakes } = codeHost(["green"]);
      const dispatch = fakes["effect.dispatch.v1"];
      if (!dispatch) expect.unreachable();
      await lab.item(
        { stagePlans },
        {
          ...fakes,
          "effect.dispatch.v1": async (request) => {
            const { operationId, stepId } = request;
            if (stepId !== "merge") return dispatch(request);
            sent.resolve();
            await reply.promise;
            return {
              operationId,
              stepId,
              receiptState: "proposed",
              recoveryRef: "in_merge_queue",
              observationRefs: [],
            };
          },
          "effect.settleRound.v1": async () =>
            result === "merged"
              ? { variant: "present_matching", targetRef: "tgt-merge", evidenceRef: "ev-merge" }
              : { code: result === "removed" ? "shipment_refused" : "pending", retryable: result === "unconfirmed" },
        },
        async (item) => {
          await approve(item, "appr-1");
          await sent.promise;
          const key = crypto.randomUUID();
          const paused = item.command({ variant: "pause" }, key);
          await item.until("pause accepted", ({ commands }) => Object.hasOwn(commands, key));
          reply.resolve();
          await paused;
          expect(records(item).find(({ toState }) => toState === "paused")?.ciWaitUntil).toBeDefined();
          await item.sleep("3 hours");
          await item.called("effect.settleRound.v1");
          await item.command({ variant: "resume" });
          if (result === "merged") {
            expect((await item.result()).item.tag).toBe("closed");
            expect(item.inputs("gate.recordAccepted.v1")).toHaveLength(1);
          } else {
            expect((await item.result()).lastEscalation).toBe(
              result === "removed" ? "in_merge_queue" : "merge_queue_unconfirmed",
            );
            expect(item.inputs("gate.recordAccepted.v1")).toHaveLength(0);
          }
          expect(item.inputs("effect.dispatch.v1")).toHaveLength(3);
        },
      );
    });
  }

  // Why: a pause must hold the merge back even when CI turns green meanwhile. A resume lets it go on, but not past
  // the limit of the wait: by then nobody may expect a merge any more.
  for (const [length, end, sent] of [
    ["10 minutes", null, MERGED],
    ["3 hours", "ci_wait_exhausted", PREPARED],
  ] as const) {
    it(`a pause of ${length} during the wait for CI ${end === null ? "holds the merge" : "ends in no merge"}`, async () => {
      const { host, fakes } = codeHost(["pending", "green"]);
      await lab.item({ stagePlans }, fakes, async (item) => {
        await approve(item, "appr-1");
        await item.until("waiting for CI", awaitingCi);
        await item.command({ variant: "pause" });
        await item.sleep(length);
        expect(host.sent).toStrictEqual(PREPARED);
        await item.command({ variant: "resume" });
        if ((await item.result()).lastEscalation !== end) expect.unreachable();
        expect(host.sent).toStrictEqual(sent);
      });
    });
  }

  // Why: the owner who paused must see at once that the change can no longer be merged, not only after the resume.
  it("a void while paused is noticed at once", async () => {
    const { host, fakes } = codeHost(["pending", "green"]);
    await lab.item({ stagePlans }, fakes, async (item) => {
      await approve(item, "appr-1");
      await item.until("waiting for CI", awaitingCi);
      await item.command({ variant: "pause" });
      await item.resolveApproval("voided", { voidCause: "revoked" });
      const { item: paused } = await item.until("noticed", ({ shipPhase }) => shipPhase === "escalated");
      if (paused.tag !== "paused") expect.unreachable();
      await item.command({ variant: "resume" });
      if ((await item.result()).lastEscalation !== "approval_lost_midway") expect.unreachable();
      expect(host.sent).toStrictEqual(PREPARED);
    });
  });

  // Why: each revoked approval is asked for anew, which must not go on for ever and grow the history without end.
  it("an approval revoked again and again stops the item", async () => {
    await lab.item({ stagePlans: { ship: SHIP } }, {}, async (item) => {
      for (let asked = 1; asked <= 20; asked += 1) {
        const { approval } = await item.until(
          `approval ${asked}`,
          (s) => approvalPending(s) && s.usedApprovals.length === asked,
        );
        await item.resolveApproval("voided", { approvalId: approval?.approvalId ?? "", voidCause: "revoked" });
      }
      if ((await item.result()).lastEscalation !== "approvals_exhausted") expect.unreachable();
      if (item.inputs("approval.request.v1").length !== 20) expect.unreachable();
    });
  });

  // Why: an item that continued before a field existed must go on, not wait on the missing field.
  it("a state carried on without the newer fields still ships", async () => {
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
        for (const field of ["shipPhase", "ciWaitUntil", "unfinishable", "releasedCheckIns", "replacements"])
          delete state[field];
      });
      await item.called("approval.request.v1", 2);
      const carried = await item.until(
        "asked by the second one",
        (s) => approvalPending(s) && s.item.tag === "running",
      );
      if (carried.replacements !== 0) expect.unreachable();
      await item.resolveApproval("approved");
      if ((await shipped.result()).item.tag !== "closed") expect.unreachable();
      expect(host.sent).toStrictEqual(MERGED);
    });
  });
});
