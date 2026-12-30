import { afterAll, afterEach, beforeAll, describe, expect, it, spyOn } from "bun:test";
import { EventEmitter } from "node:events";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { standInFor } from "@acharapakha/factory-testkit-processes";
import type { createCommands } from "../apps/cli/src/commands.ts";
import { criticalRefusal } from "../apps/cli/src/critical.ts";
import { diffVerb } from "../apps/cli/src/diff-verb.ts";
import { refusalMessage } from "../apps/cli/src/refusal-message.ts";
import { summary, workText } from "../apps/cli/src/status-text.ts";
import { Lab as WholePath } from "../apps/worker/tests/whole-path/lab.ts";
import { TABLE } from "../apps/worker/tests/whole-path/table.ts";
import { places, plan } from "../deploy/local/factory.ts";
import { type Program, type SupervisorSystem, supervise } from "../deploy/local/supervisor.ts";
import { webRequests } from "../deploy/local/test/releases.ts";
import { inventoryBlockers, reopen, waitForUpdate } from "../deploy/local/update.ts";
import { githubCodeHost } from "../packages/connectors/github/src/index.ts";
import { publishedTexts } from "../packages/connectors/github/src/published.ts";
import { localStepUp, memoryStepUpStore } from "../packages/connectors/stepup-local/src/index.ts";
import { digest, digestBytes } from "../packages/contracts/src/digest.ts";
import { type BaseJoinRequest, validateRunId } from "../packages/contracts/src/index.ts";
import { minute, usageLines } from "../packages/contracts/src/words/index.ts";
import { criticalFindings } from "../packages/domain/policy/src/critical.ts";
import { brokerActivities, pullRequestText } from "../packages/features/broker/src/activities/index.ts";
import { publishedChange } from "../packages/features/broker/src/activities/published.ts";
import { readChange } from "../packages/features/broker/src/api/index.ts";
import { fixture, head } from "../packages/features/broker/tests/fakes.ts";
import { card, type StoredApproval } from "../packages/features/human-desk/src/api/card.ts";
import { codeHost, restless } from "../packages/features/pipeline/tests/code-host.ts";
import type { Fakes } from "../packages/features/pipeline/tests/contract-checks.ts";
import { type Item, Lab, PROJECT, shipPlan, shippedType } from "../packages/features/pipeline/tests/harness.ts";
import type { Reads } from "../packages/platform-db/src/index.ts";
import { NOW, statusFacts } from "./apple-words.ts";

const testCleanups: (() => unknown)[] = [];
function registerTestCleanup(cleanup: () => unknown): void {
  testCleanups.push(cleanup);
}

const OWNERS_NOTE = "Please say that it is a wide one";

const title =
  "a ticket is worked on, sent back, corrected, approved and merged once, though the runner and the worker are killed";
const moments = ["after the push", "before the push", "before the opening", "during the join"] as const;
type Moment = (typeof moments)[number];

async function recoverPublication(moment: Exclude<Moment, "during the join">) {
  const f = fixture();
  await f.ready();
  const step = moment === "before the opening" ? "pr" : "push";
  if (step === "pr") await f.send("push");
  const request = f.request(step);
  const { operationId, scope, stepId } = request;
  const sent = f.sends.length;
  if (moment === "after the push") {
    const push = f.host.pushBranch;
    f.host.pushBranch = async (input) => {
      const result = await push(input);
      f.store.failCommit = true;
      return result;
    };
    await expect(f.dispatch(request)).rejects.toThrow(/commit_failed/);
    const restarted = brokerActivities(f.deps);
    expect((await restarted["effect.dispatch.v1"](request)).receiptState).toBe("uncertain");
    const proof = await restarted["effect.probe.v1"]({ operationId, scope, stepId, from: "reconciling" });
    if (!("variant" in proof && proof.variant === "present_matching")) expect.unreachable();
    expect(
      (
        await restarted["effect.reconcile.v1"]({
          variant: "probe",
          operationId,
          scope,
          stepId,
          probeEvidenceRef: proof.evidenceRef,
          reconcileAttempt: 1,
        })
      ).receiptState,
    ).toBe("verified");
    expect(f.sends).toHaveLength(sent + 1);
    await f.send("pr");
    expect(f.sends).toHaveLength(sent + 2);
    return;
  }
  f.store.afterCommit = () => Promise.reject(new Error("worker lost before send"));
  await expect(f.dispatch(request)).rejects.toThrow("worker lost before send");
  const restarted = brokerActivities(f.deps);
  expect((await restarted["effect.dispatch.v1"](request)).receiptState).toBe("uncertain");
  const show = f.hide();
  const probe = () => restarted["effect.probe.v1"]({ operationId, scope, stepId, from: "reconciling" });
  f.time.value += 5 * 60_000 - 1;
  await expect(probe()).rejects.toMatchObject({ type: "absence_not_settled", nextRetryDelay: 1 });
  expect(f.sends).toHaveLength(sent);
  f.time.value += 1;
  expect(await probe()).toMatchObject({ variant: "absent", authoritative: true });
  show();
  await f.send(step);
  expect(f.sends).toHaveLength(sent + 1);
}

async function pending(lab: Lab, item: Item, previous?: string) {
  await lab.env.idle();
  const { approval } = await item.state();
  if (approval?.state !== "pending" || approval.approvalId === previous)
    expect.unreachable(
      JSON.stringify({ state: await item.state(), calls: item.calls.slice(-12).map(({ name }) => name) }),
    );
  const { approvalId, scopeDigest } = approval;
  return { approvalId, scopeDigest };
}

async function approvePending(lab: Lab, item: Item, previous?: string) {
  const approval = await pending(lab, item, previous);
  await item.resolveApproval("approved", approval);
  return approval.approvalId;
}

function publication(reviewed: boolean) {
  const scenario = restless(0, "broker");
  const { host, fakes } = scenario;
  const dispatch = fakes["effect.dispatch.v1"];
  const join = fakes["gate.joinBase.v1"];
  if (!dispatch || !join) expect.unreachable();
  const head = () => (host.base === 1 ? `${host.head}` : `${host.head}.${host.base}`);
  let mainMoved = false;
  let joinTries = 0;
  let joined: Awaited<ReturnType<typeof join>> | undefined;
  const activities: Fakes = {
    ...fakes,
    "gate.planPublication.v1": async (request) => {
      const { proposal } = shipPlan(request, head());
      const operationKey = `publish-${head()}`;
      if (host.sent.includes(`${operationKey} pr`)) return { variant: "not_now" };
      return {
        variant: "planned",
        plan: { proposal: { ...proposal, operationKey, effectClass: "open_pr", steps: proposal.steps.slice(0, 2) } },
      };
    },
    "gate.planShip.v1": async (request) => {
      const { proposal, mergeStepId } = shipPlan(request, head());
      return {
        proposal: { ...proposal, steps: proposal.steps.slice(2).map((step) => ({ ...step, dependsOn: [] })) },
        mergeStepId,
      };
    },
    "effect.dispatch.v1": async (input) => {
      if (reviewed && input.operationKey === "op-key-2" && input.stepId === "merge") {
        mainMoved = true;
        return {
          operationId: input.operationId,
          stepId: input.stepId,
          receiptState: "denied",
          recoveryRef: "base_moved",
          observationRefs: [],
        };
      }
      return dispatch(input);
    },
    "gate.joinBase.v1": async (input) => {
      if (!mainMoved) return { variant: "unmoved" };
      joinTries += 1;
      if (joined) return joined;
      joined = await join(input);
      throw new Error("worker lost after storing the join");
    },
  };
  return { ...scenario, activities, joinTries: () => joinTries };
}

describe(title, () => {
  let lab: Lab;
  let runner: WholePath;
  beforeAll(async () => {
    [lab, runner] = await Promise.all([Lab.open(), WholePath.open()]);
  });
  afterAll(async () => {
    await Promise.all([lab.env.teardown(), runner.close()]);
  });

  // Every poll starts fresh broker and GitHub bindings. The initial failed checks can outlive the POST.
  for (const ending of ["green", "red", "refused", "crash"] as const) {
    it(`the first poll is red, then the rerun is ${ending}`, async () => {
      const f = fixture();
      await f.ready();
      await f.send("push");
      await f.send("pr");
      const repo = f.store.source.repo;
      const root = `https://api.github.com/repos/${repo.owner}/${repo.name}`;
      const run = {
        id: 22,
        url: `${root}/actions/runs/22`,
        repository: { url: root },
        head_sha: head,
        head_branch: f.store.source.branch,
        pull_requests: [{ number: 7 }],
        workflow_id: 1,
        event: "pull_request",
        check_suite_id: 8,
        run_attempt: 1,
        status: "completed",
        conclusion: "failure",
      };
      const posts: string[] = [];
      const failed = {
        name: "test",
        kind: "check_run",
        suiteId: 8,
        appId: 7,
        checkRunId: 10,
        status: "completed",
        conclusion: "failure",
      } as const;
      f.remote.facts.checks_on_head = {
        status: "known",
        checks: { headSha: head, overall: "failed", entries: [failed], awaited: "ci_failed:test" },
      };
      const { entry, stagePlans } = shippedType(ending === "green" ? "ticket-with-review" : "ticket-first");
      const { host, fakes } = codeHost(["green"]);
      const dispatch = fakes["effect.dispatch.v1"];
      if (!dispatch) expect.unreachable();
      const activities: Fakes = {
        ...fakes,
        "effect.dispatch.v1": async (request) => {
          if (request.stepId !== "merge" || host.head !== 1) return dispatch(request);
          const open = () =>
            githubCodeHost({
              gh: {
                hostname: "github.com",
                account: "owner",
                allowedRepos: [repo],
                exec: async () => "synthetic-login",
              },
              transport: async ({ method, url }) => {
                if (method === "POST") {
                  posts.push(url);
                  if (ending === "crash" || ending === "red") f.store.failCommit = true;
                  return new Response(null, { status: ending === "refused" ? 403 : 201 });
                }
                if (url === "https://api.github.com/user") return Response.json({ login: "owner" });
                if (url === `${root}/actions/runs?head_sha=${head}&per_page=100`)
                  return Response.json({ total_count: 1, workflow_runs: [run] });
                return new Response(null, { status: 404 });
              },
            });
          const input = { ...f.request("merge"), dispatchAttemptId: request.dispatchAttemptId };
          const github = open();
          f.host.rerunFailed = github.rerunFailed;
          try {
            const ask = brokerActivities(f.deps)["effect.dispatch.v1"];
            if ((ending === "crash" || ending === "red") && f.store.op.rerun?.state === "due") {
              // The POST succeeded, but its result was lost and GitHub still shows attempt one.
              await expect(ask(input)).rejects.toThrow("commit_failed");
              expect(f.store.op.failedChecks).toMatchObject([{ name: "test" }]);
              if (ending === "red") run.status = "queued";
            }
            const answer = await ask(input);
            expect(await ask(input)).toStrictEqual(answer);
            if (answer.receiptState === "observed") return dispatch(request);
            return { ...answer, operationId: request.operationId };
          } finally {
            await github.dispose();
          }
        },
        "gate.returnCi.v1": async () => {
          host.head++;
          return { variant: "returned", ref: "finding", number: 1 };
        },
      };
      await lab.item({ workDefinition: entry.definition, stagePlans }, activities, async (item) => {
        const first = await approvePending(lab, item);
        await item.called("effect.dispatch.v1", 3);
        expect(posts).toHaveLength(0);
        await item.sleep("1 minute");
        if (ending === "green" || ending === "red") {
          const { ciWaitUntil } = Object(item.inputs("pipeline.recordTransition.v1").at(-1));
          const { wait } = readChange(f.store.op);
          if (!wait || !ciWaitUntil) expect.unreachable();
          const facts = statusFacts({
            status: "running",
            stage: "ship",
            waitsFor: wait,
            waitUntil: ciWaitUntil,
            openApprovals: 0,
          });
          const status = summary({ ...facts, openApprovals: null, openQuestion: false }, await lab.env.currentTimeMs());
          expect(status.action).toBeUndefined();
          expect(status.now).toBe("A check on the pull request failed: test.");
          expect(status.next).toBe(
            `the factory tries to run the failed check once more and waits until ${minute(ciWaitUntil)} for the result.`,
          );
          await item.sleep("1 minute");
          expect(item.inputs("gate.returnCi.v1")).toHaveLength(0);
          run.status = "completed";
          run.run_attempt = 2;
          if (ending === "green") {
            run.conclusion = "success";
            f.remote.facts.checks_on_head = {
              status: "known",
              checks: {
                headSha: head,
                overall: "green",
                entries: [{ ...failed, checkRunId: 11, conclusion: "success" }],
              },
            };
          }
          await item.sleep("1 minute");
        } else if (ending === "crash") await item.sleep("1 minute");
        expect(posts).toStrictEqual([`${run.url}/rerun-failed-jobs`]);
        if (ending === "green") {
          expect(item.inputs("gate.returnCi.v1")).toHaveLength(0);
          expect(item.inputs("approval.request.v1")).toHaveLength(1);
          expect(f.sends).toHaveLength(3);
          expect((await item.result()).edgeCounters).toStrictEqual({
            impl_passed: 1,
            review_passed: 1,
            ship_passed: 1,
          });
        } else {
          await item.called("gate.returnCi.v1");
          const beforeReturn = item.calls.slice(
            0,
            item.calls.findIndex(({ name }) => name === "gate.returnCi.v1"),
          );
          expect(beforeReturn.findLast(({ name }) => name === "pipeline.recordTransition.v1")?.input).toHaveProperty(
            "ciWaitUntil",
          );
          expect(f.sends).toHaveLength(2);
          await approvePending(lab, item, first);
          expect((await item.result()).edgeCounters.ship_sent_back).toBe(1);
        }
      });
    });
  }

  for (const moment of moments) {
    it(moment === "after the push" ? title : `${title} (${moment})`, async () => {
      const reviewed = moment === "during the join";
      const planned = checkPlan();
      await checkSupervision(planned, "runner");
      await checkSupervision(planned, "worker");
      await checkSupervision(planned);
      await checkPullRequestText(reviewed);
      checkStatus(reviewed);
      await checkApprovalCodes(reviewed);
      await runner.ticket(TABLE, async (ticket) => {
        ticket.world.losses = 1;
        await ticket.start();
        await ticket.resolve(await ticket.asked(), "approved");
        expect((await ticket.end()).item.tag).toBe("closed");
        expect(ticket.world.turns.map(({ state }) => state)).toStrictEqual(["abandoned", "committed"]);
        expect(new Set(ticket.world.opened).size).toBe(2);
        expect(ticket.world.problems).toStrictEqual([]);
        expect(ticket.world.leftovers()).toStrictEqual([]);
      });
      if (!reviewed) await recoverPublication(moment);
      const scenario = publication(reviewed);
      const { entry, stagePlans } = shippedType(reviewed ? "ticket-with-review" : "ticket-first");
      await lab.item({ workDefinition: entry.definition, stagePlans }, scenario.activities, async (item) => {
        const { host } = scenario;
        const admission = standInAdmission(item.itemId);
        await expect(updateWith()).resolves.toBeUndefined();
        expect(admission.draining).toBe(true);
        await admission.reopen();
        expect(admission.draining).toBe(false);
        const publishId = await approvePending(lab, item);
        const first = await pending(lab, item, publishId);
        await expect(updateWith(first.approvalId)).rejects.toThrow(/approvals: 1/);
        admission.active = true;
        await expect(admission.update()).rejects.toThrow(new RegExp(item.itemId));
        expect(admission.draining).toBe(true);
        expect(host.sent).toStrictEqual(["publish-1 push", "publish-1 pr"]);
        host.head += 1;
        await item.resolveApproval("denied", { ...first, sentBack: true });
        const correction = await approvePending(lab, item, first.approvalId);
        const approval = await pending(lab, item, correction);
        expect(host.sent).toStrictEqual(["publish-1 push", "publish-1 pr", "publish-2 push", "publish-2 pr"]);
        expect(approval.scopeDigest).not.toBe(first.scopeDigest);
        expect(refusalMessage("approval_closed", {})).toMatch(/This approval request is closed/);
        await item.signal("pipeline.approvalResolved.v1", {
          projectId: PROJECT,
          approvalId: first.approvalId,
          scopeDigest: first.scopeDigest,
          state: "approved",
        });
        expect((await item.state()).approval).toMatchObject({ approvalId: approval.approvalId, state: "pending" });
        await item.resolveApproval("approved", approval);
        if (reviewed) {
          await item.called("gate.joinBase.v1");
          await item.sleep("1 minute");
          const joined = await approvePending(lab, item, approval.approvalId);
          const fresh = await pending(lab, item, joined);
          expect(fresh.scopeDigest).not.toBe(approval.scopeDigest);
          await checkReadableDiff(fresh.scopeDigest);
          expect(host.sent).toStrictEqual([
            "publish-1 push",
            "publish-1 pr",
            "publish-2 push",
            "publish-2 pr",
            "publish-2.2 push",
            "publish-2.2 pr",
          ]);
          const joins = item.inputs("gate.joinBase.v1") as BaseJoinRequest[];
          expect(scenario.joinTries()).toBe(2);
          expect(joins.at(-1)).toStrictEqual(joins.at(-2));
          await item.resolveApproval("approved", fresh);
        }
        const result = await item.result();
        expect(result.item.tag).toBe("closed");
        admission.active = false;
        await expect(admission.update()).resolves.toBeUndefined();
        expect(admission.draining).toBe(true);
        expect(result.edgeCounters.ship_sent_back).toBe(1);
        expect(await item.runStarts()).toHaveLength(reviewed ? 4 : 2);
        expect(host.sent.filter((effect) => effect.endsWith(" merge"))).toStrictEqual([
          reviewed ? "op-key-2.2 merge" : "op-key-2 merge",
        ]);
        expect(item.inputs("gate.verifyMain.v1")).toHaveLength(1);
      });
    });
  }
});

function checkPlan() {
  const programs = plan(
    places("/factory-test", {}),
    { database: "factory", postgresPort: 5432, temporalPort: 7233, passwords: {} },
    {
      project: {
        file: "/factory-test/project.yaml",
        projectId: PROJECT,
        profileId: "default",
        profiles: {},
        approvalCode: true,
        criticalPaths: [],
        passthrough: false,
        reviewApproval: false,
        helpers: false,
      },
      build: "build",
      apiEnv: {},
      dockerSocket: "/factory-test/docker.sock",
      image: "sandbox:local",
      scanner: "/factory-test/scanner",
    },
    {},
    { stackRuns: false, token: "", boardToken: "", board: { program: "/factory-test/board" } },
  );
  expect(programs.slice(1).map(({ name }) => name)).toStrictEqual([
    "database migration",
    "project setup",
    "API",
    "board",
    "proxy",
    "worker",
    "runner",
  ]);
  return programs.slice(1);
}

async function checkSupervision(programs: readonly Program[], loss?: "runner" | "worker") {
  const handles = new Map<string, ProgramHandle>();
  const stop = new AbortController();
  const ready = Promise.withResolvers<void>();
  const system: SupervisorSystem = {
    start(program) {
      const handle = new ProgramHandle(handles.size + 1);
      handles.set(program.name, handle);
      handle.stdin.on("finish", () => {
        if (program.ready) handle.stdout.write("ready\n");
        else handle.end(0, null);
      });
      return handle;
    },
    send(child, signal) {
      for (const handle of handles.values()) if (child === handle) handle.end(null, signal);
    },
    timer() {
      const { promise } = Promise.withResolvers<"late">();
      return { done: promise, clear() {} };
    },
  };
  const ended = supervise(
    {
      programs: programs.map((program) => (program.ready ? { ...program, ready: /^ready$/ } : program)),
      signal: stop.signal,
      report() {},
      onReady: () => ready.resolve(),
    },
    system,
  );
  await Promise.race([ready.promise, ended]);
  if (loss) {
    const handle = handles.get(loss) ?? expect.unreachable();
    handle.end(null, "SIGKILL");
    await expect(ended).rejects.toThrow(new RegExp(`^${loss} was stopped by SIGKILL`));
  } else {
    stop.abort();
    await expect(ended).resolves.toBeUndefined();
  }
  expect([...handles.values()].every(({ exited }) => exited)).toBe(true);
}

class ProgramHandle extends EventEmitter {
  readonly stdin = new PassThrough();
  readonly stdout = new PassThrough();
  readonly stderr = new PassThrough();
  readonly pid: number;
  exitCode: number | null = null;
  exited = false;

  constructor(pid: number) {
    super();
    this.pid = pid;
  }

  end(code: number | null, signal: NodeJS.Signals | null) {
    if (this.exited) return;
    this.exited = true;
    this.exitCode = code;
    this.stdout.end();
    this.stderr.end();
    this.emit("exit", code, signal);
    this.emit("close");
  }
}

function standInAdmission(itemId: string) {
  const state = { draining: true, active: false, revision: 1 };
  const owner = { baseUrl: "http://127.0.0.1:1234", token: "fixture-owner" };
  const fetch = spyOn(webRequests, "fetch").mockImplementation(async (input, init) => {
    const url = new URL(String(input));
    expect(url.origin).toBe(owner.baseUrl);
    expect(url.pathname.split("/")[3]).toBe(PROJECT);
    if (init?.method === "POST") {
      const command: { payload?: { draining?: unknown } } = JSON.parse(String(init.body));
      const draining = command.payload?.draining;
      if (typeof draining !== "boolean") expect.unreachable();
      state.draining = draining;
      state.revision += 1;
      throw new TypeError("command committed before reply was lost");
    }
    return Response.json({
      projectId: PROJECT,
      mode: "manual",
      maxOpen: 1,
      revision: state.revision,
      draining: state.draining,
      activeItemIds: state.active ? [itemId] : [],
    });
  });
  registerTestCleanup(() => fetch.mockRestore());
  return Object.assign(state, {
    reopen: () => reopen(owner, [PROJECT]),
    update: () => waitForUpdate(owner, [PROJECT], async () => [], 0),
  });
}

function updateWith(approval?: string) {
  const project = {
    projectId: PROJECT,
    lifecycle: "active",
    intakes: [],
    items: [],
    runs: [],
    deliveries: [],
    turns: [],
    effects: [],
    approvals: approval === undefined ? [] : [approval],
  };
  return waitForUpdate(
    undefined,
    [PROJECT],
    async () => inventoryBlockers(JSON.stringify({ state: "complete", projects: [project] }), [PROJECT]).found,
    0,
  );
}

async function checkPullRequestText(reviewed: boolean) {
  const commits = [
    { id: "a".repeat(40), message: "Say hello to the world" },
    { id: "b".repeat(40), message: "Say how big the world is" },
  ];
  const files = [{ path: "greeting.txt", status: "modified" as const, additions: 1, deletions: 1, binary: false }];
  const { title, body } = pullRequestText(commits, {
    files,
    checks: () => ({ lines: ["The factory ran no sandbox checks on this commit."], failedOrUnfinished: 0 }),
    review: reviewed ? "ask_owner" : "none",
    critical: { files: [{ path: "greeting.txt", change: "changed" }], paths: [] },
  });
  const review = reviewed ? "A second agent raised an objection." : "No second agent reviewed this change.";
  expect(title).toBe("Say hello to the world");
  expect(body).toBe(
    [
      "## Summary",
      "> Say how big the world is",
      "- `greeting.txt` +1 -1",
      "## Evidence",
      "The factory ran no sandbox checks on this commit.",
      `- ${review}`,
      "## Merge Danger",
      "No fixed file rule flagged this change.",
      "This change was made by the factory.",
    ].join("\n\n"),
  );
  expect(JSON.stringify({ commits, title, body })).not.toContain(OWNERS_NOTE);
  const published = publishedChange(
    await readCommitText(commits),
    { identifier: "EX-1", id: "ticket-private-id" },
    { title, body, branch: "factory/item" },
    "/factory-test",
  );
  expect(published).toMatchObject({ commits, ticketNamed: [], privatePaths: [] });
  const corrected = await mergeCard({ title, body }, published, files, "corrected");
  expect(corrected).toMatch(
    /Commits: 2, published with these messages:\n\s+[0-9a-f]{12} "Say hello to the world"\n\s+[0-9a-f]{12} "Say how big the world is"\n/,
  );
  expect(corrected).toMatch(/ticket's code and address were searched for/);
  expect(corrected).toMatch(/MAKE A CRITICAL CHANGE.*You sent this ticket's change back/s);
  const first = await mergeCard(
    { title, body },
    { ...published, commits: commits.slice(0, 1) },
    files,
    reviewed ? "reviewed" : "first",
  );
  expect(first).toMatch(
    reviewed
      ? /MAKE A CRITICAL CHANGE.*review_objection: The reviewer asks you to look at this change\./s
      : /No fixed rule calls this change critical/,
  );
  if (!reviewed) return;
  const joined = await mergeCard(
    { title, body },
    {
      ...published,
      commits: [...commits, { id: "c".repeat(40), message: "Join the updated target branch" }],
    },
    files,
    "joined",
  );
  expect(joined).toMatch(/The target branch "main" has moved\./);
  expect(joined).toMatch(/no second agent has read it/);
  expect(joined).toMatch(/MAKE A CRITICAL CHANGE.*review_objection: The reviewer asks you to look at this change\./s);
  expect(joined).toContain(`now:    ${"2".repeat(40)}`);
  expect(joined).toMatch(
    /Commits: 3, published with these messages:\n\s+[0-9a-f]{12} "Say hello to the world"\n\s+[0-9a-f]{12} "Say how big the world is"\n\s+[0-9a-f]{12} "Join the updated target branch"\n/,
  );
  expect(joined).toContain("greeting.txt");
  expect(joined).not.toContain("other.txt");
  for (const shown of [corrected, joined]) {
    expect(shown).toContain(`Pull request title: ${JSON.stringify(title)}\n`);
    expect(shown).toContain(`Pull request text: ${JSON.stringify(body)}\n`);
  }
}

async function mergeCard(
  text: ReturnType<typeof pullRequestText>,
  published: ReturnType<typeof publishedChange>,
  files: NonNullable<Parameters<typeof pullRequestText>[1]>["files"],
  pass: "first" | "reviewed" | "corrected" | "joined",
) {
  const joined = pass === "joined";
  const reviewed = pass === "reviewed";
  const sentBack = pass === "corrected" || joined;
  const previousBase = "1".repeat(40);
  const baseRevision = joined ? "2".repeat(40) : previousBase;
  const headRevision = published.commits.at(-1)?.id ?? expect.unreachable();
  const branch = "factory/item";
  const baseBranch = "main";
  const itemId = "item";
  const traversalId = "ship-traversal";
  const operationKey = "merge";
  const bindingDigest = digest("binding");
  const diffDigest = digestBytes(Buffer.from(diff));
  const answer = { headRevision, diffDigest, answer: "ask_owner", summary: "It changes the greeting.", reasons: [] };
  const requiredChecks = ["build"];
  const representation = digest({ head: branch, base: baseBranch, ...text });
  const targetRef = { system: "host", object: "org/repo#7", revision: baseRevision };
  const facts = {
    action: "merge",
    stepId: "merge",
    operationKey,
    targetRef,
    artifactRevision: headRevision,
    finalRepresentationDigest: digest([targetRef, headRevision, "merge", requiredChecks, representation]),
  };
  const proposal = {
    scope: { itemId, traversalId },
    effectClass: "merge",
    operationKey,
    onPartial: "complete_forward",
    steps: [{ stepId: "merge", actionContract: "merge", destination: { effectClass: "merge" }, dependsOn: [] }],
  };
  const source = {
    ...text,
    repo: { owner: "org", name: "repo" },
    branch,
    headRevision,
    baseBranch,
    baseRevision,
    mergeMethod: "merge",
    openPr: 7,
    requiredChecks,
    published,
    expectedOldRevision: headRevision,
    expectedPreviousRepresentationDigest: representation,
  };
  const effect = {
    bindingDigest,
    proposal,
    steps: [facts],
    body: {
      bindingDigest,
      proposal,
      source,
      steps: [{ action: "merge", facts, live: {} }],
    },
  };
  const mark = {
    hits: criticalFindings({
      findings:
        joined || reviewed
          ? [
              {
                findingId: "review",
                rule: "O9",
                effect: "asks_owner",
                code: "unfavourable",
                subjects: [],
                subjectCount: 0,
                evidenceRefs: [],
              },
            ]
          : [],
      labels: { untrusted: false, sensitive: false, uSources: [], sSources: [] },
      ownSources: [],
      ticketNamed: [],
      privatePaths: [],
      takenBack: false,
      sentBack,
      commands: [],
      answered: [],
    }).map(({ rule, reason, subjects, subjectCount }) => ({ rule, reason, subjects, subjectCount })),
  };
  if (pass === "corrected")
    expect(criticalRefusal({ state: "critical", hits: mark.hits })).toMatchObject({ code: "approval_critical" });
  const stored = {
    waiter: { kind: "item", itemId },
    state: { tag: "pending", scope: { approvalId: "approval", steps: [facts] } },
    changedAt: 1,
    startedSteps: [],
    bindingDigest,
    bundle: {
      labels: { sensitive: false },
      items: [
        { variant: "diff", digest: diffDigest, ref: {} },
        { ref: { kind: "critical_mark" }, digest: digest(mark) },
        ...(reviewed
          ? [{ ref: { kind: "agent_review", id: "review", provenanceRef: "previous" }, digest: digest(answer) }]
          : []),
      ],
    },
  } as unknown as StoredApproval;
  const read = {
    item: async () => ({
      status: "running",
      route: [
        { stageId: joined || reviewed ? "review" : "implement", traversalId: "previous" },
        { stageId: "ship", traversalId },
      ],
    }),
    effect: async () => effect,
    changeSummary: async () => ({ headRevision, baseRevision, diffDigest, files }),
    shipRecords: async (kind: string) => {
      if (kind === "assessment") return [{ mark, facts: { ownerInput: [], projectPaths: [] } }];
      return kind === "joined" && joined
        ? [
            {
              result: { variant: "joined", headRevision },
              request: { traversalId, number: 1 },
              joined: { previousBase, baseRevision },
            },
          ]
        : [];
    },
    returns: async () => (sentBack ? [{ kind: "sent_back", approvalId: "earlier" }] : []),
    openQuestions: async () => [],
    ownerInput: async () => [],
    review: async () => (reviewed ? { answer, phase: "completed", traversalId: "previous", runId: "review" } : null),
  } as unknown as Reads;
  const shown = await card(read, stored, false, []);
  expect(shown.shown, shown.text).toBe(true);
  return shown.text;
}

function checkStatus(reviewed: boolean) {
  const facts = statusFacts({ status: "running", openApprovals: 1 });
  if (reviewed) {
    const base = {
      ...facts,
      approvals: [
        {
          approvalId: "joined",
          createdAt: new Date(NOW).toISOString(),
          commit: "c".repeat(40),
        },
      ],
    };
    const headRevision = "b".repeat(40);
    const runId = "review-run";
    if (!validateRunId(runId)) expect.unreachable();
    const text = workText(
      {
        ...base,
        review: {
          review: {
            variant: "answered",
            runId: runId,
            headRevision,
            diffDigest: digest("diff"),
            answer: "ask_owner",
            summary: "It changes the greeting.",
            reasons: [{ code: "unsure", text: "Is this the wanted greeting?", paths: ["greeting.txt"] }],
            lookedAt: [],
          },
        },
      },
      NOW,
    );
    expect(text).toMatch(/unsure: "Is this the wanted greeting\?" in "greeting\.txt"/);
    expect(text).toContain(`commit ${headRevision}). It read this commit`);
    expect(text).toContain("Later work, if any, was not reviewed.");
    expect(text).toContain(`  For commit: ${"c".repeat(40)}`);
  } else expect(workText(facts, NOW)).not.toMatch(/Review/);
  const count = reviewed ? 2 : 1;
  const usage = usageLines({
    quantitiesByUnit: [
      { unit: "turns", quantity: 2 * count },
      { unit: "agent_seconds", quantity: 100 },
      { unit: "new_input_tokens", quantity: 30 * count },
      { unit: "cached_input_tokens", quantity: 2000 * count },
      { unit: "output_tokens", quantity: 40 * count },
    ],
  });
  expect(usage).toStrictEqual([
    "Agent time: 1 min",
    reviewed
      ? "Tokens: 60 new input, 4,000 cached input, 80 output"
      : "Tokens: 30 new input, 2,000 cached input, 40 output",
  ]);
}

async function checkApprovalCodes(joined: boolean) {
  let now = 59_000;
  const port = localStepUp({
    seed: Buffer.from("12345678901234567890"),
    recoveryHashes: [],
    store: memoryStepUpStore(),
    now: () => now,
    monotonicNow: () => now,
  });
  const corrected = digest("corrected");
  const challenge = await port.challenge("corrected", corrected);
  if (!challenge.ok) expect.unreachable();
  const code = "287082";
  expect(await port.verify(challenge.value, "000000", corrected)).toMatchObject({ ok: false });
  expect(await port.verify(challenge.value, code, corrected)).toMatchObject({ ok: true, value: { method: "totp" } });
  if (!joined) return;
  const afterJoin = digest("joined");
  const replacement = await port.challenge("joined", afterJoin);
  if (!replacement.ok) expect.unreachable();
  expect(await port.verify(replacement.value, code, afterJoin)).toMatchObject({ ok: false });
  now = 1_111_111_109_000;
  const fresh = await port.challenge("joined", afterJoin);
  if (!fresh.ok) expect.unreachable();
  expect(await port.verify(fresh.value, "081804", afterJoin)).toMatchObject({ ok: true, value: { method: "totp" } });
}

const diff = [
  "diff --git a/greeting.txt b/greeting.txt",
  "--- a/greeting.txt",
  "+++ b/greeting.txt",
  "@@ -1 +1 @@",
  "-Hello, world",
  "+Hello, wide world",
  "",
].join("\n");

async function readCommitText(commits: readonly { id: string; message: string }[]) {
  const mirrorPath = realpathSync(mkdtempSync(join(tmpdir(), "first-ticket-mirror-")));
  registerTestCleanup(() => rmSync(mirrorPath, { recursive: true, force: true }));
  mkdirSync(join(mirrorPath, "objects"));
  const baseSha = "1".repeat(40);
  const headSha = commits.at(-1)?.id ?? expect.unreachable();
  standInFor({
    git: ({ args, input }) => {
      const flags = [...args];
      while (flags[0] === "-c") flags.splice(0, 2);
      switch (flags[0]) {
        case "init":
          return {};
        case "rev-list":
          expect(flags).toContain(`${baseSha}..${headSha}`);
          return { stdout: commits.map(({ id }, index) => `${id} ${commits[index - 1]?.id ?? baseSha}\n`).join("") };
        case "cat-file":
          expect(input.trimEnd().split("\n")).toStrictEqual(commits.map(({ id }) => id));
          return {
            stdout: commits
              .map(({ id, message }) => {
                const object = `tree ${"0".repeat(40)}\n\n${message}\n`;
                return `${id} commit ${Buffer.byteLength(object)}\n${object}\n`;
              })
              .join(""),
          };
        case "log":
          return {
            stdout: flags.includes("--name-only")
              ? "greeting.txt\0"
              : diff.replace("+++ b/", "+++ ").replace("--- a/", "--- "),
          };
        default:
          throw new Error(`Unexpected Git arguments: ${args.join(" ")}`);
      }
    },
  });
  const result = await publishedTexts({ mirrorPath, baseSha, headSha });
  if (!result.ok) expect.unreachable(JSON.stringify(result));
  expect(result.value).toStrictEqual({
    commits,
    names: ["greeting.txt"],
    added: [{ path: "greeting.txt", text: "Hello, wide world" }],
  });
  return result.value;
}

async function checkReadableDiff(scopeDigest: string) {
  const approvalId = "approval-joined";
  const commit = "c".repeat(40);
  const bytes = Buffer.from(diff);
  const diffDigest = digestBytes(bytes);
  const client = {
    getApproval: async () => ({
      state: "pending",
      scope: { approvalId, scopeDigest, steps: [{ artifactRevision: commit }] },
      bundle: { items: [{ variant: "diff", digest: diffDigest, ref: { id: "diff-joined" } }] },
    }),
    getEntryEvidence: async (id: string, member: string) => {
      expect([id, member]).toStrictEqual([approvalId, "diff-joined"]);
      return { bytes: bytes.toString("base64"), byteCount: bytes.length };
    },
  };
  const commands = {
    read: async (_project: unknown, _operations: unknown, run: (scope: { client: typeof client }) => unknown) =>
      run({ client }),
  } as unknown as ReturnType<typeof createCommands>;
  expect(
    await diffVerb(commands).run({
      args: [approvalId],
      options: { json: true },
      project: undefined,
      terminal: false,
      ask: async () => expect.unreachable(),
      requireHiddenInput: () => expect.unreachable(),
      askHidden: async () => expect.unreachable(),
      show: () => expect.unreachable(),
    }),
  ).toMatchObject({
    status: "ok",
    data: { commit, scopeDigest, diffDigest, byteCount: bytes.length, bytes: bytes.toString("base64") },
    text: expect.stringContaining("+Hello, wide world"),
  });
}

afterEach(async () => {
  const errors: unknown[] = [];
  for (const cleanup of testCleanups.splice(0).reverse()) {
    try {
      await cleanup();
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length) throw new AggregateError(errors, "Test cleanup failed");
});
