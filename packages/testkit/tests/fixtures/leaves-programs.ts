// A test that never ends. It starts a program in a group of its own, as the launcher is. That one starts a helper in the
// same group, and a program in one more group, which is what the launcher does.
import { spawn } from "node:child_process";
import { test } from "node:test";
import { endsWithTest } from "../../src/leftovers.ts";

test("waits", async () => {
  const stays = "setInterval(() => {}, 1000);";
  const launcher = `const { spawn } = require("node:child_process");
    const start = (code, detached) => spawn(process.execPath, ["-e", code], { detached, stdio: "ignore" }).pid;
    const pids = [${process.pid}, process.pid, start(${JSON.stringify(stays)}, false), start(${JSON.stringify(endsWithTest + stays)}, true)];
    require("node:fs").writeFileSync(process.env.PIDS, JSON.stringify(pids)); ${stays}`;
  spawn(process.execPath, ["-e", launcher], { detached: true, stdio: "ignore", env: { PIDS: process.env.PIDS } });
  await new Promise(() => setInterval(() => {}, 1000));
});
