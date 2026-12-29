import { describe, expect, it } from "bun:test";
import { type Labels, type MainVerificationRequest, validateItemId } from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import { startRepair } from "@acharapakha/factory-features/intake/activities";
import { readTicket } from "@acharapakha/factory-features/intake/api";
import { namedCommands } from "@acharapakha/factory-features/session/activities";
import { withheld } from "@acharapakha/factory-platform-db";
import { repairObjectiveLabels } from "@acharapakha/factory-platform-db/live-run";
import { repairFailure } from "../src/bindings/check-log.ts";
import { ids, intake } from "./fixtures.ts";
import { stored } from "./shipping-fixture.ts";

const failed = {
  appId: 1,
  workflowId: 2,
  runId: 3,
  attempt: 2,
  jobId: 4,
  checkRunId: 5,
  suiteId: 6,
  name: "unit",
  conclusion: "failure" as const,
};
const earlier = { ...failed, attempt: 1, jobId: 7, checkRunId: 8 };
const passed = { ...earlier, runId: 9, suiteId: 10, jobId: 11, checkRunId: 12, conclusion: "success" as const };

const authorship = (objectKind: "issue" | "comment", sourceObjectId: string) => ({
  connectorInstanceId: "tracker",
  objectKind,
  sourceObjectId,
  sourceRevision: "1.5",
  verdict: "unattributed" as const,
});
// The real reader quotes comments and sources as arrays.
const issue = {
  id: "issue",
  identifier: "issue",
  teamId: "team",
  title: 'A "quoted" title \\',
  description: "- [ ] `pnpm test`",
  state: { id: "todo", teamId: "team", name: "Todo", category: "unstarted" as const },
  archived: false,
  labelIds: [],
  priority: 0,
  createdAtMs: 1,
  updatedAtMs: 1,
  sourceRevision: "1.5",
  authorship: authorship("issue", "issue"),
  comments: [
    {
      id: "comment",
      issueId: "issue",
      body: '"], see [x](https://example.org) @reader',
      createdAtMs: 1,
      updatedAtMs: 1,
      editedAtMs: null,
      sourceRevision: "1.5",
      authorship: authorship("comment", "comment"),
    },
  ],
  relations: [],
};
describe("repair", () => {
  it("the scanned repair finding must explain this merge against its first parent", async () => {
    const repo = { owner: "org", name: "repo" };
    const repository = { place: { repo }, connectorInstanceId: "host", baseRef: "main" };
    const headSha = "a".repeat(40);
    const baseSha = "b".repeat(40);
    const target = { system: "host", object: "org/repo:refs/heads/main", revision: headSha };
    const checks = {
      headSha,
      overall: "failed" as const,
      entries: [{ ...failed, kind: "check_run" as const, status: "completed" as const }],
    };
    const unknown = { status: "unknown", reason: "upstream_error" } as const;
    let repeated = true;
    let withheldLog = false;
    let visibility: "public" | "private" | "unknown" | "unreadable" = "public";
    let publicAtLog = true;
    const reads: string[] = [];
    const extract = "firstFragment @writer lastFragment";
    const host: Parameters<typeof repairFailure>[0]["host"] = {
      async liveFacts(input) {
        reads.push("visibility");
        expect(input.repo).toEqual(repo);
        if (visibility === "unreadable") throw new Error("unreadable");
        const repo_visibility =
          visibility === "unknown"
            ? unknown
            : { status: "known" as const, visibility, ownerType: "User" as const, defaultBranch: "main" };
        return {
          ok: true,
          value: {
            checkedAtMs: 1,
            repo_visibility,
            ref_state: unknown,
            base_ref: unknown,
            branch_protection: unknown,
            checks_on_head: unknown,
            pr_state: unknown,
            headIncludesBase: unknown,
          },
        };
      },
      async firstParent(place, sha) {
        expect([place, sha]).toEqual([repo, headSha]);
        return baseSha;
      },
      async getChecks(place, sha) {
        expect([place, sha]).toEqual([repo, headSha]);
        return { ok: true, value: checks };
      },
      async readCheckEvidence(input, observe) {
        reads.push("log");
        expect(input).toEqual({ repo, headSha, baseSha, checks, preferNewFailure: true });
        if (withheldLog) return { kind: "unavailable", reason: "log_withheld" };
        observe?.(repeated ? [failed, earlier] : [failed], [passed]);
        return {
          kind: "available",
          failed,
          passed,
          extract,
          stepNumber: 2,
          ...(publicAtLog && { publicVisibility: true }),
        };
      },
    };
    const read = () => repairFailure({ host, repository }, target);
    const projectId = ids.projectId;
    const ticket = await readTicket(
      { getIssue: async () => ({ ok: true, value: issue }) },
      { projectId, connectorInstanceId: "tracker", allowedTeamIds: ["team"] },
      "issue",
    );
    if (!ticket.ok) return expect.unreachable(JSON.stringify(ticket.error));
    const [firstLine, secondLine] = ticket.value.objective.text.split("\n");
    const fields: Record<string, unknown> = { ...JSON.parse(secondLine ?? ""), repair: "from ticket" };
    const text = `${firstLine}\n${JSON.stringify(fields)}`;
    const labels: Labels = { untrusted: true, sensitive: false, uSources: ["issue"], sSources: [] };
    const itemId = "original";
    const repair = "repair-key";
    if (!validateItemId(itemId) || !validateItemId(repair)) return expect.unreachable();
    const repairItemId = repair;
    const request: MainVerificationRequest = { projectId, itemId, traversalId: "ship", revisionRef: "accepted" };
    async function objectiveFor(finding: Awaited<ReturnType<typeof read>>, labels: Labels) {
      const source = {
        original: {
          ...stored,
          record: { ...intake, sourceObject: { ...intake.sourceObject, connectorInstanceId: "tracker" } },
          ticket: { ...stored.ticket, objective: { text, labels } },
        },
        target,
        start: { stagePlans: {} },
      };
      let objective: { text: string; labels: Labels } | undefined;
      const result = await startRepair({ projectId }, request, async () => finding, {
        readRepairSource: async () => source,
        submitRepair: async (_, __, job, build) => {
          expect(job).toBe(failed.jobId);
          objective = build(source, "key").ticket.objective;
          return { variant: "started", repairItemId };
        },
      });
      expect(result).toEqual({ variant: "started", repairItemId });
      if (!objective) return expect.unreachable();
      return objective;
    }
    const checkSource = digest(["check", target]);
    expect(namedCommands(text)).toStrictEqual(["pnpm test"]);
    for (const [first, second] of [
      ["public", true],
      ["private", false],
      ["private", true],
      ["unknown", true],
      ["unreadable", true],
      ["public", false],
    ] as const) {
      visibility = first;
      publicAtLog = second;
      const finding = await read();
      expect(reads.splice(0)).toEqual(["visibility", "log"]);
      const objective = await objectiveFor(finding, labels);
      const sensitive = await objectiveFor(finding, { ...labels, sensitive: true, sSources: ["issue"] });
      const show = first === "public" && second;
      expect<unknown>(finding).toStrictEqual({
        jobId: 4,
        name: "unit",
        check: "unit",
        ...(show && { extract }),
        labels: { ...labels, uSources: [checkSource] },
      });
      expect(withheld({ checks: [] }, objective.labels)).toBe(false);
      expect(objective.labels).toStrictEqual(repairObjectiveLabels(labels, target));
      expect(namedCommands(objective.text)).toStrictEqual(namedCommands(text));
      expect(objective.text).not.toMatch(/@writer|@reader|https:/);
      expect(JSON.parse(objective.text.split("\n")[1] ?? "")).toStrictEqual({
        ...fields,
        repair: { revision: target.revision, check: "unit", ...(show && { extract }) },
      });
      if (!show) {
        expect(objective.text).not.toMatch(/firstFragment|lastFragment|writer/);
        expect(objective.text).toMatch(/The log can't be shown here\. Run the check yourself/);
      }
      expect(sensitive.labels.sSources).toStrictEqual(["issue"]);
      expect(withheld({ checks: [] }, sensitive.labels)).toBe(true);
    }
    repeated = false;
    expect(await read()).toBe("evidence_changed");
    withheldLog = true;
    expect(await read()).toBeNull();
  });
});
