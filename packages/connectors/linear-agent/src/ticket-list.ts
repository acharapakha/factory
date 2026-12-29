// Reads the ticket list in the findings of a research report, refuses what the factory could not build in order and
// shows the rest readably. It writes nothing and uses no network.

import { createHash } from "node:crypto";

export interface TicketCheck {
  readonly text: string;
}
export interface Ticket {
  readonly key: string;
  readonly title: string;
  readonly today: string;
  readonly after: string;
  readonly notes?: string;
  readonly checks: readonly TicketCheck[];
  readonly blockedBy: readonly string[];
}
export type TicketList =
  | { readonly ok: true; readonly tickets: readonly Ticket[]; readonly digest: string }
  | { readonly ok: false; readonly problems: string[] };

const MAX_TICKETS = 20;
const KEY = /^[a-z][a-z0-9-]{0,23}$/;
const FIELDS = ["key", "title", "today", "after", "files", "notes", "checks", "blockedBy"];

/** Control characters except the line break, and those that change the direction of text. */
const TERMINAL = /[^\P{Cc}\n]|\p{Bidi_Control}/gu;
const escapeTerminal = (text: string): string =>
  text.replace(TERMINAL, (sign) => {
    const json = JSON.stringify(sign).slice(1, -1);
    // JSON leaves some of them as they are.
    return json === sign ? `\\u${sign.charCodeAt(0).toString(16).padStart(4, "0")}` : json;
  });

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isStrings = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === "string");
const isFilled = (value: unknown): value is string => typeof value === "string" && value.trim() !== "";
const isLine = (value: unknown): value is string => isFilled(value) && !/[\n\r\u2028\u2029]/.test(value);
const hasMarker = (text: string): boolean => /factory:key=/i.test(text.replaceAll("\\", ""));

/** The content of each `json` block. A fence inside another block is only text of that block. */
function jsonBlocks(findings: string): { text: string; closed: boolean }[] {
  const lines = findings.split("\n");
  const blocks: { text: string; closed: boolean }[] = [];
  for (let at = 0; at < lines.length; at += 1) {
    const open = /^ {0,3}(`{3,}(?=[^`]*$)|~{3,})/.exec(lines[at] ?? "");
    const fence = open?.[1];
    if (fence === undefined) continue;
    const close = new RegExp(`^ {0,3}${fence[0]}{${fence.length},}[ \\t\\r]*$`);
    let end = at + 1;
    while (end < lines.length && !close.test(lines[end] ?? "")) end += 1;
    if (/^```json(?:\s|$)/.test(lines[at] ?? "")) {
      const text = lines
        .slice(at + 1, end)
        .join("\n")
        .replace(/\r$/, "");
      blocks.push({ text, closed: end < lines.length });
    }
    at = end;
  }
  return blocks;
}

export function describeTicket(ticket: Ticket): string {
  const boxes = ticket.checks.map(({ text }) => `- [ ] ${text}`);
  return [
    `**Today:** ${ticket.today}`,
    `**Afterwards:** ${ticket.after}`,
    ...(ticket.notes ? [ticket.notes] : []),
    "**Done when**",
    boxes.join("\n"),
  ].join("\n\n");
}

/** Reads one check and adds what is wrong with it to `problems`. */
function readCheck(value: unknown, name: string, problems: string[]): TicketCheck | undefined {
  if (!isObject(value)) {
    problems.push(`${name} is not an object`);
    return undefined;
  }
  const { text, ...rest } = value;
  for (const field of Object.keys(rest))
    if (field !== "command") problems.push(`${name} has the unknown field ${JSON.stringify(field)}`);
  if (!isLine(text)) problems.push(`${name}: text must be one line of text`);
  if (typeof text !== "string") return undefined;
  return { text };
}

/** Reads one ticket. What can't be read is left empty, so the checks across tickets still see the rest. */
function readTicket(value: Record<string, unknown>, problems: string[]): Ticket {
  const { key, title, today, after, notes, checks, blockedBy } = value;
  for (const field of Object.keys(value))
    if (!FIELDS.includes(field)) problems.push(`unknown field ${JSON.stringify(field)}`);
  if (typeof key !== "string" || !KEY.test(key))
    problems.push("key must be 1 to 24 characters of a-z, 0-9 and -, starting with a letter");
  if (!isLine(title)) problems.push("title must be one line of text");
  if (!isFilled(today)) problems.push("today must be text");
  if (!isFilled(after)) problems.push("after must be text");
  if (notes !== undefined && typeof notes !== "string") problems.push("notes must be text");

  const read: TicketCheck[] = [];
  if (!Array.isArray(checks)) problems.push("checks must be a list");
  else {
    if (checks.length === 0) problems.push("has no check");
    for (const [index, item] of checks.entries()) {
      const check = readCheck(item, `check ${index + 1}`, problems);
      if (check !== undefined) read.push(check);
    }
  }
  if (!isStrings(blockedBy)) problems.push("blockedBy must be a list of keys");

  return {
    key: typeof key === "string" ? key : "",
    title: typeof title === "string" ? title : "",
    today: typeof today === "string" ? today : "",
    after: typeof after === "string" ? after : "",
    ...(typeof notes === "string" ? { notes } : {}),
    checks: read,
    blockedBy: isStrings(blockedBy) ? blockedBy : [],
  };
}

/** For each key, all the keys that it waits for, directly or through others. */
function waits(tickets: readonly Ticket[]): Map<string, Set<string>> {
  const direct = new Map<string, string[]>();
  for (const { key, blockedBy } of tickets) direct.set(key, [...(direct.get(key) ?? []), ...blockedBy]);
  return new Map(
    Array.from(direct, ([key, blockers]) => {
      const all = new Set(blockers);
      // A set's iteration also visits what is added while it runs.
      for (const blocker of all) for (const next of direct.get(blocker) ?? []) all.add(next);
      return [key, all];
    }),
  );
}

/** What is wrong between the tickets. */
function listProblems(tickets: readonly Ticket[]): string[] {
  const problems: string[] = [];
  const named = tickets.filter(({ key }) => key !== "");
  const keys = new Set<string>();
  for (const { key } of named) {
    if (keys.has(key)) problems.push(`${key}: the same key is there twice`);
    keys.add(key);
  }
  for (const { key, blockedBy } of named)
    for (const blocker of blockedBy)
      if (!keys.has(blocker)) problems.push(`${key}: blocker ${JSON.stringify(blocker)} is not in the list`);

  const before = waits(named);
  for (const [key, all] of before) if (all.has(key)) problems.push(`${key}: is in a circle of blockers`);

  return problems;
}

function parseList(text: string, problems: string[]): Ticket[] {
  let list: unknown;
  try {
    list = JSON.parse(text);
  } catch (error) {
    problems.push(`the json block is not valid JSON: ${error instanceof Error ? error.message : String(error)}`);
    return [];
  }
  if (!isObject(list)) {
    problems.push("the json block is not an object");
    return [];
  }
  const { version, tickets, ...rest } = list;
  for (const field of Object.keys(rest)) problems.push(`the list has the unknown field ${JSON.stringify(field)}`);
  if (version !== 1) problems.push("version must be 1");
  if (!Array.isArray(tickets)) {
    problems.push("tickets must be a list");
    return [];
  }
  if (tickets.length === 0) problems.push("the list has no ticket");
  if (tickets.length > MAX_TICKETS) problems.push(`the list has more than ${MAX_TICKETS} tickets`);

  return tickets.flatMap((value: unknown, index) => {
    if (!isObject(value)) {
      problems.push(`ticket ${index + 1}: is not an object`);
      return [];
    }
    const found: string[] = [];
    const ticket = readTicket(value, found);
    // Also in the decoded values, where JSON escapes can't hide it.
    if (hasMarker(JSON.stringify(value))) found.push('holds the text "factory:key="');
    const name = ticket.key === "" ? `ticket ${index + 1}` : ticket.key;
    problems.push(...found.map((problem) => `${name}: ${problem}`));
    return [ticket];
  });
}

export function readTicketList(findings: string): TicketList {
  const problems: string[] = [];
  const [block, ...more] = jsonBlocks(findings);
  let tickets: Ticket[] = [];
  if (block === undefined) problems.push("the findings have no json block");
  else if (more.length > 0) problems.push("the findings have more than one json block");
  else if (!block.closed) problems.push("the json block is not closed");
  else {
    tickets = parseList(block.text, problems);
    problems.push(...listProblems(tickets));
  }
  if (hasMarker(findings) && !problems.some((problem) => problem.includes('"factory:key="')))
    problems.push('the findings hold the text "factory:key="');

  if (block === undefined || problems.length > 0) {
    return { ok: false, problems: problems.map((problem) => escapeTerminal(problem).replaceAll("\n", "\\n")) };
  }
  return { ok: true, tickets, digest: `sha256:${createHash("sha256").update(block.text).digest("hex")}` };
}

/** Every blocker before what it blocks, and otherwise as listed. */
export function inOrder(tickets: readonly Ticket[]): Ticket[] {
  const before = waits(tickets);
  const depth = ({ key }: Ticket) => before.get(key)?.size ?? 0;
  // A ticket waits for more than each of its blockers does, as there is no circle.
  return tickets.toSorted((one, other) => depth(one) - depth(other));
}

export function previewTicketList(tickets: readonly Ticket[], digest: string): string {
  const parts = inOrder(tickets).map((ticket) =>
    [
      `## ${ticket.key}: ${ticket.title}`,
      `Blocked by: ${ticket.blockedBy.join(", ") || "nothing"}`,
      "",
      describeTicket(ticket),
    ].join("\n"),
  );
  return escapeTerminal([digest, ...parts].join("\n\n"));
}
