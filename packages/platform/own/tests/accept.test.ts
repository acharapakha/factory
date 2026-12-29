import assert from "node:assert/strict";
import { appendFileSync, chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { acceptedOwn, acceptOwn, addOwn, findOwnConnector } from "@acharapakha/factory-platform/own";

function folder(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "own-accept-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

const add = (root: string, name: string, kind: string) =>
  addOwn(root, {
    kind: "connector",
    name,
    files: [
      { path: "connector.yaml", bytes: `id: ${name}\nkind: ${kind}\n` },
      { path: "index.ts", bytes: "export {};\n" },
    ],
    why: `Add ${name}`,
  });

async function accept(root: string, name: string) {
  const found = await findOwnConnector(root, name);
  assert.ok(found);
  assert.equal(await acceptOwn(root, name, found.digest), true);
  return found.digest;
}

const seen = async (root: string, kind: "work-source" | "worker-runtime") => {
  const { accepted, waiting } = await acceptedOwn(root, kind);
  return { accepted: accepted.map(({ name }) => name), waiting };
};

// Why: own code runs with the user's logins, so only the connectors with a yes may be given to what runs it.
test("each kind has its accepted and its waiting connectors", async (t) => {
  const root = folder(t);
  assert.deepEqual(await seen(root, "work-source"), { accepted: [], waiting: [] });
  await add(root, "notes", "work-source");
  await add(root, "tracker", "work-source");
  await add(root, "agent", "worker-runtime");
  await add(root, "other", "code-host");
  assert.deepEqual(await seen(root, "work-source"), { accepted: [], waiting: ["notes", "tracker"] });

  const tracker = await accept(root, "tracker");
  const agent = await accept(root, "agent");
  assert.equal(readFileSync(join(root, "accepted.yaml"), "utf8"), `tracker: ${tracker}\nagent: ${agent}\n`);
  assert.deepEqual(await seen(root, "work-source"), { accepted: ["tracker"], waiting: ["notes"] });
  assert.deepEqual(await seen(root, "worker-runtime"), { accepted: ["agent"], waiting: [] });
});

// Why: a yes is for the files that the user saw, not for what an agent makes of them later.
test("an accepted connector waits again after any change of its files", async (t) => {
  const root = folder(t);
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
    assert.deepEqual(await seen(root, "work-source"), { accepted: [], waiting: ["tracker"] });
    await accept(root, "tracker");
    assert.deepEqual(await seen(root, "work-source"), { accepted: ["tracker"], waiting: [] });
  }
});

test("a yes to files that are no longer there stores nothing", async (t) => {
  const root = folder(t);
  await add(root, "tracker", "work-source");
  const found = await findOwnConnector(root, "tracker");
  assert.ok(found);
  appendFileSync(join(root, "connectors/tracker/index.ts"), "// more\n");
  assert.equal(await acceptOwn(root, "tracker", found.digest), false);
  assert.equal(await acceptOwn(root, "absent", found.digest), false);
  assert.equal(existsSync(join(root, "accepted.yaml")), false);
});
