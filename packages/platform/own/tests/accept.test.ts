import { afterEach, describe, expect, it, mock, spyOn } from "bun:test";
import { appendFileSync, chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import fs from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { acceptedOwn, addOwn, acceptOwn as approve, findOwnConnector as find } from "@acharapakha/factory-platform/own";
import { git } from "./repository.ts";

const testCleanups: (() => unknown)[] = [];
function registerTestCleanup(cleanup: () => unknown): void {
  testCleanups.push(cleanup);
}

const findOwnConnector = (root: string, name: string) => find(root, name, undefined, git);
const acceptOwn = (root: string, name: string, digest: string) => approve(root, name, digest, "connector", git);

function folder() {
  const root = mkdtempSync(join(tmpdir(), "own-accept-"));
  registerTestCleanup(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

const add = (root: string, name: string, kind: string) =>
  addOwn(
    root,
    {
      kind: "connector",
      name,
      files: [
        { path: "connector.yaml", bytes: `id: ${name}\nkind: ${kind}\n` },
        { path: "index.ts", bytes: "export {};\n" },
      ],
      why: `Add ${name}`,
    },
    git,
  );

async function accept(root: string, name: string) {
  const found = await findOwnConnector(root, name);
  if (!found) expect.unreachable();
  expect(await acceptOwn(root, name, found.digest)).toBe(true);
  return found.digest;
}

const seen = async (root: string, kind: "work-source" | "worker-runtime" | "code-host") => {
  const { accepted, waiting } = await acceptedOwn(root, kind);
  return { accepted: accepted.map(({ name }) => name), waiting };
};

describe("accept", () => {
  afterEach(() => {
    mock.restore();
  });

  // Why: own code runs with the user's logins, so only the connectors with a yes may be given to what runs it.
  it("each kind has its accepted and its waiting connectors", async () => {
    const root = folder();
    expect(await seen(root, "work-source")).toStrictEqual({ accepted: [], waiting: [] });
    await add(root, "notes", "work-source");
    await add(root, "tracker", "work-source");
    await add(root, "agent", "worker-runtime");
    await add(root, "host", "code-host");
    await add(root, "other", "calendar");
    expect(await seen(root, "work-source")).toStrictEqual({ accepted: [], waiting: ["notes", "tracker"] });
    expect(await seen(root, "code-host")).toStrictEqual({ accepted: [], waiting: ["host"] });

    const tracker = await accept(root, "tracker");
    const agent = await accept(root, "agent");
    const host = await accept(root, "host");
    expect(readFileSync(join(root, "accepted.yaml"), "utf8")).toBe(
      `tracker: ${tracker}\nagent: ${agent}\nhost: ${host}\n`,
    );
    expect(await seen(root, "work-source")).toStrictEqual({ accepted: ["tracker"], waiting: ["notes"] });
    expect(await seen(root, "worker-runtime")).toStrictEqual({ accepted: ["agent"], waiting: [] });
    expect(await seen(root, "code-host")).toStrictEqual({ accepted: ["host"], waiting: [] });
  });

  // Why: a yes is for the files that the user saw, not for what an agent makes of them later.
  it("an accepted connector waits again after any change of its files", async () => {
    const root = folder();
    await add(root, "tracker", "work-source");
    await accept(root, "tracker");
    const at = join(root, "connectors/tracker");
    const changes = [
      () => appendFileSync(join(at, "index.ts"), "// more\n"),
      () => writeFileSync(join(at, "new.ts"), ""),
      () => rmSync(join(at, "new.ts")),
      () => chmodSync(join(at, "index.ts"), 0o700),
    ];
    for (const change of changes) {
      change();
      expect(await seen(root, "work-source")).toStrictEqual({ accepted: [], waiting: ["tracker"] });
      await accept(root, "tracker");
      expect(await seen(root, "work-source")).toStrictEqual({ accepted: ["tracker"], waiting: [] });
    }
  });

  it("a yes to files that are no longer there stores nothing", async () => {
    const root = folder();
    await add(root, "tracker", "work-source");
    const found = await findOwnConnector(root, "tracker");
    if (!found) expect.unreachable();
    appendFileSync(join(root, "connectors/tracker/index.ts"), "// more\n");
    expect(await acceptOwn(root, "tracker", found.digest)).toBe(false);
    expect(await acceptOwn(root, "absent", found.digest)).toBe(false);
    expect(existsSync(join(root, "accepted.yaml"))).toBe(false);
  });

  it("overlapping approvals keep both yeses", async () => {
    const root = folder();
    await add(root, "first", "work-source");
    await add(root, "second", "work-source");
    const first = await findOwnConnector(root, "first");
    const second = await findOwnConnector(root, "second");
    if (!(first && second)) expect.unreachable();

    const writing = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const write = fs.writeFile;
    spyOn(fs, "writeFile").mockImplementation(async (...args: Parameters<typeof write>) => {
      if (args[1] === `first: ${first.digest}\n`) {
        writing.resolve();
        await release.promise;
      }
      return write(...args);
    });
    const one = acceptOwn(root, "first", first.digest);
    await writing.promise;
    const execute = DatabaseSync.prototype.exec;
    spyOn(DatabaseSync.prototype, "exec").mockImplementation(function (this: DatabaseSync, sql: string) {
      try {
        return execute.call(this, sql);
      } catch (error) {
        // The first writer is still paused when the second attempts to take the lock.
        release.resolve();
        throw error;
      }
    });
    const two = acceptOwn(root, "second", second.digest);
    void two.then(
      () => release.resolve(),
      () => release.resolve(),
    );
    expect(await Promise.all([one, two])).toStrictEqual([true, true]);
    expect(await seen(root, "work-source")).toStrictEqual({ accepted: ["first", "second"], waiting: [] });
  });

  it("an interrupted write keeps the earlier approvals", async () => {
    const root = folder();
    await add(root, "first", "work-source");
    await add(root, "second", "work-source");
    await accept(root, "first");
    const file = join(root, "accepted.yaml");
    const earlier = readFileSync(file, "utf8");
    const second = await findOwnConnector(root, "second");
    if (!second) expect.unreachable();

    const write = fs.writeFile;
    spyOn(fs, "writeFile").mockImplementation(async (...[path, data, options]: Parameters<typeof write>) => {
      if (typeof data !== "string" || !data.includes(`second: ${second.digest}`)) return write(path, data, options);
      await write(path, data.slice(0, 10), options);
      throw new Error("Write interrupted.");
    });
    await expect(acceptOwn(root, "second", second.digest)).rejects.toThrow(/Write interrupted/);
    expect(readFileSync(file, "utf8")).toBe(earlier);
    expect(await seen(root, "work-source")).toStrictEqual({ accepted: ["first"], waiting: ["second"] });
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
