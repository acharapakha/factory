import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { type TestContext, test } from "node:test";
import { validateCommandId } from "@acharapakha/factory-contracts";
import { ApiError, createClient } from "@acharapakha/factory-contracts/sdk";
import { inboxPages, ownSpendOnly, workPages } from "../fixtures/read-pages.ts";
import "@acharapakha/factory-testkit/leftovers";

const APPROVAL = "appr-2";
const refused = (code: string) => (error: unknown) => error instanceof ApiError && error.problem.code === code;

function commandId() {
  const id = randomUUID();
  assert.ok(validateCommandId(id));
  return id;
}

const start = join(import.meta.dirname, "start.sh");
const env = { ...process.env, NODE: process.execPath, PATH: "/usr/bin:/bin" };

async function setup(t: TestContext, terminal = false, ...args: string[]) {
  const child = spawn("bash", [start, ...args], {
    env,
    serialization: "advanced",
    stdio: terminal ? ["pipe", "pipe", "inherit"] : ["ignore", "pipe", "inherit", "ipc"],
  });
  const closed = once(child, "close");
  t.after(async () => {
    child.kill();
    await closed;
  });
  assert.ok(child.stdout);
  const lines = createInterface({ input: child.stdout });
  const [line]: unknown[] = await Promise.race([once(lines, "line"), closed]);
  t.after(() => lines.close());
  assert.ok(typeof line === "string" && line.startsWith("API "));
  const baseUrl = line.slice(4);
  async function tell(control: string | Record<string, unknown>, expected = "changed") {
    const changed = terminal ? once(lines, "line") : once(child, "message");
    if (terminal) child.stdin?.write(`${control}\n`);
    else child.send(control);
    const [reply]: unknown[] = await Promise.race([changed, closed]);
    assert.equal(reply, expected);
  }
  const setTime = (now: number) => tell(terminal ? `now ${now}` : { now });
  await setTime(Date.parse("2026-01-02T03:04:05.000Z"));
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
    dropReplyFor: (commandId: string) => tell(terminal ? `drop ${commandId}` : { dropReplyFor: commandId }),
    setTime,
    tell,
  };
}

const yes = (challengeId: string) => ({ stepUp: { challengeId, proof: "yes" } });

// An expired proof cannot approve the change, even if the request itself still stands.
test("challenge expires without ending the approval", { timeout: 30_000 }, async (t) => {
  const { desk, ask, decision, tell } = await setup(t, true);
  const issued = await ask();
  assert.equal(issued.state, "issued");
  assert.equal(issued.expiresAt, "2026-01-02T03:09:05.000Z");
  await tell("advance 300000");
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
test("a dropped decision reply leaves a recoverable receipt", { timeout: 30_000 }, async (t) => {
  const { desk, phone, ask, decision, dropReplyFor, tell } = await setup(t, true, "changed");
  const pending = await desk.getApproval(APPROVAL);
  await tell("scenario usual");
  assert.notEqual((await desk.getApproval(APPROVAL)).revision, pending.revision);
  await tell("scenario changed");
  const command = decision();
  const proof = yes((await ask()).challengeId);
  await dropReplyFor(command.commandId);
  await assert.rejects(desk.submitApprovalDecision(APPROVAL, command, proof), { message: "Step-up request failed" });
  const receipt = await phone.getCommand(command.commandId);
  assert.equal(receipt.operationName, "SubmitApprovalDecision");
  assert.equal(receipt.disposition, "applied");
  assert.equal(receipt.principalScopeId, "alice");
  assert.equal(receipt.resultingRef?.id, APPROVAL);
  const approved = await desk.getApproval(APPROVAL);
  assert.equal(approved.state, "approved");
  assert.notEqual(approved.revision, pending.revision);
  assert.deepEqual(approved.withdrawal, { eligible: true, startedSteps: [] });
  assert.deepEqual(await desk.submitApprovalDecision(APPROVAL, command, proof), receipt);
  await assert.rejects(
    desk.submitApprovalDecision(APPROVAL, { ...command, payload: { ...command.payload, note: "Changed input." } }),
    refused("IDEMPOTENCY_CONFLICT"),
  );
});

test("stand-in reads follow the live API", { timeout: 30_000 }, async (t) => {
  const { desk, decision, tell } = await setup(t);
  await t.test("work pages", async () => {
    await workPages(desk);
  });
  await t.test("inbox pages", async () => {
    await inboxPages(desk);
    const first = await desk.getInbox({ limit: 1 });
    assert.ok(first.next);
    await desk.submitApprovalDecision(APPROVAL, decision("deny"));
    assert.deepEqual(
      (await desk.getInbox({ cursor: first.next })).entries.map(({ entryId }) => entryId),
      ["appr-3"],
    );
    await tell("decided-unread");
    const { next } = await desk.getInbox();
    assert.ok(next);
    const end = await desk.getInbox({ cursor: next });
    assert.deepEqual([end.entries, end.next], [[], undefined]);
  });
  await t.test("spend scope and unavailable cost", async () => {
    await ownSpendOnly(desk, "item-1");
    assert.deepEqual((await desk.getSpend("item-1", "own")).unavailableComponents, []);
    assert.equal((await desk.getSpend("item-2", "own")).unavailableComponents.length, 1);
  });
});

test("approval inbox tracks the decision time and order", async (t) => {
  const { desk, decision } = await setup(t);
  const view = await desk.getApproval("appr-3");
  const cmd = decision("deny");
  const receipt = await desk.submitApprovalDecision("appr-3", {
    ...cmd,
    payload: { ...cmd.payload, expectedDigest: view.scope.scopeDigest },
  });
  const {
    entries: [entry],
    snapshot,
  } = await desk.getInbox({ state: "all" });
  assert.ok(entry);
  assert.deepEqual(
    [entry.entryId, entry.updatedAt, entry.actor, entry.delivery, entry.replyTo],
    ["appr-3", receipt.acceptedAt, view.scope.actorRef, [], undefined],
  );
  assert.deepEqual(entry.links, [{ operationId: "GetApproval", targetId: "appr-3", itemId: "item-3" }]);
  assert.ok(entry.createdAt < snapshot.takenAt);
  assert.equal(entry.body.disclosureScopeRef, snapshot.projectId);
  assert.equal(snapshot.projection.id, "inbox");
});

test("queue timestamps and refresh eligibility follow the stand-in clock", async (t) => {
  const { desk, setTime } = await setup(t);
  const refresh = () => desk.getTicketQueue({ refresh: "now" });
  const { answer } = await refresh();
  assert.ok(answer);
  assert.ok(answer.list.tickets.every(({ createdAt }) => createdAt < answer.at));
  const next = Date.parse(answer.at) + 60_000;
  assert.equal((await refresh()).refreshFrom, new Date(next).toISOString());
  await setTime(next);
  assert.equal((await refresh()).refreshFrom, undefined);
});

test("launcher validates its arguments and controls", { timeout: 12000 }, async (t) => {
  for (const arg of ["misspelled", "--unknown"])
    assert.equal(spawnSync("bash", [start, arg], { env, timeout: 4000 }).status, 1);
  const { desk, tell } = await setup(t, false, "--no-tracker");
  assert.equal((await desk.getTicketQueue()).source, undefined);
  for (const control of [
    "misspelled",
    {},
    { now: Infinity },
    { now: NaN },
    { now: -1 },
    { now: 0, dropReplyFor: commandId() },
  ])
    await tell(control, "invalid control");
  await tell("empty");
  assert.deepEqual((await desk.listWork()).items, []);
});
