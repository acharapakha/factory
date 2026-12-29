import { expect, onTestFinished, test } from "bun:test";
import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { validateCommandId } from "@acharapakha/factory-contracts";
import { ApiError, createClient } from "@acharapakha/factory-contracts/sdk";
import { inboxPages, ownSpendOnly, workPages } from "../fixtures/read-pages.ts";
import "@acharapakha/factory-testkit/leftovers";

const APPROVAL = "appr-2";
const refused = (code: string) => (error: unknown) => error instanceof ApiError && error.problem.code === code;

function commandId() {
  const id = randomUUID();
  if (!validateCommandId(id)) expect.unreachable();
  return id;
}

const start = join(import.meta.dirname, "start.sh");
const env = { ...process.env, NODE: process.execPath, PATH: "/usr/bin:/bin" };

async function setup(terminal = false, ...args: string[]) {
  const child = spawn("bash", [start, ...args], {
    env,
    serialization: "advanced",
    stdio: terminal ? ["pipe", "pipe", "inherit"] : ["ignore", "pipe", "inherit", "ipc"],
  });
  const closed = once(child, "close");
  onTestFinished(async () => {
    child.kill();
    await closed;
  });
  if (!child.stdout) expect.unreachable();
  const lines = createInterface({ input: child.stdout });
  const [line]: unknown[] = await Promise.race([once(lines, "line"), closed]);
  onTestFinished(() => lines.close());
  if (!(typeof line === "string" && line.startsWith("API "))) expect.unreachable();
  const baseUrl = line.slice(4);
  async function tell(control: string | Record<string, unknown>, expected = "changed") {
    const changed = terminal ? once(lines, "line") : once(child, "message");
    if (terminal) child.stdin?.write(`${control}\n`);
    else child.send(control);
    const [reply]: unknown[] = await Promise.race([changed, closed]);
    if (reply !== expected) expect.unreachable();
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
    if (receipt.disposition !== "applied") expect.unreachable();
    expect(await device.getCommand(receipt.commandId)).toStrictEqual(receipt);
    const question = await device.getApprovalQuestion(APPROVAL);
    if (question.method !== "yes") expect.unreachable();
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
test("challenge expires without ending the approval", async () => {
  const { desk, ask, decision, tell } = await setup(true);
  const issued = await ask();
  if (issued.state !== "issued") expect.unreachable();
  if (issued.expiresAt !== "2026-01-02T03:09:05.000Z") expect.unreachable();
  await tell("advance 300000");
  if ((await desk.getApprovalQuestion(APPROVAL)).state !== "expired") expect.unreachable();
  const attempt = decision();
  await expect(desk.submitApprovalDecision(APPROVAL, attempt, yes(issued.challengeId))).rejects.toMatchObject(
    refused("access_denied"),
  );
  await expect(desk.getCommand(attempt.commandId)).rejects.toMatchObject(refused("access_denied"));
  if ((await desk.getApproval(APPROVAL)).state !== "pending") expect.unreachable();
  const fresh = await ask();
  expect(fresh.challengeId).not.toBe(issued.challengeId);
  await expect(desk.submitApprovalDecision(APPROVAL, decision(), yes(issued.challengeId))).rejects.toMatchObject(
    refused("access_denied"),
  );
  if ((await desk.submitApprovalDecision(APPROVAL, decision(), yes(fresh.challengeId))).disposition !== "applied")
    expect.unreachable();
}, 30_000);

// Both devices can confirm, but a decision in one session closes the request in the other.
test("two devices race and one decision wins", async () => {
  const { desk, phone, ask, decision } = await setup();
  const first = await ask(desk);
  const second = await ask(phone);
  await expect(phone.submitApprovalDecision(APPROVAL, decision(), yes(first.challengeId))).rejects.toMatchObject(
    refused("access_denied"),
  );
  const commands = [decision(), decision()] as const;
  const replies = await Promise.allSettled([
    desk.submitApprovalDecision(APPROVAL, commands[0], yes(first.challengeId)),
    phone.submitApprovalDecision(APPROVAL, commands[1], yes(second.challengeId)),
  ]);
  if (replies.filter(({ status }) => status === "fulfilled").length !== 1) expect.unreachable();
  for (const [index, response] of replies.entries()) {
    const command = commands[index];
    if (!command) expect.unreachable();
    if (response.status === "fulfilled") {
      if (response.value.disposition !== "applied") expect.unreachable();
      expect(await phone.getCommand(command.commandId)).toStrictEqual(response.value);
    } else {
      if (!refused("stale_revision")(response.reason)) expect.unreachable();
      await expect(phone.getCommand(command.commandId)).rejects.toMatchObject(refused("access_denied"));
    }
  }
  if ((await phone.getApproval(APPROVAL)).state !== "approved") expect.unreachable();
  if ((await phone.getInbox({ state: "open" })).entries.some(({ entryId }) => entryId === APPROVAL))
    expect.unreachable();
  if (!(await phone.getInbox({ state: "all" })).entries.some(({ entryId }) => entryId === APPROVAL))
    expect.unreachable();
});

// A client can recover the original result by ID after a write already took effect.
test("a dropped decision reply leaves a recoverable receipt", async () => {
  const { desk, phone, ask, decision, dropReplyFor, tell } = await setup(true, "changed");
  const pending = await desk.getApproval(APPROVAL);
  await tell("scenario usual");
  expect((await desk.getApproval(APPROVAL)).revision).not.toBe(pending.revision);
  await tell("scenario changed");
  const command = decision();
  const proof = yes((await ask()).challengeId);
  await dropReplyFor(command.commandId);
  await expect(desk.submitApprovalDecision(APPROVAL, command, proof)).rejects.toMatchObject({
    message: "Step-up request failed",
  });
  const receipt = await phone.getCommand(command.commandId);
  if (receipt.operationName !== "SubmitApprovalDecision") expect.unreachable();
  if (receipt.disposition !== "applied") expect.unreachable();
  if (receipt.principalScopeId !== "alice") expect.unreachable();
  if (receipt.resultingRef?.id !== APPROVAL) expect.unreachable();
  const approved = await desk.getApproval(APPROVAL);
  if (approved.state !== "approved") expect.unreachable();
  expect(approved.revision).not.toBe(pending.revision);
  expect(approved.withdrawal).toStrictEqual({ eligible: true, startedSteps: [] });
  expect(await desk.submitApprovalDecision(APPROVAL, command, proof)).toStrictEqual(receipt);
  await expect(
    desk.submitApprovalDecision(APPROVAL, { ...command, payload: { ...command.payload, note: "Changed input." } }),
  ).rejects.toMatchObject(refused("IDEMPOTENCY_CONFLICT"));
}, 30_000);

test("stand-in reads follow the live API", async () => {
  const { desk, decision, tell } = await setup();
  await (async () => {
    await workPages(desk);
  })();
  await (async () => {
    await inboxPages(desk);
    const first = await desk.getInbox({ limit: 1 });
    if (!first.next) expect.unreachable();
    await desk.submitApprovalDecision(APPROVAL, decision("deny"));
    expect((await desk.getInbox({ cursor: first.next })).entries.map(({ entryId }) => entryId)).toStrictEqual([
      "appr-3",
    ]);
    await tell("decided-unread");
    const { next } = await desk.getInbox();
    if (!next) expect.unreachable();
    const end = await desk.getInbox({ cursor: next });
    expect([end.entries, end.next]).toStrictEqual([[], undefined]);
  })();
  await (async () => {
    await ownSpendOnly(desk, "item-1");
    expect((await desk.getSpend("item-1", "own")).unavailableComponents).toStrictEqual([]);
    if ((await desk.getSpend("item-2", "own")).unavailableComponents.length !== 1) expect.unreachable();
  })();
}, 30_000);

test("approval inbox tracks the decision time and order", async () => {
  const { desk, decision } = await setup();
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
  if (!entry) expect.unreachable();
  expect([entry.entryId, entry.updatedAt, entry.actor, entry.delivery, entry.replyTo]).toStrictEqual([
    "appr-3",
    receipt.acceptedAt,
    view.scope.actorRef,
    [],
    undefined,
  ]);
  expect<unknown>(entry.links).toStrictEqual([{ operationId: "GetApproval", targetId: "appr-3", itemId: "item-3" }]);
  if (!(entry.createdAt < snapshot.takenAt)) expect.unreachable();
  expect(entry.body.disclosureScopeRef).toBe(snapshot.projectId);
  if (snapshot.projection.id !== "inbox") expect.unreachable();
});

test("queue timestamps and refresh eligibility follow the stand-in clock", async () => {
  const { desk, setTime } = await setup();
  const refresh = () => desk.getTicketQueue({ refresh: "now" });
  const { answer } = await refresh();
  if (!answer) expect.unreachable();
  if (!answer.list.tickets.every(({ createdAt }) => createdAt < answer.at)) expect.unreachable();
  const next = Date.parse(answer.at) + 60_000;
  expect((await refresh()).refreshFrom).toBe(new Date(next).toISOString());
  await setTime(next);
  if ((await refresh()).refreshFrom !== undefined) expect.unreachable();
});

test("launcher validates its arguments and controls", async () => {
  for (const arg of ["misspelled", "--unknown"])
    if (spawnSync("bash", [start, arg], { env, timeout: 4000 }).status !== 1) expect.unreachable();
  const { desk, tell } = await setup(false, "--no-tracker");
  if ((await desk.getTicketQueue()).source !== undefined) expect.unreachable();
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
  expect((await desk.listWork()).items).toStrictEqual([]);
}, 12000);
