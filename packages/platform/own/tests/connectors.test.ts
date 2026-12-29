import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { acceptOwn, addOwn, findOwnConnector, loadOwnConnectors } from "@acharapakha/factory-platform/own";

test("loads the guide's accepted example while the own Git lock is held", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "own-connectors-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const name = "connector-example";
  const guide = new URL("../../../ports/guide/work-source/", import.meta.url);
  await addOwn(root, {
    kind: "connector",
    name,
    why: "Install the example",
    files: ["connector.yaml", "index.ts", "conformance.ts"].map((path) => ({
      path,
      bytes: readFileSync(new URL(path, guide)),
    })),
  });
  const found = await findOwnConnector(root, name);
  assert.ok(found);
  assert.ok(await acceptOwn(root, name, found.digest));

  const lock = new DatabaseSync(join(root, ".git", "own.lock"));
  t.after(() => lock.close());
  lock.exec("BEGIN EXCLUSIVE");
  const { entries, problems, scanProblem } = await loadOwnConnectors(root, "work-source", new Set(), (value) => {
    if (typeof value !== "object" || value === null || !("id" in value) || typeof value.id !== "string") return;
    if (
      !("title" in value) ||
      value.title !== "Example tracker" ||
      !("open" in value) ||
      typeof value.open !== "function"
    )
      return;
    return { id: value.id };
  });
  assert.deepEqual(entries, [{ id: name }]);
  assert.equal(problems.size, 0);
  assert.equal(scanProblem, undefined);
});
