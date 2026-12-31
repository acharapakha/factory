import "@acharapakha/factory-testkit-processes";
import { afterEach, describe, expect, it, spyOn } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { MachineHost } from "../apps/runner/src/bindings/machine.ts";
import { parseHostSettings } from "../apps/runner/src/bindings/runner.ts";
import { openSessionHost } from "../apps/runner/src/bindings/session.ts";
import { openTestRunner, recoverReproductions } from "../apps/runner/src/bindings/test-runner.ts";
import { machine } from "../apps/runner/tests/machine.ts";
import { closeMachineFiles } from "../apps/runner/tests/machine-programs.ts";
import * as docker from "../packages/connectors/container-docker/src/index.ts";
import { err, ok } from "../packages/contracts/kernel/src/index.ts";
import { digestBytes } from "../packages/contracts/src/digest.ts";
import { git as answerGit } from "../packages/features/session/tests/git.ts";
import { fixtureHost } from "../packages/features/session/tests/host-fixture.ts";
import { testRunnerConformance } from "../packages/ports/src/test-runner/conformance.ts";
import {
  closeSessionHostStandIns,
  engine,
  execAnswer,
  gitPrograms,
  memoryHttp,
  nodeReport,
  reproductionPrograms,
} from "./session-host-stand-ins.ts";

let testCleanups = new AsyncDisposableStack();

async function open(timeoutMs?: number) {
  gitPrograms();
  reproductionPrograms();
  let checkClean = () => {};
  testCleanups.defer(closeMachineFiles);
  const { env, data: dataRoot } = machine();
  testCleanups.defer(() => checkClean());
  const projectId = env.FACTORY_PROJECTS ?? expect.unreachable();
  const hostId = "reproduction";
  const settings = parseHostSettings(env);
  const repository = join(dataRoot, "source");
  mkdirSync(repository);
  const runs = join(dataRoot, "projects", projectId, "runs");
  mkdirSync(runs, { recursive: true, mode: 0o700 });
  const binding = {
    ...settings,
    projectId,
    hostId,
    repository,
    ...(timeoutMs && { timeoutMs }),
    protectedValues: [Buffer.from("protected-value")],
  };
  const e = engine(
    dataRoot,
    settings.image.slice(settings.image.indexOf("@") + 1),
    fixtureHost(undefined, undefined, undefined, testCleanups).options.containers,
  );
  const original = e.runtime.exec;
  e.runtime.exec = async (id, scope, request) => {
    if (request.argv[0] !== "node") return original(id, scope, request);
    const box = e.boxes.get(id) ?? expect.unreachable();
    expect(box).toMatchObject({ workspace: "read_only_clone", temporaryHome: true, env: {} });
    expect(e.networks.get(box.networkId)?.scope).toEqual({
      kind: "sandbox-network",
      projectId,
      runId: box.scope.runId,
    });
    const file = request.argv.at(-1) ?? expect.unreachable();
    if (scope.kind !== "sandbox") expect.unreachable();
    const workspace = join(e.folder(scope), "workspace");
    const text = readFileSync(join(workspace, file.replace("/workspace/", "")), "utf8");
    return request.signal?.aborted
      ? err({ kind: "unavailable", reason: "deadline" })
      : nodeReport(text, file, workspace);
  };
  const runtime = spyOn(docker, "dockerRuntime").mockReturnValue(ok(e.runtime));
  if (timeoutMs === 1000) {
    const timeout = AbortSignal.timeout;
    const deadline = spyOn(AbortSignal, "timeout").mockImplementation((ms) =>
      ms === 1000 ? AbortSignal.abort() : timeout(ms),
    );
    testCleanups.defer(() => {
      deadline.mockRestore();
    });
  }
  const runner = await openTestRunner(binding);
  checkClean = () => {
    runtime.mockRestore();
    expect({ boxes: [...e.boxes], networks: [...e.networks], runs: readdirSync(runs) }).toStrictEqual({
      boxes: [],
      networks: [],
      runs: [],
    });
  };
  return { runner, repository, runs, binding, e };
}

async function prepared(timeoutMs?: number) {
  const f = await open(timeoutMs);
  const git = (...args: string[]) => answerGit(f.repository, ...args);
  git("init");
  mkdirSync(join(f.repository, "tests"));
  writeFileSync(join(f.repository, "tests/other"), "");
  git("add", ".");
  git("commit", "-m", "Initial");
  const bytes = Buffer.from('import { test } from "node:test"; test("sum", t => t.assert.strictEqual(1, 3));');
  return {
    ...f,
    base: git("rev-parse", "HEAD"),
    file: { path: "tests/sum.test.mjs", bytes, digest: digestBytes(bytes) },
  };
}

describe("runner reproduction", () => {
  afterEach(async () => {
    const pending = testCleanups.move();
    testCleanups = new AsyncDisposableStack();
    try {
      await pending.disposeAsync();
    } finally {
      closeSessionHostStandIns();
    }
  });
  testRunnerConformance("Docker, Node", open);

  it("a project on this machine runs its test in the Mac sandbox, not in a container", async () => {
    const { binding, base, file, runs, e } = await prepared();
    const lines: string[] = [];
    const opened: object[] = [];
    const ended: string[] = [];
    const checkouts: boolean[] = [];
    let stuck = false;
    const machine: MachineHost = {
      async open(options) {
        opened.push(options);
        return {
          containerId: "machine-test",
          runtime: {
            async exec(_id, _scope, { argv }) {
              if (argv[1] === "--version") return execAnswer("v26.0.0\n", 0);
              const test = argv.at(-1) ?? expect.unreachable();
              return nodeReport(readFileSync(test, "utf8"), test, options.workspace);
            },
            stop: async () => expect.unreachable(),
            endAll: async () => true,
            usage: async () => undefined,
          },
        };
      },
      async end(scratch) {
        ended.push(scratch);
        checkouts.push(existsSync((opened.at(-1) as { workspace: string }).workspace));
        return !stuck;
      },
    };
    const runner = await openTestRunner({ ...binding, machine, report: (line) => lines.push(line) });
    expect((await runner.red(base, file)).kind).toBe("red");
    const [first] = ended;
    if (!first) expect.unreachable();
    expect(opened).toMatchObject([{ testPorts: true, env: {}, scratch: first }]);
    const [{ workspace, kept } = expect.unreachable()] = opened as { workspace: string; kept: string }[];
    expect(kept).toBe(workspace);
    expect(lines).toEqual([expect.stringContaining("port from 49152 up")]);
    expect({ boxes: e.boxes.size, runs: readdirSync(runs), scratch: existsSync(first) }).toEqual({
      boxes: 0,
      runs: [],
      scratch: false,
    });

    stuck = true;
    expect(await runner.red(base, file)).toEqual({ kind: "refused", reason: "cleanup_failed" });
    const left = ended.at(-1) ?? expect.unreachable();
    const recover = () => recoverReproductions(e.runtime, binding.dataRoot, binding.projectId, binding.hostId, machine);
    // Docker is not asked for a run that ran on this machine.
    e.runtime.listManaged = async () => expect.unreachable();
    await expect(recover()).rejects.toThrow("removal failed");
    expect(existsSync(left)).toBe(true);
    stuck = false;
    await recover();
    // A restart removes the checkout before it looks for what still runs.
    expect(checkouts).toEqual([true, true, false, false]);
    expect({ runs: readdirSync(runs), scratch: existsSync(left) }).toEqual({ runs: [], scratch: false });
  });

  it("ordinary live runs get the full ten-second deadline", async () => {
    const { runner, base, binding, file } = await prepared();
    const reference = await openTestRunner({ ...binding, timeoutMs: 10_000 });
    const red = await runner.red(base, file);
    expect(red.kind).toBe("red");
    expect(red).toStrictEqual(await reference.red(base, file));
  });

  it("the next host start cleans up a killed test runner without a session", async () => {
    memoryHttp();
    const { runner, binding, base, file, runs, e } = await prepared(60_000);
    const entered = Promise.withResolvers<void>();
    e.runtime.exec = async () => {
      entered.resolve();
      return new Promise(() => {});
    };
    void runner.red(base, file);
    await entered.promise;
    expect(readdirSync(runs)).toHaveLength(1);
    expect(e.boxes.size).toBe(1);
    const { projectId } = binding;
    if (!projectId) expect.unreachable();
    const {
      projectIds: [project],
    } = (await import("../apps/runner/src/bindings/runner.ts")).parseRunnerConfig({
      FACTORY_PROJECTS: projectId,
      FACTORY_HOST_ID: binding.hostId,
    });
    if (!project) expect.unreachable();
    await using lifetime = new AsyncDisposableStack();
    await openSessionHost(binding, project, binding.hostId, () => {}, undefined, lifetime, undefined, {
      observer: () => {
        throw new Error("No observer in memory");
      },
      createHost: async (options) => {
        const fixture = fixtureHost(undefined, undefined, undefined, testCleanups);
        Object.assign(options, { createRuntime: fixture.options.createRuntime });
        const { createSessionHost } = await import("../packages/features/session/src/activities/host/index.ts");
        return createSessionHost(options);
      },
    });
  });

  for (const blockCleanup of [false, true]) {
    it(
      blockCleanup ? "failed removal takes precedence over cancellation" : "cancellation ends a running test",
      async () => {
        const { runner, base, file, runs, e } = await prepared(60_000);
        const entered = Promise.withResolvers<void>();
        const cancel = new AbortController();
        e.runtime.exec = async (_id, _scope, { signal }) => {
          const ended = Promise.withResolvers<void>();
          signal?.addEventListener("abort", () => ended.resolve(), { once: true });
          entered.resolve();
          await ended.promise;
          return execAnswer("", 1);
        };
        const result = runner.red(base, file, cancel.signal);
        await entered.promise;
        const [run] = readdirSync(runs);
        if (!run) expect.unreachable();
        if (blockCleanup) mkdirSync(join(runs, run, "home", "other"));
        cancel.abort();
        expect(await result).toStrictEqual({ kind: "refused", reason: blockCleanup ? "cleanup_failed" : "cancelled" });
        expect(e.boxes.size).toBe(0);
        if (blockCleanup) {
          const { rmSync } = await import("node:fs");
          rmSync(join(runs, run), { recursive: true });
        }
      },
    );
  }
});
