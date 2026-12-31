// Run on a Mac with node scripts/machine-commands.live.ts.
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdirSync, mkdtempDisposableSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:net";
import { dirname, join } from "node:path";
import { text } from "node:stream/consumers";
import { checkMachine, machineCommands } from "../packages/connectors/machine-seatbelt/src/index.ts";

const reason = await checkMachine();
if (reason) throw new Error(reason);
async function listen(server: Server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert(address && typeof address !== "string");
  return address.port;
}
await using blocked = createServer(),
  open = createServer();
const port = await listen(blocked),
  proxyPort = await listen(open);
// One refused port can be luck, so many more are tried: the factory's own services may be on any of them.
const others = await Promise.all(
  Array.from({ length: 40 }, async () => {
    const server = createServer();
    server.unref();
    return listen(server);
  }),
);
using root = mkdtempDisposableSync("/private/tmp/machine-");
function folder(name: string) {
  const path = join(root.path, name);
  mkdirSync(path);
  return path;
}
const marker = join(root.path, "marker"),
  secret = join(root.path, "secret");
writeFileSync(marker, "");
writeFileSync(secret, "private");
const skills = folder("skills");
const skill = join(skills, "SKILL.md");
writeFileSync(skill, "instructions", { mode: 0o444 });
const workspace = folder("workspace");
const paths = { workspace, cache: folder("cache"), home: folder("home"), temp: folder("tmp"), marker };
const node = realpathSync(process.execPath);
const tools = { toolchains: [dirname(dirname(node))], apple: false, env: { PATH: "/usr/bin:/bin" } };
const commands = machineCommands({ ...paths, ...tools, skills, localPorts: [proxyPort] });
const scope = { kind: "sandbox", projectId: "test", runId: "test", assignmentId: "test" } as const;

async function run(...argv: string[]) {
  const start = await commands.exec("test", scope, { argv });
  assert(start.ok);
  const { stdout, stderr, wait } = start.value;
  const [out, err, end] = await Promise.all([text(stdout), text(stderr), wait()]);
  assert(end.ok && end.value.exitCode === 0, err + out);
  return out;
}

try {
  const checks = `
    const fs = require("node:fs"), assert = require("node:assert/strict");
    assert.throws(() => fs.readFileSync(process.argv[1]), {code:"EPERM"});
    assert.throws(() => fs.writeFileSync(process.argv[1], "changed"), {code:"EPERM"});
    const skill = process.argv[2];
    assert.equal(fs.readFileSync(skill, "utf8"), "instructions");
    for (const change of [
      () => fs.chmodSync(skill, 0o644),
      () => fs.writeFileSync(skill + ".new", ""),
      () => fs.renameSync(skill, "moved"),
      () => fs.linkSync(skill, "linked"),
      () => fs.rmSync(skill),
    ]) assert.throws(change, {code:"EPERM"});
    const connect = port => require("node:net").connect(port, "127.0.0.1");
    connect(${port}).on("connect", () => assert.fail()).on("error", e => assert.equal(e.code, "EPERM"));
    for (const refused of ${JSON.stringify(others)})
      connect(refused).on("connect", () => assert.fail(String(refused))).on("error", e => assert.equal(e.code, "EPERM"));
    const socket = connect(${proxyPort}).on("connect", () => socket.end());
    const child = require("node:child_process").spawn("/bin/sleep", ["30"], {env:{}, detached:true, stdio:"ignore"});
    console.log(child.pid);
    child.unref();
  `;
  const pid = Number(await run(node, "-e", checks, secret, skill));
  assert.equal(readFileSync(secret, "utf8"), "private");
  assert.equal(readFileSync(skill, "utf8"), "instructions");
  // What the command left behind is ended with the command.
  assert(pid > 1);
  assert.throws(() => process.kill(pid, 0), { code: "ESRCH" });
  await run("git", "init", "-q");
  await run("git", "status");
  writeFileSync(join(workspace, "sample.test.js"), 'require("node:test")("sample", () => {});');
  await run(node, "--test");
} finally {
  assert((await commands.stop("test", scope)).ok);
}
console.log("Machine command checks passed.");
