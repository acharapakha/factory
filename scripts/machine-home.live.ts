// Run on a Mac with node scripts/machine-home.live.ts.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempDisposableSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { text } from "node:stream/consumers";
import { machineHost } from "../apps/runner/src/bindings/machine.ts";
import { checkMachine } from "../packages/connectors/machine-seatbelt/src/index.ts";

const reason = await checkMachine();
if (reason) throw new Error(reason);
using root = mkdtempDisposableSync("/private/tmp/machine-home-");
function folder(...names: string[]) {
  const path = join(root.path, ...names);
  mkdirSync(path, { recursive: true });
  return path;
}
// A factory's folder somewhere else than in the user's home, with its own files only.
const factoryHome = folder("elsewhere");
const files = ["runner", "secrets", "logins"].map((name) => {
  const file = join(folder("elsewhere", name), "kept");
  writeFileSync(file, "not for commands");
  return file;
});
const settings = {
  path: process.env.PATH ?? "",
  home: homedir(),
  private: [factoryHome],
  // The node that runs this may lie anywhere, so it is named as an owner would.
  readable: [dirname(dirname(process.execPath))],
};
for (const name of [root.path, factoryHome, ...files.map((file) => dirname(file))])
  assert.throws(() => machineHost({ ...settings, readable: [name] }), /environment\.readable: .* holds no login/);

const host = machineHost(settings);
const scope = { kind: "sandbox", projectId: "test", runId: "test", assignmentId: "test" } as const;
const scratch = folder("elsewhere", "data", "scratch");
const workspace = folder("elsewhere", "data", "work");
writeFileSync(join(workspace, "own"), "ready");
const input = { scratch, workspace, skills: folder("skills"), env: {} };
try {
  const writer = await host.open(input);
  const reader = await host.open({ ...input, kept: workspace });
  for (const { runtime, containerId } of [writer, reader]) {
    const run = async (...argv: string[]) => {
      const start = await runtime.exec(containerId, scope, { argv, workdir: workspace });
      assert(start.ok);
      const { stdout, stderr, wait } = start.value;
      const [out, err, end] = await Promise.all([text(stdout), text(stderr), wait()]);
      assert(end.ok);
      return { exitCode: end.value.exitCode, output: out + err };
    };
    assert.equal((await run("cat", "own")).output, "ready");
    for (const file of files) {
      for (const command of [
        ["cat", file],
        ["ls", dirname(file)],
      ]) {
        const read = await run(...command);
        assert(read.exitCode !== 0 && read.output.includes("Operation not permitted"), read.output);
      }
    }
  }
} finally {
  assert.equal(await host.end(scratch), true);
}
console.log("Machine home checks passed.");
