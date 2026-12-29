import { expect, onTestFinished, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { acceptOwn, addOwn, findOwnConnector, loadOwnConnectors } from "@acharapakha/factory-platform/own";
import { git } from "./repository.ts";

test("loads the guide's accepted example while the own Git lock is held", async () => {
  const root = mkdtempSync(join(tmpdir(), "own-connectors-"));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const name = "connector-example";
  const guide = new URL("../../../ports/guide/work-source/", import.meta.url);
  await addOwn(
    root,
    {
      kind: "connector",
      name,
      why: "Install the example",
      files: ["connector.yaml", "index.ts", "conformance.ts"].map((path) => ({
        path,
        bytes: readFileSync(new URL(path, guide)),
      })),
    },
    git,
  );
  const found = await findOwnConnector(root, name, undefined, git);
  if (!found) expect.unreachable();
  if (!(await acceptOwn(root, name, found.digest, undefined, git))) expect.unreachable();

  const lock = new DatabaseSync(join(root, ".git", "own.lock"));
  onTestFinished(() => lock.close());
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
  expect(entries).toStrictEqual([{ id: name }]);
  if (problems.size !== 0) expect.unreachable();
  if (scanProblem !== undefined) expect.unreachable();
});
