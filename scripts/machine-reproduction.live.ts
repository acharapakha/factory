// Run on a Mac with node scripts/machine-reproduction.live.ts.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempDisposableSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { machineHost } from "../apps/runner/src/bindings/machine.ts";
import { openTestRunner } from "../apps/runner/src/bindings/test-runner.ts";
import { checkMachine } from "../packages/connectors/machine-seatbelt/src/index.ts";
import { digestBytes } from "../packages/contracts/src/digest.ts";

const reason = await checkMachine();
if (reason) throw new Error(reason);
using root = mkdtempDisposableSync(join(realpathSync("/private/tmp"), "machine-reproduction-"));
const dataRoot = join(root.path, "data");
const repository = join(dataRoot, "source");
mkdirSync(join(repository, "tests"), { recursive: true, mode: 0o700 });
const git = (...args: string[]) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], {
    cwd: repository,
    encoding: "utf8",
  }).trim();
const commit = (message: string) => {
  git("add", ".");
  git("commit", "-qm", message);
  return git("rev-parse", "HEAD");
};
git("init", "-q");
writeFileSync(join(repository, "tests/other"), "");
writeFileSync(join(repository, "answer.mjs"), "export default 1;\n");
const base = commit("Initial");

// The test calls its own server on a port that the system chose, and finds no way out.
const bytes = Buffer.from(`import { createServer } from "node:http";
import { test } from "node:test";
import { connect } from "node:net";
import answer from "../answer.mjs";

test("answers", async (t) => {
  const server = createServer((_, response) => response.end(String(answer)));
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  const said = await (await fetch("http://127.0.0.1:" + server.address().port)).text();
  server.close();
  const out = await new Promise((done) => {
    const socket = connect(443, "1.1.1.1");
    socket.on("connect", () => done("open")).on("error", (error) => done(error.code));
  });
  t.assert.strictEqual(said + " " + out, "2 EPERM");
});
`);
const lines: string[] = [];
const machine = machineHost({
  path: process.env.PATH ?? "",
  home: homedir(),
  private: [dataRoot],
  // The node that runs this may lie anywhere, so it is named as an owner would.
  readable: [dirname(dirname(process.execPath))],
});
const runner = await openTestRunner({
  image: `sandbox-base@sha256:${"a".repeat(64)}`,
  dataRoot,
  dockerSocket: join(root.path, "no-docker.sock"),
  scanner: "/unused",
  openScanner: async () => ({
    ok: true,
    value: { scan: async () => ({ ok: true, value: [] }), extractSecret: async () => ({ ok: true, value: undefined }) },
  }),
  projectId: "proof",
  hostId: "proof",
  repository,
  protectedValues: [Buffer.from("protected-value")],
  machine,
  report: (line) => lines.push(line),
});
const red = await runner.red(base, { path: "tests/answer.test.mjs", bytes, digest: digestBytes(bytes) });
assert(red.kind === "red", JSON.stringify(red));
writeFileSync(join(repository, "tests/answer.test.mjs"), bytes);
writeFileSync(join(repository, "answer.mjs"), "export default 2;\n");
const head = commit("Answer 2");
const green = await runner.green(red, head);
assert(green.kind === "green", JSON.stringify(green));
assert.equal(lines.length, 2);
assert.deepEqual(readdirSync(join(dataRoot, "proof/reproductions/proof")), []);
console.log("Machine reproduction checks passed.");
