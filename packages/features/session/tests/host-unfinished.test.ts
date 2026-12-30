import { afterEach, beforeEach, describe, expect, it, jest, mock, spyOn } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { Server } from "node:http";
import { dirname, join } from "node:path";
import { validateFence, validateLogicalTurn } from "@acharapakha/factory-contracts";
import { err, ok } from "@acharapakha/factory-contracts/kernel";
import type { SandboxCreateSpec } from "@acharapakha/factory-ports/container-runtime";
import { handoverCheckout, keepForHandover } from "../src/activities/host/index.ts";
import { closeHostFixtures, execution, fixtureHost, hash, lookup, text, turn } from "./host-fixture.ts";

const revision = "1".repeat(40);
const retry = { ...execution, fence: lookup.fence, logicalTurn: turn(2) };
const third = {
  ...retry,
  fence: { ...retry.fence, attemptId: execution.fence.attemptId, generation: 3 },
  logicalTurn: turn(3),
};

function writer(root?: string, target = execution) {
  const f = fixtureHost(root, target);
  const runs = join(f.root, "runs");
  const workspace = join(runs, target.fence.runId, "workspace");
  const file = join(workspace, "tracked");
  const extra = join(workspace, "new");
  f.launch.workspace = { repository: "repo", baseRevision: revision };
  f.launch.writer = true;
  f.state.head = revision;
  const prepare = f.options.workspace.prepare;
  f.options.workspace.prepare = async (request) => {
    const result = await prepare(request);
    if (!result.ok || !request.repository) return result;
    mkdirSync(join(workspace, ".git"), { recursive: true });
    writeFileSync(file, "base");
    writeFileSync(join(workspace, ".git", "config"), "fresh");
    return ok({ ...result.value, workspace });
  };
  f.options.workspace.remove = async () => {
    rmSync(dirname(workspace), { recursive: true, force: true });
    return ok(undefined);
  };
  const { createSandbox, exec } = f.options.containers;
  const mounted = new Map<string, string>();
  const engine = { unreadable: false, captures: 0, ignoredBytes: 0 };
  function kept() {
    const folder = join(runs, "kept");
    if (!existsSync(folder)) return [];
    return readdirSync(folder)
      .filter((key) => !key.startsWith("."))
      .flatMap((key) => {
        const slot = join(folder, key);
        return readdirSync(slot).map((name) => join(slot, name));
      });
  }
  f.options.containers.createSandbox = async (spec) => {
    const result = await createSandbox(spec);
    if (!result.ok) return result;
    const id = spec.operationId;
    const keptWork = (spec as SandboxCreateSpec & { keptWork?: string }).keptWork;
    if (keptWork) mounted.set(id, join(runs, "kept", keptWork));
    return ok({ ...result.value, id });
  };
  f.options.containers.exec = async (id, scope, command) => {
    const { argv, stdin } = command;
    const path = mounted.get(id);
    let output: Uint8Array | undefined;
    let exitCode = 0;
    if (path && argv[0] === "bash" && command.workdir === "/workspace") {
      engine.captures++;
      expect(argv).toContain(revision);
      expect(argv[4]).toContain("GIT_DIR=/workspace/.git GIT_WORK_TREE=/kept");
      expect(readFileSync(join(workspace, ".git", "config"), "utf8")).toBe("fresh");
      if (engine.unreadable) exitCode = 1;
      else if (engine.ignoredBytes && /^\s*workspace_git add (?:.* )?(?:-f|--force)(?: |$)/m.test(argv[4] ?? ""))
        output = Buffer.alloc(engine.ignoredBytes);
      else {
        const tracked = readFileSync(join(path, "tracked"), "utf8");
        const added = readFileSync(join(path, "new"), "utf8");
        const patch = JSON.stringify({ tracked, added });
        output = Buffer.from(`${Buffer.byteLength(patch)}\n${patch}tracked\0${tracked}\0new\0${added}\0`);
      }
    } else if (argv[0] === "git" && argv[1] === "apply") {
      expect(stdin).toBeInstanceOf(Uint8Array);
      const { tracked, added } = JSON.parse(Buffer.from(stdin as Uint8Array).toString());
      writeFileSync(file, tracked);
      writeFileSync(extra, added);
    } else return exec(id, scope, command);
    return ok({
      id: "exec",
      stdout: (async function* () {
        if (output) yield output;
      })(),
      stderr: (async function* () {})(),
      wait: async () => ok({ exitCode, oomKilledDuringExec: false }),
      cancel: async () => ok({ terminated: true, method: "container_stop" }),
    });
  };
  function edit(value = "committed") {
    writeFileSync(file, value);
    writeFileSync(extra, "uncommitted");
  }
  function restored(value = "committed") {
    expect(readFileSync(file, "utf8")).toBe(value);
    expect(readFileSync(extra, "utf8")).toBe("uncommitted");
    expect(kept()).toEqual([]);
  }
  return { ...f, workspace, file, extra, engine, kept, edit, restored };
}

describe("unfinished writer work", () => {
  beforeEach(() => {
    spyOn(Server.prototype, "listen").mockImplementation(function (this: Server, ...args: unknown[]) {
      const ready = args.at(-1);
      if (typeof ready === "function") queueMicrotask(() => ready());
      return this;
    });
    spyOn(Server.prototype, "address").mockReturnValue({ address: "127.0.0.1", family: "IPv4", port: 4321 });
  });
  afterEach(async () => {
    try {
      await closeHostFixtures();
    } finally {
      mock.restore();
      jest.useRealTimers();
    }
  });

  it("retains the original on a failed move and verifies an independent checkout after retry", async () => {
    const f = writer();
    const host = await f.open();
    await host.ready();
    f.edit();
    const runs = join(f.root, "runs");
    await keepForHandover(f.root, execution.fence.runId);
    const blocker = join(runs, "kept");
    writeFileSync(blocker, "blocked");
    await expect(host.end()).rejects.toMatchObject({ type: "cleanup_failed" });
    expect(readFileSync(f.extra, "utf8")).toBe("uncommitted");
    rmSync(blocker);
    await host.end();
    const [source] = f.kept();
    if (!source) expect.unreachable();
    mkdirSync(join(source, ".git", "objects"));
    writeFileSync(join(source, ".git", "HEAD"), revision);
    writeFileSync(join(source, ".git", "index"), "index");
    writeFileSync(join(source, "ignored"), "ignored");
    const folder = join(f.root, "owner");
    mkdirSync(folder);
    const input = {
      folder,
      runs,
      writers: [{ ...execution.logicalTurn, runId: execution.fence.runId, base: revision, stopped: true }],
      repository: join(f.root, "project"),
      base: revision,
      branch: "owner",
    };
    const scanned: string[] = [];
    await handoverCheckout(
      input,
      async (value) => {
        scanned.push(value);
        return true;
      },
      ({ cwd, args }, done) => {
        expect(cwd.startsWith(runs)).toBe(false);
        const output = args.includes("remote.origin.url")
          ? "https://example.invalid/team/project.git"
          : args.includes("cat-file")
            ? "commit\n"
            : args.includes("ls-files")
              ? `100644 ${revision} 0\ttracked\0`
              : args.includes("check-ignore")
                ? "ignored\0"
                : args.includes("rev-parse") || args.includes("write-tree")
                  ? revision
                  : "";
        done(null, Buffer.from(output), Buffer.alloc(0));
      },
    );
    const copy = join(folder, "work");
    expect(readFileSync(join(copy, "new"), "utf8")).toBe("uncommitted");
    expect(readFileSync(join(copy, "tracked"), "utf8")).toBe("committed");
    expect(scanned.join(" ")).toContain("uncommitted");
    expect(existsSync(join(copy, "ignored"))).toBe(false);
    expect(existsSync(join(copy, ".git", "config"))).toBe(false);
    expect(f.kept()).toEqual([source]);
    const noGit = () => expect.unreachable();
    await expect(
      handoverCheckout({ ...input, writers: [...input.writers, ...input.writers] }, noGit, noGit),
    ).rejects.toThrow("multiple_writers");
    rmSync(source, { recursive: true });
    await expect(handoverCheckout(input, noGit, noGit)).rejects.toThrow("missing_writer");
  });

  it("takes the workspace left by a crashed host", async () => {
    const first = writer();
    await (await first.open()).ready();
    first.edit();

    const next = writer(first.root, retry);
    await next.open();
    expect(existsSync(first.workspace)).toBe(false);
    const host = await next.open();
    await host.ready();
    next.restored();
    await host.run(retry);
    expect(next.inputs.at(-1)?.objective.text).toContain("in /workspace as uncommitted changes");
  });

  it("takes the writer's work after a normal stop", async () => {
    const f = writer();
    const host = await f.open();
    await host.ready();
    const entered = Promise.withResolvers<void>();
    const interrupted = Promise.withResolvers<void>();
    f.state.interrupted = interrupted.resolve;
    f.state.turn = async function* () {
      yield { type: "session.started", nativeSessionId: "native", cliVersion: f.pins.cliVersion };
      f.edit();
      entered.resolve();
      await interrupted.promise;
    };
    const running = host.run(execution);
    await entered.promise;
    const stopped = host.end();
    await expect(running).rejects.toMatchObject({ message: "stopped" });
    await stopped;
    const next = writer(f.root, retry);
    await (await next.open()).ready();
    next.restored();
  });

  it("keeps the mounted work when the writer's container is already gone", async () => {
    const f = writer();
    const host = await f.open();
    await host.ready();
    const lost = f.sandboxes[0]?.operationId;
    const { remove } = f.options.containers;
    f.options.containers.remove = (id, scope, options) =>
      id === lost ? Promise.resolve(err({ kind: "not_found", resource: "container", id })) : remove(id, scope, options);
    f.state.turn = async function* () {
      f.edit();
      yield { type: "error", errorClass: "transient", detail: "container_lost" };
    };
    await expect(host.run(execution)).rejects.toMatchObject({ type: "turn_lost", details: [expect.anything(), []] });
    const next = writer(f.root, retry);
    await (await next.open()).ready();
    next.restored();
  });

  it("takes the newest state after a second interruption", async () => {
    const f = writer();
    const host = await f.open();
    await host.ready();
    f.edit("older");
    await host.end();

    const next = writer(f.root, retry);
    const nextHost = await next.open();
    await nextHost.ready();
    next.edit("newer");
    await nextHost.end();

    const last = writer(f.root, third);
    await (await last.open()).ready();
    last.restored("newer");
  });

  it("uses the fresh clone's Git directory even if the old config is hostile", async () => {
    const f = writer();
    const host = await f.open();
    await host.ready();
    f.edit();
    writeFileSync(join(f.workspace, ".git", "config"), "[core]\nfsmonitor = /kept/hostile\n");
    await host.end();
    const next = writer(f.root, retry);
    await (await next.open()).ready();
    next.restored();
    expect(next.engine.captures).toBe(1);
    expect(readFileSync(join(next.workspace, ".git", "config"), "utf8")).toBe("fresh");
  });

  it("gives neither a reviewer nor another task the kept workspace", async () => {
    const f = writer();
    const host = await f.open();
    await host.ready();
    f.edit();
    await host.end();

    const review = writer(f.root, retry);
    review.launch.review = { baseRevision: revision, diffDigest: hash("diff"), journalId: `journal-${"3".repeat(64)}` };
    delete review.launch.writer;
    const reviewer = await review.open();
    await reviewer.ready();
    expect(review.engine.captures).toBe(0);
    expect(readFileSync(review.file, "utf8")).toBe("base");
    await reviewer.run(retry);
    expect(review.inputs.at(-1)?.objective.text).toBe(text.objective);

    const fence = { ...third.fence, runId: "another-run" };
    const logicalTurn = { ...third.logicalTurn, assignmentId: "another-task" };
    if (!validateFence(fence) || !validateLogicalTurn(logicalTurn)) expect.unreachable();
    const other = writer(f.root, { ...third, fence, logicalTurn });
    const otherHost = await other.open();
    await otherHost.ready();
    expect(other.engine.captures).toBe(0);
    expect(readFileSync(other.file, "utf8")).toBe("base");
    expect(f.kept()).toHaveLength(1);
    await otherHost.end();

    const next = writer(f.root, third);
    await (await next.open()).ready();
    expect(readFileSync(next.file, "utf8")).toBe("committed");
    expect(readFileSync(next.extra, "utf8")).toBe("uncommitted");
  });

  it("starts clean and removes an unusable kept workspace", async () => {
    const f = writer();
    const host = await f.open();
    await host.ready();
    f.edit();
    await host.end();

    const next = writer(f.root, retry);
    next.engine.unreadable = true;
    await (await next.open()).ready();
    expect(next.engine.captures).toBe(1);
    expect(next.errors).toContain("unfinished_work_unusable");
    expect(next.kept()).toEqual([]);
    expect(readFileSync(next.file, "utf8")).toBe("base");
    expect(existsSync(next.extra)).toBe(false);
  });

  it("recovers edits alongside a 9 MiB ignored artifact", async () => {
    const f = writer();
    const host = await f.open();
    await host.ready();
    f.edit();
    await host.end();

    const next = writer(f.root, retry);
    next.engine.ignoredBytes = 9 * 1024 * 1024;
    await (await next.open()).ready();
    next.restored();
  });

  it("keeps each run's edits when the task and starting revision match", async () => {
    const f = writer();
    const host = await f.open();
    await host.ready();
    f.edit("first run");
    await host.end();

    const fence = { ...execution.fence, runId: "another-run" };
    if (!validateFence(fence)) expect.unreachable();
    const other = writer(f.root, { ...execution, fence });
    const otherHost = await other.open();
    await otherHost.ready();
    const startingWork = readFileSync(other.file, "utf8");
    other.edit("other run");
    await otherHost.end();
    expect(startingWork).toBe("base");
    expect(other.kept()).toHaveLength(2);
  });

  it("removes the preparation sandbox before tearing down the run after a read timeout", async () => {
    const f = writer();
    const host = await f.open();
    await host.ready();
    f.edit();
    await host.end();

    const next = writer(f.root, retry);
    const nextHost = await next.open();
    const deadline = new AbortController();
    const { timeout } = AbortSignal;
    spyOn(AbortSignal, "timeout").mockImplementation((ms) => (ms === 30_000 ? deadline.signal : timeout(ms)));
    const reading = Promise.withResolvers<void>();
    const { exec, remove } = next.options.containers;
    next.options.containers.exec = (id, scope, command) => {
      if (!id.endsWith("-kept")) return exec(id, scope, command);
      reading.resolve();
      return new Promise<never>(() => {});
    };
    next.options.containers.remove = async (id, scope, options) => {
      if (!id.endsWith("-kept")) return remove(id, scope, options);
      await Promise.resolve();
      next.steps.push("remove-preparation");
      throw new Error("preparation sandbox removal failed");
    };
    const ready = nextHost.ready();
    await reading.promise;
    deadline.abort();
    const ending = nextHost.end();
    await ready;
    expect(await ending).toMatchObject({ disposition: "removed" });
    expect(next.steps.filter((step) => step.startsWith("remove-") || step === "network")).toEqual([
      "remove-preparation",
      `remove-${next.sandboxes[0]?.operationId}`,
      "remove-empty-folders",
      "network",
    ]);
  });

  it("sets aside a silent writer's edits when its container cannot capture them", async () => {
    const f = writer();
    const host = await f.open();
    await host.ready();
    const { exec } = f.options.containers;
    f.options.containers.exec = (id, scope, command) =>
      command.argv[0] === "bash" && command.workdir === "/workspace"
        ? Promise.resolve(err({ kind: "not_found", resource: "container", id }))
        : exec(id, scope, command);
    jest.useFakeTimers();
    let now = 0;
    spyOn(performance, "now").mockImplementation(() => now);
    const interrupted = Promise.withResolvers<void>();
    f.state.interrupted = interrupted.resolve;
    f.state.turn = async function* () {
      yield { type: "session.started", nativeSessionId: "native", cliVersion: f.pins.cliVersion };
      f.edit();
      for (const ms of [600_000, 120_000]) {
        now += ms;
        jest.advanceTimersByTime(ms);
      }
      await interrupted.promise;
    };
    await expect(host.run(execution)).rejects.toMatchObject({
      type: "turn_lost",
      details: [expect.objectContaining({ reason: "progress_silent" }), []],
    });
    expect(f.errors).toContain("progress_capture_failed");
    const next = writer(f.root, retry);
    await (await next.open()).ready();
    next.restored();
  });
});
