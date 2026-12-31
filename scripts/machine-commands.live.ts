// Run on a Mac with node scripts/machine-commands.live.ts.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdirSync, mkdtempDisposableSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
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
const nodeRoot = dirname(dirname(node));
const tools = { toolchains: [nodeRoot], apple: false, env: { PATH: "/usr/bin:/bin" } };
const commands = machineCommands({ ...paths, ...tools, skills, localPorts: [proxyPort] });
const scope = { kind: "sandbox", projectId: "test", runId: "test", assignmentId: "test" } as const;

async function run(machine: ReturnType<typeof machineCommands>, ...argv: string[]) {
  const start = await machine.exec("test", scope, { argv });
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
  const pid = Number(await run(commands, node, "-e", checks, secret, skill));
  assert.equal(readFileSync(secret, "utf8"), "private");
  assert.equal(readFileSync(skill, "utf8"), "instructions");
  // What the command left behind is ended with the command.
  assert(pid > 1);
  assert.throws(() => process.kill(pid, 0), { code: "ESRCH" });
  await run(commands, "git", "init", "-q");
  await run(commands, "git", "status");
  writeFileSync(join(workspace, "sample.test.js"), 'require("node:test")("sample", () => {});');
  await run(commands, node, "--test");
  await run(commands, "git", "add", "sample.test.js");
} finally {
  assert((await commands.stop("test", scope)).ok);
}

const kept = folder("kept");
const temp = folder("reader-tmp");
const readerMarker = join(root.path, "reader-marker");
writeFileSync(readerMarker, "");
writeFileSync(join(workspace, "draft"), "unfinished");
writeFileSync(join(kept, "notes"), "saved");
const reader = machineCommands({
  ...paths,
  ...tools,
  // A system-wide Node install must not grant the reader all of /usr/local through the toolchain.
  toolchains: [nodeRoot === "/usr/local" || nodeRoot === "/usr" ? dirname(node) : nodeRoot],
  marker: readerMarker,
  temp,
  skills,
  reader: { kept },
  localPorts: [],
});
try {
  const checks = `
    const fs = require("node:fs"), assert = require("node:assert/strict");
    const net = require("node:net"), { join } = require("node:path");
    const notes = join(process.argv[1], "notes");
    const skill = process.argv[2];
    assert.equal(fs.readFileSync("draft", "utf8"), "unfinished");
    assert.equal(fs.readFileSync(notes, "utf8"), "saved");
    assert.equal(fs.readFileSync(skill, "utf8"), "instructions");
    assert.throws(() => fs.chmodSync(skill, 0o644), {code:"EPERM"});
    if (${existsSync("/usr/local")})
      assert.throws(() => fs.readdirSync("/usr/local"), {code:"EPERM"});
    if (fs.existsSync("/dev/ttys000"))
      assert.throws(() => fs.openSync("/dev/ttys000", "r"), {code:"EPERM"});
    for (const file of ["draft", notes, skill + ".new", join(process.env.HOME, "new")])
      assert.throws(() => fs.writeFileSync(file, "changed"), {code:"EPERM"});
    fs.writeFileSync(join(process.env.TMPDIR, "scratch"), "ok");
    const denied = e => assert.equal(e.code, "EPERM");
    net.connect(${proxyPort}, "127.0.0.1").on("connect", () => assert.fail()).on("error", denied);
    net.createServer().on("error", denied).listen(0, "127.0.0.1", () => assert.fail());
  `;
  await run(reader, node, "-e", checks, kept, skill);
  assert.equal(readFileSync(join(temp, "scratch"), "utf8"), "ok");
  const status = await run(reader, "git", "-C", workspace, "--no-optional-locks", "status", "--porcelain");
  assert.match(status, /^A {2}sample\.test\.js$/m);
  assert.match(status, /^\?\? draft$/m);

  // Use a non-system executable so macOS itself doesn't hide the probe from the unsandboxed check.
  const probe = spawn(process.execPath, ["-e", "process.stdin.resume()"], { env: { PROBE: "SYNTHETIC_PROBE_VALUE" } });
  await once(probe, "spawn");
  const exited = once(probe, "exit");
  try {
    const python = "/Library/Developer/CommandLineTools/usr/bin/python3";
    const script = String.raw`
import ctypes as c, errno, os, sys
mib = (c.c_int * 3)(1, 49, int(sys.argv[1]))  # CTL_KERN, KERN_PROCARGS2, pid
buf = c.create_string_buffer(os.sysconf("SC_ARG_MAX"))
size = c.c_size_t(len(buf))
sysctl = c.CDLL(None, use_errno=True).sysctl
if sysctl(mib, len(mib), buf, c.byref(size), None, 0) == -1:
    print(errno.errorcode[c.get_errno()])
else:
    print("found" if b"PROBE=SYNTHETIC_PROBE_VALUE" in buf[:size.value].split(b"\0") else "missing")
`;
    const args = ["-I", "-c", script, String(probe.pid)];
    assert.equal(execFileSync(python, args, { encoding: "utf8" }), "found\n");
    assert.equal(await run(reader, python, ...args), "EPERM\n");
  } finally {
    probe.kill();
    await exited;
  }
} finally {
  assert((await reader.stop("test", scope)).ok);
}
console.log("Machine command checks passed.");
