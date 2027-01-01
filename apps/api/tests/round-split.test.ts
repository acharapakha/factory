import { expect, it } from "bun:test";
import { mkdtemp, readdir, rm, utimes } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { linearAgentWorkSource } from "@acharapakha/factory-connectors/linear-agent";
import type {
  QueueReader,
  WorkSource,
  WorkSourceRelation,
  WorkSourceRenderPayload,
} from "@acharapakha/factory-ports/work-source";
import { teamPublisher } from "../src/bindings/project-source.ts";
import { publishRoundSplit } from "../src/bindings/round-split.ts";

const connectorInstanceId = "linear:agent:example:workspace";
const teamId = "10000000-0000-4000-8000-000000000001";
const stateId = "10000000-0000-4000-8000-000000000002";
const parent = { id: "parent", identifier: "WORK-5", teamId };
const parts = [
  { title: "Handle missing configuration", text: "Report the missing path during setup." },
  { title: "Document setup", text: "Explain the required configuration in the guide." },
];

function fixture(root: string, outcome: "reply lost" | "creation failed" = "creation failed") {
  const issues = new Map<string, string>();
  const edges = new Map<string, string>();
  const related: WorkSourceRelation[] = [];
  const comments = new Map<string, string>();
  let failed = false;
  const dispatched: WorkSourceRenderPayload[] = [];
  const renderer = linearAgentWorkSource({
    instanceId: connectorInstanceId,
    organization: { id: "example", slug: "workspace" },
    allowedTeamIds: [teamId],
    agent: { executable: "/unused", pluginDir: "/unused", plugin: "linear", server: "linear" },
  });
  const tracker: WorkSource & Pick<QueueReader, "getIssueFacts"> = {
    ...renderer,
    async getIssueFacts(ids) {
      return {
        ok: true,
        value: ids.map((id) => ({
          ...parent,
          id,
          archived: false,
          sourceRevision: "new",
          relations: related
            .filter((edge) => edge.issueId === id || edge.relatedIssueId === id)
            .map((edge) => ({ ...edge, direction: edge.issueId === id ? "forward" : "inverse" })),
          category: "backlog",
        })),
      };
    },
    async getIssue(ref) {
      if (ref.kind !== "id") throw new Error("expected an issue ID");
      return {
        ok: true,
        value: {
          ...parent,
          id: ref.id,
          title: "Setup",
          description: "Handle missing configuration during setup.",
          state: { id: stateId, teamId, name: "Backlog", category: "backlog", position: 0 },
          labelIds: [],
          priority: 0,
          archived: false,
          createdAtMs: 1,
          updatedAtMs: 1,
          sourceRevision: "new",
          authorship: {
            connectorInstanceId,
            objectKind: "issue",
            sourceObjectId: ref.id,
            sourceRevision: "new",
            verdict: "unattributed",
            unattributedReason: "edited_unverified",
          },
          comments: [],
          relations: [],
        },
      };
    },
    listWorkflowStates: async () => ({
      ok: true,
      value: [{ id: stateId, teamId, name: "Backlog", category: "backlog", position: 0 }],
    }),
    async probe(query) {
      const targetId =
        query.kind === "issue" && query.markerKey
          ? issues.get(query.markerKey)
          : query.kind === "blocking_relation"
            ? edges.get(query.issueId)
            : query.kind === "comment" && comments.has(query.markerKey)
              ? query.markerKey
              : undefined;
      return targetId
        ? { ok: true, value: { variant: "present_matching", targetId, observedAtMs: 1 } }
        : { ok: true, value: { variant: "absent", authoritative: false, observedAtMs: 1 } };
    },
    async createComment({ rendered: { renderedFields: fields } }) {
      if (fields.kind !== "comment" || !fields.markerKey) throw new Error("missing comment marker");
      comments.set(fields.markerKey, fields.body);
      return {
        ok: true,
        value: { commentId: fields.markerKey, issueId: fields.issueId, sourceRevision: "new", updatedAtMs: 1 },
      };
    },
    async createBlockingRelation({ issueId, relatedIssueId }) {
      edges.set(issueId, relatedIssueId);
      return {
        ok: true,
        value: { relationId: `${issueId}-${relatedIssueId}`, issueId, relatedIssueId, relationType: "blocks" },
      };
    },
    async createIssue({ rendered }) {
      const fields = rendered.renderedFields;
      dispatched.push(fields);
      if (fields.kind !== "create_issue" || !fields.markerKey) throw new Error("missing issue marker");
      const shouldFail = !failed && fields.title === parts[1]?.title;
      if (shouldFail) failed = true;
      if (shouldFail && outcome === "creation failed") throw new Error("creation failed");
      expect(issues.has(fields.markerKey)).toBe(false);
      const issueId = fields.title === parts[0]?.title ? "issue-1" : "issue-2";
      issues.set(fields.markerKey, issueId);
      if (fields.description.includes(`/issue/${parent.identifier})`)) {
        related.push({
          id: `${issueId}-related`,
          issueId,
          relatedIssueId: parent.id,
          direction: "forward",
          type: "related",
        });
      }
      if (shouldFail) throw new Error("reply lost");
      return {
        ok: true,
        value: { issueId, teamId, identifier: "WORK-6", sourceRevision: "new", updatedAtMs: 1 },
      };
    },
  };
  return {
    issues,
    edges,
    related,
    dispatched,
    comments,
    publish: () =>
      publishRoundSplit(teamPublisher(tracker, teamId), root, "item-parent", 3, connectorInstanceId, parent, parts),
  };
}

it("creates linked backlog tickets and identifies an unconfirmed follow-up", async () => {
  const root = await mkdtemp(join(tmpdir(), "round-split-"));
  try {
    const { dispatched, publish } = fixture(root);
    expect(await publish()).toEqual([true, false]);
    expect(dispatched).toHaveLength(2);
    for (const part of parts) {
      expect(dispatched).toContainEqual(
        expect.objectContaining({
          teamId,
          stateId,
          title: part.title,
          description: expect.stringContaining(
            `Follow-up to [WORK-5](https://linear.app/workspace/issue/WORK-5).\n\n${part.text}`,
          ),
        }),
      );
    }
  } finally {
    await rm(root, { force: true, recursive: true });
  }
});

it("confirms split order with automatic related links and a lost creation reply", async () => {
  const root = await mkdtemp(join(tmpdir(), "round-split-"));
  try {
    const { dispatched, edges, issues, related, publish } = fixture(root, "reply lost");
    expect(await publish()).toEqual([true, true]);
    expect(await publish()).toEqual([true, true]);
    expect(dispatched).toHaveLength(2);
    expect(issues.size).toBe(2);
    const relatedPairs = related
      .toSorted((left, right) => left.issueId.localeCompare(right.issueId))
      .map(({ issueId, relatedIssueId }) => [issueId, relatedIssueId]);
    expect(relatedPairs).toEqual([
      ["issue-1", parent.id],
      ["issue-2", parent.id],
    ]);
    expect(edges).toEqual(
      new Map([
        [parent.id, "issue-1"],
        ["issue-1", "issue-2"],
      ]),
    );
  } finally {
    await rm(root, { force: true, recursive: true });
  }
});

it("retries only the missing ticket with the same marker after the earlier write can no longer arrive", async () => {
  const root = await mkdtemp(join(tmpdir(), "round-split-"));
  try {
    const { dispatched, comments, issues, publish } = fixture(root);
    expect(await publish()).toEqual([true, false]);
    expect(await publish()).toEqual([true, false]);
    expect([...comments.values()]).toEqual([expect.stringContaining("- Document setup")]);
    expect([...comments.values()][0]).not.toContain("- Handle missing configuration");
    expect(dispatched).toHaveLength(2);
    for (const name of await readdir(root, { recursive: true }))
      if (name.endsWith(".sent")) await utimes(join(root, name), 0, 0);
    expect(await publish()).toEqual([true, true]);
    expect(dispatched).toHaveLength(3);
    expect(
      dispatched.filter((fields) => fields.kind === "create_issue" && fields.title === parts[1]?.title),
    ).toHaveLength(2);
    expect(issues.size).toBe(2);
    expect([...comments.values()].at(-1)).toContain("confirmed all follow-up tickets");
  } finally {
    await rm(root, { force: true, recursive: true });
  }
});
