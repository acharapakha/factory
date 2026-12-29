// Which change a new try of a ticket is given, with the worker's own resolver.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";

const SCRIPT = `
  import assert from "node:assert/strict";
  import { shipping } from "./src/bindings/shipping.ts";
  const labels = { untrusted: true, sensitive: false, uSources: ["website"], sSources: [] };
  const text = (revision, title = "Same") => "Implement the ticket.\\n" + JSON.stringify({ title: { text: title, source: { revision } } });
  const { clashed } = shipping({
    projectId: "project", dataRoot: "/data", criticalPaths: [], writes: (_, stage) => stage === "work",
    workTypes: [{ definition: { typeId: "work", edges: [] } }],
    repository: { repoId: "repo", baseRef: "main", connectorInstanceId: "host", place: { repo: { owner: "org", name: "repo" } } },
  });
  const given = (before = {}, now = {}, summary = {}) => clashed("second", {
    tryBefore: async () => before && ({ itemId: "first", status: "failed", endReason: "base_clash:package.json", workType: "work",
      ticket: { objective: { text: text("1") } }, ...before }),
    intake: async (id) => ({ repository: "repo", baseRevision: "base", workType: "work", record: { sourceObject: { sourceObjectId: "id" } },
      ticket: { identifier: "EX-1", objective: { text: text("2"), labels } }, ...(id === "second" && now) }),
    item: async () => ({ workType: "work", route: [{ stageId: "work", traversalId: "w" }, { stageId: "ship", traversalId: "s" }] }),
    traversalRuns: async () => [{ runId: "run", assignmentId: "writer", phase: "completed", provider: "claude", headRevision: "head" }],
    stageFinal: async () => null, delegation: async () => null, shipRecords: async () => [], runResult: async () => "journal",
    changeSummary: async () => ({ baseRevision: "base", headRevision: "head", diffDigest: "diff", labels, truncated: false, ...summary }),
    earlierLabels: async () => [{ ...labels, uSources: ["pass before"] }],
  });
  const change = await given();
  assert.equal(change.diffDigest, "diff");
  assert.deepEqual(new Set(change.labels.uSources), new Set(["website", "pass before"]));
  for (const [why, ...facts] of [
    ["first try", null],
    ["another end", { endReason: "scan_failed" }],
    ["cancelled", { status: "cancelled" }],
    ["another ticket text", { ticket: { objective: { text: text("1", "Other") } } }],
    ["another kind of work", { workType: "other" }],
    ["bug work", { workType: "bug" }, { workType: "bug" }],
    ["cut summary", {}, {}, { truncated: true }],
    ["private sources", {}, {}, { labels: { ...labels, sensitive: true, sSources: ["mail"] } }],
  ]) assert.equal(await given(...facts), undefined, why);
`;

// Why: finished work that only clashed was thrown away and paid for again. Anything else has to start from nothing.
test("only a try that follows a clash, on an unchanged ticket, is given the finished change with its labels", () => {
  const { status, stderr } = spawnSync(process.execPath, ["--input-type=module", "--eval", SCRIPT], {
    cwd: new URL("../", import.meta.url),
    encoding: "utf8",
  });
  assert.equal(status, 0, stderr);
});
