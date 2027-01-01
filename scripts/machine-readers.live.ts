// Run on a Mac with node scripts/machine-readers.live.ts.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempDisposableSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { text } from "node:stream/consumers";
import { machineHost } from "../apps/runner/src/bindings/machine.ts";
import { checkMachine } from "../packages/connectors/machine-seatbelt/src/index.ts";
import { head } from "../packages/features/session/src/activities/host/materialize.ts";
import { workspaceTools } from "../packages/features/session/src/activities/host/workspace-tools/tools.ts";

const reason = await checkMachine();
if (reason) throw new Error(reason);
using root = mkdtempDisposableSync("/private/tmp/machine-readers-");
function folder(name: string) {
  const path = join(root.path, name);
  mkdirSync(path);
  return path;
}
const workspace = folder("workspace");
const scratch = folder("scratch");
const skills = folder("skills");
const git = (...args: string[]) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], {
    cwd: workspace,
    encoding: "utf8",
  }).trim();
const commit = (content: string) => {
  writeFileSync(join(workspace, "answer.txt"), content);
  git("add", ".");
  git("commit", "-qm", "change");
  return git("rev-parse", "HEAD");
};
git("init", "-q");
const baseRevision = commit("one\n");
const headRevision = commit("two\n");

// Stand-ins for a service of the factory: one on a fixed port, one on a port that the system chose.
let reached = 0;
async function service(port: number) {
  const server = createServer((socket) => {
    reached++;
    socket.destroy();
  });
  server.listen(port, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert(address && typeof address === "object");
  return { server, port: address.port };
}
const services = [await service(18_093), await service(0)];

const host = machineHost({
  path: process.env.PATH ?? "",
  home: homedir(),
  private: [root.path],
  // The node that runs this may lie anywhere, so it is named as an owner would.
  readable: [dirname(dirname(process.execPath))],
});
const scope = { kind: "sandbox", projectId: "test", runId: "test", assignmentId: "test" } as const;
try {
  // As the session host opens a review.
  const { runtime, containerId } = await host.open({ workspace, kept: workspace, skills, scratch, env: {} });
  const tools = workspaceTools({
    runtime,
    containerId,
    scope,
    workspaceRoot: workspace,
    fileRoots: { workspace, skills, osSandboxed: true },
    review: { baseRevision, headRevision },
    scan: async () => undefined,
  });
  const call = async (name: string, input: object) => {
    const answer = await tools.call(name, input, AbortSignal.timeout(30_000));
    assert(answer && !answer.isError, answer?.text);
    return answer.text;
  };
  assert.deepEqual(
    tools.definitions.map(({ name }) => name),
    ["read_file", "search", "run", "handoff", "handoff_reasons"],
  );
  const diff = await call("run", { command: `git diff ${baseRevision} ${headRevision}` });
  assert(diff.includes("-one") && diff.includes("+two"), diff);
  // Nothing of Apple's developer tools stands above the change.
  assert(!/xcodebuild|xcrun/.test(diff), diff);
  assert((await call("read_file", { path: "answer.txt" })).includes("two"));
  assert((await call("search", { pattern: "two" })).includes("answer.txt"));

  // As the host reads HEAD when a turn ends, here as the first Git of a new reader, with no cache for Apple's stub.
  const fresh = await host.open({ workspace, kept: workspace, skills, scratch, env: {} });
  assert.equal(await head({ ...fresh, scope, workspaceRoot: workspace }, baseRevision), headRevision);

  const run = async (...argv: string[]) => {
    const start = await runtime.exec(containerId, scope, { argv, workdir: workspace });
    assert(start.ok);
    const { stdout, stderr, wait } = start.value;
    const [out, err, end] = await Promise.all([text(stdout), text(stderr), wait()]);
    assert(end.ok);
    return { exitCode: end.value.exitCode, output: out + err };
  };
  for (const command of [
    "echo three > answer.txt",
    "touch new",
    "rm answer.txt",
    "git -c user.name=r -c user.email=r@example.com commit --allow-empty -m mine",
  ]) {
    const write = await run("sh", "-c", command);
    assert(write.exitCode !== 0 && write.output.includes("Operation not permitted"), `${command}: ${write.output}`);
  }
  assert.equal(readFileSync(join(workspace, "answer.txt"), "utf8"), "two\n");
  assert.equal(git("rev-parse", "HEAD"), headRevision);
  assert.equal(git("status", "--porcelain"), "");

  for (const { port } of services) {
    const script = `require("node:net").connect(${port}, "127.0.0.1")
      .on("connect", () => { console.log("open"); process.exit(); })
      .on("error", (error) => console.log(error.code))`;
    assert.equal((await run("node", "-e", script)).output.trim(), "EPERM");
  }
  assert.equal(reached, 0);
  console.log("Machine reader checks passed.");
} finally {
  for (const { server } of services) server.close();
  assert.equal(await host.end(scratch), true);
}
