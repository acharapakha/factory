// An install while the factory runs, with a stand-in board under the real supervisor. No Docker.
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as pause } from "node:timers/promises";
import { gzipSync } from "node:zlib";
import { boardProgram, findBoard } from "../board.ts";
import { supervise } from "../supervisor.ts";
import { releases } from "./releases.ts";
import "../../../packages/testkit/src/leftovers.ts";

const repository = join(import.meta.dirname, "../../..");
const env = { PATH: process.env.PATH ?? "" };
function alive(pid: number): boolean {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
}

test("an install ends the running board, and the supervisor starts the installed one", async (t) => {
  const user = realpathSync(mkdtempSync(join(tmpdir(), "factory-home-")));
  t.after(() => rmSync(user, { recursive: true, force: true }));
  const cli = ["deploy/local/factory.ts"];
  assert.equal(
    spawnSync(process.execPath, [...cli, "secrets"], { cwd: repository, env: { ...env, HOME: user } }).status,
    0,
  );
  const at = join(user, ".factory");
  const { web, archive, current, publish } = releases(t, at);
  const release = (version: string, changes = {}) =>
    archive(version, changes, `console.log("Board ready: ${version}"); setInterval(() => {}, 1000);`);
  await publish("1.0.0", release("1.0.0"));

  const started = (pid: number) =>
    execFileSync("ps", ["-o", "lstart=", "-p", String(pid)], { env, encoding: "utf8" }).trim();
  let pids: number[] = [];
  let since = "a factory that has ended";
  const record = () => {
    const board = pids.map((pid) => ({ name: "board", pid, since: started(pid) }));
    writeFileSync(
      join(at, "running.json"),
      JSON.stringify([{ name: "factory:up", pid: process.pid, since }, ...board]),
    );
  };
  const lines: string[] = [];
  const said = async (line: string) => {
    const deadline = AbortSignal.timeout(10_000);
    while (!lines.includes(line)) await pause(10, undefined, { signal: deadline });
  };
  const stop = new AbortController();
  const running = supervise({
    programs: boardProgram(findBoard(at, {}), env, 8093),
    signal: stop.signal,
    report: (line) => lines.push(line),
    running: (programs) => {
      pids = programs.map(({ pid }) => pid);
      record();
    },
    againAfterMs: [10],
  });
  t.after(async () => {
    stop.abort();
    await running;
  });
  await said("[board] Board ready: 1.0.0");

  /** The owner's command, with GitHub's answers replaced. */
  const install = async (version: string, changes = {}, more = {}) => {
    const bytes = gzipSync(release(version, changes));
    const digest = `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
    const data = { tag_name: `v${version}`, assets: [{ name: `factory-web-${version}.tgz`, digest }] };
    writeFileSync(
      join(user, "github.mjs"),
      `globalThis.fetch = async (url) => String(url).startsWith("https://api.github.com/")
        ? Response.json(${JSON.stringify(data)})
        : new Response(Buffer.from("${bytes.toString("base64")}", "base64"));`,
    );
    const child = spawn(process.execPath, [...cli, "board", "install", version], {
      cwd: repository,
      env: { ...env, HOME: user, NODE_OPTIONS: `--import=${join(user, "github.mjs")}`, ...more },
    });
    let text = "";
    for (const stream of [child.stdout, child.stderr])
      stream.on("data", (chunk) => {
        text += chunk;
      });
    await once(child, "close");
    return text.trim();
  };
  const first = pids[0] ?? 0;
  const later = "is installed for the next start.";
  assert.equal(await install("1.0.1"), `Board 1.0.1 ${later}`);
  since = started(process.pid);
  record();
  assert.equal(
    await install("1.0.2", {}, { FACTORY_BOARD_APP: join(repository, "scripts/stand-in-board") }),
    `Board 1.0.2 ${later}`,
  );
  assert.match(await install("1.0.3", { contract: "2.0.0" }), /needs contract 2\.0\.0/);
  assert.equal(current(), "1.0.2");
  assert.ok(alive(first));

  assert.equal(
    await install("1.1.0"),
    "Board 1.1.0 is installed. The running board was ended, for the factory to start the installed one.",
  );
  await said("[board] Board ready: 1.1.0");
  assert.equal(alive(first), false);
  assert.equal(realpathSync(join(web, "current/main.js")), join(web, "1.1.0/main.js"));
});
