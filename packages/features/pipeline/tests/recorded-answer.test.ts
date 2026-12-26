// The owner's answer as storage has it. Its signal can be late or lost, so each of these tests sends none. In a process
// of its own for the reason that ship-stage.test.ts gives.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import type { ReleaseRevoked } from "@acharapakha/factory-contracts";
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
  before(async () => {
    lab = await Lab.open();
  });
  after(() => lab.env.teardown());

  const { entry, stagePlans } = shippedType("ticket-first");
  const given = { stagePlans, workDefinition: entry.definition };
  const endsWith = async (item: Item, reason: string) =>
    assert.partialDeepStrictEqual((await item.result()).item, { tag: "failed", reasonRef: reason });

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
        assert.ok(assess);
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
            assert.equal((await item.result()).item.tag, "closed");
            assert.deepEqual(host.sent, ["op-key-2 push", "op-key-2 pr", "op-key-2 merge"]);
            assert.equal((await item.runStarts()).length, 2);
          } else {
            await endsWith(item, "rejected");
            assert.deepEqual(host.sent, []);
          }
          assert.equal(item.inputs("gate.joinBase.v1").length, joins);
        });
      });

  // Why: the relay gives a signal up after a day without the workflow server. The ticket would then wait for ever.
  test("an answer whose signal was lost is found while the stage waits", async () => {
    const { host, fakes } = codeHost(["green"]);
    await lab.item(given, fakes, async (item) => {
      await item.until("asked", approvalPending);
      item.storeAnswer("approved");
      await item.sleep("2 days");
      assert.equal((await item.result()).item.tag, "closed");
      assert.equal(host.sent.length, 3);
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
      assert.ok(request);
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
          assert.deepEqual(host.sent, []);
          return;
        }
        await approve(item, "appr-1-next-next");
        assert.equal((await item.result()).item.tag, "closed");
        assert.equal(host.sent.length, 3);
        assert.equal((await item.runStarts()).length, state === "denied" ? 2 : 1);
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
        assert.deepEqual(host.sent, []);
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
      assert.deepEqual([held.tag, shipPhase], ["paused", "joining"]);
      await item.command({ variant: "resume" });
      await endsWith(item, "join_failed");
    });
  });

  // Why: the worker can die before the push leaves. A probe proves that nothing was pushed, so a branch that moved then
  // is joined like before the push. Once the push is there a join would be a second change under the same name.
  for (const [name, pushed, authoritative, end] of [
    ["a push that was proved absent is joined", false, true, null],
    ["a push that nobody can tell of is not joined", false, false, "operation_needs_owner"],
    ["a change that was pushed is not joined", true, true, "base_moved"],
  ] as const)
    test(`${name} when the target branch moved`, async () => {
      // A join that must not happen would end the ticket with this.
      const wrong = async () => ({ variant: "refused", reason: "joined_anyway" }) as const;
      const { host, main, fakes } = restless(0, "broker", end ? wrong : undefined);
      const { "effect.dispatch.v1": dispatch, "effect.probe.v1": probe } = fakes;
      assert.ok(dispatch && probe);
      let lost = false;
      const dying: Fakes = {
        ...fakes,
        "effect.dispatch.v1": async (request) => {
          const { operationId, stepId } = request;
          if (!lost && stepId === "push") {
            lost = true;
            if (pushed) await dispatch(request);
            main.moves = 1;
            return { operationId, stepId, receiptState: "uncertain", observationRefs: [] };
          }
          if (pushed && lost)
            return { operationId, stepId, receiptState: "denied", recoveryRef: "base_moved", observationRefs: [] };
          return dispatch(request);
        },
        "effect.probe.v1": async (request) =>
          host.sent.length === 0
            ? { variant: "absent", authoritative, observedAt: AT, evidenceRef: "ev-absent" }
            : probe(request),
      };
      await lab.item(given, dying, async (item) => {
        await approve(item, "appr-1");
        if (end) {
          await endsWith(item, end);
          assert.equal(item.inputs("gate.joinBase.v1").length, 0);
          assert.deepEqual(host.sent, pushed ? ["op-key-1 push"] : []);
          return;
        }
        await approve(item, "appr-1-next");
        assert.equal((await item.result()).item.tag, "closed");
        assert.equal(item.inputs("gate.joinBase.v1").length, 1);
        assert.deepEqual(host.sent, ["op-key-1.2 push", "op-key-1.2 pr", "op-key-1.2 merge"]);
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
      assert.equal((await item.result()).item.tag, "closed");
    });
  });
});
