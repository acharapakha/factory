import { describe, expect, it } from "bun:test";
import { type ChangeSummary, validateItemId, validateSettingsSnapshot } from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import { loadPacks } from "@acharapakha/factory-platform/packs";
import type { Reads } from "@acharapakha/factory-platform-db";
import { type ShippingOptions, shipping, writesIn } from "../src/bindings/shipping.ts";
import { fixture, ids, intake, service } from "./fixtures.ts";
import { database } from "./reads.ts";

const itemId = "item";
if (!validateItemId(itemId)) throw new Error("invalid item");
const snapshot = fixture("settings/SettingsSnapshot/machine-scoped", validateSettingsSnapshot);
const repo = { owner: "org", name: "repo" };
const own = { baseRevision: "a".repeat(40), headRevision: "b".repeat(40) };
const joined = { baseRevision: "c".repeat(40), headRevision: "d".repeat(40) };
const request = { itemId, assignmentId: ids.assignmentId, traversalId: "writer" };
const route = [
  { stageId: "writer", traversalId: "previous" },
  { stageId: "reader", traversalId: "reader" },
  { stageId: "reporter", traversalId: "reporter" },
  { stageId: "writer", traversalId: "writer" },
  { stageId: "ship", traversalId: "ship" },
];
const options: ShippingOptions = {
  ...ids,
  dataRoot: "/none",
  machineId: "machine",
  workTypes: [],
  criticalPaths: [],
  passthrough: false,
  repository: { repoId: "repo", baseRef: "main", connectorInstanceId: "host", place: { repo } },
  service,
  writes: (_, stage) => stage === "writer",
  accountEmails: async () => [],
  scanner: { scan: async () => ({ ok: true, value: [] }) },
  files: { put: async () => expect.unreachable() },
  report: () => {},
  updateSource: async () => ({ ok: true, value: { repository: "repo", baseRevision: own.baseRevision } }),
};

function store(change = own, more: Partial<Reads> = {}) {
  const summary: ChangeSummary = {
    ...change,
    repository: "repo",
    files: [],
    labels: { sensitive: false, untrusted: true, uSources: ["ticket"], sSources: [] },
    diffDigest: digest("diff"),
    diffRef: "diff",
    commitCount: 1,
    truncated: false,
  };
  return database({
    item: async () => ({
      workType: "work",
      route,
      status: "running",
      depth: 0,
      cohort: { variant: "stable" },
      manifestId: null,
      revision: 1,
      factRef: "fact",
      edges: [],
      links: [],
      endReason: null,
      ciWaitUntil: null,
    }),
    intake: async () => ({
      itemId,
      tryNumber: 1,
      workType: "work",
      repository: "repo",
      baseRevision: change.baseRevision,
      record: intake,
      ticket: { identifier: "EX-1", objective: { text: "Ticket", labels: summary.labels } },
      endReason: null,
      undelivered: false,
    }),
    stageFinal: async () => null,
    delegation: async () => null,
    earlierPass: async () => "previous",
    traversalRuns: async () => [
      { ...ids, itemId, phase: "completed", provider: "claude", headRevision: change.headRevision },
    ],
    changeSummary: async () => summary,
    runResult: async () => "journal",
    publications: async () => [],
    returns: async () => [],
    shipRecords: async () => [],
    settingsSnapshot: async () => ({ snapshot, snapshotId: snapshot.snapshotHash }),
    settingsLayer: async () => null,
    ...more,
  });
}

function record(from: string) {
  return {
    request: { traversalId: "first", number: 1 },
    result: { variant: "joined" },
    joined: { ...joined, from, previousBase: own.baseRevision, mirror: "copy" },
  };
}

describe("joining", () => {
  it("a returned change goes on from the agent's own commit, and its next pass begins without a join", async () => {
    const resolver = shipping(options);
    const read = store(own, { shipRecords: async () => [record(own.headRevision)] });
    expect(await resolver.earlier(request, read)).toEqual({ headRevision: own.headRevision, journalId: "journal" });
    const work = await resolver.join(
      { itemId, traversalId: "ship", stageId: "ship", projectId: ids.projectId, number: 1, requestId: "join" },
      read,
    );
    if (typeof work !== "function") return expect.unreachable();
    expect(await work()).toEqual({ variant: "unmoved" });
  });

  it("an automatic return resumes only the writer's own commit, also when a stored join was pushed", async () => {
    const { roles, workTypes } = await loadPacks();
    const [shipped] = workTypes;
    const binding = shipped?.stageBindings[0];
    if (!shipped || !binding) expect.unreachable();
    const entry = {
      ...shipped,
      definition: { ...shipped.definition, typeId: "work", initialStage: "writer" },
      stageBindings: (
        [
          { stageId: "writer", primaryRole: "lead" },
          { stageId: "reader", primaryRole: "validator" },
          { stageId: "reporter", primaryRole: "researcher" },
        ] as const
      ).map((role) => ({ ...binding, ...role })),
    };
    const resolver = shipping({ ...options, writes: writesIn(roles) });
    const read = (change = own, pushed = change, from?: string) =>
      store(change, {
        itemWorkType: async () => ({ entry, own: true }),
        returns: async () => [{ kind: "automatic_return", approvalId: "yes", number: 1, recordId: "red" }],
        shipRecords: async () => (from ? [record(from)] : []),
        shipRecord: async () => ({
          body: {
            ...request,
            projectId: ids.projectId,
            approvalId: "yes",
            number: 1,
            repo,
            branch: "factory/item",
            baseBranch: "main",
            prNumber: 7,
            representationDigest: digest("previous"),
            ...pushed,
          },
        }),
      });
    expect(await resolver.earlier(request, read())).toEqual({ headRevision: own.headRevision, journalId: "journal" });
    for (const traversalId of ["reader", "reporter"])
      expect(await resolver.earlier({ ...request, traversalId }, read())).toBeUndefined();
    await expect(resolver.earlier(request, read(own, joined))).rejects.toThrow(/writer's own commit and base/);
    expect(await resolver.earlier(request, read(own, joined, own.headRevision))).toMatchObject({
      headRevision: own.headRevision,
    });
    await expect(resolver.earlier(request, read(own, joined, "e".repeat(40)))).rejects.toThrow(
      /writer's own commit and base/,
    );
    for (const field of ["baseRevision", "headRevision"])
      await expect(resolver.earlier(request, read({ ...own, [field]: "not-a-commit" }))).rejects.toThrow(
        /returned pull request/,
      );
  });
});
