// Run on a Mac with node scripts/machine-activity.live.ts [--cutoff].
import assert from "node:assert/strict";
import { mkdirSync, mkdtempDisposableSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { text } from "node:stream/consumers";
import { setTimeout as pause } from "node:timers/promises";
import { checkMachine, machineCommands } from "../packages/connectors/machine-seatbelt/src/index.ts";
import { commandRunner } from "../packages/features/session/src/activities/host/workspace-tools/container.ts";

const reason = await checkMachine();
if (reason) throw new Error(reason);
using root = mkdtempDisposableSync("/private/tmp/machine-activity-");
const node = realpathSync(process.execPath);

function sandbox(name: string) {
  const marker = join(root.path, `${name}.marker`);
  writeFileSync(marker, "");
  const workspace = join(root.path, name);
  mkdirSync(workspace);
  const runtime = machineCommands({
    workspace,
    home: workspace,
    cache: workspace,
    temp: workspace,
    marker,
    toolchains: [dirname(dirname(node))],
    apple: false,
    localPorts: [],
  });
  const scope = { kind: "sandbox", projectId: "test", runId: name, assignmentId: name } as const;
  return { runtime, workspaceRoot: workspace, containerId: name, scope };
}

const busy = sandbox("busy");
const idle = sandbox("idle");
const loop = sandbox("loop");
const writer = sandbox("writer");
const sleep = ["/bin/sleep", "420"];
// Use about a tenth of a core without producing any output.
const work = `
  const timer = setInterval(() => {
    const until = performance.now() + 100;
    while (performance.now() < until) {}
  }, 1000);
  setTimeout(() => clearInterval(timer), 345_000);
`;

type Box = ReturnType<typeof sandbox>;
async function start({ runtime, scope, containerId }: Box, argv: string[]) {
  const result = await runtime.exec(containerId, scope, { argv });
  assert(result.ok);
  const { stdout, stderr, wait } = result.value;
  const done = Promise.all([text(stdout), text(stderr), wait()]);
  return async () => {
    assert(await runtime.endAll());
    const [, error, end] = await done;
    assert(end.ok, error);
    assert.equal(error, "");
  };
}

async function sample({ runtime, containerId }: Box) {
  const reading = await runtime.usage();
  assert(reading, `No usage reading for ${containerId}`);
  return reading;
}

async function counters() {
  const write = `
    const fs = require("node:fs");
    const check = setInterval(() => {
      if (!fs.existsSync("go")) return;
      clearInterval(check);
      fs.writeFileSync("data", require("node:crypto").randomBytes(8 * 1024 * 1024), { flush: true });
    }, 100).unref();
  `;
  const stopBusy = await start(busy, [node, "-e", work + write]);
  const stopIdle = await start(idle, sleep);
  const stopLoop = await start(loop, ["/bin/sh", "-c", "while :; do /bin/sleep 2; done"]);
  const stopWriter = await start(writer, [
    node,
    "-e",
    `
      const fs = require("node:fs");
      const fd = fs.openSync("data", "a");
      setInterval(() => fs.writeSync(fd, "tick"), 1000);
    `,
  ]);
  const read = () => Promise.all([sample(busy), sample(idle), sample(loop), sample(writer)]);
  await pause(1000);
  const [beforeBusy, beforeIdle, beforeLoop, beforeWriter] = await read();
  await pause(30_000);
  const [afterBusy, afterIdle, afterLoop, afterWriter] = await read();
  assert.equal(afterIdle.writes, beforeIdle.writes, "A single sleep changed writes");
  assert.notEqual(afterLoop.writes, beforeLoop.writes, "Reaping short-lived children did not change writes");
  assert.notEqual(afterWriter.writes, beforeWriter.writes, "Small unflushed writes did not change writes");
  const active = afterBusy.ticks - beforeBusy.ticks;
  const sleeping = afterIdle.ticks - beforeIdle.ticks;
  console.log(`CPU ticks in 30 seconds — busy ${active}, sleeping ${sleeping}`);
  assert(active > 100 && sleeping >= 0 && sleeping < 30);

  writeFileSync(join(busy.workspaceRoot, "go"), "");
  let written = 0;
  const file = join(busy.workspaceRoot, "data");
  for (let i = 0; i < 20; i++) {
    await pause(250);
    if (statSync(file, { throwIfNoEntry: false })?.size !== 8 * 1024 * 1024) continue;
    written = (await sample(busy)).writes - afterBusy.writes;
    if (written > 0) break;
  }
  assert(written > 0, "Writing a file did not raise writes");
  console.log(`The writes counter increased by ${written}`);
  await Promise.all([stopBusy(), stopIdle(), stopLoop(), stopWriter()]);
}

async function cutoff(box: Box, argv: string[]) {
  const start = performance.now();
  const end = await commandRunner(box).run(
    { argv, live: { command: box.containerId, watch: undefined }, limitMs: 375_000, keep: { head: 1024, tail: 0 } },
    new AbortController().signal,
  );
  const elapsed = performance.now() - start;
  console.log(`${box.containerId} ended as ${end.kind} after ${Math.round(elapsed / 1000)} seconds`);
  assert(elapsed >= 300_000);
  return end;
}

try {
  await counters();
  if (process.argv.includes("--cutoff")) {
    const [sleeper, worker] = await Promise.all([cutoff(idle, sleep), cutoff(busy, [node, "-e", work])]);
    assert.equal(sleeper.kind, "idle");
    assert(worker.kind === "exited" && worker.exitCode === 0);
  }
} finally {
  const results = await Promise.all(
    [busy, idle, loop, writer].map((box) => box.runtime.stop(box.containerId, box.scope)),
  );
  assert(results.every((result) => result.ok));
}
