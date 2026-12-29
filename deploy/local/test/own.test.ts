import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough, Writable } from "node:stream";
import { type TestContext, test } from "node:test";
import { ownCommand } from "../own.ts";

const repository = join(import.meta.dirname, "../../..");
const VALUE = `tracker-key-${"x".repeat(600)}`;

function home(t: TestContext) {
  const user = realpathSync(mkdtempSync(join(tmpdir(), "factory-own-")));
  t.after(() => rmSync(user, { recursive: true, force: true }));
  const at = join(user, ".factory");
  mkdirSync(join(at, "secrets"), { recursive: true, mode: 0o700 });
  mkdirSync(join(at, "own/connectors/tracker"), { recursive: true });
  return { user, at, secrets: join(at, "secrets") };
}

/** Runs the command at a terminal where the user types `typed`, and returns all that the terminal got. */
async function typing(at: string, typed: string, args = ["secret", "tracker", "api-key"]) {
  let echo = true;
  const setRawMode = (raw: boolean) => {
    echo = !raw;
  };
  const input = Object.assign(new PassThrough(), { isTTY: true, setRawMode });
  let shown = "";
  const write = (chunk: Buffer, _encoding: string, done: () => void) => {
    // The user types once the question is there. A terminal that still has its echo shows it.
    if (!shown) {
      if (echo) shown += typed;
      setImmediate(() => input.write(typed));
    }
    shown += chunk;
    done();
  };
  const output = Object.assign(new Writable({ write }), { isTTY: true });
  try {
    // Awaited first: `shown +=` would read `shown` before the terminal got the rest.
    const said = await ownCommand(args, at, input, output);
    shown += said;
  } catch (error) {
    shown += error instanceof Error ? error.message : String(error);
  }
  return shown;
}

test("a login is stored for an own connector, and replaced, without being shown", async (t) => {
  const { at, secrets } = home(t);
  const file = join(secrets, "own/tracker/api-key");
  for (const value of [VALUE, "second-key"]) {
    const shown = await typing(at, `${value}\r`);
    assert.match(shown, /Stored the secret own\/tracker\/api-key\./);
    assert.ok(!shown.includes(value), shown);
    assert.equal(readFileSync(file, "utf8"), value);
    assert.equal(statSync(file).mode & 0o7777, 0o600);
  }
});

test("a connector folder with an underscore in its name is known", async (t) => {
  const { at, secrets } = home(t);
  mkdirSync(join(at, "own/connectors/tracker_v2"));
  const shown = await typing(at, "key\r", ["secret", "tracker_v2", "api-key"]);
  assert.match(shown, /Stored the secret own\/tracker_v2\/api-key\./);
  assert.equal(readFileSync(join(secrets, "own/tracker_v2/api-key"), "utf8"), "key");
});

test("an empty value and Ctrl-C store nothing", async (t) => {
  const { at, secrets } = home(t);
  assert.match(await typing(at, "\r"), /The value is empty, so nothing was stored\./);
  const stopped = await typing(at, "half-a-key\u0003");
  assert.match(stopped, /Stopped, so nothing was stored\./);
  assert.ok(!stopped.includes("half-a-key"), stopped);
  assert.deepEqual(readdirSync(secrets), []);
});

test("an unknown connector, another name and another call are refused before the value is asked", async (t) => {
  const { at, secrets } = home(t);
  symlinkSync(join(at, "own/connectors/tracker"), join(at, "own/connectors/linked"));
  for (const connector of ["other", "..", ".", "linked"])
    assert.match(await typing(at, `${VALUE}\r`, ["secret", connector, "api-key"]), /^There is no own connector /);
  for (const name of ["API_KEY", "a/b", "..", "-key", ""])
    assert.match(await typing(at, VALUE, ["secret", "tracker", name]), /^A secret's name has /);
  const argument = await typing(at, VALUE, ["secret", "tracker", "api-key", VALUE]);
  assert.match(argument, /^Usage: /);
  assert.ok(!argument.includes(VALUE));
  assert.deepEqual(readdirSync(secrets), []);
});

test("without a terminal the command refuses and prints no value", (t) => {
  const { user, secrets } = home(t);
  const run = spawnSync(process.execPath, ["deploy/local/factory.ts", "own", "secret", "tracker", "api-key"], {
    cwd: repository,
    env: { HOME: user },
    input: `${VALUE}\n`,
    encoding: "utf8",
    timeout: 30_000,
  });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /needs a terminal/);
  assert.ok(!`${run.stdout}${run.stderr}`.includes(VALUE));
  assert.deepEqual(readdirSync(secrets), []);
});
