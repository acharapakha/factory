import { expect, it } from "bun:test";
import { mkdtemp, readdir, rm, utimes } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { linearAgentWorkSource } from "@acharapakha/factory-connectors/linear-agent";
import type { WorkSource, WorkSourceRenderPayload } from "@acharapakha/factory-ports/work-source";
import { publishRoundSplit } from "../src/bindings/round-split.ts";

const connectorInstanceId = "linear:agent:example:workspace";
const teamId = "10000000-0000-4000-8000-000000000001";
const stateId = "10000000-0000-4000-8000-000000000002";
const parent = { identifier: "WORK-5", teamId };
const parts = [
  { title: "Handle missing configuration", text: "Report the missing path during setup." },
  { title: "Document setup", text: "Explain the required configuration in the guide." },
];

function fixture(root: string) {
  const dispatched: WorkSourceRenderPayload[] = [];
  const renderer = linearAgentWorkSource({
    instanceId: connectorInstanceId,
    organization: { id: "example", slug: "workspace" },
    allowedTeamIds: [teamId],
    agent: { executable: "/unused", pluginDir: "/unused", plugin: "linear", server: "linear" },
  });
  const tracker: Pick<WorkSource, "render" | "listWorkflowStates" | "createIssue" | "probe"> = {
    render: renderer.render,
    listWorkflowStates: async () => ({
      ok: true,
      value: [{ id: stateId, teamId, name: "Backlog", category: "backlog", position: 0 }],
    }),
    probe: async () => ({ ok: true, value: { variant: "absent", authoritative: true, observedAtMs: 1 } }),
    async createIssue({ rendered }) {
      dispatched.push(rendered.renderedFields);
      // The write may have landed even though its reply was lost.
      if ("title" in rendered.renderedFields && rendered.renderedFields.title === parts[1]?.title) {
        throw new Error("reply lost");
      }
      return {
        ok: true,
        value: { issueId: "created", teamId, identifier: "WORK-6", sourceRevision: "new", updatedAtMs: 1 },
      };
    },
  };
  return {
    dispatched,
    publish: () => publishRoundSplit(tracker, root, "item-parent", 3, connectorInstanceId, parent, parts),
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

it("asks the publisher only for the unconfirmed ticket again, with the same marker", async () => {
  const root = await mkdtemp(join(tmpdir(), "round-split-"));
  try {
    const first = fixture(root);
    expect(await first.publish()).toEqual([true, false]);
    const repeated = fixture(root);
    expect(await repeated.publish()).toEqual([true, false]);
    // The earlier write can still arrive.
    expect(repeated.dispatched).toEqual([]);
    for (const name of await readdir(root, { recursive: true }))
      if (name.endsWith(".sent")) await utimes(join(root, name), 0, 0);
    expect(await repeated.publish()).toEqual([true, false]);
    // The publisher looks for the marker in this text before it creates a ticket.
    expect(repeated.dispatched).toEqual(
      first.dispatched.filter((sent) => "title" in sent && sent.title === parts[1]?.title),
    );
  } finally {
    await rm(root, { force: true, recursive: true });
  }
});
