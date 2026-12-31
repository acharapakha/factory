// Run on a Mac with node scripts/machine-runner.live.ts.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempDisposableSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { text } from "node:stream/consumers";
import { machineHost } from "../apps/runner/src/bindings/machine.ts";
import { checkMachine } from "../packages/connectors/machine-seatbelt/src/index.ts";
import { checkProcessPrivacy } from "./machine-privacy.live.ts";

const reason = await checkMachine();
if (reason) throw new Error(reason);
using root = mkdtempDisposableSync("/private/tmp/machine-runner-");
function folder(name: string) {
  const path = join(root.path, name);
  mkdirSync(path);
  return path;
}
// The node that runs this may lie anywhere, so it is named as an owner would.
const readable = [dirname(dirname(process.execPath))];
const settings = { path: process.env.PATH ?? "", home: homedir(), private: [root.path], readable };
const host = machineHost(settings);
const scope = { kind: "sandbox", projectId: "test", runId: "test", assignmentId: "test" } as const;
const scratch = folder("scratch");
const workspace = folder("workspace");
const input = { scratch, workspace, skills: folder("skills"), env: {} };

async function run({ runtime, containerId }: Awaited<ReturnType<typeof host.open>>, ...argv: string[]) {
  const start = await runtime.exec(containerId, scope, { argv });
  assert(start.ok);
  const { stdout, stderr, wait } = start.value;
  const [out, err, end] = await Promise.all([text(stdout), text(stderr), wait()]);
  assert(end.ok && end.value.exitCode === 0, err + out);
  return out;
}

try {
  const writer = await host.open(input);
  await run(writer, "git", "init", "-q");
  await run(writer, "node", "-e", 'require("node:fs").writeFileSync("draft", "ready")');
  assert.equal(readFileSync(join(workspace, "draft"), "utf8"), "ready");
  await checkProcessPrivacy((...argv) => run(writer, ...argv));

  const reader = await host.open({ ...input, kept: folder("kept") });
  assert.equal(await run(reader, "cat", "draft"), "ready");

  // Keep the command alive. Its own exit would trigger the connector's automatic cleanup.
  const start = await writer.runtime.exec(writer.containerId, scope, {
    argv: [
      "node",
      "-e",
      `
        const child = require("node:child_process").spawn("/bin/sleep", ["60"], { detached: true, stdio: "ignore" });
        console.log(child.pid);
        child.unref();
        setTimeout(() => {}, 60000);
      `,
    ],
  });
  assert(start.ok);
  const { stdout, stderr, wait } = start.value;
  const error = text(stderr);
  const restarted = machineHost(settings);
  let line = "";
  for await (const chunk of stdout) {
    line += Buffer.from(chunk).toString();
    if (!line.endsWith("\n")) continue;
    const pid = Number(line);
    assert(pid > 1);
    process.kill(pid, 0);
    assert(await restarted.end(scratch));
    assert.throws(() => process.kill(pid, 0), { code: "ESRCH" });
  }
  const end = await wait();
  assert(end.ok && end.value.exitCode === 137 && line.endsWith("\n"), await error);
  assert(await restarted.end(scratch));
  assert(await restarted.end(folder("unused")));
} catch (error) {
  await host.end(scratch);
  throw error;
}
console.log("Machine runner checks passed.");
