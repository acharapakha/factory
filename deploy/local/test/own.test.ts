import { afterEach, describe, expect, it } from "bun:test";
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
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough, Writable } from "node:stream";
import { pathToFileURL } from "node:url";
import { acceptedOwn, addOwn } from "../../../packages/platform/own/src/index.ts";
import { git as fakeGit } from "../../../packages/platform/own/tests/repository.ts";
import { check as checkInMemory } from "../../../packages/ports/tests/fixtures/check-connector.ts";
import { ownCommand } from "../own.ts";

const testCleanups: (() => unknown)[] = [];
function registerTestCleanup(cleanup: () => unknown): void {
  testCleanups.push(cleanup);
}

const git: typeof fakeGit = async (root, args, stdin) => {
  const result = await fakeGit(root, args, stdin);
  if (args[0] !== "log" || !args.includes("connectors/tracker")) return result;
  const stdout = result.stdout.replace("Change", "Read the tracker\n\u001b[2Jnow");
  return { ...result, stdout, bytes: Buffer.from(stdout) };
};

const check: NonNullable<Parameters<typeof ownCommand>[4]> = async (kind, folder) => {
  const { status, output } = await checkInMemory(kind, folder, (file) => import(pathToFileURL(file).href));
  return status === 0 ? { failed: [], report: output } : { failed: output.trim().split("\n") };
};

const repository = join(import.meta.dirname, "../../..");
const VALUE = `tracker-key-${"x".repeat(600)}`;

function home() {
  const user = realpathSync(mkdtempSync(join(tmpdir(), "factory-own-")));
  registerTestCleanup(() => rmSync(user, { recursive: true, force: true }));
  const at = join(user, ".factory");
  mkdirSync(join(at, "secrets"), { recursive: true, mode: 0o700 });
  mkdirSync(join(at, "own/connectors/tracker"), { recursive: true });
  return { user, at, secrets: join(at, "secrets") };
}

/** Runs the command at a terminal where the user types `typed`, and returns all that the terminal got. */
async function typing(
  at: string,
  typed: string,
  args = ["secret", "tracker", "api-key"],
  asked = () => {},
  run = check,
) {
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
    const said = await ownCommand(args, at, input, output, run, git);
    shown += said;
  } catch (error) {
    shown += error instanceof Error ? error.message : String(error);
  }
  return shown;
}

/** The guide's example as the own connector `tracker`. */
async function example(edit = (source: string) => source, extraPath?: string) {
  const { user, at } = home();
  const root = join(at, "own");
  const files = ["connector.yaml", "index.ts", "conformance.ts"].map((path) => {
    const source = readFileSync(join(repository, "packages/ports/guide/work-source", path), "utf8");
    return { path, bytes: edit(source.replaceAll("connector-example", "tracker")) };
  });
  if (extraPath !== undefined) files.push({ path: extraPath, bytes: "" });
  // The reason tries to clear the terminal.
  await addOwn(root, { kind: "connector", name: "tracker", files, why: "Read the tracker\n\u001b[2Jnow" }, git);
  const state = async () => {
    const { accepted, waiting } = await acceptedOwn(root, "work-source");
    return { accepted: accepted.map(({ name }) => name), waiting };
  };
  return { user, at, folder: join(root, "connectors/tracker"), stored: join(root, "accepted.yaml"), state };
}
const ACCEPT = ["accept", "tracker"];
const WAITS = { accepted: [], waiting: ["tracker"] };

describe("own", () => {
  it("a login is stored for an own connector, and replaced, without being shown", async () => {
    const { at, secrets } = home();
    const file = join(secrets, "own/tracker/api-key");
    for (const value of [VALUE, "second-key"]) {
      const shown = await typing(at, `${value}\r`);
      expect(shown).toMatch(/Stored the secret own\/tracker\/api-key\./);
      if (shown.includes(value)) expect.unreachable(shown);
      expect(readFileSync(file, "utf8")).toBe(value);
      if ((statSync(file).mode & 0o7777) !== 0o600) expect.unreachable();
    }
  });

  it("a connector folder with an underscore in its name is known", async () => {
    const { at, secrets } = home();
    mkdirSync(join(at, "own/connectors/tracker_v2"));
    const shown = await typing(at, "key\r", ["secret", "tracker_v2", "api-key"]);
    expect(shown).toMatch(/Stored the secret own\/tracker_v2\/api-key\./);
    expect(readFileSync(join(secrets, "own/tracker_v2/api-key"), "utf8")).toBe("key");
  });

  it("an empty value and Ctrl-C store nothing", async () => {
    const { at, secrets } = home();
    expect(await typing(at, "\r")).toMatch(/The value is empty, so nothing was stored\./);
    const stopped = await typing(at, "half-a-key\u0003");
    expect(stopped).toMatch(/Stopped, so nothing was stored\./);
    if (stopped.includes("half-a-key")) expect.unreachable(stopped);
    expect(readdirSync(secrets)).toStrictEqual([]);
  });

  it("an unknown connector, another name and another call are refused before the value is asked", async () => {
    const { at, secrets } = home();
    symlinkSync(join(at, "own/connectors/tracker"), join(at, "own/connectors/linked"));
    for (const connector of ["other", "..", ".", "linked"])
      expect(await typing(at, `${VALUE}\r`, ["secret", connector, "api-key"])).toMatch(/^There is no own connector /);
    for (const name of ["API_KEY", "a/b", "..", "-key", ""])
      expect(await typing(at, VALUE, ["secret", "tracker", name])).toMatch(/^A secret's name has /);
    const argument = await typing(at, VALUE, ["secret", "tracker", "api-key", VALUE]);
    expect(argument).toMatch(/^Usage: /);
    if (argument.includes(VALUE)) expect.unreachable();
    expect(readdirSync(secrets)).toStrictEqual([]);
  });

  // Why: authors can check a code-host connector before its kind is available for acceptance.
  it("refuses a code host before running its check or asking for approval", async () => {
    const { at } = home();
    writeFileSync(join(at, "own/connectors/tracker/connector.yaml"), "kind: code-host\n");
    const refused = await typing(at, "yes\r", ACCEPT, undefined, async () => {
      throw new Error("The refusal must happen before the check");
    });
    expect(refused).toBe("You can check a code-host connector, but the factory cannot accept it yet.");
    expect(existsSync(join(at, "own/accepted.yaml"))).toBe(false);
  });

  it("without a terminal the command refuses and prints no value", async () => {
    const { at, secrets } = home();
    const input = new PassThrough();
    input.end(`${VALUE}\n`);
    const output = new PassThrough();
    let stdout = "";
    output.on("data", (chunk: Buffer) => {
      stdout += chunk.toString();
    });
    const stderr = await ownCommand(["secret", "tracker", "api-key"], at, input, output).then(
      () => expect.unreachable("expected refusal"),
      (error: unknown) => String(error),
    );
    expect(stderr).toMatch(/needs a terminal/);
    if (`${stdout}${stderr}`.includes(VALUE)) expect.unreachable();
    expect(readdirSync(secrets)).toStrictEqual([]);
  });

  // Why: own code runs with the user's logins, so the user must see what it is before the yes counts.
  it("a yes accepts the connector that was shown, until a file changes", async () => {
    const { at, folder, state } = await example(undefined, " notes\u202e ");
    expect(await state()).toStrictEqual(WAITS);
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
    if (!shown.includes(about.join("\n"))) expect.unreachable(shown);
    expect(shown).toMatch(
      /It passed its check\. Once accepted, it runs with your logins\.\nThis tool can't tell: who takes part, labels, who wrote a change, who can see a project, other kinds of status than its own\.\nNot checked: an unknown kind of status\.\n[^\n]+\n[^\n]*Type yes to accept it: /,
    );
    expect(shown).toMatch(/Type yes to accept it: [\s\S]*Accepted the connector tracker\.$/);
    expect(await state()).toStrictEqual({ accepted: ["tracker"], waiting: [] });

    appendFileSync(join(folder, "index.ts"), "// more\n");
    expect(await state()).toStrictEqual(WAITS);
  });

  it("a passing check with no gaps or unchecked cases adds no lines", async () => {
    const { at } = await example();
    const shown = await typing(at, "no\r", ACCEPT, undefined, async () => ({ failed: [] }));
    expect(shown).toMatch(
      /It passed its check\. Once accepted, it runs with your logins\.\nA new tracker is available while the factory runs\. A new version of a loaded tracker takes effect at the next start\.\n[^\n]*Type yes to accept it: /,
    );
  });

  it("a passing provider check shows its last unchecked line safely before asking", async () => {
    const { at } = await example((source) => source.replace("kind: work-source", "kind: worker-runtime"));
    const shown = await typing(at, "no\r", ACCEPT, undefined, async () => ({
      failed: [],
      report: "Not checked: earlier case.\nNot checked: models, signed out, \u001b[2Jquota.\n",
    }));
    expect(shown).toMatch(
      /It passed its check\. Once accepted, it runs with your logins\.\nNot checked: models, signed out, \\u\{1b\}\[2Jquota\.\nThis connector takes effect at the next start\.\n[^\n]*Type yes to accept it: /,
    );
    expect(shown).not.toContain("earlier case");
  });

  it("a tool is shown and approved without running its command, and a change makes it wait", async () => {
    const { at } = home();
    const root = join(at, "own");
    const folder = join(root, "tools/wiki");
    await addOwn(
      root,
      {
        kind: "tool",
        name: "wiki",
        why: "Read a page",
        files: [
          { path: "tool.yaml", bytes: "description: Read a page\ncommand: [./wiki.sh]\ninput: {type: object}\n" },
          { path: "wiki.sh", bytes: "exit 1\n" },
        ],
      },
      git,
    );
    const approve = ["accept", "tool", "wiki"];
    expect(await typing(at, "no\r", approve)).toMatch(/There was no yes/);
    const change = () => appendFileSync(join(folder, "wiki.sh"), "# changed\n");
    expect(await typing(at, "yes\r", approve, change)).toMatch(/A file of the tool changed/);
    const shown = await typing(at, "yes\r", approve);
    expect(shown).toMatch(
      /Description: Read a page\nCommand: \["\.\/wiki\.sh"\]\nFiles:\n {2}tool\.yaml\n {2}wiki\.sh/,
    );
    expect(shown).toMatch(/Accepted the tool wiki\./);
    expect((await acceptedOwn(root, "tool", git)).accepted.map(({ name }) => name)).toStrictEqual(["wiki"]);
    change();
    expect(await acceptedOwn(root, "tool", git)).toStrictEqual({ accepted: [], waiting: ["wiki"] });
  });

  it("any other answer, and a change before the yes, store nothing", async () => {
    const { at, folder, stored, state } = await example();
    for (const typed of ["no\r", "\r", "y\r", "yes\u0003"])
      expect(await typing(at, typed, ACCEPT)).toMatch(/There was no yes, so nothing was stored\.$/);
    const change = () => appendFileSync(join(folder, "index.ts"), "// more\n");
    expect(await typing(at, "yes\r", ACCEPT, change)).toMatch(/changed after the check, so nothing was stored\.$/);
    expect(existsSync(stored)).toBe(false);
    expect(await state()).toStrictEqual(WAITS);
  });

  // The connector says that its login works although the tracker refused it.
  const HONEST = '{ status: "unavailable", reason: failure(cause).kind }';
  const WRONG = '{ status: "ok", workspaceId: "w", actorId: "a", actorKind: "human" }';

  it("a connector whose suite fails is not asked about, and the case is named", async () => {
    const { at, stored } = await example((source) => source.replace(HONEST, WRONG));
    const shown = await typing(at, "yes\r", ACCEPT);
    expect(shown).toMatch(/^The check of tracker failed, so it can't be accepted:\n {2}capabilities and health /);
    expect(shown).not.toMatch(/Type yes/);
    expect(existsSync(stored)).toBe(false);
  });

  it("swapping in a passing version for the suite can't approve the failing version", async () => {
    const { at, folder, stored } = await example((source) => source.replace(HONEST, WRONG));
    const entry = join(folder, "index.ts");
    const failing = readFileSync(entry, "utf8");
    let checked: string | undefined;
    const swap: typeof check = async (kind, copy) => {
      checked = copy;
      writeFileSync(entry, failing.replace(WRONG, HONEST));
      try {
        return await check(kind, copy);
      } finally {
        writeFileSync(entry, failing);
      }
    };
    const shown = await typing(at, "yes\r", ACCEPT, undefined, swap);
    if (!checked) expect.unreachable();
    expect(readFileSync(entry, "utf8")).toBe(failing);
    expect(shown).toMatch(/^The check of tracker failed/);
    expect(shown).not.toMatch(/Type yes/);
    expect(existsSync(stored)).toBe(false);
    expect(existsSync(checked)).toBe(false);
  });

  it("a connector that can't be checked is refused with the reason", async () => {
    const { at } = home();
    expect(await typing(at, "yes\r", ACCEPT)).toMatch(/^There is no own connector /);
    const file = join(at, "own/connectors/tracker/connector.yaml");
    writeFileSync(file, "kind: calendar\n");
    expect(await typing(at, "yes\r", ACCEPT)).toMatch(/connector\.yaml needs the line kind: /);
    writeFileSync(file, "kind: work-source\n");
    expect(await typing(at, "yes\r", ACCEPT)).toMatch(/\n {2}There is no conformance\.ts in /);
  });

  it("without a terminal nothing is accepted", async () => {
    const { at, stored } = await example();
    const input = new PassThrough();
    input.end("yes\n");
    const run = {
      stderr: await ownCommand(ACCEPT, at, input, new PassThrough()).then(
        () => expect.unreachable("expected refusal"),
        (error: unknown) => String(error),
      ),
      stdout: "",
    };
    expect(run.stderr).toMatch(/needs a terminal/);
    expect(existsSync(stored)).toBe(false);
  });
});

afterEach(async () => {
  const errors: unknown[] = [];
  for (const cleanup of testCleanups.splice(0).reverse()) {
    try {
      await cleanup();
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length) throw new AggregateError(errors, "Test cleanup failed");
});
