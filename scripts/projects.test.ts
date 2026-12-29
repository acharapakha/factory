import { afterEach, describe, expect, it, jest } from "bun:test";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { MemoryTemporal, workflowBundle } from "@acharapakha/factory-testkit/memory-temporal";
import { standInFor } from "@acharapakha/factory-testkit-processes";
import { findProject } from "../apps/api/src/bindings/project-find.ts";
import { requestKey, requestPaths, store } from "../apps/api/src/bindings/project-requests.ts";
import { closeFixtures, fixtureCleanups } from "../apps/api/tests/fixtures/folder.ts";
import { baseUrl, service } from "../apps/api/tests/fixtures/http.ts";
import { createCommands } from "../apps/cli/src/commands.ts";
import { shownProject } from "../apps/cli/src/project-text.ts";
import { refusalMessage } from "../apps/cli/src/refusal-message.ts";
import { emptyRegistry } from "../apps/cli/src/registry.ts";
import { terminalVerbs } from "../apps/cli/src/terminal-commands.ts";
import { runRegistry } from "../apps/cli/tests/cli-fixture.ts";
import { toolClient } from "../apps/cli/tests/tool-client.ts";
import { ticketSource } from "../apps/worker/tests/whole-path/intake-start.ts";
import { dispatch, mergeOf, planShip } from "../apps/worker/tests/whole-path/item-stand-ins.ts";
import { checked, Ticket } from "../apps/worker/tests/whole-path/lab.ts";
import { HOST } from "../apps/worker/tests/whole-path/run-stand-ins.ts";
import { standIn, TABLE } from "../apps/worker/tests/whole-path/table.ts";
import { commit, World } from "../apps/worker/tests/whole-path/world.ts";
import { writePrivate } from "../deploy/local/factory.ts";
import { freezeUpdate, readAdditionHold } from "../deploy/local/maintenance.ts";
import { PROJECT, recoveryHome, repository } from "../deploy/local/test/home.ts";
import { advance, assertRunning, cleanLaunchers, factory, until } from "../deploy/local/test/launcher.ts";
import { updateCommand } from "../deploy/local/update.ts";
import { deviceLogins } from "../packages/connectors/client-auth-file/src/index.ts";
import { fileSecretStore } from "../packages/connectors/secrets-file/src/index.ts";
import { localStepUp, memoryStepUpStore } from "../packages/connectors/stepup-local/src/index.ts";
import { validateItemId, validateProjectId } from "../packages/contracts/src/index.ts";
import { activities, activityNames, hostQueue } from "../packages/contracts/src/temporal.ts";
import { buildRoute, projectNamespace } from "../packages/platform/temporal/src/index.ts";
import { openRepositoriesFor } from "../packages/platform-db/src/repositories/activity.ts";
import { submitIntake } from "../packages/platform-db/src/repositories/intakes.ts";
import { admissionPolicy, lockStarts } from "../packages/platform-db/src/statements/intakes.ts";
import { projectActive } from "../packages/platform-db/src/statements/project-active.ts";
import type { ProjectTx } from "../packages/platform-db/src/transaction.ts";

function registerTestCleanup(cleanup: () => unknown): void {
  fixtureCleanups.push(cleanup);
}

type Home = Awaited<ReturnType<typeof factory>>;
type Launch = Awaited<ReturnType<Home["launch"]>>;

const queue = ({ at }: Home) => join(at.home, "project-requests");
const hold = (home: Home) => join(queue(home), "hold.json");
const docsFile = ({ at }: Home) => join(at.home, "projects/docs.yaml");

async function askInChat(home: Home, launch: Launch) {
  expect(launch.text()).toMatch(/The factory runs/);
  expect((await home.client.listInstanceProjects()).acceptsProjects).toBe(true);
  const request = await home.askInChat();
  const next = await request.to("ready", launch.text);
  expect(home.readiness().ready).toStrictEqual([PROJECT, next.projectId]);
  return next.projectId;
}

/** Start the shipped ticket workflows in the namespace that the launcher made ready. */
async function work(project: string, number: number) {
  const projectId = checked(project, validateProjectId);
  const built = (await ticketSource(projectId)).build(number);
  if (!built.ok) expect.unreachable();
  const start = { ...built.value, itemId: checked(`item-${number}`, validateItemId) };
  const entry = join(repository, "apps/worker/src/bindings/workflows.ts");
  const env = new MemoryTemporal(await workflowBundle(entry), activityNames, {
    namespace: projectNamespace(projectId),
  });
  registerTestCleanup(() => env.teardown());
  const world = new World(projectId);
  const writes: string[] = [];
  const observed = standIn("effect.dispatch.v1", (world) => async (input) => {
    const outcome = await dispatch(world)(input);
    if (outcome.receiptState === "observed" && !writes.includes(input.stepId)) writes.push(input.stepId);
    return outcome;
  });
  const publication = standIn("gate.planPublication.v1", (world) => async (input) => {
    if (world.codeHost.pullRequest === "open") return { variant: "not_now" };
    const plan = await planShip(world)(input);
    const proposal = {
      ...plan.proposal,
      effectClass: "open_pr",
      operationKey: `publish-${plan.proposal.operationKey}`,
      steps: plan.proposal.steps.slice(0, 2),
    };
    world.plans.set(proposal.operationKey, proposal);
    return { variant: "planned", plan: { proposal } };
  });
  const merge = standIn("gate.planShip.v1", (world) => async (input) => {
    const plan = await planShip(world)(input);
    const proposal = {
      ...plan.proposal,
      steps: plan.proposal.steps.slice(2).map((step) => ({ ...step, dependsOn: [] })),
    };
    world.plans.set(proposal.operationKey, proposal);
    return { ...plan, proposal };
  });
  const replacements = [observed, publication, merge];
  const lines = TABLE.map((line) => replacements.find(({ name }) => name === line.name) ?? line);
  const route = buildRoute({ kind: "work_item", projectId, itemId: start.itemId });
  for (const [execution, taskQueue] of [
    ["control", route.taskQueue],
    ["host", hostQueue(HOST)],
  ] as const) {
    env.worker({
      taskQueue,
      activities: Object.fromEntries(
        lines
          .filter(({ name }) => activities[name].execution === execution)
          .map((line) => [line.name, line.bind(world).run]),
      ),
    });
  }
  const ticket = new Ticket(env, world, start);
  expect((await ticket.start()).workflowId).toBe(route.workflowId);
  await ticket.resolve(await ticket.asked(), "approved");
  const approval = await ticket.asked();
  expect(world.codeHost.pullRequest).toBe("open");
  expect(writes).toStrictEqual(["push", "pr"]);
  expect(approval.scope.steps.map(({ stepId }) => stepId)).toStrictEqual(["merge"]);
  return { ticket, world, writes, approval };
}

async function deliver(
  workItems: readonly Awaited<ReturnType<typeof work>>[],
  confirm?: (approval: Awaited<ReturnType<Ticket["asked"]>>, index: number) => Promise<void>,
) {
  for (const [index, { approval }] of workItems.entries()) await confirm?.(approval, index);
  return Promise.all(
    workItems.map(async ({ ticket, world, writes, approval }) => {
      expect(world.approvals.get(approval.scope.approvalId)).toBe(approval);
      await ticket.resolve(approval, "approved");
      const result = await ticket.end();
      expect(result.item.tag).toBe("closed");
      expect(world.codeHost).toStrictEqual({ main: mergeOf(commit("a")), branch: commit("a"), pullRequest: "merged" });
      expect(writes).toStrictEqual(["push", "pr", "merge"]);
      expect(world.problems).toStrictEqual([]);
      return result;
    }),
  );
}

async function lookupRefusals(home: Home) {
  const logins = deviceLogins(home.at.logins, fileSecretStore);
  const token = (await logins.create("project-test"))();
  const owner = await logins.owner();
  if (!owner) expect.unreachable();
  const folder = join(home.root, "lookup");
  mkdirSync(folder, { mode: 0o700 });
  const first = join(home.at.home, "project.yaml");
  for (const [repository, linearTeam, message] of [
    ["octo/nothing", "Documents", /^GitHub shows no repository octo\/nothing to the factory's login\./],
    ["octo/docs", "ment", /^No Linear team .* "ment"\. Similar teams: DOC \("Documents"\)\.$/],
  ] as const) {
    const request = {
      instanceId: owner.instanceId,
      principalScopeId: "owner",
      requestId: randomUUID(),
      repository,
      linearTeam,
      name: "docs",
      since: new Date().toISOString(),
    };
    await store(folder, request);
    const paths = requestPaths(folder, requestKey(request));
    await findProject(
      [paths.request, first, randomUUID()],
      { FACTORY_LOGIN_ROOT: home.at.logins, FACTORY_TOKEN: token },
      async () => readFileSync(first, "utf8"),
      {
        repository: async (name) => {
          expect(name).toBe(repository);
          if (name === "octo/nothing") return { ok: false, code: "repository_not_found" };
          return {
            ok: true,
            hostname: "github.com",
            account: "octo",
            repo: { owner: "octo", name: "docs" },
            baseBranch: "main",
            settings: {
              connector: "connector-github",
              connectorInstanceId: "github:gh:github.com:octo",
              externalRepoId: "octo:docs",
              baseRef: "main",
            },
          };
        },
        team: async (query) => {
          expect(query).toBe("ment");
          return { ok: false, code: "team_not_found", matches: [{ key: "DOC", name: "Documents" }] };
        },
      },
    );
    const { ok, ...problem } = JSON.parse(readFileSync(paths.found, "utf8"));
    expect(ok).toBe(false);
    expect(existsSync(paths.draft)).toBe(false);
    expect(shownProject({ ...request, state: "refused", problem: { step: "checking", ...problem } }, []).now).toMatch(
      message,
    );
  }
}

async function duplicate(home: Home, launch: Launch, repository: string, linearTeam: string) {
  const attempt = await home.leave({ name: "other", repository, linearTeam });
  await attempt.to("refused", launch.text);
  const { projects } = await home.client.listInstanceProjects();
  const row = projects.find(
    ({ repository: name, linearTeam: team, state }) =>
      name === repository && team === linearTeam && state === "refused",
  );
  if (!row) expect.unreachable(JSON.stringify(projects));
  return { message: shownProject(row, projects).now, projects };
}

async function approvalAccess(
  home: Home,
  ownerToken: string,
  chatToken: string,
  items: readonly Awaited<ReturnType<typeof work>>[],
) {
  const logins = deviceLogins(home.at.logins, fileSecretStore);
  const sessions = new Map(
    await Promise.all(
      [ownerToken, chatToken].map(async (token) => [token, await logins.clientAuth(token).authenticate()] as const),
    ),
  );
  const clock = new Date();
  const send = service(
    {
      clientAuth: (token) => ({
        authenticate: async () => sessions.get(token) ?? { ok: false, error: "unauthenticated" },
      }),
      visibleProjects: () => items.map(({ world }) => ({ projectId: world.projectId, name: "test" })),
    },
    [
      ["GetApproval", () => expect.unreachable("The CLI must refuse before reading the approval")],
      ["GetCommand", () => expect.unreachable("The CLI must refuse before reading the command")],
      ["IssueApprovalChallenge", () => expect.unreachable("The request body must be refused")],
      ["SubmitApprovalDecision", () => expect.unreachable("The request body must be refused")],
    ],
  );
  jest.setSystemTime(clock);
  for (const {
    world,
    approval: { scope },
  } of items) {
    for (const step of ["challenges", "responses"]) {
      const path = `/v1/projects/${world.projectId}/approvals/${scope.approvalId}/${step}`;
      for (const [token, code] of [
        [ownerToken, "invalid_request"],
        [chatToken, "access_denied"],
      ]) {
        const response = await send(path, {
          method: "POST",
          headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
          body: "{}",
        });
        expect(await response.json()).toMatchObject({ code });
      }
    }
    const registry = emptyRegistry({});
    const commands = createCommands(() => ({ baseUrl, token: chatToken, stateDir: join(home.root, "chat") }));
    for (const verb of terminalVerbs(commands)) registry.add(verb);
    const previous = Object.getOwnPropertyDescriptor(globalThis, "fetch") ?? expect.unreachable();
    Object.defineProperty(globalThis, "fetch", {
      ...previous,
      value: (input: Parameters<typeof fetch>[0], init: RequestInit) =>
        send(input instanceof Request ? input.url : String(input), init),
    });
    try {
      const { status, stderr } = await runRegistry(registry, [
        "--project",
        world.projectId,
        "approve",
        scope.approvalId,
      ]);
      expect(status).toBe(1);
      expect(stderr).toContain(refusalMessage("operation_unavailable", {}));
    } finally {
      Object.defineProperty(globalThis, "fetch", previous);
    }
  }
}

/** Use the in-memory MCP transport and the launcher's real project request HTTP handlers. */
async function addThroughTool(home: Home, launch: Launch, ownerToken: string, chatToken: string) {
  const credential = join(home.root, "chat-login");
  writePrivate(credential, chatToken);
  const tool = await toolClient({
    FACTORY_API_URL: baseUrl,
    FACTORY_TOKEN_FILE: credential,
    FACTORY_TOKEN: ownerToken,
    FACTORY_STATE_DIR: join(home.root, "chat"),
  });
  const previous = Object.getOwnPropertyDescriptor(globalThis, "fetch") ?? expect.unreachable();
  const fallback = fetch;
  const versions = { bootstrap: 1, families: [{ family: "public", majors: [1], current: 1, deprecated: [] }] };
  Object.defineProperty(globalThis, "fetch", {
    ...previous,
    value: async (input: Parameters<typeof fetch>[0], init: RequestInit) => {
      const { pathname } = new URL(input instanceof Request ? input.url : input);
      if (pathname === "/versions") return Response.json(versions);
      expect(new Headers(init.headers).get("authorization")).toBe(`Bearer ${chatToken}`);
      const { served } = home.readiness();
      if (pathname === "/v1/capabilities")
        return Response.json({
          versions,
          authorizedChoices: served,
          operations: ["ListInstanceProjects", "RequestProject"],
        });
      if (pathname.endsWith("/capabilities")) {
        const projectId = pathname.split("/")[3] ?? "";
        expect(served).toContain(projectId);
        return Response.json({ projectId, name: "test", versions, channels: [], operations: ["GetAdmission"] });
      }
      return fallback(input, init);
    },
  });
  try {
    expect((await tool.call("projects")).json.acceptsProjects).toBe(true);
    const asked = await tool.call("project_add", { repository: "octo/repo2", team: "Docs", name: "docs" });
    expect(asked.isError, JSON.stringify(asked.json)).toBe(false);
    await until(() => home.readiness().ready.length === 2, launch.text);
    const listed = await tool.call("projects");
    expect(listed.isError, JSON.stringify(listed.json)).toBe(false);
    const second = home.readiness().ready.find((project) => project !== PROJECT) ?? expect.unreachable();
    expect(listed.json.projects).toContainEqual(
      expect.objectContaining({ name: "docs", projectId: second, state: "ready" }),
    );
    return second;
  } finally {
    Object.defineProperty(globalThis, "fetch", previous);
    await tool.close();
  }
}

function additionFiles(home: Home) {
  const requestFiles = readdirSync(queue(home))
    .filter((name) => /\.(request|state)\.json$/.test(name))
    .sort();
  return new Map(
    [docsFile(home), ...requestFiles.map((name) => join(queue(home), name))].map((path) => [
      path,
      readFileSync(path, "utf8"),
    ]),
  );
}

/** The update command talks to the installed API and checks the inventory through the old build. */
function updateFixture(home: Home, projects: readonly string[]) {
  const { env, compose, snapshot } = home;
  const draining = new Set<string>();
  const inventory = { state: "complete", projects: projects.flatMap((projectId) => snapshot({ projectId }).projects) };
  const previous = Object.getOwnPropertyDescriptor(globalThis, "fetch") ?? expect.unreachable();
  const fallback = fetch;
  const send: typeof fetch = Object.assign(
    async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
      const url = new URL(input instanceof Request ? input.url : input);
      const projectId = url.pathname.split("/")[3] ?? "";
      const versions = { bootstrap: 1, families: [] };
      if (url.pathname === "/v1/capabilities")
        return Response.json({ versions, authorizedChoices: projects, operations: [] });
      if (url.pathname.endsWith("/capabilities") && projects.includes(projectId))
        return Response.json({
          projectId,
          name: "test",
          versions,
          operations: ["DrainAdmission", "GetAdmission"],
          channels: [],
        });
      if (/\/admission(?:\/drain)?$/.test(url.pathname) && projects.includes(projectId)) {
        if (init?.method === "POST") {
          const { payload }: { payload: { draining: boolean } } = JSON.parse(String(init.body));
          if (payload.draining) draining.add(projectId);
          else draining.delete(projectId);
        }
        return Response.json({
          projectId,
          draining: draining.has(projectId),
          mode: "manual",
          maxOpen: 1,
          revision: 1,
          activeItemIds: [],
        });
      }
      return fallback(input, init);
    },
    { preconnect: fallback.preconnect },
  );
  async function update(action: "drain" | "stopped" | "abort", settings = env) {
    const output: string[] = [];
    // The launcher fixture owns the transport between commands.
    const current = Object.getOwnPropertyDescriptor(globalThis, "fetch") ?? previous;
    Object.defineProperty(globalThis, "fetch", { ...current, value: send });
    try {
      await updateCommand(
        [action],
        { ...settings, FACTORY_TOKEN: "update-owner" },
        {
          output: { log: (line) => output.push(line), error: (line) => output.push(line) },
          checkLauncher: async (_, launcher) => {
            expect(launcher.name).toBe("factory:up");
          },
          sleep: advance,
          previousStart: async () => [],
          run: async (_program, args) => {
            if (args[0] === "compose") return { stdout: home.get("config") || JSON.stringify(compose) };
            expect(args.slice(1)).toStrictEqual(["inventory"]);
            return { stdout: JSON.stringify(inventory) };
          },
          inspect: async (_, requests) =>
            requests.map(({ projectId }) => ({
              projectId,
              namespace: projectNamespace(projectId),
              state: "registered",
              running: [],
              workflows: [],
            })),
        },
      );
    } finally {
      Object.defineProperty(globalThis, "fetch", current);
    }
    return output.join("\n");
  }
  return { update, draining, inventory };
}

async function withAddedProject() {
  const home = await factory();
  const launch = await home.launch();
  const second = await askInChat(home, launch);
  const items = await Promise.all([work(PROJECT, 1), work(second, 1)]);
  await deliver(items);
  const files = additionFiles(home);
  expect(files.size).toBe(3);
  const maintenance = updateFixture(home, [PROJECT, second]);
  await maintenance.update("drain");
  expect(readAdditionHold(hold(home))?.kind).toBe("update");
  expect<unknown>(readAdditionHold(hold(home))?.projects?.toSorted()).toStrictEqual([PROJECT, second].toSorted());
  expect([...maintenance.draining].sort()).toStrictEqual([PROJECT, second].sort());
  expect((await home.client.listInstanceProjects()).acceptsProjects).toBe(false);
  await launch.stop();
  await maintenance.update("stopped");
  return { home, second, items, files, ...maintenance };
}

async function bothServed(home: Home, second: string, files: Map<string, string>, open: boolean) {
  const { projects, acceptsProjects } = await home.client.listInstanceProjects();
  expect(projects.map(({ name, projectId, state }) => [name, projectId ?? "", state])).toStrictEqual([
    ["factory", PROJECT, "ready"],
    ["docs", second, "ready"],
  ]);
  expect(additionFiles(home)).toStrictEqual(files);
  expect(acceptsProjects).toBe(open);
}

/** Run the repository's admission decision with the rows restored by the backup. */
async function startWhileDraining(project: string, draining: ReadonlySet<string>) {
  const projectId = checked(project, validateProjectId);
  const query: ProjectTx["query"] = async (statement, ..._values) => {
    if (statement.text === lockStarts.text) return [statement.decode({})];
    if (statement.text === projectActive.text) return [statement.decode({ lifecycle: 2 })];
    if (statement.text === admissionPolicy.text) {
      return [statement.decode({ mode: "manual", max_open: 1, revision: 1, draining: draining.has(projectId) })];
    }
    return expect.unreachable(statement.text);
  };
  const db = openRepositoriesFor({
    close: async () => {},
    isOwner: () => true,
    listProjects: async () => [projectId],
    resolveScope: async (_, ref) =>
      ref === projectId ? { ok: true, value: { projectId } } : { ok: false, error: "not_found" },
    withMachineTx: async () => expect.unreachable(),
    withProjectTx: async (_, run) => run({ query, duringWrite: (write) => write({ query }) }),
  });
  const scope = await db.resolveScope({ kind: "service", actorId: "intake", instanceId: "local" }, projectId);
  if (!scope.ok) expect.unreachable();
  const { ticket, workType } = await ticketSource(projectId);
  return submitIntake(scope.value, {
    source: {
      connectorInstanceId: "tickets-1",
      sourceObjectId: "ticket-2",
      ticket: { identifier: "DOC-2", objective: ticket.objective },
      workType,
      setupDigest: "setup",
      releaseId: "release",
      trackerVersion: 1,
    },
    build: () => expect.unreachable("A closed gate must refuse before building a start"),
    ready: () => true,
    blockerIds: [],
    account: { provider: "claude", providerAccountRef: "test" },
    deadlines: () => expect.unreachable(),
  });
}

describe("projects", () => {
  afterEach(async () => {
    try {
      await closeFixtures();
    } finally {
      await cleanLaunchers();
    }
  });
  it("project lookup explains a missing repository or Linear team without writing a draft", async () => {
    await lookupRefusals(await factory());
  });

  it("a chat adds a project to the running factory, and tickets of both projects are delivered side by side", async () => {
    const home = await factory();
    const launch = await home.launch();
    const firstFile = join(home.at.home, "project.yaml");
    const original = readFileSync(firstFile, "utf8");
    const before = home.lines("started");
    const programs = () => {
      const running: { name: string; pid: number }[] = JSON.parse(readFileSync(home.at.running, "utf8"));
      return new Map(running.map(({ name, pid }) => [name, pid]));
    };
    const running = programs();
    expect(before).toHaveLength(2);
    const first = await work(PROJECT, 1);
    const logins = deviceLogins(home.at.logins, fileSecretStore);
    const ownerToken = (await logins.create("project-test"))();
    const chatToken = (await logins.create("project-chat", undefined, undefined, true))();
    const secondId = await addThroughTool(home, launch, ownerToken, chatToken);
    const second = await work(secondId, 1);
    const items = [first, second];
    expect(readFileSync(firstFile, "utf8")).toBe(original);
    expect(home.files()).toStrictEqual(["docs.yaml"]);
    expect(statSync(docsFile(home)).mode & 0o777).toBe(0o600);
    expect(home.lines("started").slice(0, 2)).toStrictEqual(before);
    for (const record of before) assertRunning(Number(record.split(" ")[2]));
    const after = programs();
    for (const [name, pid] of running) expect(after.get(name), name).toBe(pid);
    const written = readFileSync(docsFile(home), "utf8");
    for (const [repository, team] of [
      ["octo/repo2", "Docs"],
      ["Octo/Repo2", "doc"],
    ] as const) {
      expect((await duplicate(home, launch, repository, team)).message).toMatch(
        /already belongs to the project docs\./,
      );
    }
    expect(home.files()).toStrictEqual(["docs.yaml"]);
    expect(readFileSync(docsFile(home), "utf8")).toBe(written);

    const privateFile = join(home.at.home, "projects/private-plans.yaml");
    home.put("draft", home.get("draft").replace("octo:repo2", "octo:repo3").replace("team2", "team4"));
    writePrivate(
      privateFile,
      original.replace(PROJECT, randomUUID()).replace("octo:repo1", "octo:repo3").replace("team1", "team3"),
    );
    const hidden = await duplicate(home, launch, "octo/repo3", "Private");
    rmSync(privateFile);
    expect(hidden.message).toMatch(/^The repository octo\/repo3 already belongs to another project\.$/);
    expect(JSON.stringify(hidden)).not.toContain("private-plans");

    const codes = ["287082", "359152"];
    const codeStore = memoryStepUpStore();
    await approvalAccess(home, ownerToken, chatToken, items);
    await deliver(items, async ({ scope }, index) => {
      const clock = () => 59_000 + index * 30_000;
      const stepUp = localStepUp({
        seed: Buffer.from("12345678901234567890"),
        recoveryHashes: [],
        store: codeStore,
        now: clock,
        monotonicNow: clock,
      });
      const challenge = await stepUp.challenge(scope.approvalId, scope.scopeDigest);
      if (!challenge.ok) expect.unreachable();
      expect(await stepUp.verify(challenge.value, codes[index] ?? "", scope.scopeDigest)).toMatchObject({
        ok: true,
        value: { method: "totp", timeStep: index + 1 },
      });
    });

    await launch.stop();
    const restarted = await home.launch();
    expect(restarted.text()).toMatch(/The factory runs/);
    const { projects } = await home.client.listInstanceProjects();
    expect(projects.map(({ projectId, state }) => [projectId ?? "", state]).sort()).toStrictEqual(
      [[PROJECT, "ready"], [secondId, "ready"], ...Array.from({ length: 3 }, () => ["", "refused"])].sort(),
    );
    await restarted.stop();
    for (const token of [ownerToken, chatToken]) expect(launch.text() + restarted.text()).not.toContain(token);
  });

  it("a request goes on after the launcher dies in each of its steps", async () => {
    const home = await factory();
    home.put("crash-find", "");
    let launch = await home.launch();
    const request = await home.askInChat();
    const ids = new Set<string>();
    const steps = ["find", "setup", "inventory", "worker"] as const;
    for (const [index, step] of steps.entries()) {
      await until(launch.ended, launch.text);
      expect(() => home.remove(`crash-${step}`)).toThrow(/ENOENT/);
      const state = request.read() ?? expect.unreachable();
      ids.add(state.projectId);
      await home.clean();
      const next = steps[index + 1];
      if (next) home.put(`crash-${next}`, "");
      launch = await home.launch();
    }
    const { projectId } = await request.to("ready", launch.text);
    expect([...ids]).toStrictEqual([projectId]);
    expect(home.files()).toStrictEqual(["docs.yaml"]);
    expect((await home.client.listInstanceProjects()).projects).toHaveLength(2);
    const { approval, world } = await work(projectId, 1);
    expect(world.approvals.get(approval.scope.approvalId)?.state).toBe("pending");
    expect(world.problems).toStrictEqual([]);
    await launch.stop();
  });

  it("an added project outlives a restored backup and an ended update", async () => {
    const { home, second, items, files, update, draining } = await withAddedProject();
    const backup = new Map(files);
    for (const relative of ["project.yaml", "installation.json", "project-requests/hold.json"]) {
      const path = join(home.at.home, relative);
      backup.set(path, readFileSync(path, "utf8"));
    }
    const rows = home.get("rows");
    const history = structuredClone(await Promise.all(items.map(({ ticket }) => ticket.end())));
    for (const path of backup.keys()) rmSync(path);
    home.remove("rows");
    expect(existsSync(docsFile(home))).toBe(false);
    expect(home.get("rows")).toBe("");
    for (const [path, text] of backup) writePrivate(path, text);
    home.put("rows", rows);
    const launch = await home.launch();
    expect(launch.text()).toMatch(/The update is not finished, so no project can be added\./);
    expect(history.map(({ item }) => item.tag)).toStrictEqual(["closed", "closed"]);
    await bothServed(home, second, files, false);
    expect(await startWhileDraining(second, draining)).toStrictEqual({
      variant: "refused",
      reason: "admission_draining",
    });
    expect(await update("abort")).toMatch(/Admission is open\./);
    expect(draining.size).toBe(0);
    expect(existsSync(hold(home))).toBe(false);
    await until(() => home.readiness().additions.open, launch.text);
    await bothServed(home, second, files, true);
    await launch.stop();
  });

  it("an added project outlives an update and takes work again", async () => {
    const { home, second, items, files, inventory, draining, update } = await withAddedProject();
    const updated = recoveryHome(undefined, standInFor);
    updated.putJson("inventory", inventory);
    mkdirSync(join(updated.at.home, "projects"), { mode: 0o700 });
    mkdirSync(join(updated.at.home, "project-requests"), { mode: 0o700, recursive: true });
    for (const [path, text] of files) writePrivate(path.replace(home.at.home, updated.at.home), text);
    freezeUpdate(updated.at, [PROJECT, second]);
    const recorded: string[] = [];
    updated.onProgram("runner", (env) => ({
      line: `Runner ready for ${env.FACTORY_PROJECTS} on host ${env.FACTORY_HOST_ID}`,
    }));
    updated.onProgram("close admission", (env) => {
      recorded.push(`close ${env.FACTORY_PROJECTS}`);
    });
    updated.onProgram("reopen admission", (env) => {
      recorded.push(`reopen ${env.FACTORY_PROJECTS}`);
      return { line: "Starting to reopen admission." };
    });
    const next = await updated.start(
      "up",
      async () => {
        expect(await update("abort", updated.env)).toMatch(/Admission is open\./);
        expect(draining.size).toBe(0);
      },
      "--after-update",
    );
    expect(next.text).toMatch(/Starting to reopen admission\./);
    expect(recorded).toStrictEqual([`close ${PROJECT},${second}`, `reopen ${PROJECT},${second}`]);
    expect(updated.read("admission").ready).toStrictEqual([PROJECT, second]);
    expect(existsSync(join(updated.at.home, "project-requests/hold.json"))).toBe(false);
    for (const [path, text] of files)
      expect(readFileSync(path.replace(home.at.home, updated.at.home), "utf8")).toBe(text);
    expect(await update("abort")).toMatch(/Admission is open\./);

    const launch = await home.launch();
    await bothServed(home, second, files, true);
    for (const { ticket } of items) expect((await ticket.end()).item.tag).toBe("closed");
    expect((await duplicate(home, launch, "octo/repo2", "Docs")).message).toMatch(
      /already belongs to the project docs\./,
    );
    const { approval, world } = await work(second, 2);
    expect(world.approvals.get(approval.scope.approvalId)?.state).toBe("pending");
    expect(world.problems).toStrictEqual([]);
    await launch.stop();
  });
});
