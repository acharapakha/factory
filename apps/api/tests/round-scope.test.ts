import { expect, it } from "bun:test";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { linearAgentWorkSource } from "@acharapakha/factory-connectors/linear-agent";
import type { WorkSource, WorkSourceError, WorkSourceIssue } from "@acharapakha/factory-ports/work-source";
import { teamPublisher } from "../src/bindings/project-source.ts";
import { ticketRoundScope } from "../src/bindings/round-scope.ts";

it.each(["no publisher", "no comment method", "comment render rejected"])(
  "leaves later turns unblocked with %s",
  async (capability) => {
    const root = await mkdtemp(join(tmpdir(), "round-scope-"));
    const identity = ["item-example", "folder:drafts", "DRAFTS-1"] as const;
    const decision =
      "## Required\nSave the draft.\n## Objections to address\nNone.\n## Outside scope\nNested recovery.";
    const tracker = {
      async getIssue() {
        expect.unreachable("A tracker without a scope claim does not need to be read");
      },
      render: () =>
        ({
          ok: false,
          error: { kind: "unsupported", capability: "comment", reason: "read-only tracker" },
        }) as const,
      ...(capability === "comment render rejected" && {
        async createComment() {
          expect.unreachable("A rejected comment must not be sent");
        },
      }),
    };
    const publish = (proposed?: string) =>
      ticketRoundScope(
        root,
        identity,
        proposed,
        async () => true,
        async () => (capability === "no publisher" ? undefined : tracker),
      );
    try {
      expect(await publish(decision)).toBeNull();
      expect(await publish()).toBeNull();
      expect(await readdir(root)).toEqual([]);
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  },
);

it.each(["confirmed", "rate limited"])("publishes scope with a %s receipt", async (receipt) => {
  const root = await mkdtemp(join(tmpdir(), "round-scope-"));
  const instance = "linear:agent:example:workspace";
  const issueId = "10000000-0000-4000-8000-000000000001";
  const identity = ["item-example", instance, issueId] as const;
  const decision =
    "## Required\nSave the draft.\n## Objections to address\nNone.\n## Outside scope\nNested recovery exceeds the ticket.";
  const renderer = linearAgentWorkSource({
    instanceId: instance,
    organization: { id: "example", slug: "workspace" },
    allowedTeamIds: ["10000000-0000-4000-8000-000000000002"],
    agent: { executable: "/unused", pluginDir: "/unused", plugin: "linear", server: "linear" },
  });
  const comments: string[] = [];
  let calls = 0;
  let description = "Save a draft.";
  const tracker = {
    render: renderer.render,
    async getIssue(ref) {
      expect(ref).toEqual({ kind: "id", id: issueId });
      return { ok: true, value: { id: issueId, description } };
    },
    async createComment({ rendered: { renderedFields: fields } }) {
      if (fields.kind !== "comment") expect.unreachable();
      expect(fields.issueId).toBe(issueId);
      calls++;
      if (receipt === "rate limited" && calls === 1)
        return { ok: false, error: { kind: "rate_limited", retryAfterMs: 1 } };
      comments.push(fields.body);
      return { ok: true, value: { commentId: "comment", issueId, sourceRevision: "new", updatedAtMs: 1 } };
    },
  } satisfies Pick<WorkSource, "render" | "createComment"> & {
    getIssue(ref: Parameters<WorkSource["getIssue"]>[0]): Promise<{
      ok: true;
      value: { id: string; description: string };
    }>;
  };
  const publish = (proposed?: string) =>
    ticketRoundScope(
      root,
      identity,
      proposed,
      async (text) => !text.includes("protected"),
      async () => tracker,
    );
  try {
    expect(await publish("protected text")).toBeNull();
    expect(calls).toBe(0);
    const changed = decision.replace("Save", "Remove");
    const advice = "Restore tracker access so the factory can retry posting the saved scope decision.";
    if (receipt === "rate limited") {
      await expect(publish(decision)).rejects.toThrow(advice);
      expect(await publish(changed)).toBe(decision);
    }
    const override = decision
      .replace("Objections to address\nNone.", "Objections to address\nSupport nested recovery.")
      .replace("Nested recovery exceeds the ticket.", "None.");
    expect(await publish(decision)).toBe(decision);
    expect(await publish()).toBe(decision);
    expect(await publish(changed)).toBe(decision);
    description += `\n\n# Factory scope override\n\n${override}`;
    expect(await publish()).toBe(override);
    const edited = description;
    for (const format of ["markdown", "plain"] as const) {
      const rendered = renderer.render(
        { effectClass: "work_source_update_issue", targetRef: issueId, format },
        { kind: "update_issue", issueId, description: edited, markerKey: "plan.example" },
        { untrusted: true, sensitive: false },
      );
      if (!rendered.ok || rendered.value.renderedFields.kind !== "update_issue") expect.unreachable();
      const marked = rendered.value.renderedFields.description ?? "";
      description = marked.replace(/\n/g, "\r\n");
      expect(await publish()).toBe(override);
      description = description.replace(/([<>[\]])/g, "\\$1");
      expect(await publish()).toBe(override);
    }
    description = `${edited}\nprotected`;
    await expect(publish()).rejects.toThrow("Check the scope override in the ticket description.");
    description = "Save a draft.";
    expect(await publish()).toBe(decision);
    expect(calls).toBe(receipt === "confirmed" ? 1 : 2);
    expect(comments).toHaveLength(1);
    expect(comments[0]).toStartWith(`${decision}\n\nTo revise this decision`);
    expect(comments[0]).toContain("# Factory scope override");
    expect(comments[0]).toContain("<!-- factory:key=");
  } finally {
    await rm(root, { force: true, recursive: true });
  }
});

it.each(["team check", "marker lookup", "write receipt"])(
  "retries the saved scope after a failed %s",
  async (failure) => {
    const root = await mkdtemp(join(tmpdir(), "round-scope-"));
    const instance = "linear:agent:example:workspace";
    const teamId = "10000000-0000-4000-8000-000000000002";
    const issueId = "10000000-0000-4000-8000-000000000001";
    const issue: WorkSourceIssue = {
      id: issueId,
      identifier: "EX-1",
      teamId,
      title: "Draft",
      description: "Save a draft.",
      state: { id: "backlog", teamId, name: "Backlog", category: "backlog" },
      labelIds: [],
      priority: 0,
      archived: false,
      createdAtMs: 1,
      updatedAtMs: 1,
      sourceRevision: "1",
      authorship: {
        connectorInstanceId: instance,
        objectKind: "issue",
        sourceObjectId: issueId,
        sourceRevision: "1",
        verdict: "unattributed",
        unattributedReason: "edited_unverified",
      },
      comments: [],
      relations: [],
    };
    const source = linearAgentWorkSource({
      instanceId: instance,
      organization: { id: "example", slug: "workspace" },
      allowedTeamIds: [teamId],
      agent: { executable: "/unused", pluginDir: "/unused", plugin: "linear", server: "linear" },
    });
    let outage = true;
    const unavailable = {
      ok: false,
      error: { kind: "unavailable", statusCode: null, reason: "tracker read failed" },
    } as const;
    const comments = new Map<string, string>();
    const tracker = teamPublisher(
      {
        ...source,
        async getIssue() {
          return outage && failure === "team check" ? unavailable : { ok: true, value: issue };
        },
        async createComment({ rendered: { renderedFields: fields } }) {
          if (fields.kind !== "comment" || !fields.markerKey) expect.unreachable();
          expect(fields.issueId).toBe(issueId);
          if (outage && failure === "marker lookup") return unavailable;
          const previous = comments.get(fields.markerKey);
          if (previous === undefined) comments.set(fields.markerKey, fields.body);
          else expect(fields.body).toBe(previous);
          if (outage && failure === "write receipt") {
            const error: WorkSourceError = {
              kind: "ambiguous_uncertain",
              operation: "createComment",
              reason: "lost reply",
            };
            return { ok: false, error };
          }
          return { ok: true, value: { commentId: "comment", issueId, sourceRevision: "1", updatedAtMs: 1 } };
        },
      },
      teamId,
    );
    const identity = ["item-example", instance, issueId] as const;
    const decision =
      "## Required\nSave the draft.\n## Objections to address\nNone.\n## Outside scope\nNested recovery.";
    const publish = (proposed?: string) =>
      ticketRoundScope(
        root,
        identity,
        proposed,
        async () => true,
        async () => tracker,
      );
    try {
      await expect(publish(decision)).rejects.toThrow();
      expect(comments.size).toBe(failure === "write receipt" ? 1 : 0);
      outage = false;
      expect(await publish()).toBe(decision);
      expect(await publish(decision.replace("Save", "Remove"))).toBe(decision);
      expect(comments.size).toBe(1);
      expect([...comments.values()][0]).toStartWith(decision);
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  },
);
