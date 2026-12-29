// What must hold even when the agent, Linear or the caller does something else than expected.

import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gateCommand, linearAgentWorkSource } from "@acharapakha/factory-connectors/linear-agent";
import type {
  WorkSource,
  WorkSourceContentLabels,
  WorkSourceEffectClass,
  WorkSourceRenderDestination,
  WorkSourceRenderPayload,
  WorkSourceResult,
} from "@acharapakha/factory-ports/work-source";
import { agentOptions, FakeLinear, type Json, TEAM, WRITE_TOOLS } from "./fake-agent.ts";

const TEAM_2 = "7ea00000-0000-4000-8000-000000000002";
const OUTSIDE = "7ea00000-0000-4000-8000-000000000003";
const CLEAN = { untrusted: false, sensitive: false };
const GUARDED = { untrusted: true, sensitive: true };
const EFFECTS: Readonly<Record<WorkSourceRenderPayload["kind"], WorkSourceEffectClass>> = {
  create_issue: "work_source_create_issue",
  update_issue: "work_source_update_issue",
  update_status: "work_source_update_status",
  comment: "work_source_comment",
  create_relation: "work_source_create_relation",
};

function open() {
  const fake = new FakeLinear();
  const source = linearAgentWorkSource(agentOptions(fake));
  const issue = fake.addIssue({ teamId: TEAM, title: "Ticket", description: "Text" });
  const comment = (body = "Note", markerKey = "k"): WorkSourceRenderPayload => {
    return { kind: "comment", issueId: issue.id, body, markerKey };
  };
  return { fake, source, issue, comment };
}
const render = (
  source: WorkSource,
  payload: WorkSourceRenderPayload,
  labels: WorkSourceContentLabels = CLEAN,
  more: Partial<WorkSourceRenderDestination> = {},
) => {
  const targetRef = payload.kind === "create_issue" ? payload.teamId : payload.issueId;
  return source.render({ effectClass: EFFECTS[payload.kind], targetRef, ...more }, payload, labels);
};
function value<T>(result: WorkSourceResult<T>): T {
  if (!result.ok) expect.unreachable(JSON.stringify(result));
  return result.value;
}
const errorKind = (result: WorkSourceResult<unknown>) => (result.ok ? "success" : result.error.kind);
const isWrite = (tool: string) => WRITE_TOOLS.includes(tool);
const rewrite = (answer: Json, from: string, to: string): Json => JSON.parse(JSON.stringify(answer).replace(from, to));

describe("the gate in front of every call", () => {
  // Why: ticket text can talk the agent into a second or another write, and finding that out afterwards is too late.
  test("a repeated or changed write never reaches Linear", async () => {
    const repeated = open();
    repeated.fake.attempts = (given) => (isWrite(given.tool) ? [given, given] : [given]);
    const rendered = value(render(repeated.source, repeated.comment()));
    await repeated.source.createComment({ rendered });
    if (repeated.issue.comments.length !== 1) expect.unreachable();

    const { fake, source, issue } = open();
    const other = fake.addIssue({ teamId: TEAM, title: "Other" });
    const to = `${TEAM.slice(-2)}-started`;
    const args = { issue: { id: other.id }, state: { id: to } };
    fake.attempts = (given) => (isWrite(given.tool) ? [{ tool: given.tool, args }] : [given]);
    expect(errorKind(await source.updateIssueStatus({ issueId: issue.id, stateId: to }))).toBe("ambiguous_uncertain");
    expect(other.stateId).not.toBe(to);
  });

  // Why: a Claude Code that ignores the hook would write without any check.
  test("nothing is written when the gate did not run for the read before it", async () => {
    const { fake, source, comment } = open();
    const ungated = linearAgentWorkSource({
      ...agentOptions(fake),
      run: (command) =>
        fake.run({ ...command, args: command.args.map((arg) => (arg.includes("PreToolUse") ? "{}" : arg)) }),
    });
    const rendered = value(render(source, comment()));
    expect(errorKind(await ungated.createComment({ rendered }))).toBe("unavailable");
    if (fake.mutations !== 0) expect.unreachable();
  });

  // Why: a hook that is skipped just for the write must leave the agent without any permission.
  test("a write whose gate is skipped is not permitted", async () => {
    const { fake, source, issue, comment } = open();
    const ungated = linearAgentWorkSource({
      ...agentOptions(fake),
      run: (command) => {
        const args = command.args.map((arg) =>
          command.input.includes("PostComment") && arg.includes("PreToolUse") ? "{}" : arg,
        );
        return fake.run({ ...command, args });
      },
    });
    const rendered = value(render(source, comment()));
    expect(errorKind(await ungated.createComment({ rendered }))).toBe("ambiguous_uncertain");
    if (issue.comments.length !== 0) expect.unreachable();
  });

  // Why: Claude Code obeys only the exit code and the decision of the real script.
  test("the script passes the exact call once, in any key order, and refuses all else", async () => {
    const { fake, source, issue } = open();
    value(await source.getIssue({ kind: "id", id: issue.id }));
    const [sent] = fake.commands;
    if (!(sent !== undefined)) expect.unreachable();
    const settings = JSON.parse(sent.args[sent.args.indexOf("--settings") + 1] ?? "");
    const hook = settings.hooks.PreToolUse[0].hooks[0] as { command: string; args: string[] };
    expect(hook.command).toBe(process.execPath);
    const [script, name, digest] = hook.args;
    expect(script).toEndWith("/src/gate.ts");
    if (!name || !digest) expect.unreachable();
    const given = JSON.parse(sent.input.split("\n")[1] ?? "");
    const dir = mkdtempSync(join(tmpdir(), "gate-"));
    const once = join(dir, "called");
    const status = (input: string) =>
      gateCommand([name, digest, once], { read: async () => input, print: () => {}, error: () => {} });
    const call = (tool_name: string, tool_input: unknown) => JSON.stringify({ tool_name, tool_input });
    try {
      expect(await status("no JSON")).toBe(2);
      expect(await status(call(`${name}s`, given))).toBe(2);
      expect(await status(call(name, { ...given, more: 1 }))).toBe(2);
      expect(await status(call("ToolSearch", { query: "x" }))).toBe(0);
      expect(existsSync(once)).toBe(false);
      expect(await status(call(name, Object.fromEntries(Object.entries(given).toReversed())))).toBe(0);
      expect(await status(call(name, given))).toBe(2);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("what a write may rely on", () => {
  // Why: the caller's object can change while the first look is under way, after its bytes were approved.
  test("the approved text is written, whatever happens to the caller's object", async () => {
    const { source, issue, comment } = open();
    const rendered = value(render(source, comment("Approved")));
    const pending = source.createComment({ rendered });
    Object.assign(rendered.renderedFields, { body: "Changed\n\n<!-- factory:key=k -->" });
    value(await pending);
    if (issue.comments[0]?.body !== "Approved\n\n<!-- factory:key=k -->") expect.unreachable();
  });

  // Why: an extra field would travel under an approval for something else, like a status change in a title edit.
  test("a field that the operation does not have is refused", () => {
    const { source, issue } = open();
    const payload = { kind: "update_issue", issueId: issue.id, title: "Next", stateId: "01-completed" } as const;
    expect(errorKind(render(source, payload))).toBe("invalid_input");
  });

  // Why: two callers that both see nothing both write.
  test("equal requests at the same time write once", async () => {
    const { fake, source, issue, comment } = open();
    const note = value(render(source, comment()));
    const create = { kind: "create_issue", teamId: TEAM, title: "New", description: "", markerKey: "n" } as const;
    const ticket = value(render(source, create));
    const notes = await Promise.all([
      source.createComment({ rendered: note }),
      source.createComment({ rendered: note }),
    ]);
    expect(notes.map(errorKind)).toStrictEqual(["success", "success"]);
    if (issue.comments.length !== 1) expect.unreachable();
    const tickets = await Promise.all([
      source.createIssue({ rendered: ticket }),
      source.createIssue({ rendered: ticket }),
    ]);
    expect(tickets.map(errorKind)).toStrictEqual(["success", "success"]);
    if (fake.issues.size !== 2) expect.unreachable();

    // Opposite edges between the same tickets also exclude each other.
    const [other] = [...fake.issues.values()].slice(-1);
    if (!(other !== undefined)) expect.unreachable();
    const edges = await Promise.all([
      source.createBlockingRelation({ issueId: issue.id, relatedIssueId: other.id }),
      source.createBlockingRelation({ issueId: other.id, relatedIssueId: issue.id }),
    ]);
    expect(edges.map(errorKind)).toStrictEqual(["success", "conflict"]);
    if (fake.relations.length !== 1) expect.unreachable();
  });

  // Why: a second look of the same request, just after an unclear first one, would post again.
  test("equal requests at the same time share an unclear outcome", async () => {
    const { fake, source, issue, comment } = open();
    fake.tamper = ({ tool, answer }) => {
      if (isWrite(tool) || fake.mutations === 0) return {};
      const copy = JSON.parse(JSON.stringify(answer));
      for (const entity of copy.entities) {
        entity.comments = { page: { offset: 0, count: 0, totalCount: 0, hasMore: false }, items: [] };
      }
      return { answer: copy };
    };
    const rendered = value(render(source, comment()));
    const both = await Promise.all([source.createComment({ rendered }), source.createComment({ rendered })]);
    expect(both.map(errorKind)).toStrictEqual(["ambiguous_uncertain", "ambiguous_uncertain"]);
    if (issue.comments.length !== 1) expect.unreachable();
  });

  // Why: a reply under the ID of the marked comment would take its place, and the comment would be posted again.
  test("a reply that repeats a comment's ID stops the write", async () => {
    const { fake, source, issue, comment } = open();
    const marked = fake.addComment(issue.id, "Note\n\n<!-- factory:key=k -->");
    const [first] = issue.comments;
    if (!(first !== undefined)) expect.unreachable();
    const { replies: _none, ...reply } = first;
    fake.addComment(issue.id, "Thread", { replies: [{ ...reply, id: marked, body: "Other" }] });
    const rendered = value(render(source, comment()));
    expect(errorKind(await source.createComment({ rendered }))).toBe("ambiguous_uncertain");
    if (fake.mutations !== 0) expect.unreachable();
  });

  // Why: a total that shrinks between pages can hide the ticket that was already made.
  test("a list that changes while it is searched stops the write", async () => {
    const { fake, source } = open();
    for (let i = 0; i < 11; i += 1) fake.addIssue({ teamId: TEAM, title: `T${i}`, description: `factory:key=k${i}` });
    fake.addIssue({ teamId: TEAM, title: "New", description: "<!-- factory:key=k -->" });
    fake.tamper = ({ answer }) => {
      const copy = JSON.parse(JSON.stringify(answer));
      if (copy.issues === undefined) return {};
      if (copy.page.offset > 0) copy.issues.pop();
      copy.page = { ...copy.page, count: copy.issues.length, totalCount: copy.page.offset > 0 ? 11 : 12 };
      return { answer: copy };
    };
    const create = { kind: "create_issue", teamId: TEAM, title: "New", description: "", markerKey: "k" } as const;
    const rendered = value(render(source, create));
    expect(errorKind(await source.createIssue({ rendered }))).toBe("ambiguous_uncertain");
    if (fake.mutations !== 0) expect.unreachable();
  });

  // Why: Linear may escape any sign in a key, and a search for the unescaped key misses the ticket.
  test("a ticket is found by its marker however the key is escaped", async () => {
    const { fake, source } = open();
    const made = fake.addIssue({ teamId: TEAM, title: "New", description: "[factory:key=k\\.1\\-a]" });
    const create = { kind: "create_issue", teamId: TEAM, title: "New", description: "", markerKey: "k.1-a" } as const;
    const rendered = value(render(source, create, CLEAN, { format: "plain" }));
    expect(value(await source.createIssue({ rendered })).issueId).toBe(made.id);
  });

  // Why: an array that the caller extends later would let a write under way reach another team.
  test("the allowed teams are fixed when the connector is made", async () => {
    const fake = new FakeLinear();
    const allowedTeamIds = [TEAM];
    const source = linearAgentWorkSource({ ...agentOptions(fake), allowedTeamIds });
    const foreign = fake.addIssue({ teamId: TEAM_2, title: "Foreign" });
    const started = `${TEAM_2.slice(-2)}-started`;
    const pending = source.updateIssueStatus({ issueId: foreign.id, stateId: started });
    allowedTeamIds.push(TEAM_2);
    expect(errorKind(await pending)).toBe("not_found");
  });

  // Why: a query that changes while the ticket is read would confirm another request than the one asked about.
  test("a probe answers the query as it was asked", async () => {
    const { source, issue } = open();
    const query = { kind: "issue_state" as const, issueId: issue.id, expectedStateId: `${TEAM.slice(-2)}-started` };
    const probed = source.probe(query);
    query.expectedStateId = issue.stateId;
    if (value(await probed).variant !== "present_conflicting") expect.unreachable();
  });

  // Why: with one marker in the text and another in the fields, the comment is never found and is posted again.
  test("a payload is read once", () => {
    const { source, issue } = open();
    const keys = ["first", "later", "later"];
    const payload = {
      kind: "comment" as const,
      issueId: issue.id,
      body: "Note",
      get markerKey() {
        return keys.shift() ?? "last";
      },
    };
    const { renderedFields } = value(render(source, payload));
    if (!(renderedFields.kind === "comment" && renderedFields.body.includes(`key=${renderedFields.markerKey} `)))
      expect.unreachable();
  });

  // Why: a page that leaves the marked comment out reads as "not written yet", and the write is repeated.
  test("an incomplete or repeated page stops the write before it is sent", async () => {
    for (const change of [
      (items: Json[]) => items.slice(1),
      (items: Json[]) => [...items.slice(1), ...items.slice(1, 2)],
    ]) {
      const { fake, source, issue, comment } = open();
      fake.addComment(issue.id, "Note\n\n<!-- factory:key=k -->");
      fake.addComment(issue.id, "Another");
      fake.tamper = ({ answer }) => {
        const copy = JSON.parse(JSON.stringify(answer));
        for (const entity of copy.entities ?? []) entity.comments.items = change(entity.comments.items);
        return { answer: copy };
      };
      const rendered = value(render(source, comment()));
      expect(errorKind(await source.createComment({ rendered }))).toBe("ambiguous_uncertain");
      if (fake.mutations !== 0) expect.unreachable();
    }
  });

  // Why: an equal ticket in another team is not the one that was asked for.
  test("a ticket of another team neither satisfies a create nor matches a probe", async () => {
    const { fake, source } = open();
    const text = "Text\n\n<!-- factory:key=k -->";
    const foreign = fake.addIssue({ teamId: TEAM_2, title: "New", description: text });
    const payload = { kind: "create_issue", teamId: TEAM, title: "New", description: "Text", markerKey: "k" } as const;
    const expectedRendered = value(render(source, payload));
    const mapped = await source.probe({ kind: "issue", mappedExternalId: foreign.id, expectedRendered });
    if (value(mapped).variant !== "present_conflicting") expect.unreachable();
    // The team of the expected ticket limits the search as if it had been named.
    const own = fake.addIssue({ teamId: TEAM, title: "New", description: text });
    const probed = value(await source.probe({ kind: "issue", markerKey: "k", expectedRendered }));
    expect([probed.variant, "targetId" in probed && probed.targetId]).toStrictEqual(["present_matching", own.id]);
    fake.issues.delete(own.id);
    fake.ignoreTeams = true;
    const receipt = value(await source.createIssue({ rendered: expectedRendered }));
    if (receipt.teamId !== TEAM) expect.unreachable();
    expect(receipt.issueId).not.toBe(foreign.id);
  });

  // Why: Linear naming another object, or nothing readable, contradicts what the second look seems to confirm.
  test("an answer to the write that names something else is ambiguous", async () => {
    const changes: ((answer: Json, id: string) => Json)[] = [
      (answer, id) => rewrite(answer, id, "15500000-0000-4000-8000-999999999999"),
      () => ({ id: "other" }),
      () => "Output saved to a file.",
    ];
    for (const change of changes) {
      const { fake, source, issue, comment } = open();
      fake.tamper = ({ tool, answer }) => (isWrite(tool) ? { answer: change(answer, issue.id) } : {});
      const rendered = value(render(source, comment()));
      expect(errorKind(await source.createComment({ rendered }))).toBe("ambiguous_uncertain");
      const stateId = `${TEAM.slice(-2)}-started`;
      expect(errorKind(await source.updateIssueStatus({ issueId: issue.id, stateId }))).toBe("ambiguous_uncertain");
    }
  });

  // Why: a dependency that also runs the other way, or that leaves the project, is not the dependency that was asked for.
  test("a relation matches only alone, between two different tickets of the allowed teams", async () => {
    const { fake, source, issue } = open();
    const other = fake.addIssue({ teamId: TEAM, title: "Other" });
    const outside = fake.addIssue({ teamId: OUTSIDE, title: "Outside" });
    const probe = (relatedIssueId: string) =>
      source.probe({ kind: "blocking_relation", issueId: issue.id, relatedIssueId });
    fake.relations.push({ source: issue.id, target: other.id, type: "blocks" });
    fake.relations.push({ source: issue.id, target: outside.id, type: "blocks" });
    if (value(await probe(other.id)).variant !== "present_matching") expect.unreachable();
    for (let i = 0; i < 51; i++) fake.addComment(issue.id, "Discussion");
    const before = fake.commands.length;
    expect(errorKind(await probe(outside.id))).toBe("not_found");
    expect(errorKind(await probe(issue.id))).toBe("invalid_input");
    fake.relations.push({ source: other.id, target: issue.id, type: "blocks" });
    if (value(await probe(other.id)).variant !== "present_conflicting") expect.unreachable();
    if (fake.commands.length - before !== 2) expect.unreachable();
    const again = await source.createBlockingRelation({ issueId: issue.id, relatedIssueId: other.id });
    expect(errorKind(again)).toBe("conflict");
  });
});

describe("how text is judged", () => {
  const PLAIN = { allowPlainFallback: true, allowedLinkHosts: ["ok.example"] };
  const bodyOf = (result: ReturnType<typeof render>) => {
    const { renderedFields } = value(result);
    return renderedFields.kind === "comment" ? renderedFields.body : expect.unreachable();
  };

  // Why: untrusted text beside secrets can carry them out in an address that Linear loads or a person clicks.
  test("guarded text with anything but plain Markdown and allowed links is refused", () => {
    const { source, comment } = open();
    const strict = { allowedLinkHosts: ["ok.example"] };
    for (const text of [
      "![a [b]](//outside.example/secret)",
      "[a [b]](//outside.example/secret)",
      "[![x](https://outside.example/p.png)](https://ok.example/)",
      "[x][ref]\n\n[ref]: https://outside.example/",
      "[x](https://ok.example.outside.example/)",
      "[x](https://ok.example\\@outside.example/)",
      "[x](https://ok.example&#46;outside.example/)",
      "[x](https:ok.example/)",
      "| a |\n| - |\n| https://outside.example |",
      "www.outside.example",
      "a <b>bold</b> word",
      "<<img src=x",
      "a \u0000 b",
    ]) {
      expect(errorKind(render(source, comment(text), GUARDED, strict)), text).toBe("unsafe_content");
    }
    for (const url of ["https://ok.example?x=1", "https://OK.example/path", "https://ok.example:443/a"]) {
      expect(errorKind(render(source, comment(`[doc](${url}) ${url}`), GUARDED, strict)), url).toBe("success");
    }
    const fine = "# Plan\n\n- **one** [doc](https://ok.example/doc)\n- `a.b` and https://ok.example/x, 1 < 2";
    expect(bodyOf(render(source, comment(fine), GUARDED, strict))).toBe(`${fine}\n\n<!-- factory:key=k -->`);
  });

  // Why: the plain text is still Markdown for Linear, and removing a tag can join the halves of a marker.
  test("the plain form keeps the words, and is refused if they form a marker or an address", () => {
    const { source, comment } = open();
    const plain = (text: string) => render(source, comment(text), GUARDED, PLAIN);
    expect(
      bodyOf(
        plain("See **this** ![i](https://out.example/p) [doc](https://ok.example/d) and [bad](https://out.example/)"),
      ),
    ).toBe("See this  doc (https://ok.example/d) and bad\n\n[factory:key=k]");
    expect(errorKind(plain("[factory:ke<b></b>y=other]"))).toBe("unsafe_content");
    expect(errorKind(plain("<b></b>irc://out.example/x"))).toBe("unsafe_content");
  });

  // Why: taking Linear's spelling for a change makes every write ambiguous; taking a change for spelling hides it.
  test("only spelling is ignored when texts are compared", async () => {
    const update = async (before: string, description: string) => {
      const { fake, source, issue } = open();
      issue.description = before;
      const rendered = value(render(source, { kind: "update_issue", issueId: issue.id, description }));
      expect(errorKind(await source.updateIssue({ rendered }))).toBe("success");
      return fake.mutations;
    };
    expect(await update("a \\[b\\]\n\n- one\n- two", "a [b]\n* one\n* two")).toBe(0);
    expect(await update("Use `a.b`", "Use `a\\.b`")).toBe(1);
    expect(await update("```\na\n\nb\n```", "```\na\nb\n```")).toBe(1);
    expect(await update("[a](https://x.example/1)", "[a](https://x.example/2)")).toBe(1);
    expect(await update("![a](https://x.example/1)", "![a](https://x.example/2)")).toBe(1);
  });

  // Why: Linear escapes signs of a visible marker, and then the parser no longer reads it as the same text.
  test("an escaped marker still confirms its comment", async () => {
    const { fake, source, comment } = open();
    fake.store = (text) => text.replace(/[[\]_]/g, "\\$&");
    const rendered = value(render(source, comment("Note", "_k_"), CLEAN, { format: "plain" }));
    const receipt = value(await source.createComment({ rendered }));
    expect(value(await source.createComment({ rendered })).commentId).toBe(receipt.commentId);
  });

  // Why: an unknown name comes from outside, and errors go into logs.
  test("an unexpected field is reported without its name", async () => {
    const { fake, source, issue } = open();
    fake.tamper = ({ answer }) => ({ answer: rewrite(answer, '"trashed"', '"user@example.test":1,"trashed"') });
    const result = await source.getIssue({ kind: "id", id: issue.id });
    expect(errorKind(result)).toBe("malformed_payload");
    if (JSON.stringify(result).includes("example.test")) expect.unreachable();
  });
});
