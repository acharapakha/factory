import assert from "node:assert/strict";
import processes, { type SpawnOptions, type SpawnSyncOptionsWithStringEncoding, spawnSync } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough, Writable } from "node:stream";
import { type TestContext, test } from "node:test";
import { acceptedOwn, addOwn } from "../../../packages/platform/own/src/index.ts";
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
async function typing(at: string, typed: string, args = ["secret", "tracker", "api-key"], asked = () => {}) {
  let echo = true;
  const setRawMode = (raw: boolean) => {
    echo = !raw;
  };
  const input = Object.assign(new PassThrough(), { isTTY: true, setRawMode });
  let shown = "";
  const write = (chunk: Buffer, _encoding: string, done: () => void) => {
    // The user types once the question is there. A terminal that still has its echo shows it.
    if (!shown) {
      asked();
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

/** The guide's example as the own connector `tracker`. */
async function example(t: TestContext, edit = (source: string) => source, extraPath?: string) {
  const { user, at } = home(t);
  const root = join(at, "own");
  const files = ["connector.yaml", "index.ts", "conformance.ts"].map((path) => {
    const source = readFileSync(join(repository, "packages/ports/guide/work-source", path), "utf8");
    return { path, bytes: edit(source.replaceAll("connector-example", "tracker")) };
  });
  if (extraPath !== undefined) files.push({ path: extraPath, bytes: "" });
  // The reason tries to clear the terminal.
  await addOwn(root, { kind: "connector", name: "tracker", files, why: "Read the tracker\n\u001b[2Jnow" });
  const state = async () => {
    const { accepted, waiting } = await acceptedOwn(root, "work-source");
    return { accepted: accepted.map(({ name }) => name), waiting };
  };
  return { user, at, folder: join(root, "connectors/tracker"), stored: join(root, "accepted.yaml"), state };
}
const ACCEPT = ["accept", "tracker"];
const WAITS = { accepted: [], waiting: ["tracker"] };

// Why: own code runs with the user's logins, so the user must see what it is before the yes counts.
test("a yes accepts the connector that was shown, until a file changes", async (t) => {
  const { at, folder, state } = await example(t, undefined, " notes\u202e ");
  assert.deepEqual(await state(), WAITS);
  const shown = await typing(at, "yes\r", ACCEPT);
  const about = [
    "Connector: tracker",
    "Kind: work-source",
    `Folder: ${folder}`,
    "Files:",
    '  " notes\\u{202e} "',
    "  conformance.ts",
    "  connector.yaml",
    "  index.ts",
    "Last change: Read the tracker \\u{1b}[2Jnow",
  ];
  assert.ok(shown.includes(about.join("\n")), shown);
  assert.match(shown, /Type yes to accept it: [\s\S]*Accepted the connector tracker\.$/);
  assert.deepEqual(await state(), { accepted: ["tracker"], waiting: [] });

  appendFileSync(join(folder, "index.ts"), "// more\n");
  assert.deepEqual(await state(), WAITS);
});

test("a tool is shown and approved without running its command, and a change makes it wait", async (t) => {
  const { at } = home(t);
  const root = join(at, "own");
  const folder = join(root, "tools/wiki");
  await addOwn(root, {
    kind: "tool",
    name: "wiki",
    why: "Read a page",
    files: [
      { path: "tool.yaml", bytes: "description: Read a page\ncommand: [./wiki.sh]\ninput: {type: object}\n" },
      { path: "wiki.sh", bytes: "exit 1\n" },
    ],
  });
  const approve = ["accept", "tool", "wiki"];
  assert.match(await typing(at, "no\r", approve), /There was no yes/);
  const change = () => appendFileSync(join(folder, "wiki.sh"), "# changed\n");
  assert.match(await typing(at, "yes\r", approve, change), /A file of the tool changed/);
  const shown = await typing(at, "yes\r", approve);
  assert.match(shown, /Description: Read a page\nCommand: \["\.\/wiki\.sh"\]\nFiles:\n {2}tool\.yaml\n {2}wiki\.sh/);
  assert.match(shown, /Accepted the tool wiki\./);
  assert.deepEqual(
    (await acceptedOwn(root, "tool")).accepted.map(({ name }) => name),
    ["wiki"],
  );
  change();
  assert.deepEqual(await acceptedOwn(root, "tool"), { accepted: [], waiting: ["wiki"] });
});

test("any other answer, and a change before the yes, store nothing", async (t) => {
  const { at, folder, stored, state } = await example(t);
  for (const typed of ["no\r", "\r", "y\r", "yes\u0003"])
    assert.match(await typing(at, typed, ACCEPT), /There was no yes, so nothing was stored\.$/);
  const change = () => appendFileSync(join(folder, "index.ts"), "// more\n");
  assert.match(await typing(at, "yes\r", ACCEPT, change), /changed after the check, so nothing was stored\.$/);
  assert.equal(existsSync(stored), false);
  assert.deepEqual(await state(), WAITS);
});

test("a connector whose suite fails is not asked about, and the case is named", async (t) => {
  const { at, stored } = await example(t, (source) => source.replace("polling: true,", "polling: false,"));
  const shown = await typing(at, "yes\r", ACCEPT);
  assert.match(shown, /^The check of tracker failed, so it can't be accepted:\n {2}capabilities and health /);
  assert.doesNotMatch(shown, /Type yes/);
  assert.equal(existsSync(stored), false);
});

test("swapping in a passing version for the suite can't approve the failing version", async (t) => {
  const { at, folder, stored } = await example(t, (source) => source.replace("polling: true,", "polling: false,"));
  const entry = join(folder, "index.ts");
  const failing = readFileSync(entry, "utf8");
  let checked: string | undefined;
  const swap = (args: readonly string[]) => {
    if (!args[0]?.endsWith("/check-connector.ts")) return false;
    checked = args[2];
    writeFileSync(entry, failing.replace("polling: false,", "polling: true,"));
    return true;
  };
  const { spawn, spawnSync: runSync } = processes;
  t.mock.method(
    processes,
    "spawnSync",
    (command: string, args: readonly string[], options: SpawnSyncOptionsWithStringEncoding) => {
      const swapped = swap(args);
      try {
        return runSync(command, args, options);
      } finally {
        if (swapped) writeFileSync(entry, failing);
      }
    },
  );
  t.mock.method(processes, "spawn", (command: string, args: readonly string[], options: SpawnOptions) => {
    const swapped = swap(args);
    const child = spawn(command, args, options);
    if (swapped) child.once("close", () => writeFileSync(entry, failing));
    return child;
  });
  syncBuiltinESMExports();
  t.after(() => {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  });

  const shown = await typing(at, "yes\r", ACCEPT);
  assert.ok(checked);
  assert.equal(readFileSync(entry, "utf8"), failing);
  assert.match(shown, /^The check of tracker failed/);
  assert.doesNotMatch(shown, /Type yes/);
  assert.equal(existsSync(stored), false);
  assert.equal(existsSync(checked), false);
});

test("a connector that can't be checked is refused with the reason", async (t) => {
  const { at } = home(t);
  assert.match(await typing(at, "yes\r", ACCEPT), /^There is no own connector /);
  const file = join(at, "own/connectors/tracker/connector.yaml");
  writeFileSync(file, "kind: code-host\n");
  assert.match(await typing(at, "yes\r", ACCEPT), /connector\.yaml needs the line kind: /);
  writeFileSync(file, "kind: work-source\n");
  assert.match(await typing(at, "yes\r", ACCEPT), /\n {2}There is no conformance\.ts in /);
});

test("without a terminal nothing is accepted", async (t) => {
  const { user, stored } = await example(t);
  const run = spawnSync(process.execPath, ["deploy/local/factory.ts", "own", ...ACCEPT], {
    cwd: repository,
    env: { HOME: user, PATH: process.env.PATH },
    input: "yes\n",
    encoding: "utf8",
    timeout: 30_000,
  });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /needs a terminal/);
  assert.equal(existsSync(stored), false);
});
