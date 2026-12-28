import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import type { AcceptedRevision, Labels } from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import { namedCommands } from "@acharapakha/factory-features/session/activities";
import { withheld } from "@acharapakha/factory-platform-db";
import { repairObjectiveLabels } from "@acharapakha/factory-platform-db/live-run";

interface Objective {
  text: string;
  labels: Labels;
}

test("the scanned repair finding must explain this merge against its first parent", () => {
  const check = `
  import assert from "node:assert/strict";
  import { startRepair } from "@acharapakha/factory-features/intake/activities";
  import { readTicket } from "@acharapakha/factory-features/intake/api";
  import { repairFailure } from "./src/bindings/check-log.ts";
  const repo = { owner: "org", name: "repo" };
  const repository = { place: { repo }, connectorInstanceId: "host", baseRef: "main" };
  const headSha = "a".repeat(40);
  const baseSha = "b".repeat(40);
  const target = { system: "host", object: "org/repo:refs/heads/main", revision: headSha };
  const failed = {
    appId: 1,
    workflowId: 2,
    runId: 3,
    attempt: 2,
    jobId: 4,
    checkRunId: 5,
    suiteId: 6,
    name: "unit",
    conclusion: "failure",
  };
  const earlier = { ...failed, attempt: 1, jobId: 7, checkRunId: 8 };
  const passed = { ...earlier, runId: 9, suiteId: 10, jobId: 11, checkRunId: 12, conclusion: "success" };
  const checks = {
    headSha,
    overall: "failed",
    entries: [{ ...failed, kind: "check_run", status: "completed" }],
  };
  let repeated = true;
  let visibility = "public";
  let publicAtLog = true;
  const reads = [];
  const extract = "firstFragment @writer lastFragment";
  const host = {
    async liveFacts(input) {
      reads.push("visibility");
      assert.deepEqual(input.repo, repo);
      if (visibility === "unreadable") throw new Error("unreadable");
      const repo_visibility = visibility === "unknown" ? { status: "unknown" } : { status: "known", visibility };
      return { ok: true, value: { repo_visibility } };
    },
    async firstParent(place, sha) {
      assert.deepEqual([place, sha], [repo, headSha]);
      return baseSha;
    },
    async getChecks(place, sha, branch) {
      assert.deepEqual([place, sha, branch], [repo, headSha, "main"]);
      return { ok: true, value: checks };
    },
    async readCheckEvidence(input, observe) {
      reads.push("log");
      assert.deepEqual(input, { repo, headSha, baseSha, checks, preferNewFailure: true });
      observe?.(repeated ? [failed, earlier] : [failed], [passed]);
      return { kind: "available", failed, passed, extract, stepNumber: 2, publicVisibility: publicAtLog };
    },
  };
  const read = () => repairFailure({ host, repository }, target);
  const projectId = "project";
  // The real reader quotes comments and sources as arrays.
  const authorship = (objectKind, sourceObjectId) =>
    ({ connectorInstanceId: "tracker", objectKind, sourceObjectId, sourceRevision: "1.5", verdict: "unattributed" });
  const ticket = await readTicket(
    {
      getIssue: async () => ({
        ok: true,
        value: {
          id: "issue",
          identifier: "issue",
          teamId: "team",
          title: 'A "quoted" title \\\\',
          description: "- [ ] \`pnpm test\`",
          state: { id: "todo", teamId: "team", name: "Todo", category: "unstarted" },
          archived: false,
          sourceRevision: "1.5",
          authorship: authorship("issue", "issue"),
          comments: [
            {
              id: "comment",
              issueId: "issue",
              body: '"], see [x](https://example.org) @reader',
              createdAtMs: 1,
              sourceRevision: "1.5",
              authorship: authorship("comment", "comment"),
            },
          ],
          relations: [],
        },
      }),
    },
    { projectId: "50000000-0000-4000-8000-000000000001", connectorInstanceId: "tracker", allowedTeamIds: ["team"] },
    "issue",
  );
  assert.ok(ticket.ok, ticket.error);
  const [first, second] = ticket.value.objective.text.split("\\n");
  const fields = { ...JSON.parse(second), repair: "from ticket" };
  const text = first + "\\n" + JSON.stringify(fields);
  const labels = { untrusted: true, sensitive: false, uSources: ["issue"], sSources: [] };
  const original = { ticket: { objective: { text, labels } }, record: { sourceObject: { connectorInstanceId: "tracker" } } };
  const source = { original, target, start: { stagePlans: {} } };
  const cases = [];
  const request = { projectId, itemId: "original" };
  for (const [first, second] of [
    ["public", true], ["private", false], ["private", true],
    ["unknown", true], ["unreadable", true], ["public", false],
  ]) {
    visibility = first;
    publicAtLog = second;
    const finding = await read();
    assert.deepEqual(reads.splice(0), ["visibility", "log"]);
    const store = {
      readRepairSource: async () => source,
      submitRepair: async (_, input, job, build) => build(source, "key").ticket.objective,
    };
    const start = () => startRepair({ projectId }, request, async () => finding, store);
    const objective = await start();
    original.ticket.objective.labels = { ...labels, sensitive: true, sSources: ["issue"] };
    const sensitive = await start();
    cases.push({ first, second, finding, objective, sensitive });
    original.ticket.objective.labels = labels;
  }
  repeated = false;
  assert.equal(await read(), "evidence_changed");
  host.readCheckEvidence = async () => ({ kind: "unavailable", reason: "log_withheld" });
  assert.equal(await read(), null);
  console.log(JSON.stringify({ cases, target, extract, text, fields, labels }));
 `;
  const result = execFileSync(process.execPath, ["--input-type=module", "--eval", check], {
    cwd: new URL("../", import.meta.url),
    encoding: "utf8",
  });
  const {
    cases,
    target,
    extract,
    text,
    fields,
    labels,
  }: {
    cases: { first: string; second: boolean; finding: unknown; objective: Objective; sensitive: Objective }[];
    target: AcceptedRevision["target"];
    extract: string;
    text: string;
    fields: Record<string, unknown>;
    labels: Labels;
  } = JSON.parse(result);
  const checkSource = digest(["check", target]);
  assert.deepEqual(namedCommands(text), ["pnpm test"]);
  for (const { first, second, finding, objective, sensitive } of cases) {
    const show = first === "public" && second;
    assert.deepEqual(finding, {
      jobId: 4,
      name: "unit",
      check: "unit",
      ...(show && { extract }),
      labels: { ...labels, uSources: [checkSource] },
    });
    assert.equal(withheld({ checks: [] }, objective.labels), false);
    assert.deepEqual(objective.labels, repairObjectiveLabels(labels, target));
    assert.deepEqual(namedCommands(objective.text), namedCommands(text));
    assert.doesNotMatch(objective.text, /@writer|@reader|https:/);
    assert.deepEqual(JSON.parse(objective.text.split("\n")[1] ?? ""), {
      ...fields,
      repair: { revision: target.revision, check: "unit", ...(show && { extract }) },
    });
    if (!show) {
      assert.doesNotMatch(objective.text, /firstFragment|lastFragment|writer/);
      assert.match(objective.text, /The log can't be shown here\. Run the check yourself/);
    }
    assert.deepEqual(sensitive.labels.sSources, ["issue"]);
    assert.equal(withheld({ checks: [] }, sensitive.labels), true);
  }
});
