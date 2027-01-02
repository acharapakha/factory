import { afterEach, expect, it, mock, spyOn } from "bun:test";
import { chmodSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { validateItemId, validateProjectId, validateWorkStatus } from "@acharapakha/factory-contracts";
import { createClient } from "@acharapakha/factory-contracts/sdk";
import * as broker from "@acharapakha/factory-features/broker/api";
import * as db from "@acharapakha/factory-platform-db";
import { openVersions, readVersion, replaceVersion, transition } from "../src/bindings/new-version.ts";
import { personNeeded, ticketsBeforeRestart } from "../src/bindings/work.ts";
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
  expect(transition(updating, { type: "prepared" })).toEqual(due);
  expect(() => transition(available, { type: "prepared" })).toThrow(/available.*prepared/);
  expect(() => transition(updating, { type: "now" })).toThrow(/updating.*now/);
  expect(() => transition(updating, { type: "once_idle" })).toThrow(/updating.*once_idle/);
  for (const state of [available, waiting, due, updating])
    expect(transition(state, installed)).toEqual({ state: "updated" });
  expect(transition(updating, old)).toEqual({
    state: "failed",
    reason: "The new version did not start. The previous one runs.",
  });
});

afterEach(() => {
  mock.restore();
  return closeFixtures();
});
const running = "a".repeat(40);
const green = { branch: { name: "main" }, workflowRun: { event: "push" }, status: "COMPLETED", conclusion: "SUCCESS" };
function checkout() {
  const env = { FACTORY_DATA_ROOT: privateRoot(), FACTORY_CHECKOUT: "checkout", FACTORY_RUNNING_COMMIT: running };
  const origin = { head: first.available, suites: [green], fail: "" };
  const run = async (program: string, args: string[]) => {
    if (args[0] === origin.fail) throw new Error("offline");
    if (program === "gh")
      return JSON.stringify({
        data: { repository: { object: { checkSuites: { nodes: origin.suites, pageInfo: { hasNextPage: false } } } } },
      });
    switch (args[0]) {
      case "remote":
        return "git@github.com:example/factory.git";
      case "fetch":
        if (args.join(" ") === "fetch origin main" && origin.fail === "missing") origin.fail = "";
        return "";
      case "rev-parse":
        return origin.head;
      case "merge-base":
        if (origin.fail === "missing") throw new Error("Missing commit");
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
  origin.fail = "fetch";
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
  const due = (await choose("once-idle")).answer;
  expect(due).toMatchObject({
    state: "due",
    sentence: "The factory is updating now. Open tickets go on after the restart.",
  });
  expect((await choose("once-idle")).answer).toEqual(due);
  expect(versions.paused()).toBe(true);
  origin.head = later.available;
  await versions.look();
  expect((await choose("now")).answer).toMatchObject({
    available: later.available,
    choice: "now",
    sentence: expect.stringContaining("Running agents are interrupted twice within a minute or two."),
  });
  expect(versions.paused()).toBe(false);
  expect((await choose("cancel")).answer.state).toBe("available");
});

it("sees the launcher claim a choice during a look and release it on failure", async () => {
  const { env, run, origin } = checkout();
  const file = join(env.FACTORY_DATA_ROOT, "new-version.json");
  const versions = await openVersions(env, owns, empty, run);
  serve(versions);
  await versions.look();
  await choose("once-idle");
  origin.head = later.available;
  const looking = versions.look();
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, "utf8")), state: "updating" }));
  await looking;
  await versions.look();
  for (const choice of ["now", "cancel", "once-idle"] as const)
    await expect(choose(choice)).rejects.toMatchObject({ problem: { code: "invalid_request" } });
  expect(versions.paused()).toBe(true);
  expect(await client().getNewVersion()).toMatchObject({
    state: "updating",
    available: first.available,
    sentence: "The factory is updating now. Open tickets go on after the restart.",
  });
  writeFileSync(file, JSON.stringify({ state: "failed", reason: "Checks failed." }));
  expect(versions.paused()).toBe(false);
  expect(await client().getNewVersion()).toMatchObject({ state: "failed", sentence: "Checks failed." });
  await versions.look();
  await choose("now");
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, "utf8")), state: "updating" }));
  expect(versions.paused()).toBe(false);
  serve(await openVersions(env, owns, empty, run));
  expect(await client().getNewVersion()).toMatchObject({
    state: "failed",
    sentence: expect.stringContaining("previous one runs"),
  });
});

// Why: A crash must preserve the pause, even with one person still to answer after all other work ends.
it("counts only work that can continue and retries verification on restart", async () => {
  const { env, origin, run } = checkout();
  const projectId = "one",
    itemId = "item";
  if (!validateProjectId(projectId) || !validateItemId(itemId)) expect.unreachable();
  const waitingFor = [{ projectId, itemId, ticket: "EX-1" }];
  const staysOpen = [{ projectId, itemId, ticket: "EX-2", why: "Waits for an answer." }];
  const open = () => openVersions(env, owns, async () => ({ waitingFor, staysOpen }), run);
  const versions = await open();
  serve(versions);
  await versions.look();
  await choose("now");
  expect((await choose("once-idle")).answer.sentence).toMatch(/EX-1.*1 other ticket stays open/);
  for (let i = 2; i <= 11; i++) waitingFor.push({ projectId, itemId, ticket: `work-${i}` });
  const { sentence } = await client().getNewVersion();
  expect(sentence).toMatch(/EX-1.*work-10.*1 more/);
  expect(sentence).not.toContain("work-11");
  waitingFor.splice(1);
  expect((await choose("once-idle")).answer).toMatchObject({ state: "waiting", waitingFor, staysOpen });
  expect(statSync(join(env.FACTORY_DATA_ROOT, "new-version.json")).mode & 0o777).toBe(0o600);
  const again = await open();
  expect(again.paused()).toBe(true);
  serve(again);
  waitingFor.pop();
  expect(await client().getNewVersion()).toMatchObject({
    state: "due",
    sentence: expect.stringContaining("Open tickets go on"),
  });
  waitingFor.push({ projectId, itemId, ticket: "EX-2" });
  expect((await client().getNewVersion()).state).toBe("waiting");
  env.FACTORY_RUNNING_COMMIT = later.available;
  origin.head = later.available;
  origin.fail = "merge-base";
  const upgraded = await open();
  serve(upgraded);
  await upgraded.look();
  expect(await client().getNewVersion()).toMatchObject({
    choice: "once-idle",
    available: first.available,
    sentence: expect.stringContaining("Could not verify"),
  });
  origin.fail = "missing";
  await upgraded.look();
  expect(upgraded.paused()).toBe(false);
  expect(await client().getNewVersion()).toMatchObject({ state: "updated", sentence: "The factory has been updated." });
});

it("withdraws the due notice when it cannot read open tickets", async () => {
  const { env, run } = checkout();
  let offline = false;
  const versions = await openVersions(env, owns, () => (offline ? Promise.reject(new Error("offline")) : empty()), run);
  serve(versions);
  await versions.look();
  expect((await choose("once-idle")).answer.state).toBe("due");
  offline = true;
  expect(await client().getNewVersion()).toMatchObject({
    state: "waiting",
    sentence: expect.stringContaining("Could not read the open tickets"),
  });
});

it("clears a stale pause for both the API and the worker", async () => {
  const { env, run } = checkout();
  const file = join(env.FACTORY_DATA_ROOT, "new-version.json");
  writeFileSync(file, '{"state":"updated","choice":"once-idle"}');
  await openVersions(env, owns, empty, run);
  expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({ state: "updated" });
  writeFileSync(
    file,
    JSON.stringify({ state: "waiting", choice: "once-idle", available: first.available, changes: [] }),
  );
  const release = await openVersions({ FACTORY_DATA_ROOT: env.FACTORY_DATA_ROOT }, owns, empty);
  serve(release);
  expect(release.paused()).toBe(false);
  expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({ state: "current" });
  expect(await client().getNewVersion()).toMatchObject({
    state: "current",
    sentence: "This installation cannot look for newer releases yet.",
  });
});

it("keeps the pause until a later look can save the startup reset", async () => {
  const { env, origin, run } = checkout();
  origin.head = running;
  const file = join(env.FACTORY_DATA_ROOT, "new-version.json");
  writeFileSync(file, JSON.stringify({ state: "waiting", choice: "once-idle", available: running, changes: [] }));
  chmodSync(env.FACTORY_DATA_ROOT, 0o500);
  const versions = await openVersions(env, owns, empty, run);
  try {
    serve(versions);
    expect(versions.paused()).toBe(true);
    expect(await client().getNewVersion()).toMatchObject({
      state: "waiting",
      choice: "once-idle",
      sentence: expect.stringContaining("Could not save"),
    });
  } finally {
    chmodSync(env.FACTORY_DATA_ROOT, 0o700);
  }
  await versions.look();
  expect(versions.paused()).toBe(false);
  expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({ state: "updated" });
  expect((await client().getNewVersion()).sentence).toBe("The factory has been updated.");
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

/** The stored open tickets of an installation, each in the project that its key starts with. */
function openTickets() {
  const stage = { stageId: "implement", traversalId: "implement-1", traversalSeq: 1 };
  const run = { runId: "run-1", assignmentId: "assignment-1", phase: "in_turn", reserved: true };
  const works = new Map<string, object>();
  const slots = new Set<string>();
  const granted = new Set<string>();
  type Stored = { status?: string; runs?: object[]; stageId?: string; roundRetry?: object; until?: string };
  const put = (key: string, { status = "running", runs = [], until, ...traversal }: Stored = {}) =>
    works.set(key, {
      item: { status, revision: 1, endReason: null, ciWaitUntil: until ?? null },
      traversal: { ...stage, ...traversal },
      movedAt: new Date(),
      runs,
    });
  const none = async () => new Map();
  spyOn(db, "readAfterStarts").mockImplementation(async ({ projectId }, read) =>
    read(
      {
        openIntakes: async () =>
          [...works.keys()]
            .filter((key) => key.startsWith(projectId))
            .map((key) => ({ itemId: `item-${key}`, ticket: { identifier: key } })),
        work: async (itemId: string) => works.get(itemId.slice("item-".length)),
        waitingForStep: async () => new Set(),
        waitingForSlot: async () => slots,
        holdingSlot: async () => granted,
        openQuestions: async () => [],
        itemEffects: async (ids: string[]) => new Map(ids.map((id) => [id, {}])),
        missingWorkflows: async () => new Set(),
        standstills: none,
        repairWaits: none,
        providerWaits: none,
        lastReturns: none,
      } as unknown as db.Reads,
      true,
      async () => false,
    ),
  );
  const tickets = async (begun = false) => {
    const open = await Promise.all(
      ["ONE", "TWO"].map((projectId) => ticketsBeforeRestart({ projectId } as unknown as db.ProjectContext, begun)),
    );
    return {
      waitingFor: open.flatMap((group) => group.waitingFor),
      staysOpen: open.flatMap((group) => group.staysOpen),
    };
  };
  return { put, slots, granted, run, tickets };
}
const roundRetry = { at: "2099-01-02T05:04:05.000Z", reason: "task_text_unsafe" };

// Why: the client refused an answer with tickets of two projects, so nobody saw the planned update.
it("answers the choice and the next question while tickets of several projects are open", async () => {
  const { env, run } = checkout();
  const open = openTickets();
  open.put("ONE-1", { runs: [open.run] });
  open.put("TWO-1", { runs: [open.run] });
  open.put("TWO-2", { status: "paused" });
  const versions = await openVersions(env, owns, open.tickets, run);
  serve(versions);
  await versions.look();
  const { answer } = await choose("once-idle");
  expect(answer).toMatchObject({
    state: "waiting",
    waitingFor: [{ ticket: "ONE-1" }],
    staysOpen: [],
    sentence: expect.stringContaining("Waiting for ONE-1, TWO-1. 1 other ticket stays open"),
  });
  expect(await client().getNewVersion()).toEqual(answer);
});

// Why: a ticket that failed the same way for hours held back the update that could repair it.
it("updates while a ticket waits for its next try, and the ticket goes on afterwards", async () => {
  const { env, origin, run } = checkout();
  const file = join(env.FACTORY_DATA_ROOT, "new-version.json");
  const open = openTickets();
  open.put("ONE-1", { roundRetry });
  const versions = await openVersions(env, owns, open.tickets, run);
  serve(versions);
  await versions.look();
  expect((await choose("once-idle")).answer).toMatchObject({
    state: "due",
    waitingFor: [],
    staysOpen: [{ ticket: "ONE-1", why: "Waits for its next try." }],
  });
  // The launcher takes the choice in this way and starts the new version.
  const due = readVersion(file);
  if (due?.state !== "due") expect.unreachable();
  expect(replaceVersion(file, due, transition(due, { type: "began" }))).toBe(true);
  env.FACTORY_RUNNING_COMMIT = first.available;
  const updated = await openVersions(env, owns, open.tickets, run);
  serve(updated);
  expect((await client().getNewVersion()).state).toBe("updated");
  expect(updated.paused()).toBe(false);
  // Its next try is work that a later update waits for again, even before its stored time is cleared.
  open.put("ONE-1", { roundRetry, runs: [open.run] });
  origin.head = later.available;
  await updated.look();
  expect((await choose("once-idle")).answer).toMatchObject({ state: "waiting", waitingFor: [{ ticket: "ONE-1" }] });
});

/** An update that is due, and its command, which looks again before it stops the factory. */
async function dueUpdate(put: (open: ReturnType<typeof openTickets>) => void) {
  const { env, run } = checkout();
  const file = join(env.FACTORY_DATA_ROOT, "new-version.json");
  const open = openTickets();
  put(open);
  const versions = await openVersions(env, owns, open.tickets, run);
  serve(versions);
  await versions.look();
  expect((await choose("once-idle")).answer.state).toBe("due");
  const take = (type: "began" | "prepared") => {
    const stored = readVersion(file) ?? expect.unreachable();
    expect(replaceVersion(file, stored, transition(stored, { type }))).toBe(true);
  };
  /** The command stops the factory only if the answer is still due. */
  const lastLook = async () => {
    take("began");
    take("prepared");
    return (await client().getNewVersion()).state;
  };
  return { open, lastLook };
}

// Why: a slot is granted before anything of the run is stored, and the stop would interrupt the turn that follows.
it("doesn't stop for an update while a slot granted before it became due leads to a turn", async () => {
  const { open, lastLook } = await dueUpdate(({ put }) => put("ONE-1", { roundRetry }));
  open.granted.add("item-ONE-1");
  expect(await lastLook()).toBe("waiting");
  open.put("ONE-1", { roundRetry, runs: [open.run] });
  expect(await client().getNewVersion()).toMatchObject({ state: "waiting", waitingFor: [{ ticket: "ONE-1" }] });
  open.granted.clear();
  open.put("ONE-1", { roundRetry });
  expect((await client().getNewVersion()).state).toBe("due");
  expect(await lastLook()).toBe("due");
});

// Why: a merge held back by the update says that it waits for checks. The update would wait for it and never come.
it("stops for an update after a poll of a merge that the update holds back", async () => {
  const change = spyOn(broker, "readChange");
  const wait = { step: "proposed", kind: "checks" } as const;
  const until = "2099-01-02T05:04:05.000Z";
  change.mockReturnValue({ pullRequest: { variant: "none" }, wait: { ...wait, reason: "ci_base_failed" } });
  const { lastLook } = await dueUpdate(({ put }) => put("ONE-1", { stageId: "ship", until }));
  change.mockReturnValue({ pullRequest: { variant: "none" }, wait });
  expect(await lastLook()).toBe("due");
  // One that was sent just before is still waited for.
  change.mockReturnValue({ pullRequest: { variant: "none" }, wait: { step: "sent", kind: "code_host" } });
  expect(await lastLook()).toBe("waiting");
});

// Why: a ticket that only waits must not hold back an update, however short ago it moved.
it("waits only for an agent at work", async () => {
  const open = openTickets();
  const why = async (runs: object[]) => {
    open.put("ONE-1", { runs });
    return (await open.tickets()).staysOpen[0]?.why;
  };
  const suspended = { ...open.run, phase: "suspended" };
  expect(await why([])).toMatch(/No agent/);
  expect(await why([suspended])).toMatch(/provider/);
  expect(await why([{ ...suspended, reserved: false }])).toMatch(/provider/);
  expect(await why([suspended, open.run])).toBeUndefined();
  for (const phase of ["provisioning", "idle", "recovering", "stopping"])
    expect(await why([{ ...open.run, phase, reserved: false }])).toBeUndefined();
  open.slots.add("item-ONE-1");
  expect(await why([open.run])).toBeUndefined();
  expect(await why([{ ...open.run, phase: "admitting", reserved: false }])).toMatch(/slot/);
});

// Why: a pause and a question leave the present turn running, and the stop would interrupt it.
it("waits for the running turn of a ticket that needs a person", async () => {
  const open = openTickets();
  const waits = async (stored: Parameters<typeof open.put>[1]) => {
    open.put("ONE-1", { status: "paused", ...stored });
    return (await open.tickets()).waitingFor.length > 0;
  };
  expect(await waits({ runs: [open.run] })).toBe(true);
  for (const phase of ["in_turn", "idle", "admitting"])
    expect(await waits({ runs: [{ ...open.run, phase, reserved: false }] })).toBe(false);
  for (const phase of ["stopped", "awaiting_input"])
    expect(await waits({ status: "running", runs: [{ ...open.run, phase }] })).toBe(false);
  const change = spyOn(broker, "readChange");
  const until = "2099-01-02T05:04:05.000Z";
  const pullRequest = { variant: "none" } as const;
  change.mockReturnValue({ pullRequest });
  expect(await waits({ stageId: "ship", until })).toBe(true);
  // The pause holds back what isn't sent yet.
  change.mockReturnValue({ pullRequest, wait: { step: "proposed", kind: "checks" } });
  expect(await waits({ stageId: "ship", until })).toBe(false);
  change.mockReturnValue({ pullRequest, wait: { step: "denied", kind: "checks", reason: "ci_return" } });
  expect(await waits({ stageId: "ship", until })).toBe(false);
});

// Why: the ship stage also waits before it asks for a merge and after a merge that couldn't be confirmed.
it("waits for a change only while it is being merged", async () => {
  const open = openTickets();
  const until = "2099-01-02T05:04:05.000Z";
  const change = spyOn(broker, "readChange");
  const pullRequest = { variant: "none" } as const;
  const waits = async (stored: object, own: ReturnType<typeof broker.readChange> = { pullRequest }) => {
    change.mockReturnValue(own);
    open.put("ONE-1", { stageId: "ship", ...stored });
    return (await open.tickets()).waitingFor.length > 0;
  };
  expect(await waits({})).toBe(false);
  expect(await waits({ until })).toBe(true);
  expect(await waits({ until, stageId: "implement" })).toBe(false);
  expect(await waits({ until, roundRetry })).toBe(false);
  expect(await waits({ until }, { pullRequest, wait: { step: "proposed", kind: "checks" } })).toBe(true);
  for (const reason of ["ci_never_started", "ci_check_missing:build", "ci_only_skipped", "ci_base_failed"])
    expect(await waits({ until }, { pullRequest, wait: { step: "proposed", kind: "checks", reason } })).toBe(false);
  for (const reason of ["ci_failed:build", "in_merge_queue"])
    expect(await waits({ until }, { pullRequest, wait: { step: "proposed", kind: "checks", reason } })).toBe(true);
  const unread = { step: "proposed", kind: "code_host" } as const;
  expect(await waits({ until }, { pullRequest, wait: unread })).toBe(false);
  expect(await waits({ until }, { pullRequest, wait: unread, queued: true })).toBe(true);
  expect(await waits({ until }, { pullRequest, wait: { ...unread, step: "sent" } })).toBe(true);
  const repo = { owner: "octo", name: "one" };
  const merged = { variant: "known", connectorInstanceId: "host", repo, number: 1, mergeRevision: running } as const;
  expect(await waits({ until }, { pullRequest: merged })).toBe(false);
});
