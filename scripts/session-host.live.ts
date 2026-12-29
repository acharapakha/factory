// Run with node --test scripts/session-host.live.ts after building sandbox-base:local.
import { expect, onTestFinished, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { dockerRuntime } from "../packages/connectors/container-docker/src/index.ts";
import { daemon, removeLabelled, socketPath } from "../packages/connectors/container-docker/tests/docker.ts";
import { claudeRuntime } from "../packages/connectors/runtime-claude/src/index.ts";
import { workspaceClone } from "../packages/connectors/workspace-clone/src/index.ts";
import { digest } from "../packages/contracts/src/digest.ts";
import { type ChangeSummary, validateDigest } from "../packages/contracts/src/index.ts";
import { execution, fixtureHost, scope } from "../packages/features/session/tests/host-fixture.ts";
import type { ContainerRuntime } from "../packages/ports/src/container-runtime/index.ts";

const NAMED = "node --test tests/new.test.cjs";

// The connector's fake gives the version. For the real turn, call the sandbox before replaying its recording.
function fake(root: string, tools: readonly string[]) {
  const folder = resolve(import.meta.dirname, "../packages/connectors/runtime-claude/tests");
  const control = join(root, "control.json");
  const program = join(root, "fake.mjs");
  writeFileSync(control, JSON.stringify({ version: "2.1.356", scenario: "completed", leaks: [] }));
  const frames = readFileSync(join(folder, "recordings/start.jsonl"), "utf8")
    .trim()
    .split("\n")
    .slice(0, -1)
    .map((line) => JSON.parse(line));
  frames[0].tools = tools;
  writeFileSync(
    program,
    `#!${process.execPath}
import {readFileSync} from "node:fs";
const args=process.argv.slice(2);
if(args.includes("--version")){
 process.argv.splice(1,1,${JSON.stringify(join(folder, "fake-claude.ts"))},${JSON.stringify(control)});
 await import(process.argv[1]);
}else{
 for await(const chunk of process.stdin){}
 const config=JSON.parse(readFileSync(args[args.indexOf("--mcp-config")+1],"utf8"));
 const {factory,sandbox}=config.mcpServers;
 if(sandbox.headers.Authorization!==factory.headers.Authorization)process.exit(2);
 const command="mkdir tests && echo 1 > value && echo 'if (!require(\\"fs\\").existsSync(\\"value\\")) throw 1' > tests/new.test.cjs && git add . && git commit -qm checked && echo left > value2";
 const response=await fetch(sandbox.url,{method:"POST",headers:{...sandbox.headers,"content-type":"application/json"},
 body:JSON.stringify({jsonrpc:"2.0",id:1,method:"tools/call",params:{name:"run",arguments:{command}}})});
 if((await response.json()).result?.isError!==false)process.exit(3);
 const session=args[args.indexOf("--session-id")+1];
 for(const frame of ${JSON.stringify(frames)})console.log(JSON.stringify(frame).replaceAll("{{session}}",session));
}
`,
    { mode: 0o700 },
  );
  return program;
}

for (const [name, live, restart] of [
  ["fake Claude calls the workspace server", false, false],
  ["Docker keeps the checked commit", true, false],
  ["Docker holds nothing after a restarted worker cleaned up", true, "after"],
  ["Docker holds nothing after a crash that left only the agent's private folders", true, "alone"],
  ["Docker prepares the run again after a kill before the token", true, "before"],
] as const) {
  // Same program and network protocol on every path. Docker additionally proves that the pushed objects survive.
  test(name, async () => {
    const instanceId = `host-${crypto.randomUUID()}`;
    // First of the hooks, so that a folder that can't be deleted doesn't keep it from running.
    if (live) onTestFinished(() => removeLabelled(`factory.instance=${instanceId}`));
    const f = fixtureHost();
    let runtime: ReturnType<typeof claudeRuntime> | undefined;
    f.options.createRuntime = (options) => {
      runtime = claudeRuntime({ ...options, program: fake(f.root, options.tools) });
      return runtime;
    };
    let mirror: string | undefined;
    let checks: ChangeSummary["checks"];
    // The ticket as the intake quotes it.
    const content = {
      objective: `Implement the ticket.\n${JSON.stringify({ description: { text: `- [ ] \`${NAMED}\` and \`pnpm --version\` pass.` } })}`,
      messages: [],
    };
    f.options.readTurn = async (input) => ({ execution: input, content });
    let renew: (() => ContainerRuntime) | undefined;
    if (live) {
      const dataRoot = join(f.root, "data");
      mkdirSync(dataRoot, { mode: 0o700 });
      const options = {
        dataRoot,
        socketPath,
        instanceId,
        profileDir: resolve(import.meta.dirname, "../images/sandbox-base"),
        imagePolicy: {
          mode: "local_dev" as const,
          localTrustedImages: {
            "sandbox-base": { tag: "sandbox-base:local" },
          },
        },
      };
      // A new runtime knows none of the containers of the one before, like a restarted worker.
      const open = () => {
        const made = dockerRuntime(options);
        if (!made.ok) expect.unreachable();
        f.options.containers = made.value;
        return made.value;
      };
      renew = open;
      const runtime = open();
      f.options.workspace = workspaceClone({ dataRoot });
      const image = await runtime.inspectImage(f.options.image);
      if (!(image.ok && validateDigest(image.value.id))) expect.unreachable();
      f.launch.sandboxImageDigest = image.value.id;
      mkdirSync(f.workspace);
      const git = (...args: string[]) =>
        execFileSync(
          "git",
          ["-c", "core.hooksPath=/dev/null", "-c", "user.name=Test", "-c", "user.email=test@example.invalid", ...args],
          {
            cwd: f.workspace,
            env: { PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" },
            encoding: "utf8",
          },
        ).trim();
      git("init", "--template=", "--initial-branch=main");
      git("commit", "-qm", "initial", "--allow-empty");
      f.launch.workspace = { repository: "sample", baseRevision: git("rev-parse", "HEAD") };
      f.options.stage = async (_id, summary, _diff, path) => {
        checks = summary.checks;
        mirror = path;
      };
    }
    async function nothingLeft() {
      const inventory = await f.options.containers.listManaged();
      if (!(inventory.ok && !inventory.value.containers.length && !inventory.value.networks.length))
        expect.unreachable();
    }
    const a = await f.open(false);
    if (!runtime) expect.unreachable();
    Object.assign(f.pins, await runtime.pins());
    if (restart === "before") {
      // The engine made the container, and the worker was killed before it heard of it.
      const { createSandbox } = f.options.containers;
      const killed = Promise.withResolvers<void>();
      f.options.containers.createSandbox = async (spec) => {
        if (!(await createSandbox(spec)).ok) expect.unreachable();
        killed.resolve();
        return new Promise(() => {});
      };
      void a.calls["session.provision.v1"](f.receipt);
      await killed.promise;
      renew?.();
      const b = await f.open(false);
      await nothingLeft();
      await b.ready();
      const held = await f.options.containers.listManaged();
      if (!(held.ok && held.value.containers.length === 1 && held.value.networks.length === 1)) expect.unreachable();
      if ((await b.end()).disposition !== "removed") expect.unreachable();
      await nothingLeft();
      expect(f.errors).toStrictEqual([]);
      return;
    }
    try {
      await a.ready();
      if (restart) {
        const { projectId, runId } = f.receipt;
        const folder = join(f.root, "data/projects", projectId, "runs", runId);
        if (!readdirSync(join(folder, "workspace")).includes(".git")) expect.unreachable();
        if (restart === "alone") {
          const { containers } = f.options;
          const held = await containers.listManaged();
          if (!held.ok) expect.unreachable();
          const [[box], [network]] = [held.value.containers, held.value.networks];
          if (!(box?.kind === "sandbox" && network)) expect.unreachable();
          const lock = "mkdir -p x/y && touch x/y/z && chmod 700 x/y x";
          const argv = ["sh", "-ec", `(cd /workspace && ${lock}); cd ~ && ${lock}`];
          const made = await containers.exec(box.id, { kind: "sandbox", ...scope }, { argv });
          if (!made.ok) expect.unreachable();
          const end = await made.value.wait();
          if (!(end.ok && end.value.exitCode === 0)) expect.unreachable();
          // On Linux the folders belong to the sandbox user, and the host can't look into them.
          if (process.platform === "linux")
            for (const path of ["workspace/x", `home/${scope.assignmentId}/x`])
              expect(() => readdirSync(join(folder, path))).toThrow(expect.objectContaining({ code: "EACCES" }));
          await daemon("DELETE", `/containers/${box.id}?force=1`);
          await daemon("DELETE", `/networks/${network.id}`);
        }
        const containers = renew?.();
        if (!containers) expect.unreachable();
        const { createNetwork, createSandbox } = containers;
        const made: string[] = [];
        // Where the host can delete the agent's folders itself, only this shows that they were emptied first.
        Object.assign(containers, {
          createNetwork: async (spec) => {
            made.push("network");
            return createNetwork(spec);
          },
          createSandbox: async (spec) => {
            made.push(spec.operationId);
            return createSandbox(spec);
          },
        } satisfies Partial<ContainerRuntime>);
        await f.open(false);
        expect(made).toStrictEqual(restart === "alone" ? ["network", "empty-folders"] : ["empty-folders"]);
        if (existsSync(folder)) expect.unreachable();
        await nothingLeft();
        expect(f.errors).toStrictEqual([]);
        return;
      }
      const result = await a.run({ ...execution, turnContentDigest: digest(content) });
      if (result.variant !== "completed") expect.unreachable();
      if (live) {
        if (!(mirror && result.wipCommit)) expect.unreachable();
        expect(
          execFileSync("git", ["cat-file", "-t", result.wipCommit], { cwd: mirror, encoding: "utf8" }).trim(),
        ).toBe("commit");
        // The host ran the ticket's commands in this container, after the agent had ended.
        const passed = { variant: "exited", exitCode: 0 };
        expect<unknown>(checks).toStrictEqual([
          { command: NAMED, end: passed, oldCode: { variant: "exited", exitCode: 1 } },
          { command: "pnpm --version", end: passed },
        ]);
      }
    } finally {
      // The first worker of the restart is gone. This only closes its tool server, and finds nothing else.
      if (restart) await expect(a.end()).rejects.toMatchObject({ type: "cleanup_failed" });
      else await a.end();
    }
    await nothingLeft();
    expect(f.errors).toStrictEqual([]);
  });
}
