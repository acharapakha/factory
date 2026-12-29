// What each answer of the owner to a finished change leads to. In a file and so a process of its own, for the reason
// that ship-stage.test.ts gives.

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { codeHost } from "./code-host.ts";
import type { Fakes } from "./contract-checks.ts";
import { approvalScope, Lab, scopeDigest, shippedType } from "./harness.ts";

describe("the owner's answer to a finished change", () => {
  let lab: Lab;
  beforeAll(async () => {
    lab = await Lab.open();
  });
  afterAll(() => lab.env.teardown());
  const { entry, stagePlans } = shippedType("ticket-first");

  // Why: an answer decides whether more work is paid for, whether anything ships, and what. What was sent back never
  // ships, also when a yes to it arrives late.
  for (const [answers, end] of [
    [["approved"], "closed"],
    [["denied"], "rejected"],
    [["sent back", "approved"], "closed"],
    [["sent back", "denied"], "rejected"],
    [["sent back", "sent back", "approved"], "closed"],
    [["sent back", "sent back", "denied"], "rejected"],
    // The desk refuses the third before it gets here. The work type holds without it.
    [["sent back", "sent back", "sent back"], "sent_back"],
  ] as const) {
    test(`${answers.join(", then ")}: ${end} after ${answers.length} of the agent's runs`, async () => {
      const { host, fakes: hosted } = codeHost(["green"]);
      const fakes: Fakes = {
        ...hosted,
        "gate.assess.v1": async ({ operationKey }) => ({
          variant: "owner_required",
          assessmentRef: `assess-${operationKey}`,
          reasons: ["evidence_missing"],
          approvalScope: approvalScope(operationKey.replace("op-key", "appr"), undefined, operationKey),
        }),
      };
      await lab.item({ stagePlans, workDefinition: entry.definition }, fakes, async (item) => {
        for (const [index, answer] of answers.entries()) {
          const approvalId = `appr-${index + 1}`;
          const digest = scopeDigest(`op-key-${index + 1}`);
          await item.until(`${approvalId} pending`, ({ approval }) => approval?.approvalId === approvalId);
          if (index > 0) {
            const late = { approvalId: `appr-${index}`, scopeDigest: scopeDigest(`op-key-${index}`) };
            await item.resolveApproval("approved", late);
          }
          // The next run commits something else.
          host.head += answer === "sent back" ? 1 : 0;
          await (answer === "sent back"
            ? item.resolveApproval("denied", { approvalId, scopeDigest: digest, sentBack: true })
            : item.resolveApproval(answer, { approvalId, scopeDigest: digest }));
        }
        const { item: over } = await item.result();
        if (end === "closed")
          if (over.tag !== end) expect.unreachable();
          else expect(over).toMatchObject({ tag: "failed", reasonRef: end });
        const sent = item.inputs("effect.dispatch.v1") as { operationKey: string; stepId: string }[];
        expect(sent.map(({ operationKey, stepId }) => `${operationKey} ${stepId}`)).toStrictEqual(
          end === "closed" ? ["push", "pr", "merge"].map((step) => `op-key-${answers.length} ${step}`) : [],
        );
        // One assignment in a pass of its own each time. That is how a run finds the words it is started for.
        const starts = await item.runStarts();
        expect(starts.length).toBe(answers.length);
        expect(new Set(starts.map(({ traversalId }) => traversalId)).size).toBe(answers.length);
        if (new Set(starts.map(({ assignmentId }) => assignmentId)).size !== 1) expect.unreachable();
      });
    });
  }
});
