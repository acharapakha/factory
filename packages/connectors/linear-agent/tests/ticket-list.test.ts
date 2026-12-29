import { describe, expect, it } from "bun:test";
import { createHash } from "node:crypto";
import {
  describeTicket,
  previewTicketList,
  readTicketList,
  type Ticket,
} from "@acharapakha/factory-connectors/linear-agent";

const ticket = (key: string, change: Partial<Ticket> = {}): Ticket => ({
  key,
  title: `Title of ${key}`,
  today: "Nothing reads it.",
  after: "It is read.",
  checks: [{ text: "It reads well." }],
  blockedBy: [],
  ...change,
});
const block = (json: string) => `Findings.\n\n\`\`\`json\n${json}\n\`\`\`\n\nMore text.\n`;
const findings = (...tickets: unknown[]) => block(JSON.stringify({ version: 1, tickets }));

function problems(text: string): string {
  const list = readTicketList(text);
  if (list.ok) expect.unreachable("the list was not refused");
  return list.problems.join("\n");
}

describe("ticket list", () => {
  // Why: the owner approves the preview, so it must show what gets built first.
  it("a good list is read and its preview shows blockers first", () => {
    const tickets = [
      ticket("show", { blockedBy: ["parser"] }),
      ticket("parser", { notes: "Keep it small." }),
      ticket("docs", { blockedBy: ["show"] }),
    ];
    const json = JSON.stringify({ version: 1, tickets }, null, 2);
    const list = readTicketList(block(json));
    if (!list.ok) expect.unreachable(JSON.stringify(list));
    expect(list.tickets).toStrictEqual(tickets);
    expect(list.digest).toBe(`sha256:${createHash("sha256").update(json).digest("hex")}`);
    const preview = previewTicketList(list.tickets, list.digest);
    if (!preview.startsWith(`${list.digest}\n\n## parser: Title of parser\nBlocked by: nothing\n`))
      expect.unreachable();
    if (!(preview.indexOf("## parser:") < preview.indexOf("## show:"))) expect.unreachable();
    if (!(preview.indexOf("## show:") < preview.indexOf("## docs:"))) expect.unreachable();
    if (!preview.includes("Blocked by: show\n")) expect.unreachable();
  });

  it("reads stored plans while omitting their files and commands", () => {
    const legacy = {
      ...ticket("a"),
      files: ["src/a.ts"],
      checks: [{ text: "It reads well.", command: "pnpm run lint" }],
    };
    const list = readTicketList(findings(legacy));
    if (!list.ok) expect.unreachable();
    expect(list.tickets).toEqual([ticket("a")]);
    expect(describeTicket(list.tickets[0] ?? expect.unreachable())).toBe(
      "**Today:** Nothing reads it.\n\n**Afterwards:** It is read.\n\n**Done when**\n\n- [ ] It reads well.",
    );
  });

  // Why: only one block may be the list, or nobody knows which one was approved.
  it("a missing, second, unclosed or unreadable block is refused", () => {
    const good = findings(ticket("a"));
    expect(problems("No list.")).toMatch(/no json block/);
    expect(problems(`~~~~\n${good}\n~~~~`)).toMatch(/no json block/);
    expect(problems(good + good)).toMatch(/more than one/);
    expect(problems("```json\n{}")).toMatch(/not closed/);
    expect(problems(block("{"))).toMatch(/not valid JSON/);
    expect(problems(block("[]"))).toMatch(/not an object/);
    expect(problems(block('{"version":2,"tickets":{},"more":1}'))).toMatch(/"more"[\s\S]*version[\s\S]*tickets must/);
  });

  // Why: a field that is ignored or missing would change the ticket without anybody seeing it.
  it("a ticket of another form is refused", () => {
    expect(problems(findings(1))).toMatch(/ticket 1: is not an object/);
    expect(problems(findings({ ...ticket("a"), extra: 1 }))).toMatch(/a: unknown field "extra"/);
    expect(problems(findings({ ...ticket("a"), checks: [{ text: "x", run: 1 }] }))).toMatch(/a: check 1 .*"run"/);
    for (const field of ["key", "title", "today", "after", "checks", "blockedBy"]) {
      expect(problems(findings({ ...ticket("a"), [field]: undefined }))).toMatch(new RegExp(`: ${field} must`));
    }
    for (const key of ["", "1a", "A", "a_b", "a".repeat(25)])
      expect(problems(findings(ticket(key)))).toMatch(/key must/);
  });

  // Why: each limit keeps a list small enough for the factory to build it.
  it("the limits on tickets and checks hold", () => {
    const many = (count: number) => Array.from({ length: count }, (_, index) => ticket(`t${index}`));
    if (!readTicketList(findings(...many(20))).ok) expect.unreachable();
    expect(problems(findings())).toMatch(/no ticket/);
    expect(problems(findings(...many(21)))).toMatch(/more than 20 tickets/);
    expect(problems(findings(ticket("a", { checks: [] })))).toMatch(/a: has no check/);
  });

  // Why: blockers that can't be resolved would leave tickets waiting for ever.
  it("repeated keys, unknown blockers and circles are refused", () => {
    expect(problems(findings(ticket("a"), ticket("a", { title: "Repeated" })))).toMatch(/a: the same key/);
    expect(problems(findings(ticket("a", { blockedBy: ["b"] })))).toMatch(/a: blocker "b" is not in the list/);
    expect(problems(findings(ticket("a", { blockedBy: ["a"] })))).toMatch(/a: is in a circle/);
    const circle = problems(
      findings(ticket("a", { blockedBy: ["b"] }), ticket("b", { blockedBy: ["a"] }), ticket("c", { blockedBy: ["a"] })),
    );
    if (circle !== "a: is in a circle of blockers\nb: is in a circle of blockers") expect.unreachable();
  });

  // Why: the factory's marker in a text could make one ticket pass for another.
  it("the factory's marker is refused everywhere", () => {
    expect(problems(findings(ticket("a", { notes: "Factory:KEY=1" })))).toMatch(/a: holds/);
    expect(problems(findings(ticket("a", { notes: "x" })).replace('"x"', '"\\u0066actory:key=1"'))).toMatch(/a: holds/);
    expect(problems(`factory\\:key=1\n${findings(ticket("a"))}`)).toMatch(/findings hold/);
  });

  // Why: the author of a report must be able to fix the whole list at once.
  it("a list with two problems names both", () => {
    const found = problems(findings({ ...ticket("a"), title: 1 }, ticket("b", { blockedBy: ["gone"] })));
    expect(found).toMatch(/a: title/);
    expect(found).toMatch(/b: blocker "gone"/);
  });

  // Why: a report must not be able to repaint the terminal that shows it.
  it("characters that control a terminal are shown escaped", () => {
    const preview = previewTicketList([ticket("a", { notes: "\u001b[2J\u009b\u202e\t\r\nend" })], "sha256:0");
    if (!preview.includes("\\u001b[2J\\u009b\\u202e\\t\\r\nend")) expect.unreachable();
    if (problems(findings({ ...ticket("a"), "\u009b": 1 })).includes("\u009b")) expect.unreachable();
  });
});
