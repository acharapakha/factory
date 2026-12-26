import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { type TestContext, test } from "node:test";
import { validateCommandId } from "@acharapakha/factory-contracts";
import { ApiError, createClient } from "@acharapakha/factory-contracts/sdk";

const APPROVAL = "appr-2";
const refused = (code: string) => (error: unknown) => error instanceof ApiError && error.problem.code === code;

function commandId() {
  const id = randomUUID();
  assert.ok(validateCommandId(id));
  return id;
}

async function setup(t: TestContext) {
  const child = spawn("bash", [join(import.meta.dirname, "start.sh")], {
    stdio: ["ignore", "pipe", "inherit", "ipc"],
  });
  const closed = once(child, "close");
  t.after(async () => {
    child.kill();
    await closed;
  });
  assert.ok(child.stdout);
  const lines = createInterface({ input: child.stdout });
  const [line]: unknown[] = await Promise.race([once(lines, "line"), closed]);
  lines.close();
  assert.ok(typeof line === "string" && line.startsWith("API "));
  const baseUrl = line.slice(4);
  async function tell(control: { now: number } | { dropReplyFor: string }) {
    const changed = once(child, "message");
    child.send(control);
    const [reply]: unknown[] = await Promise.race([changed, closed]);
    assert.equal(reply, "changed");
  }
  await tell({ now: Date.parse("2026-01-02T03:04:05.000Z") });
  const client = (token: string) => createClient({ baseUrl, token, projectId: "proj-1" });
  const desk = client("synthetic-alice");
  const phone = client("synthetic-phone");
  const { scope } = await desk.getApproval(APPROVAL);

  function decision(decision: "approve" | "deny" = "approve") {
    return {
      commandId: commandId(),
      schemaId: "urn:factory:security:SubmitApprovalDecision:1" as const,
      payload: { expectedDigest: scope.scopeDigest, decision, ...(decision === "deny" && { note: "Keep it." }) },
    };
  }
  async function ask(device = desk) {
    const receipt = await device.issueApprovalChallenge(APPROVAL, {
      commandId: commandId(),
      schemaId: "urn:factory:human-desk:IssueApprovalChallenge:1",
      payload: { expectedDigest: scope.scopeDigest },
    });
    assert.equal(receipt.disposition, "applied");
    assert.deepEqual(await device.getCommand(receipt.commandId), receipt);
    const question = await device.getApprovalQuestion(APPROVAL);
    assert.equal(question.method, "yes");
    return question;
  }
  return {
    desk,
    phone,
    decision,
    ask,
    dropReplyFor: (commandId: string) => tell({ dropReplyFor: commandId }),
    setTime: (now: number) => tell({ now }),
  };
}

const yes = (challengeId: string) => ({ stepUp: { challengeId, proof: "yes" } });

// An expired proof cannot approve the change, even if the request itself still stands.
test("challenge expires without ending the approval", async (t) => {
  const { desk, ask, decision, setTime } = await setup(t);
  const issued = await ask();
  assert.equal(issued.state, "issued");
  assert.equal(issued.expiresAt, "2026-01-02T03:09:05.000Z");
  await setTime(Date.parse(issued.expiresAt));
  assert.equal((await desk.getApprovalQuestion(APPROVAL)).state, "expired");
  const attempt = decision();
  await assert.rejects(
    desk.submitApprovalDecision(APPROVAL, attempt, yes(issued.challengeId)),
    refused("access_denied"),
  );
  await assert.rejects(desk.getCommand(attempt.commandId), refused("access_denied"));
  assert.equal((await desk.getApproval(APPROVAL)).state, "pending");
  const fresh = await ask();
  assert.notEqual(fresh.challengeId, issued.challengeId);
  await assert.rejects(
    desk.submitApprovalDecision(APPROVAL, decision(), yes(issued.challengeId)),
    refused("access_denied"),
  );
  assert.equal(
    (await desk.submitApprovalDecision(APPROVAL, decision(), yes(fresh.challengeId))).disposition,
    "applied",
  );
});

// Both devices can confirm, but a decision in one session closes the request in the other.
test("two devices race and one decision wins", async (t) => {
  const { desk, phone, ask, decision } = await setup(t);
  const first = await ask(desk);
  const second = await ask(phone);
  await assert.rejects(
    phone.submitApprovalDecision(APPROVAL, decision(), yes(first.challengeId)),
    refused("access_denied"),
  );
  const commands = [decision(), decision()] as const;
  const replies = await Promise.allSettled([
    desk.submitApprovalDecision(APPROVAL, commands[0], yes(first.challengeId)),
    phone.submitApprovalDecision(APPROVAL, commands[1], yes(second.challengeId)),
  ]);
  assert.equal(replies.filter(({ status }) => status === "fulfilled").length, 1);
  for (const [index, response] of replies.entries()) {
    const command = commands[index];
    assert.ok(command);
    if (response.status === "fulfilled") {
      assert.equal(response.value.disposition, "applied");
      assert.deepEqual(await phone.getCommand(command.commandId), response.value);
    } else {
      assert.ok(refused("stale_revision")(response.reason));
      await assert.rejects(phone.getCommand(command.commandId), refused("access_denied"));
    }
  }
  assert.equal((await phone.getApproval(APPROVAL)).state, "approved");
  assert.ok(!(await phone.getInbox({ state: "open" })).entries.some(({ entryId }) => entryId === APPROVAL));
  assert.ok((await phone.getInbox({ state: "all" })).entries.some(({ entryId }) => entryId === APPROVAL));
});

// A client can recover the original result by ID after a write already took effect.
test("a dropped decision reply leaves a recoverable receipt", async (t) => {
  const { desk, phone, decision, dropReplyFor } = await setup(t);
  const command = decision("deny");
  await dropReplyFor(command.commandId);
  await assert.rejects(desk.submitApprovalDecision(APPROVAL, command), { name: "TypeError" });
  const receipt = await phone.getCommand(command.commandId);
  assert.equal(receipt.operationName, "SubmitApprovalDecision");
  assert.equal(receipt.disposition, "applied");
  assert.equal(receipt.principalScopeId, "alice");
  assert.equal(receipt.resultingRef?.id, APPROVAL);
  assert.equal((await desk.getApproval(APPROVAL)).state, "denied");
  assert.deepEqual(await desk.submitApprovalDecision(APPROVAL, command), receipt);
  await assert.rejects(
    desk.submitApprovalDecision(APPROVAL, { ...command, payload: { ...command.payload, note: "Changed input." } }),
    refused("IDEMPOTENCY_CONFLICT"),
  );
});
