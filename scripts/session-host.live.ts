// Run with node --test scripts/session-host.live.ts after building sandbox-base:local.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { dockerRuntime } from "../packages/connectors/container-docker/src/index.ts";
import { socketPath } from "../packages/connectors/container-docker/tests/docker.ts";
import { claudeRuntime } from "../packages/connectors/runtime-claude/src/index.ts";
import { workspaceClone } from "../packages/connectors/workspace-clone/src/index.ts";
import { validateDigest } from "../packages/contracts/src/index.ts";
import { execution, fixtureHost } from "../packages/features/session/tests/host-fixture.ts";

// The connector's fake answers the check. For the real turn, call the sandbox before replaying its recording.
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
if(args.includes("--version")||process.env.CLAUDE_CONFIG_DIR||args.includes("--no-session-persistence")){
 process.argv.splice(1,1,${JSON.stringify(join(folder, "fake-claude.ts"))},${JSON.stringify(control)});
 await import(process.argv[1]);
}else{
 for await(const chunk of process.stdin){}
 const config=JSON.parse(readFileSync(args[args.indexOf("--mcp-config")+1],"utf8"));
 const {factory,sandbox}=config.mcpServers;
 if(sandbox.headers.Authorization!==factory.headers.Authorization)process.exit(2);
 const command="echo checked > checked.txt && git add checked.txt && git commit -qm checked";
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

for (const live of [false, true]) {
  // Same program and network protocol on both paths. Docker additionally proves that the pushed objects survive.
  test(live ? "Docker keeps the checked commit" : "fake Claude calls the workspace server", async (t) => {
    const f = fixtureHost(t);
    f.options.createRuntime = (options) => {
      t.after(() => rmSync(options.checkFolder, { recursive: true, force: true }));
      return claudeRuntime({ ...options, program: fake(f.root, options.tools) });
    };
    let mirror: string | undefined;
    if (live) {
      const dataRoot = join(f.root, "data");
      mkdirSync(dataRoot, { mode: 0o700 });
      const made = dockerRuntime({
        dataRoot,
        socketPath,
        instanceId: `host-${crypto.randomUUID()}`,
        profileDir: resolve(import.meta.dirname, "../images/sandbox-base"),
        imagePolicy: {
          mode: "local_dev",
          localTrustedImages: {
            "sandbox-base": { tag: "sandbox-base:local" },
            "sandbox-agy": { tag: "sandbox-agy:local" },
            "sandbox-codex": { tag: "sandbox-codex:local" },
            "sandbox-claude": { tag: "sandbox-claude:local" },
          },
        },
      });
      assert.ok(made.ok);
      f.options.containers = made.value;
      f.options.workspace = workspaceClone({ dataRoot });
      const image = await made.value.inspectImage(f.options.image);
      assert.ok(image.ok && validateDigest(image.value.id));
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
      f.options.stage = async (_id, _summary, _diff, path) => {
        mirror = path;
      };
    }
    const a = await f.open();
    try {
      await a.ready();
      const result = await a.run(execution);
      assert.equal(result.variant, "completed");
      if (live) {
        assert.ok(mirror && result.wipCommit);
        assert.equal(
          execFileSync("git", ["cat-file", "-t", result.wipCommit], { cwd: mirror, encoding: "utf8" }).trim(),
          "commit",
        );
      }
    } finally {
      await a.end();
    }
    const inventory = await f.options.containers.listManaged();
    assert.ok(inventory.ok && !inventory.value.containers.length && !inventory.value.networks.length);
    assert.deepEqual(f.errors, []);
  });
}
