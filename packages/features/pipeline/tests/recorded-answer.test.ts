// The owner's answer as storage has it. Its signal can be late or lost, so each of these tests sends none. In a process
// of its own for the reason that ship-stage.test.ts gives.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { ApprovalAnswer, ReleaseRevoked } from "@acharapakha/factory-contracts";
import { ApplicationFailure } from "@temporalio/workflow";
import { approvalPending, approve, codeHost, restless } from "./code-host.ts";
import type { Fakes } from "./contract-checks.ts";
import { ANOTHER_RUNTIME, AT, DIGEST, type Item, Lab, PROJECT, shippedType } from "./harness.ts";

const revocation: ReleaseRevoked = {
  revocationId: "revo-1",
  componentDigest: DIGEST,
  scope: { projectId: PROJECT },
  effectiveAt: AT,
  affectedManifestRefs: ["rt-1"],
};
const NOS = [
  ["return", { sentBack: true }],
  ["rejection", {}],
] as const;

describe("the stored answer of the owner", () => {
  let lab: Lab;
  beforeAll(async () => {
    lab = await Lab.open();
  });
  afterAll(() => lab.env.teardown());

  const { entry, stagePlans } = shippedType("ticket-first");
  const given = { stagePlans, workDefinition: entry.definition };
  const endsWith = async (item: Item, reason: string) =>
    expect((await item.result()).item).toMatchObject({ tag: "failed", reasonRef: reason });

  // Why: a revoked runtime leaves the first request open while the stage goes on. The owner's words must reach the agent,
  // whatever becomes of the join meanwhile.
  for (const [moment, answer, joins] of [
    ["while the gate looks at the moved branch", async () => ({ variant: "unmoved" }), 0],
    ["during a join that clashes", async () => ({ variant: "refused", reason: "base_clash:src_a.ts" }), 1],
    ["during a join that fails", () => Promise.reject(ApplicationFailure.nonRetryable("no", "invalid_request")), 1],
  ] as const satisfies readonly (readonly [string, Fakes["gate.joinBase.v1"], number])[])
    for (const [name, no] of NOS)
      test(`a ${name} ${moment} goes before what the stage found`, async () => {
        const reached = Promise.withResolvers<void>();
        const answered = Promise.withResolvers<void>();
        const { host, main, fakes } = restless(0, "gate", async () => {
          reached.resolve();
          await answered.promise;
          return answer();
        });
        const { "gate.assess.v1": assess } = fakes;
        if (!assess) expect.unreachable();
        const slow: Fakes = {
          ...fakes,
          ...ANOTHER_RUNTIME,
          "gate.assess.v1": async (request) => {
            const verdict = await assess(request);
            if (joins === 0 && verdict.variant === "failed") {
              reached.resolve();
              await answered.promise;
            }
            return verdict;
          },
        };
        await lab.item(given, slow, async (item) => {
          await item.until("asked", approvalPending);
          main.moves = 1;
          await item.signal("pipeline.runtimeRevoked.v1", revocation);
          await reached.promise;
          item.storeAnswer("denied", no);
          host.head += 1;
          answered.resolve();
          if (name === "return") {
            await approve(item, "appr-1-next");
            if ((await item.result()).item.tag !== "closed") expect.unreachable();
            expect(host.sent).toStrictEqual(["op-key-2 push", "op-key-2 pr", "op-key-2 merge"]);
            if ((await item.runStarts()).length !== 2) expect.unreachable();
          } else {
            await endsWith(item, "rejected");
            expect(host.sent).toStrictEqual([]);
          }
          if (item.inputs("gate.joinBase.v1").length !== joins) expect.unreachable();
        });
      });

  // Why: the relay gives a signal up after a day without the workflow server. The ticket would then wait for ever.
  test("an answer whose signal was lost is found while the stage waits", async () => {
    const { host, fakes } = codeHost(["green"]);
    await lab.item(given, fakes, async (item) => {
      await item.until("asked", approvalPending);
      item.storeAnswer("approved");
      await item.sleep("2 days");
      if ((await item.result()).item.tag !== "closed") expect.unreachable();
      if (host.sent.length !== 3) expect.unreachable();
    });
  });

  // Why: storage refuses the next request because of the answer, however late its signal is. Whoever took an approval back
  // is asked again. A refusal that nothing explains still ends the ticket.
  for (const [name, state, answer, reason] of [
    ["a return", "denied", { sentBack: true }, null],
    ["a rejection", "denied", {}, "rejected"],
    ["a withdrawal", "voided", { voidCause: "revoked" }, null],
    ["no answer", null, {}, "approval_mismatch"],
  ] as const)
    test(`a request that is refused after ${name} goes on as the owner said`, async () => {
      const { host, fakes } = codeHost(["green"]);
      const { "approval.request.v1": request } = fakes;
      if (!request) expect.unreachable();
      const asking = Promise.withResolvers<void>();
      const answered = Promise.withResolvers<void>();
      let asked = 0;
      const refusing: Fakes = {
        ...fakes,
        ...ANOTHER_RUNTIME,
        "approval.request.v1": async (input) => {
          asked += 1;
          if (asked !== 2) return request(input);
          asking.resolve();
          await answered.promise;
          throw ApplicationFailure.nonRetryable("late_answer", "invalid_request");
        },
      };
      await lab.item(given, refusing, async (item) => {
        await item.until("asked", approvalPending);
        await item.signal("pipeline.runtimeRevoked.v1", revocation);
        await asking.promise;
        if (state) item.storeAnswer(state, answer);
        host.head += 1;
        answered.resolve();
        if (reason) {
          await endsWith(item, reason);
          expect(host.sent).toStrictEqual([]);
          return;
        }
        await approve(item, "appr-1-next-next");
        if ((await item.result()).item.tag !== "closed") expect.unreachable();
        if (host.sent.length !== 3) expect.unreachable();
        expect((await item.runStarts()).length).toBe(state === "denied" ? 2 : 1);
      });
    });

  // Why: today no item gets another runtime. It has to end with a reason, and that must not hide what the owner said.
  for (const [name, no, reason] of [
    ["no answer", undefined, "runtime_revoked"],
    ["a return", { sentBack: true }, "runtime_revoked:sent_back"],
    ["a rejection", {}, "runtime_revoked:rejected"],
  ] as const)
    test(`a revoked runtime without another one ends the ticket with ${name}`, async () => {
      const { host, fakes } = codeHost(["green"]);
      await lab.item(given, fakes, async (item) => {
        await item.until("asked", approvalPending);
        if (no) item.storeAnswer("denied", no);
        await item.signal("pipeline.runtimeRevoked.v1", revocation);
        await endsWith(item, reason);
        expect(host.sent).toStrictEqual([]);
      });
    });

  // Why: a stopped ticket stays stopped. A revocation ends the wait for the resume, but it is no resume.
  test("a join that fails under a revoked runtime waits for the resume of a stopped ticket", async () => {
    const working = Promise.withResolvers<void>();
    const { fakes } = restless(1, "gate", async () => {
      await working.promise;
      throw ApplicationFailure.nonRetryable("too long", "invalid_request");
    });
    await lab.item(given, fakes, async (item) => {
      await item.until("joining", (s) => s.shipPhase === "joining");
      await item.command({ variant: "pause" });
      await item.signal("pipeline.runtimeRevoked.v1", revocation);
      working.resolve();
      await item.sleep("10 minutes");
      const { item: held, shipPhase } = await item.state();
      expect([held.tag, shipPhase]).toStrictEqual(["paused", "joining"]);
      await item.command({ variant: "resume" });
      await endsWith(item, "join_failed");
    });
  });

  // Why: a push that was tried can still land, also after a probe proved it absent. A join would then go over a push that
  // happened, so the ticket ends instead.
  for (const [name, pushed, authoritative, end] of [
    ["a push that was proved absent", false, true, "base_moved"],
    ["a push that nobody can tell of", false, false, "operation_needs_owner"],
    ["a change that was pushed", true, true, "base_moved"],
  ] as const)
    test(`${name} is not joined when the target branch ${pushed ? "disappears" : "moves"}`, async () => {
      // A join that must not happen would end the ticket with this.
      const wrong = async () => ({ variant: "refused", reason: "joined_anyway" }) as const;
      const { host, main, fakes } = restless(0, "broker", wrong);
      const { "effect.dispatch.v1": dispatch, "effect.probe.v1": probe } = fakes;
      if (!(dispatch && probe)) expect.unreachable();
      let lost = false;
      const dying: Fakes = {
        ...fakes,
        "effect.dispatch.v1": async (request) => {
          const { operationId, stepId } = request;
          if (lost)
            return { operationId, stepId, receiptState: "denied", recoveryRef: "base_moved", observationRefs: [] };
          lost = true;
          if (pushed) await dispatch(request);
          main.moves = 1;
          return { operationId, stepId, receiptState: "uncertain", observationRefs: [] };
        },
        "effect.probe.v1": async (request) =>
          pushed ? probe(request) : { variant: "absent", authoritative, observedAt: AT, evidenceRef: "ev-absent" },
      };
      await lab.item(given, dying, async (item) => {
        await approve(item, "appr-1");
        await endsWith(item, end);
        if (item.inputs("gate.joinBase.v1").length !== 0) expect.unreachable();
        expect(host.sent).toStrictEqual(pushed ? ["op-key-1 push"] : []);
      });
    });

  // Why: "no answer" and "nobody could ask" are not the same. Taken for the same, a return is lost without a word.
  for (const [name, failure] of [
    ["fails for good", () => ApplicationFailure.nonRetryable("no", "access_denied")],
    ["fails for a day", () => new Error("storage is away")],
  ] as const)
    test(`a read of the answer that ${name} ends the ticket with that reason`, async () => {
      const { host, fakes } = codeHost(["green"]);
      const blind: Fakes = { ...fakes, "approval.readAnswer.v1": () => Promise.reject(failure()) };
      await lab.item(given, blind, async (item) => {
        await item.until("asked", approvalPending);
        await item.sleep("2 days");
        await endsWith(item, "answer_unreadable");
        expect(host.sent).toStrictEqual([]);
      });
    });

  /** The first read after `armed` waits for `go`, and then tells what was stored before. */
  const heldRead = () => {
    const reading = Promise.withResolvers<void>();
    const go = Promise.withResolvers<void>();
    const held = { armed: false, reading: reading.promise, go: go.resolve, answers: [] as ApprovalAnswer[] };
    const fakes: Fakes = {
      "approval.readAnswer.v1": async () => {
        const answer = held.answers.at(-1) ?? { variant: "none" };
        if (held.armed) {
          held.armed = false;
          reading.resolve();
          await go.promise;
        }
        return answer;
      },
    };
    return { held, fakes };
  };

  // Why: the owner can stop the ticket and answer while storage is asked. The answer that was read is then an old one.
  for (const [name, joinFails, reason] of [
    ["a revoked runtime", false, "runtime_revoked:sent_back"],
    ["a failed join", true, "rejected"],
  ] as const)
    test(`an answer given during a stop counts after ${name}`, async () => {
      const { main, fakes } = restless(0, "gate", () =>
        Promise.reject(ApplicationFailure.nonRetryable("no", "invalid_request")),
      );
      const { held, fakes: reads } = heldRead();
      const joinBase = fakes["gate.joinBase.v1"];
      if (!joinBase) expect.unreachable();
      const all: Fakes = {
        ...fakes,
        ...reads,
        ...(joinFails && ANOTHER_RUNTIME),
        "gate.joinBase.v1": async (request) => {
          held.armed = true;
          return joinBase(request);
        },
      };
      await lab.item(given, all, async (item) => {
        await item.until("asked", approvalPending);
        main.moves = 1;
        held.armed = !joinFails;
        await item.signal("pipeline.runtimeRevoked.v1", revocation);
        await held.reading;
        await item.command({ variant: "pause" });
        const resolved = item.storeAnswer("denied", joinFails ? {} : { sentBack: true });
        held.go();
        await item.sleep("2 seconds");
        held.answers.push({ variant: "resolved", resolved });
        if ((await item.state()).item.tag !== "paused") expect.unreachable();
        await item.command({ variant: "resume" });
        await endsWith(item, reason);
      });
    });

  // Why: the owner can be done with all of that before the read ends. Its answer is then as old as if they were still at it.
  test("an answer given during a stop counts, also when the read ends after the resume", async () => {
    const { fakes } = codeHost(["green"]);
    const { held, fakes: reads } = heldRead();
    await lab.item(given, { ...fakes, ...reads }, async (item) => {
      await item.until("asked", approvalPending);
      held.armed = true;
      await item.signal("pipeline.runtimeRevoked.v1", revocation);
      await held.reading;
      await item.command({ variant: "pause" });
      held.answers.push({ variant: "resolved", resolved: item.storeAnswer("denied", { sentBack: true }) });
      await item.command({ variant: "resume" });
      held.go();
      await endsWith(item, "runtime_revoked:sent_back");
    });
  });

  // Why: the signal says the same as storage would. What it told is known, however the question to storage ends.
  for (const [name, state, change, end] of [
    ["a withdrawal", "voided", { voidCause: "revoked" }, "asked again"],
    ["an approval", "approved", {}, "shipped"],
  ] as const)
    test(`${name} whose signal comes while storage can't be read counts`, async () => {
      const { host, fakes } = codeHost(["green"]);
      const reading = Promise.withResolvers<void>();
      const told = Promise.withResolvers<void>();
      let reads = 0;
      const blind: Fakes = {
        ...fakes,
        "approval.readAnswer.v1": async () => {
          reads += 1;
          if (reads > 1) return { variant: "none" };
          reading.resolve();
          await told.promise;
          throw ApplicationFailure.nonRetryable("no", "access_denied");
        },
      };
      await lab.item(given, blind, async (item) => {
        await item.until("asked", approvalPending);
        // The server skips time only until the read begins.
        const slept = item.sleep("2 days");
        await reading.promise;
        await item.resolveApproval(state, change);
        await item.until("the signal was taken in", (s) => s.approval?.state === state);
        told.resolve();
        await slept;
        if (end === "asked again") await approve(item, "appr-1-next");
        if ((await item.result()).item.tag !== "closed") expect.unreachable();
        if (host.sent.length !== 3) expect.unreachable();
      });
    });

  // Why: a new runtime leaves the first request open beside the second. Each read takes a while, so what a signal told of
  // one during the read of the other is known, too.
  for (const told of ["the first", "the second"] as const)
    test(`a withdrawal of ${told} of two requests counts whichever of them is being read`, async () => {
      const { host, fakes } = codeHost(["green"]);
      const [withdrawn, other] = told === "the first" ? ["appr-1", "appr-1-next"] : ["appr-1-next", "appr-1"];
      const reading = Promise.withResolvers<void>();
      const signalled = Promise.withResolvers<void>();
      let polled = false;
      let failed = false;
      const blind: Fakes = {
        ...fakes,
        ...ANOTHER_RUNTIME,
        "approval.readAnswer.v1": async ({ approvalId }) => {
          if (!polled) return { variant: "none" };
          if (approvalId === other) {
            reading.resolve();
            await signalled.promise;
          } else if (!failed) {
            failed = true;
            throw ApplicationFailure.nonRetryable("no", "access_denied");
          }
          return { variant: "none" };
        },
      };
      await lab.item(given, blind, async (item) => {
        await item.until("asked", approvalPending);
        await item.signal("pipeline.runtimeRevoked.v1", revocation);
        await item.until("asked again", (s) => approvalPending(s) && s.approval?.approvalId === "appr-1-next");
        polled = true;
        const slept = item.sleep("2 days");
        await reading.promise;
        await item.resolveApproval("voided", { approvalId: withdrawn, voidCause: "revoked" });
        await item.until("the signal was taken in", ({ usedApprovals }) =>
          usedApprovals.some((used) => used.approvalId === withdrawn && used.answer?.state === "voided"),
        );
        signalled.resolve();
        await approve(item, told === "the first" ? "appr-1-next" : "appr-1-next-next");
        await slept;
        if ((await item.result()).item.tag !== "closed") expect.unreachable();
        if (host.sent.length !== 3) expect.unreachable();
        if (!failed) expect.unreachable();
      });
    });

  // Why: storage plans nothing for a stopped item, so a plan asked for then would end the ticket.
  test("a stop while storage is asked holds the next plan back", async () => {
    const { host, fakes } = restless(1, "broker");
    const { held, fakes: reads } = heldRead();
    const { "gate.joinBase.v1": joinBase } = fakes;
    if (!joinBase) expect.unreachable();
    const all: Fakes = {
      ...fakes,
      ...reads,
      "gate.joinBase.v1": async (request) => {
        held.armed = true;
        return joinBase(request);
      },
    };
    await lab.item(given, all, async (item) => {
      await approve(item, "appr-1");
      await held.reading;
      await item.command({ variant: "pause" });
      held.go();
      await item.sleep("10 minutes");
      if (item.inputs("gate.planShip.v1").length !== 1) expect.unreachable();
      await item.command({ variant: "resume" });
      await approve(item, "appr-1-next");
      if ((await item.result()).item.tag !== "closed") expect.unreachable();
      if (host.sent.length !== 3) expect.unreachable();
    });
  });

  // Why: an item without a runtime waits for one, and no resume can wake it.
  test("a runtime that is revoked while the item waits for one ends the ticket", async () => {
    let asked = 0;
    const select: Fakes["releases.resolveRuntime.v1"] = async () => {
      asked += 1;
      if (asked > 1) throw ApplicationFailure.nonRetryable("no other", "runtime_revoked");
      return { variant: "unavailable", reason: "no_eligible_runtime", evidenceRef: "ev-1" };
    };
    await lab.item(given, { "releases.resolveRuntime.v1": select }, async (item) => {
      await item.until("parked or over", (s) => s.item.tag !== "running" && s.item.tag !== "ready");
      await item.sleep("10 minutes");
      const { item: ended } = await item.state();
      expect(ended).toMatchObject({ tag: "failed", reasonRef: "runtime_revoked" });
    });
  });

  // Why: whoever takes an approval back is asked again, as often as they like. The signals can all be lost.
  test("withdrawals that only the broker and storage know of cost nothing", async () => {
    const { host, fakes } = codeHost(["green"]);
    const { "effect.dispatch.v1": dispatch } = fakes;
    if (!dispatch) expect.unreachable();
    const withdrawn = new Set<string>();
    const all: Fakes = {
      ...fakes,
      "effect.dispatch.v1": async (request) => {
        const { operationId, stepId, approval } = request;
        return withdrawn.has(approval?.approvalId ?? "")
          ? { operationId, stepId, receiptState: "denied", recoveryRef: "approval_withdrawn", observationRefs: [] }
          : dispatch(request);
      },
    };
    await lab.item(given, all, async (item) => {
      for (let number = 1; number <= 4; number += 1) {
        const approvalId = `appr-1${"-next".repeat(number - 1)}`;
        await item.until(`${number} pending`, (s) => approvalPending(s) && s.approval?.approvalId === approvalId);
        const scopeDigest = (await item.state()).approval?.scopeDigest ?? DIGEST;
        const yes = { projectId: PROJECT, approvalId, scopeDigest, state: "approved" };
        if (number < 4) {
          withdrawn.add(approvalId);
          item.storeAnswer("voided", { approvalId, scopeDigest, voidCause: "revoked" });
        } else item.storeAnswer("approved", { approvalId, scopeDigest });
        await item.signal("pipeline.approvalResolved.v1", yes);
      }
      if ((await item.result()).item.tag !== "closed") expect.unreachable();
      if (host.sent.length !== 3) expect.unreachable();
    });
  });

  // Why: the owner may send the last possible request back, and the work that they asked for needs one more.
  test("a return of the last request that an item may make gets one more", async () => {
    const { host, fakes } = codeHost(["green"]);
    await lab.item(given, fakes, async (item) => {
      const pending = async (number: number) => {
        const approvalId = `appr-1${"-next".repeat(number - 1)}`;
        await item.until(`${number} pending`, (s) => approvalPending(s) && s.approval?.approvalId === approvalId);
        return approvalId;
      };
      const scopeDigest = async () => (await item.state()).approval?.scopeDigest ?? DIGEST;
      // An approval that the owner takes back costs no more than its number.
      for (let number = 1; number < 20; number += 1) {
        const approvalId = await pending(number);
        await item.resolveApproval("voided", { approvalId, scopeDigest: await scopeDigest(), voidCause: "revoked" });
      }
      const approvalId = await pending(20);
      const digest = await scopeDigest();
      host.head += 1;
      await item.resolveApproval("denied", { approvalId, scopeDigest: digest, sentBack: true });
      await approve(item, await pending(21));
      if ((await item.result()).item.tag !== "closed") expect.unreachable();
    });
  });
});
