import { afterEach, describe, expect, it, mock, spyOn } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { standInFor } from "@acharapakha/factory-testkit-processes";
import * as operator from "../apps/api/src/bindings/project-operator.ts";
import { projectCommand } from "../apps/api/src/bindings/projects.ts";
import { createCommands } from "../apps/cli/src/commands.ts";
import { terminalVerbs } from "../apps/cli/src/terminal-commands.ts";
import { startFromTicket } from "../apps/worker/tests/whole-path/intake-start.ts";
import type { Ticket } from "../apps/worker/tests/whole-path/lab.ts";
import { Lab } from "../apps/worker/tests/whole-path/lab.ts";
import * as run from "../apps/worker/tests/whole-path/run-stand-ins.ts";
import { standIn, TABLE } from "../apps/worker/tests/whole-path/table.ts";
import { readInstalledRelease, recordReleaseVersion, writeBuild } from "../deploy/local/build.ts";
import { ask } from "../deploy/local/command.ts";
import type { StartSystem } from "../deploy/local/factory.ts";
import { cleanHomes, PROJECT, recoveryHome, registerHomeCleanup } from "../deploy/local/test/home.ts";
import { gitRunner } from "../packages/connectors/github/src/git-runner.ts";
import { mirrorRepository } from "../packages/connectors/github/src/mirror.ts";
import { input, install } from "../packages/connectors/runtime-claude/tests/fake.ts";
import { digest } from "../packages/contracts/src/digest.ts";
import { checkRules, validateDeskBody, validateDeskPage } from "../packages/contracts/src/index.ts";
import { toolCatalogue } from "../packages/contracts/src/validate.ts";
import * as projects from "../packages/features/projects/src/api/index.ts";
import {
  type ReleaseChange,
  type RuntimeFacts,
  releaseChanges,
  repositoryPath,
  runtimeManifest,
} from "../packages/features/projects/src/release.ts";
import { failure } from "../packages/features/session/src/activities/host/failures.ts";
import * as database from "../packages/platform-db/src/index.ts";
import * as provision from "../packages/platform-db/src/provision.ts";
import { withStartLock } from "./factory-up-lock.ts";

async function setupOutput(
  args: readonly string[],
  env: NodeJS.ProcessEnv,
  changes?: readonly ReleaseChange[],
  work?: { itemId: string; identifier: string },
) {
  // Exercise the operator's reporting with setup storage and the owner credential answered in memory.
  const realOperator = { ...operator };
  const realProvision = { ...provision };
  const realDatabase = { ...database };
  const realProjects = { ...projects };
  const operatorPath = "../apps/api/src/bindings/project-operator.ts";
  const databasePath = "../packages/platform-db/src/index.ts";
  const provisionPath = "../packages/platform-db/src/provision.ts";
  const projectsPath = "../packages/features/projects/src/api/index.ts";
  mock.module(operatorPath, () => ({
    ...realOperator,
    ownerLogin: async () => ({ actor: { instanceId: "instance-1", actorId: "owner-1", kind: "human" } }),
    openProjectDatabase: async () => ({ directory: {}, service: {} }),
  }));
  mock.module(databasePath, () => ({
    ...realDatabase,
    readAdmission: async () => ({ activeItemIds: work ? [work.itemId] : [] }),
    readItemIntake: async () => work && { ticket: { identifier: work.identifier } },
  }));
  mock.module(provisionPath, () => ({
    ...realProvision,
    openSetupRepositories: () => ({ close: async () => {}, resolveScope: async () => ({ ok: true, value: {} }) }),
  }));
  mock.module(projectsPath, () => ({ ...realProjects, setUpProject: async () => changes }));
  try {
    return await projectCommand(args.slice(2), env, {
      mergeRule: async () => undefined,
      skills: async () => [],
    });
  } finally {
    mock.module(projectsPath, () => realProjects);
    mock.module(provisionPath, () => realProvision);
    mock.module(databasePath, () => realDatabase);
    mock.module(operatorPath, () => realOperator);
  }
}

async function statusOf(ticket: Ticket, stateDir: string, state: "running" | "cancelled" | "failed") {
  const {
    itemId,
    world: { projectId },
  } = ticket;
  const versions = { bootstrap: 1, families: [{ family: "public", majors: [1], current: 1, deprecated: [] }] };
  const path = `/v1/projects/${projectId}`;
  function example(path: string): unknown {
    return JSON.parse(
      readFileSync(new URL(`../packages/contracts/fixtures/valid/human-desk/${path}.json`, import.meta.url), "utf8"),
    ).value;
  }
  const page = example("DeskPage/basic");
  const body = example("DeskBody/approval");
  if (!validateDeskPage(page) || !validateDeskBody(body) || body.variant !== "approval") expect.unreachable();
  const entry = page.entries[0] ?? expect.unreachable();
  const { voidCause: _, previousApprovalId: __, successorApprovalId: ___, ...view } = body.view;
  const pending =
    state === "running" ? [...ticket.world.approvals.values()].filter((row) => row.state === "pending") : [];
  const inbox = {
    snapshot: { ...page.snapshot, projectId, projection: { ...page.snapshot.projection, projectId } },
    entries: pending.map(({ scope }) => ({
      ...entry,
      projectId,
      thread: { itemId },
      actions: [],
      body: {
        ...entry.body,
        labels: view.labels,
        value: {
          variant: "inline",
          data: {
            ...body,
            view: {
              ...view,
              projectId,
              entryId: entry.entryId,
              revision: entry.revision,
              state: "pending",
              scope,
              bundle: {
                ...view.bundle,
                operationKey: scope.steps[0]?.operationKey ?? expect.unreachable(),
                items: view.bundle.items.map((item) =>
                  "ref" in item ? { ...item, ref: { ...item.ref, projectId } } : item,
                ),
              },
            },
          },
        },
      },
    })),
  };
  expect(validateDeskPage(inbox)).toBe(true);
  expect(checkRules(inbox, { projectId, schemaId: "urn:factory:human-desk:DeskPage:1" })).toEqual([]);
  const requests: string[] = [];
  const fetch = spyOn(globalThis, "fetch").mockImplementation(
    Object.assign(
      async (input: RequestInfo | URL) => {
        const url = new URL(input instanceof Request ? input.url : String(input));
        requests.push(url.pathname);
        switch (url.pathname) {
          case "/versions":
            return Response.json(versions);
          case "/v1/capabilities":
            return Response.json({ versions, authorizedChoices: [projectId], operations: [] });
          case `${path}/capabilities`:
            return Response.json({
              versions,
              projectId,
              name: "example",
              operations: ["GetWorkStatus", "GetInbox"],
              channels: [],
            });
          case `${path}/work/${itemId}`:
            return Response.json({
              projectId,
              itemId,
              revision: "rev-1",
              status: state,
              tasks: { variant: "unknown" },
              openSteers: { variant: "unknown" },
              spend: { variant: "unknown" },
            });
          case `${path}/inbox`:
            return Response.json(inbox, { headers: { "cache-control": "no-store" } });
          default:
            return expect.unreachable(url.pathname);
        }
      },
      { preconnect: globalThis.fetch.preconnect },
    ),
  );
  try {
    const commands = createCommands(() => ({ baseUrl: "http://127.0.0.1:8080", token: "synthetic", stateDir }));
    const status = terminalVerbs(commands).find((verb) => verb.name === "status") ?? expect.unreachable();
    const outcome = await status.run({
      project: projectId,
      args: [itemId],
      options: { json: true },
      terminal: false,
      ask: async () => expect.unreachable(),
      requireHiddenInput: () => expect.unreachable(),
      askHidden: async () => expect.unreachable(),
      show() {},
    });
    if (outcome.status !== "ok") expect.unreachable(JSON.stringify({ outcome, requests }));
    return outcome.data;
  } finally {
    fetch.mockRestore();
  }
}

function expectNoPasswords(factory: ReturnType<typeof recoveryHome>, text: string) {
  for (const name of readdirSync(join(factory.at.secrets, "postgres"))) {
    const secret = readFileSync(join(factory.at.secrets, "postgres", name), "utf8").trim();
    expect(text).not.toContain(secret);
  }
}

describe("factory up tickets", () => {
  afterEach(cleanHomes);

  it("an installed release replacement preserves open work through dependency recovery", async () => {
    await withStartLock(async () => {
      const installation: Pick<StartSystem, "repository"> = {};
      const factory = recoveryHome(undefined, standInFor, installation);
      const release = (version: string, commit: string) => {
        const path = join(factory.root, "Cellar", "factory", version);
        mkdirSync(path, { recursive: true });
        writeFileSync(join(path, "release-file"), commit);
        writeBuild(path, commit);
        recordReleaseVersion(path, version);
        installation.repository = path;
        expect(readInstalledRelease(path)).toMatchObject({ version, commit });
        return path;
      };
      const older = release("1.0.0", "a".repeat(40));
      const claude = install();
      registerHomeCleanup(() => claude.dispose());
      const lab = await Lab.open();
      registerHomeCleanup(() => lab.close());
      const profileId = "main";
      const project = {
        profileId,
        storedProfiles: { [profileId]: { provider: "claude", ...claude.spec.profile, modelClass: "coding" } },
        helpers: false,
      };
      const installed = async (workflowBuild: string): Promise<RuntimeFacts> => ({
        workflowBuild,
        sandboxImageDigest: digest("sandbox"),
        packs: [],
        pins: { [profileId]: await claude.runtime.pins() },
      });
      factory.put("mounted", "");
      const initial = await installed("first-build");
      const needed = runtimeManifest(project, initial, toolCatalogue, []);
      let setup: { args: readonly string[]; env: NodeJS.ProcessEnv } | undefined;
      factory.onProgram("project setup", (env, args) => {
        setup = { args, env };
        return undefined;
      });
      const startedBuilds = new Set<string>();
      factory.onProgram("worker", (env) => {
        expect(env.FACTORY_PROJECTS).toBe(PROJECT);
        startedBuilds.add(env.FACTORY_WORKFLOW_BUILD ?? "");
        return undefined;
      });
      factory.onProgram("runner", ({ FACTORY_PROJECTS, FACTORY_HOST_ID }) => ({
        line: `Runner ready for ${FACTORY_PROJECTS} on host ${FACTORY_HOST_ID}\nAPI confirmed program checks for ${FACTORY_PROJECTS}: 1 passed.`,
      }));
      const first = await factory.start("up");
      expect(first.calls).toContain("stack-down");
      await lab.ticket(
        TABLE,
        async (ticket) => {
          const execution = await ticket.start();
          factory.putJson("inventory", factory.snapshot({ openWork: true, items: [{ itemId: ticket.itemId }] }));
          factory.putJson("temporal", { [execution.workflowId]: "open" });
          expect(ticket.itemId).toMatch(/^item-[0-9a-f]{64}$/);
          const waiting = await ticket.asked();
          const visible = () => ticket.world.approvals.get(waiting.scope.approvalId);
          expect(visible()).toEqual(waiting);
          expect(await statusOf(ticket, factory.at.home, "running")).toMatchObject({
            waitingApprovals: [waiting.scope.approvalId],
          });
          const pin = initial.pins[profileId];
          if (!pin) expect.unreachable();
          const upgraded: RuntimeFacts = {
            ...initial,
            workflowBuild: "another-build",
            pins: {
              [profileId]: { ...pin, adapterVersion: "next-adapter", configDigest: digest("next-settings") },
            },
          };
          expect(
            releaseChanges(
              needed,
              runtimeManifest(project, upgraded, toolCatalogue, []),
              upgraded,
              new Set([profileId]),
            ),
          ).toStrictEqual([]);
          claude.update("2.1.357");
          const updated = await installed("first-build");
          const changes = releaseChanges(
            needed,
            runtimeManifest(project, updated, toolCatalogue, []),
            updated,
            new Set([profileId]),
          );
          expect(changes).toEqual([
            { part: "program", provider: "claude", needed: "2.1.356", installed: "2.1.357", affectsTurn: true },
          ]);
          release("1.0.1", "b".repeat(40));
          rmSync(older, { recursive: true });
          expect(existsSync(older)).toBe(false);
          factory.putJson(
            "volumes",
            factory.volumes.map((volume) => ({ ...volume, CreatedAt: "replaced" })),
          );
          const differentStorage = await factory.run("up");
          expect(differentStorage.status).toBe(1);
          expect(differentStorage.stderr).toContain("The Docker volumes differ from the last successful setup.");
          factory.putJson("volumes", factory.volumes);
          if (!setup) expect.unreachable();
          const blocked = await setupOutput(setup.args, setup.env, changes, {
            itemId: ticket.itemId,
            identifier: "EX-1",
          });
          factory.onProgram("project setup", () => ({ line: blocked }));
          const held = await factory.start("up");
          expect(held.text).toContain("Claude is version 2.1.357, and they started with 2.1.356");
          expect(held.text).toContain(`EX-1 (${ticket.itemId})`);
          expect(factory.read("admission")).toMatchObject({ served: [PROJECT], ready: [] });
          expect([...startedBuilds]).toEqual(["a".repeat(12)]);
          expect(visible()).toEqual(waiting);

          const resumed = await factory.run("resume");
          expect(resumed.status).toBe(1);
          expect(resumed.stderr).toContain("Run factory up to check pinned dependencies again.");
          expect([...startedBuilds]).toEqual(["a".repeat(12)]);
          expect(visible()).toEqual(waiting);

          claude.update("2.1.356");
          factory.put("missing-image", "yes");
          const missingImage = await setupOutput(
            setup.args,
            { ...setup.env, FACTORY_SANDBOX_IMAGE_MISSING: "true" },
            undefined,
            { itemId: ticket.itemId, identifier: "EX-1" },
          );
          factory.onProgram("project setup", (env) => {
            expect(env.FACTORY_SANDBOX_IMAGE_MISSING).toBe("true");
            return { line: missingImage };
          });
          const withoutImage = await factory.start("up");
          expect(withoutImage.text).toContain(
            `Docker could not open the required sandbox image ${factory.env.FACTORY_SANDBOX_IMAGE}`,
          );
          expect(factory.read("admission")).toMatchObject({ served: [PROJECT], ready: [] });
          factory.remove("missing-image");
          factory.onProgram("project setup", (env, args) => {
            setup = { args, env };
            return undefined;
          });
          const restarted = await factory.start("up");
          expect(restarted.calls).toContain("stack-down");
          expect([...startedBuilds]).toEqual(["a".repeat(12), "b".repeat(12)]);
          expect(factory.read("admission")).toMatchObject({ served: [PROJECT], ready: [PROJECT] });
          expect(visible()).toEqual(waiting);
          expect(await statusOf(ticket, factory.at.home, "running")).toMatchObject({
            waitingApprovals: [waiting.scope.approvalId],
          });
          await ticket.replay();
          expect(await ticket.start()).toEqual(execution);
          await ticket.resolve(waiting, "approved");
          const { item } = await ticket.end();
          expect(item.tag).toBe("closed");
          expect(ticket.world.codeHost.pullRequest).toBe("merged");
          expect(ticket.world.count("session.runTurn.v1")).toBe(1);
        },
        startFromTicket,
        PROJECT,
      );

      factory.putJson("inventory", factory.snapshot({}));
      const last = await factory.start("up");
      expect(last.text).not.toMatch(/Open tickets keep/);
      if (!setup) expect.unreachable();
      expect(await setupOutput(setup.args, setup.env)).not.toMatch(/Open tickets keep/);
      expectNoPasswords(factory, first.text + last.text);
      expect((await factory.start("resume")).text).toContain("Starting runner");
    });
  });

  it("a changed program starts a new round of its ticket instead of the program", async () =>
    withStartLock(async () => {
      const factory = recoveryHome(undefined, standInFor);
      const claude = install();
      registerHomeCleanup(() => claude.dispose());
      const lab = await Lab.open();
      registerHomeCleanup(() => lab.close());
      claude.update("2.1.357");
      const pinned = await claude.runtime.start(claude.spec);
      const refused = Promise.withResolvers<Error>();
      const turn = standIn("session.runTurn.v1", (world) => async (request) => {
        if (world.count("session.runTurn.v1") === 1) {
          const session = await claude.runtime.start(claude.spec);
          try {
            const events = await Array.fromAsync(session.turn(input));
            expect(events.at(-1)?.type).toBe("turn.completed");
          } finally {
            await session.close();
          }
          return run.runTurn(world)(request);
        }
        throw await refused.promise;
      });
      const journal = standIn("session.readJournal.v1", (world) => async (request) => {
        if (request.logicalTurn.logicalTurnSeq === 1) return run.readJournal(world)(request);
        const { projectId, runId, logicalTurn } = request;
        return { variant: "missing", projectId, runId, logicalTurn };
      });
      const table = [...TABLE.filter(({ name }) => name !== turn.name && name !== journal.name), turn, journal];
      await lab.ticket(table, async (ticket) => {
        const { world } = ticket;
        world.hold = Promise.withResolvers();
        await ticket.start();
        const { fence } = await world.turnBegun.next();
        expect(await ticket.command("stop", fence.runId)).toBeNull();
        await ticket.runIs("stopped");
        world.hold.resolve();
        claude.update("2.1.358");
        await factory.start("up");
        try {
          const events = await Array.fromAsync(pinned.turn(input));
          const event = events.at(-1);
          if (event?.type !== "error") expect.unreachable("the changed program started");
          expect(event.detail).toBe("program_changed");
          refused.resolve(
            failure("turn_lost", {
              kind: "runtime_error",
              errorClass: event.errorClass,
              submissionPhase: "before_input",
              reason: event.detail,
            }),
          );
        } finally {
          await pinned.close();
        }
        expect(await ticket.command("resume", fence.runId)).toBeNull();
        // The ticket doesn't end. A new round starts, and never with the changed program.
        await ticket.skipping(world.roundStarted.next());
        expect(claude.launches()).toHaveLength(1);
        await ticket.command("cancel");
        const ended = await ticket.end();
        if (ended.item.tag !== "cancelled") expect.unreachable(ended.item.tag);
        expect(await statusOf(ticket, factory.at.home, ended.item.tag)).toMatchObject({ status: "cancelled" });
      });
    }));

  // Why: the owner can't start a project with an open ticket again, so the ticket stood still until the next start.
  it("a ticket goes on after the runner of its turn ended, without anybody doing anything", async () =>
    withStartLock(async () => {
      let ahead = 0;
      const factory = recoveryHome(undefined, standInFor, { now: () => Date.now() + ahead });
      const lab = await Lab.open();
      registerHomeCleanup(() => lab.close());
      const ended = Promise.withResolvers<void>();
      const again = Promise.withResolvers<void>();
      let runners = 0;
      factory.onProgram("runner", ({ FACTORY_PROJECTS, FACTORY_HOST_ID }) => {
        runners += 1;
        if (runners === 2) again.resolve();
        return {
          line: `Runner ready for ${FACTORY_PROJECTS} on host ${FACTORY_HOST_ID}\nAPI confirmed program checks for ${FACTORY_PROJECTS}: 1 passed.`,
        };
      });
      // The first turn is lost with its runner, and nothing answers for the host until there is another one.
      const turn = standIn("session.runTurn.v1", (world) => async (request) => {
        if (world.count("session.runTurn.v1") > 1) return run.runTurn(world)(request);
        world.turnBegun.push(world.reserved(request.logicalTurn, request.fence));
        await ended.promise;
        throw failure("turn_lost", {
          kind: "process_killed",
          errorClass: "transient",
          submissionPhase: "submitted",
          reason: "process_killed",
        });
      });
      const journal = standIn("session.readJournal.v1", (world) => async (request) => {
        await again.promise;
        return run.readJournal(world)(request);
      });
      const table = [...TABLE.filter(({ name }) => name !== turn.name && name !== journal.name), turn, journal];
      // The launcher looks around at each notice, and its clock runs fast.
      const looks = setInterval(() => {
        ahead += 500;
        factory.notify();
      }, 20);
      registerHomeCleanup(() => clearInterval(looks));
      const result = await factory.start("up", async () => {
        await lab.ticket(table, async (ticket) => {
          await ticket.start();
          await ticket.world.turnBegun.next();
          factory.crash("runner");
          ended.resolve();
          await ticket.resolve(await ticket.asked(), "approved");
          expect((await ticket.end()).item.tag).toBe("closed");
          expect(runners).toBe(2);
          expect(ticket.world.runs.size).toBe(1);
          expect(ticket.world.turns.map(({ state }) => state)).toStrictEqual(["abandoned", "committed"]);
        });
      });
      expect(result.text).toContain("runner ended with exit code 1");
    }));

  it("a mirrored repository remains after the factory starts", async () =>
    withStartLock(async () => {
      const factory = recoveryHome(undefined, standInFor);
      factory.put("partial", factory.healthy);
      const source = repositoryPath(factory.at.data, PROJECT, "main");
      const copied = "a".repeat(40);
      const url = "https://github.com/octo/repo1.git";
      standInFor({
        "mirror-git": ({ args }) => {
          if (args.includes("clone")) {
            expect(args.at(-2)).toBe(url);
            expect(args).toContain("main");
            return {};
          }
          expect(args).toContain(`--git-dir=${source}`);
          if (args.includes("config")) return { stdout: `remote.origin.url\n${url}\0` };
          if (args.includes("rev-parse")) return { stdout: copied };
          if (args.includes("fetch") || args.includes("update-ref")) return {};
          return expect.unreachable(args.join(" "));
        },
      });
      const git = gitRunner(1_000, async ({ args, env }) => {
        const stdout = await ask("mirror-git", args, env, true);
        return { code: stdout === undefined ? 1 : 0, stdout: stdout ?? "" };
      });
      registerHomeCleanup(() => git.dispose());
      expect(
        await mirrorRepository(
          async () => ({ ok: true, value: { token: { reveal: () => "synthetic-gh-token" } } }),
          git,
          "github.com",
          { repo: { owner: "octo", name: "repo1" }, branch: "main", path: source },
        ),
      ).toEqual({ ok: true, value: { revision: copied } });
      const after = await factory.start("up");
      expect(existsSync(source)).toBe(true);
      expectNoPasswords(factory, after.text);
    }));
});
