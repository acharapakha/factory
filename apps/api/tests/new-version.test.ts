import { afterEach, expect, it } from "bun:test";
import { readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { validateItemId, validateProjectId, validateWorkStatus } from "@acharapakha/factory-contracts";
import { createClient } from "@acharapakha/factory-contracts/sdk";
import { openVersions, transition } from "../src/bindings/new-version.ts";
import { personNeeded } from "../src/bindings/work.ts";
import { closeFixtures, privateRoot } from "./fixtures/folder.ts";
import { baseUrl, serveSdk } from "./fixtures/http.ts";
import { clientAuth } from "./fixtures/items-service.ts";

const first = { type: "found", available: "0123456789".repeat(4), changes: ["First"] } as const;
const later = { ...first, available: "c".repeat(40) };
const old = { type: "startup", installed: false } as const;
const installed = { ...old, installed: true };

// Why: A newer target and a restart must preserve an owner's wait until completion or cancellation.
it("keeps the choice only until installation, cancellation or rollback", () => {
  const current = { state: "current" } as const;
  expect(() => transition(current, { type: "now" })).toThrow(/current.*now/);
  const available = transition(current, first);
  const waiting = transition(available, { type: "once_idle" });
  expect(transition(waiting, old)).toEqual(waiting);
  expect(transition(waiting, { type: "cancel" })).toEqual(available);
  const due = transition(transition(waiting, later), { type: "idle" });
  expect(transition(due, old)).toMatchObject({ state: "due", choice: "once-idle", available: later.available });
  expect(transition(due, { type: "now" })).toMatchObject({ state: "due", choice: "now" });
  expect(() => transition(transition(due, { type: "now" }), { type: "resumed" })).toThrow(/due.*resumed/);
  const updating = transition(due, { type: "began" });
  expect(() => transition(updating, { type: "now" })).toThrow(/updating.*now/);
  for (const state of [available, waiting, due, updating])
    expect(transition(state, installed)).toEqual({ state: "updated" });
  expect(transition(updating, old)).toEqual({
    state: "failed",
    reason: "The new version did not start. The previous one runs.",
  });
});

afterEach(() => closeFixtures());
const running = "a".repeat(40);
const green = { branch: { name: "main" }, workflowRun: { event: "push" }, status: "COMPLETED", conclusion: "SUCCESS" };
function checkout() {
  const env = { FACTORY_DATA_ROOT: privateRoot(), FACTORY_CHECKOUT: "checkout", FACTORY_RUNNING_COMMIT: running };
  const origin = { head: first.available, suites: [green], offline: false };
  const run = async (program: string, args: string[]) => {
    if (origin.offline) throw new Error("offline");
    if (program === "gh")
      return JSON.stringify({
        data: { repository: { object: { checkSuites: { nodes: origin.suites, pageInfo: { hasNextPage: false } } } } },
      });
    switch (args[0]) {
      case "remote":
        return "git@github.com:example/factory.git";
      case "fetch":
        return "";
      case "rev-parse":
        return origin.head;
      case "merge-base":
        return args[2] === running ? running : (args[1] ?? "");
      case "log":
        return "parent second\0Merge branch\0First\nDetails\0\nparent\0Second\0\0";
    }
    throw new Error("Unexpected command");
  };
  return { env, origin, run };
}
const client = (who = "owner") => createClient({ baseUrl, token: `token-${who}` });
const serve = (versions: Awaited<ReturnType<typeof openVersions>>) =>
  serveSdk({ clientAuth: clientAuth("one") }, versions.bindings);
const owns = async ({ principalScopeId }: { principalScopeId: string }) => principalScopeId === "owner-one";
const empty = async () => ({ waitingFor: [], staysOpen: [] });

// Why: Missing, incomplete or unrelated checks must never promote a head.
it("offers only successful pushes and keeps a known version on a failed look", async () => {
  const { env, origin, run } = checkout();
  const versions = await openVersions(env, owns, empty, run);
  serve(versions);
  const read = () => client().getNewVersion();
  for (const suites of [
    [],
    [{ ...green, workflowRun: { event: "pull_request" } }],
    [{ ...green, branch: { name: "topic" } }],
    [green, { ...green, status: "IN_PROGRESS" }],
  ]) {
    origin.suites = suites;
    await versions.look();
    expect((await read()).state).toBe("current");
  }
  origin.suites = [green];
  await versions.look();
  expect(await read()).toMatchObject({
    state: "available",
    running,
    available: first.available,
    changes: ["First", "Second"],
  });
  origin.head = later.available;
  origin.suites = [{ ...green, conclusion: "FAILURE" }];
  await versions.look();
  expect((await read()).available).toBe(first.available);
  origin.offline = true;
  await versions.look();
  expect(await read()).toMatchObject({
    available: first.available,
    sentence: expect.stringMatching(/could not check/i),
  });
});

const choose = (choice: "once-idle" | "now" | "cancel", who?: string) =>
  client(who).chooseNewVersion({ choice, requestId: crypto.randomUUID() });

// Why: No delegated login or owner of only a project can change starts for the installation.
it("accepts only a verified installation owner and releases the pause on now or cancel", async () => {
  const { env, origin, run } = checkout();
  const versions = await openVersions(env, owns, empty, run);
  serve(versions);
  await versions.look();
  for (const who of ["program", "unverified", "chat", "member"])
    await expect(choose("now", who)).rejects.toMatchObject({ problem: { code: "access_denied" } });
  expect((await choose("once-idle")).answer).toMatchObject({
    state: "due",
    sentence: expect.stringContaining(
      "Every ticket has ended. Update by hand: stop the factory with Ctrl-C, then run git merge --ff-only 012345678901, pnpm install --frozen-lockfile and pnpm factory:up.",
    ),
  });
  expect(versions.paused()).toBe(true);
  origin.head = later.available;
  await versions.look();
  expect((await choose("now")).answer).toMatchObject({
    available: later.available,
    choice: "now",
    sentence:
      "Open tickets go on after the restart. Update by hand: stop the factory with Ctrl-C, then run git merge --ff-only cccccccccccc, pnpm install --frozen-lockfile and pnpm factory:up.",
  });
  expect(versions.paused()).toBe(false);
  expect((await choose("cancel")).answer.state).toBe("available");
});

// Why: A crash must preserve the pause, even with one person still to answer after all other work ends.
it("counts only work that can continue and resets on the target", async () => {
  const { env, run } = checkout();
  const projectId = "one",
    itemId = "item";
  if (!validateProjectId(projectId) || !validateItemId(itemId)) expect.unreachable();
  const waitingFor = [{ projectId, itemId, ticket: "EX-1" }];
  const staysOpen = [{ projectId, itemId, ticket: "EX-2", why: "Waits for an answer." }];
  const open = () => openVersions(env, owns, async () => ({ waitingFor, staysOpen }), run);
  const versions = await open();
  serve(versions);
  await versions.look();
  expect((await choose("once-idle")).answer).toMatchObject({ state: "waiting", waitingFor, staysOpen });
  expect(statSync(join(env.FACTORY_DATA_ROOT, "new-version.json")).mode & 0o777).toBe(0o600);
  const again = await open();
  expect(again.paused()).toBe(true);
  serve(again);
  waitingFor.pop();
  expect(await client().getNewVersion()).toMatchObject({
    state: "due",
    sentence: expect.stringContaining("stay open"),
  });
  waitingFor.push({ projectId, itemId, ticket: "EX-2" });
  expect((await client().getNewVersion()).state).toBe("waiting");
  env.FACTORY_RUNNING_COMMIT = later.available;
  const upgraded = await open();
  serve(upgraded);
  expect(upgraded.paused()).toBe(false);
  expect((await client().getNewVersion()).state).toBe("updated");
});

// Why: An unreadable choice must explain why waiting was lost.
it("reports a broken file without keeping starts closed", async () => {
  const { env, run } = checkout();
  const file = join(env.FACTORY_DATA_ROOT, "new-version.json");
  writeFileSync(file, '{"state":"waiting","choice":"once-idle"}');
  serve(await openVersions(env, owns, empty, run));
  // The repair worker reads the same file in another process.
  expect(JSON.parse(readFileSync(file, "utf8"))).not.toHaveProperty("choice");
  expect(await client().getNewVersion()).toMatchObject({
    state: "failed",
    sentence: expect.stringMatching(/choose again/i),
  });
});

// Why: Only work the factory can continue by itself should keep an installation waiting.
it("recognizes questions, approvals, parked work and a run awaiting resume", () => {
  for (const status of ["running", "parked_runtime", "parked_migration", "paused"]) {
    const work = {
      projectId: "one",
      itemId: "one",
      status,
      revision: "1",
      tasks: { variant: "unknown" },
      openSteers: { variant: "unknown" },
      spend: { variant: "unknown" },
    };
    if (!validateWorkStatus(work)) expect.unreachable();
    const facts = { work, reason: {}, progress: {}, openQuestion: false, openApprovals: 0 };
    expect(Boolean(personNeeded(facts))).toBe(status !== "running");
    expect(personNeeded({ ...facts, openApprovals: 1 })).toBeTruthy();
    expect(personNeeded({ ...facts, openQuestion: true })).toBeTruthy();
    expect(personNeeded({ ...facts, progress: { waitsFor: { kind: "resume" } } })).toBeTruthy();
  }
});
