import { afterEach, beforeEach, describe, expect, it, mock, spyOn } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { Server } from "node:http";
import { dirname, join } from "node:path";
import { validateFence, validateLogicalTurn } from "@acharapakha/factory-contracts";
import { err, ok } from "@acharapakha/factory-contracts/kernel";
import type { SandboxCreateSpec } from "@acharapakha/factory-ports/container-runtime";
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
  const engine = { unreadable: false, captures: 0 };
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
    }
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
});
