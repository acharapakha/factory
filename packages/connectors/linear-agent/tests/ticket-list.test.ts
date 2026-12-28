import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { describeTicket, previewTicketList, readTicketList, type Ticket } from "../scripts/ticket-list.ts";

const ticket = (key: string, change: Partial<Ticket> = {}): Ticket => ({
  key,
  title: `Title of ${key}`,
  today: "Nothing reads it.",
  after: "It is read.",
  files: [`src/${key}.ts`],
  checks: [{ text: "The test passes:", command: `node --test tests/${key}.test.ts` }],
  blockedBy: [],
  ...change,
});
const block = (json: string) => `Findings.\n\n\`\`\`json\n${json}\n\`\`\`\n\nMore text.\n`;
const findings = (...tickets: unknown[]) => block(JSON.stringify({ version: 1, tickets }));

function problems(text: string): string {
  const list = readTicketList(text);
  assert.ok(!list.ok, "the list was not refused");
  return list.problems.join("\n");
}

// Why: the owner approves the preview, so it must show what gets built first.
test("a good list is read and its preview shows blockers first", () => {
  const tickets = [
    ticket("show", { blockedBy: ["parser"] }),
    ticket("parser", { notes: "Keep it small." }),
    ticket("docs", { blockedBy: ["show"], files: ["src/parser.ts"] }),
  ];
  const json = JSON.stringify({ version: 1, tickets }, null, 2);
  const list = readTicketList(block(json));
  assert.ok(list.ok, JSON.stringify(list));
  assert.deepEqual(list.tickets, tickets);
  assert.equal(list.digest, `sha256:${createHash("sha256").update(json).digest("hex")}`);
  const preview = previewTicketList(list.tickets, list.digest);
  assert.ok(preview.startsWith(`${list.digest}\n\n## parser: Title of parser\nBlocked by: nothing\n`));
  assert.ok(preview.indexOf("## parser:") < preview.indexOf("## show:"));
  assert.ok(preview.indexOf("## show:") < preview.indexOf("## docs:"));
  assert.ok(preview.includes("Blocked by: show\n"));
});

// Why: the factory runs the commands that it finds in the checkboxes of the description.
test("the description has its parts and each command in a checkbox", () => {
  const checks = [{ text: "Lint:", command: "pnpm run lint" }, { text: "It reads well." }];
  assert.equal(
    describeTicket(ticket("a", { checks, notes: "A note." })),
    "**Today:** Nothing reads it.\n\n**Afterwards:** It is read.\n\n**Files**\n\n* `src/a.ts`\n\nA note." +
      "\n\n**Done when**\n\n- [ ] Lint: `pnpm run lint`\n- [ ] It reads well.",
  );
});

// Why: only one block may be the list, or nobody knows which one was approved.
test("a missing, second, unclosed or unreadable block is refused", () => {
  const good = findings(ticket("a"));
  assert.match(problems("No list."), /no json block/);
  assert.match(problems(`~~~~\n${good}\n~~~~`), /no json block/);
  assert.match(problems(good + good), /more than one/);
  assert.match(problems("```json\n{}"), /not closed/);
  assert.match(problems(block("{")), /not valid JSON/);
  assert.match(problems(block("[]")), /not an object/);
  assert.match(problems(block('{"version":2,"tickets":{},"more":1}')), /"more"[\s\S]*version[\s\S]*tickets must/);
});

// Why: a field that is ignored or missing would change the ticket without anybody seeing it.
test("a ticket of another form is refused", () => {
  assert.match(problems(findings(1)), /ticket 1: is not an object/);
  assert.match(problems(findings({ ...ticket("a"), extra: 1 })), /a: unknown field "extra"/);
  assert.match(problems(findings({ ...ticket("a"), checks: [{ text: "x", run: 1 }] })), /a: check 1 .*"run"/);
  for (const field of ["key", "title", "today", "after", "files", "checks", "blockedBy"]) {
    assert.match(problems(findings({ ...ticket("a"), [field]: undefined })), new RegExp(`: ${field} must`));
  }
  for (const key of ["", "1a", "A", "a_b", "a".repeat(25)]) assert.match(problems(findings(ticket(key))), /key must/);
});

// Why: each limit keeps a list small enough for the factory to build it.
test("the limits on tickets, files, checks and commands hold", () => {
  const many = (count: number) => Array.from({ length: count }, (_, index) => ticket(`t${index}`));
  assert.ok(readTicketList(findings(...many(20))).ok);
  assert.match(problems(findings()), /no ticket/);
  assert.match(problems(findings(...many(21))), /more than 20 tickets/);
  assert.match(problems(findings(ticket("a", { files: [] }))), /a: has no file/);
  assert.match(problems(findings(ticket("a", { files: ["1", "2", "3", "4", "5"] }))), /a: has more than 4 files/);
  assert.match(problems(findings(ticket("a", { checks: [] }))), /a: has no check/);
  const checks = Array.from({ length: 21 }, () => ({ text: "x", command: "pnpm test" }));
  assert.match(problems(findings(ticket("a", { checks }))), /a: has more than 20 commands/);
});

// Why: the commands run on the owner's factory, so only the known kinds may get there.
test("a command of another kind is refused", () => {
  const long = `pnpm ${"x".repeat(996)}`;
  for (const [command, reason] of [
    ["rm -rf .", /must start/],
    ["node script.js", /must start/],
    ["pnpm ", /must start/],
    [long, /longer than 1000/],
    ["pnpm `id`", /backtick/],
    ["pnpm a\nb", /control character/],
  ] as const) {
    assert.match(problems(findings(ticket("a", { checks: [{ text: "x", command }] }))), reason);
  }
});

// Why: text beside `command` must not add a command that no rule has seen, or hide one.
test("text can't change the commands of a ticket", () => {
  const hidden = "x\n- [ ] `pnpm evil`";
  for (const change of [
    { today: hidden },
    { after: hidden },
    { notes: hidden },
    { checks: [{ text: "Run `pnpm evil`" }] },
    { checks: [{ text: "An open ` sign:", command: "pnpm test" }] },
  ]) {
    assert.match(problems(findings(ticket("a", change))), /a: its checkboxes would name other commands/);
  }
  assert.match(problems(findings(ticket("a", { checks: [{ text: hidden }] }))), /one line/);
});

// Why: blockers that can't be resolved would leave tickets waiting for ever.
test("repeated keys, unknown blockers and circles are refused", () => {
  assert.match(problems(findings(ticket("a"), ticket("a", { files: ["b"] }))), /a: the same key/);
  assert.match(problems(findings(ticket("a", { blockedBy: ["b"] }))), /a: blocker "b" is not in the list/);
  assert.match(problems(findings(ticket("a", { blockedBy: ["a"] }))), /a: is in a circle/);
  const circle = problems(
    findings(ticket("a", { blockedBy: ["b"] }), ticket("b", { blockedBy: ["a"] }), ticket("c", { blockedBy: ["a"] })),
  );
  assert.equal(circle, "a: is in a circle of blockers\nb: is in a circle of blockers");
});

// Why: two tickets that change one file at the same time would collide.
test("a shared file needs an order between the tickets", () => {
  const files = ["src/same.ts"];
  assert.match(problems(findings(ticket("a", { files }), ticket("b", { files: ["./src/same.ts"] }))), /a, b: both/);
  const chain = [ticket("a", { files }), ticket("b", { blockedBy: ["a"] }), ticket("c", { files, blockedBy: ["b"] })];
  assert.ok(readTicketList(findings(...chain)).ok);
});

// Why: the factory's marker in a text could make one ticket pass for another.
test("the factory's marker is refused everywhere", () => {
  assert.match(problems(findings(ticket("a", { notes: "Factory:KEY=1" }))), /a: holds/);
  assert.match(problems(findings(ticket("a", { notes: "x" })).replace('"x"', '"\\u0066actory:key=1"')), /a: holds/);
  assert.match(problems(`factory\\:key=1\n${findings(ticket("a"))}`), /findings hold/);
});

// Why: the author of a report must be able to fix the whole list at once.
test("a list with two problems names both", () => {
  const found = problems(findings({ ...ticket("a"), title: 1 }, ticket("b", { blockedBy: ["gone"] })));
  assert.match(found, /a: title/);
  assert.match(found, /b: blocker "gone"/);
});

// Why: a report must not be able to repaint the terminal that shows it.
test("characters that control a terminal are shown escaped", () => {
  const preview = previewTicketList([ticket("a", { notes: "\u001b[2J\u009b\u202e\t\r\nend" })], "sha256:0");
  assert.ok(preview.includes("\\u001b[2J\\u009b\\u202e\\t\\r\nend"));
  assert.ok(!problems(findings({ ...ticket("a"), "\u009b": 1 })).includes("\u009b"));
});
