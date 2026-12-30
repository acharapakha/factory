import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { acceptOwn, addOwn, findOwnConnector, loadOwnConnectors } from "@acharapakha/factory-platform/own";
import { git } from "./repository.ts";

describe("connectors", () => {
  let root: string;
  const locks: DatabaseSync[] = [];
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "own-connectors-"));
  });
  afterEach(() => {
    try {
      for (const lock of locks.splice(0).reverse()) lock.close();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("loads the guide's accepted example while the own Git lock is held", async () => {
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
    locks.push(lock);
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

  it("loads the guide's accepted code-host example", async () => {
    const name = "code-host";
    const guide = new URL("../../../ports/guide/code-host/", import.meta.url);
    await addOwn(
      root,
      {
        kind: "connector",
        name,
        why: "Install the code host example",
        files: ["connector.yaml", "index.ts", "conformance.ts"].map((path) => ({
          path,
          bytes: readFileSync(new URL(path, guide)),
        })),
      },
      git,
    );
    const found = await findOwnConnector(root, name, undefined, git);
    if (found?.connectorKind !== "code-host") expect.unreachable();
    if (!(await acceptOwn(root, name, found.digest, undefined, git))) expect.unreachable();
    const { entries, problems, scanProblem } = await loadOwnConnectors(root, "code-host", new Set(), (value) => {
      if (typeof value !== "object" || value === null || !("id" in value) || typeof value.id !== "string") return;
      if (!("open" in value) || typeof value.open !== "function") return;
      return { id: value.id };
    });
    expect(entries).toStrictEqual([{ id: name }]);
    if (problems.size !== 0 || scanProblem !== undefined) expect.unreachable();
  });
});
