// A test that never ends. It starts a program in a group of its own, and that starts one more, as the launcher does.
import { spawn } from "node:child_process";
import { test } from "node:test";
import { endsWithTest } from "../../src/leftovers.ts";

test("waits", async () => {
  const stays = "setInterval(() => {}, 1000);";
  const launcher = `const { spawn } = require("node:child_process");
    const { pid } = spawn(process.execPath, ["-e", ${JSON.stringify(endsWithTest + stays)}], { detached: true, stdio: "ignore" });
    require("node:fs").writeFileSync(process.env.PIDS, [${process.pid}, process.pid, pid].join(" ")); ${stays}`;
  spawn(process.execPath, ["-e", launcher], { detached: true, stdio: "ignore", env: { PIDS: process.env.PIDS } });
  await new Promise(() => setInterval(() => {}, 1000));
});
