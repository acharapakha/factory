// The launcher's side of the board protocol. No browser or network is needed.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const {
  FACTORY_BOARD_ROOT: root,
  FACTORY_BOARD_PORT: port,
  FACTORY_API_URL,
  FACTORY_TOKEN,
  FACTORY_PROJECT,
} = process.env;
assert.ok(root && port);
const file = join(root, "stand-in");
if (process.argv[2] === "code") {
  assert.equal(FACTORY_TOKEN, undefined);
  assert.equal(readFileSync(file, "utf8"), port);
  console.log(`Stand-in code for port ${port}`);
} else {
  assert.equal(FACTORY_API_URL, `http://127.0.0.1:${Number(port) - 3}`);
  assert.ok(FACTORY_TOKEN && FACTORY_PROJECT);
  mkdirSync(root, { mode: 0o700, recursive: true });
  writeFileSync(file, port);
  console.log(`Board ready: http://factory.localhost:${port}`);
  const alive = setInterval(() => {}, 60_000);
  for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => clearInterval(alive));
}
