// Creates the tickets of a checked list through a work source. It can be run again after a stop at any point: the marker
// in each description finds what exists, and the journal remembers what the search may not show. Two runs at the same
// time are not guarded against.

import { createHash, randomUUID } from "node:crypto";
import { open, readFile, rename, rm } from "node:fs/promises";
import type {
  RenderedCreateIssueFields,
  RenderedWorkSourcePayload,
  WorkSource,
  WorkSourceError,
  WorkSourceIssue,
} from "@acharapakha/factory-ports/work-source";
import { hasMarker, sameText, textDigest } from "./markdown.ts";
import { describeTicket, type Ticket } from "./ticket-list.ts";

export interface CreateTicketsInput {
  readonly source: WorkSource;
  readonly teamId: string;
  readonly projectId?: string;
  /** The ID of the research item. */
  readonly planId: string;
  readonly tickets: readonly Ticket[];
  readonly journalFile: string;
  /** Keys that the journal knows and no search finds, to be created again. */
  readonly retry?: readonly string[];
  readonly recovery?: { readonly now: () => number; readonly confirmedAbsent?: string };
}
export interface CreatedTicket {
  readonly key: string;
  readonly issueId: string;
  readonly identifier: string;
  /** What is not as planned. */
  readonly differs: readonly ("title" | "description")[];
}
/** What the plan says in a ticket, and what the ticket said first. */
export interface PlannedText {
  readonly title: string;
  readonly description: string;
  /** The digest of the text right after the creation. Missing if nobody can say what it was. */
  readonly first?: string;
}
export type CreateTicketsResult =
  | {
      readonly ok: true;
      readonly created: readonly CreatedTicket[];
      /** For the key of each ticket. */
      readonly texts: ReadonlyMap<string, PlannedText>;
    }
  | {
      readonly ok: false;
      readonly reason: string;
      readonly created: readonly CreatedTicket[];
      readonly key?: string;
      readonly recovery?: RecoveryWait;
    };

export type RecoveryWait =
  { readonly action: "retry" | "search" | "repair" } | { readonly action: "confirm_absent"; readonly attempt: string };

interface Attempt {
  readonly token: string;
  readonly clientId?: string;
  readonly replayed: boolean;
  readonly refusals: number;
  readonly notSent: boolean;
  readonly firstSearch?: number;
  readonly lastSearch?: number;
  readonly searches: number;
}

interface Planned {
  readonly ticket: Ticket;
  readonly markerKey: string;
  readonly rendered: RenderedWorkSourcePayload;
}
interface Journal {
  /** For each key, `"intended"` or the ticket's ID. */
  readonly tickets: Map<string, string>;
  /** For each key, the digest of the text right after the creation. Only for a ticket that a run saw being created. */
  readonly texts: Map<string, string>;
  readonly attempts: Map<string, Attempt>;
}

const MINUTE = 60_000;
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const uuid = (value: unknown) => typeof value === "string" && UUID.test(value);
const count = (value: unknown) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
function isAttempt(value: unknown): value is Attempt {
  return (
    isObject(value) &&
    uuid(value.token) &&
    (value.clientId === undefined || uuid(value.clientId)) &&
    typeof value.replayed === "boolean" &&
    typeof value.notSent === "boolean" &&
    count(value.refusals) &&
    count(value.searches) &&
    (value.firstSearch === undefined || count(value.firstSearch)) &&
    (value.lastSearch === undefined || count(value.lastSearch))
  );
}

function newAttempt(clientId?: string): Attempt {
  return {
    token: randomUUID(),
    ...(clientId && { clientId }),
    replayed: false,
    refusals: 0,
    notSent: false,
    searches: 0,
  };
}

const DIGEST = /^[0-9a-f]{64}$/;
const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim();
const because = (error: WorkSourceError): string =>
  oneLine("reason" in error ? `${error.kind}: ${error.reason}` : error.kind);

function fieldsOf({ rendered }: Planned): RenderedCreateIssueFields {
  const fields = rendered.renderedFields;
  if (fields.kind !== "create_issue") throw new Error("createTickets: rendered for another operation");
  return fields;
}

/** What a ticket says otherwise than planned. */
export function differences(
  issue: WorkSourceIssue,
  fields: Pick<PlannedText, "title" | "description">,
): CreatedTicket["differs"] {
  const differs: ("title" | "description")[] = [];
  if (issue.title.trim() !== fields.title) differs.push("title");
  if (!sameText(issue.description, fields.description)) differs.push("description");
  return differs;
}

/** Names a ticket that is not in the asked project. Without one, every ticket is where it may be. */
export function elsewhere(
  projectId: string | undefined,
  key: string,
  { identifier, projectId: found }: WorkSourceIssue,
): readonly string[] {
  if (projectId === undefined || found === projectId) return [];
  return [`${identifier} (${key}) is ${found === undefined ? "in no project" : `in project ${found}`}`];
}
export const misplacedReason = (projectId: string | undefined, found: readonly string[]): string =>
  `move these tickets to project ${projectId} in Linear, then run again: ${found.join(", ")}`;

/** All tickets of the team that carry a marker of this plan. */
async function listPlanned(
  source: WorkSource,
  teamId: string,
  markerPrefix: string,
): Promise<{ readonly issues: readonly WorkSourceIssue[] } | { readonly problem: string }> {
  // By ID: a list that moves while it is read can show one ticket twice.
  const issues = new Map<string, WorkSourceIssue>();
  const cursors = new Set<string>();
  let after: string | null = null;
  for (;;) {
    const page = await source.listIssues({
      teamIds: [teamId],
      markerPrefix,
      includeArchived: true,
      limit: 50,
      ...(after === null ? {} : { after }),
    });
    if (!page.ok) return { problem: because(page.error) };
    for (const issue of page.value.issues) {
      if (issue.teamId !== teamId) return { problem: "the ticket search returned a different team" };
      issues.set(issue.id, issue);
    }
    if (!page.value.hasNextPage) return { issues: [...issues.values()] };
    after = page.value.endCursor;
    if (after === null || cursors.has(after)) return { problem: "the list of tickets does not go on" };
    cursors.add(after);
  }
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** A missing file is an empty journal. Anything else that is not this plan's journal is a problem. */
async function readJournal(
  file: string,
  planId: string,
): Promise<{ readonly journal: Journal } | { readonly problem: string }> {
  const unreadable = { problem: "the journal can't be read; repair or restore it, then run again" };
  let value: unknown;
  try {
    value = JSON.parse(await readFile(file, "utf8"));
  } catch (error) {
    const missing = error instanceof Error && "code" in error && error.code === "ENOENT";
    return missing ? { journal: { tickets: new Map(), texts: new Map(), attempts: new Map() } } : unreadable;
  }
  if (!isObject(value) || typeof value.planId !== "string" || !isObject(value.tickets)) return unreadable;
  if (value.planId !== planId)
    return { problem: "the journal is of another plan; give this plan its own journal file" };
  // A journal from before the texts were remembered has none.
  const { tickets, texts = {}, attempts = {} } = value;
  if (!isObject(texts) || !isObject(attempts)) return unreadable;
  const journal: Journal = { tickets: new Map(), texts: new Map(), attempts: new Map() };
  for (const [key, entry] of Object.entries(tickets)) {
    if (typeof entry !== "string" || entry === "") return unreadable;
    journal.tickets.set(key, entry);
  }
  for (const [key, digest] of Object.entries(texts)) {
    if (typeof digest !== "string" || !DIGEST.test(digest)) return unreadable;
    journal.texts.set(key, digest);
  }
  for (const [key, attempt] of Object.entries(attempts)) {
    if (journal.tickets.get(key) !== "intended" || !isAttempt(attempt)) return unreadable;
    journal.attempts.set(key, attempt);
  }
  return { journal };
}

/** Replaces the journal in one step, so that a stop never leaves half a file. */
async function writeJournal(file: string, planId: string, journal: Journal): Promise<boolean> {
  // A name of its own: any fixed one may be another plan's journal.
  const next = `${file}.${randomUUID()}.tmp`;
  try {
    const handle = await open(next, "wx", 0o600);
    try {
      try {
        const content = {
          planId,
          tickets: Object.fromEntries(journal.tickets),
          texts: Object.fromEntries(journal.texts),
          ...(journal.attempts.size > 0 && { attempts: Object.fromEntries(journal.attempts) }),
        };
        await handle.writeFile(`${JSON.stringify(content, null, 2)}\n`);
        await handle.sync();
      } finally {
        await handle.close();
      }
      await rename(next, file);
    } catch (error) {
      await rm(next, { force: true });
      throw error;
    }
    return true;
  } catch {
    return false;
  }
}

export async function createTickets(input: CreateTicketsInput): Promise<CreateTicketsResult> {
  const { source, teamId, projectId, planId, tickets, journalFile, retry = [], recovery } = input;
  const created = new Map<string, CreatedTicket>();
  const inListOrder = () => tickets.flatMap(({ key }) => created.get(key) ?? []);
  const stop = (reason: string, key?: string, wait?: RecoveryWait): CreateTicketsResult => ({
    ok: false,
    reason,
    created: inListOrder(),
    ...(key === undefined ? {} : { key }),
    ...(wait && { recovery: wait }),
  });
  const unwritten = "the journal can't be written; make its folder writable, then run again";

  const markerPrefix = `p${createHash("sha256").update(planId).digest("hex").slice(0, 16)}.`;
  const render = (ticket: Ticket, stateId?: string) =>
    source.render(
      { effectClass: "work_source_create_issue", targetRef: teamId },
      {
        kind: "create_issue",
        teamId,
        title: ticket.title,
        description: describeTicket(ticket),
        markerKey: `${markerPrefix}${ticket.key}`,
        ...(projectId === undefined ? {} : { projectId }),
        ...(stateId === undefined ? {} : { stateId }),
      },
      { untrusted: true, sensitive: false },
    );
  const refused = (key: string, error: WorkSourceError) =>
    stop(`change the text of ${key}, it is refused (${because(error)})`, key);

  // All are rendered first, so a text that is refused stops the run before anything is written.
  const planned: Planned[] = [];
  for (const ticket of tickets) {
    const result = render(ticket);
    if (!result.ok) return refused(ticket.key, result.error);
    planned.push({ ticket, markerKey: `${markerPrefix}${ticket.key}`, rendered: result.value });
  }

  // The marker finds a plan's tickets in any project of the team.
  const misplaced = (found: readonly string[], key?: string) => stop(misplacedReason(projectId, found), key);

  const listed = await listPlanned(source, teamId, markerPrefix);
  if ("problem" in listed)
    return stop(`read the team's tickets again (${listed.problem})`, undefined, recovery && { action: "search" });
  let twice: string | undefined;
  const wrong: string[] = [];
  for (const plan of planned) {
    const { key } = plan.ticket;
    const [issue, second] = listed.issues.filter(({ description }) => hasMarker(description, plan.markerKey));
    if (second !== undefined) twice ??= key;
    else if (issue !== undefined) {
      const { id: issueId, identifier } = issue;
      created.set(key, { key, issueId, identifier, differs: differences(issue, fieldsOf(plan)) });
      wrong.push(...elsewhere(projectId, key, issue));
    }
  }
  if (twice !== undefined) {
    return stop(`two tickets have the key ${twice}; remove the marker line from all but one, then run again`, twice);
  }
  if (wrong.length > 0) return misplaced(wrong);

  const read = await readJournal(journalFile, planId);
  if ("problem" in read) return stop(read.problem);
  const { journal } = read;
  const conflictsWith = (key: string, issueId: string): boolean => {
    const known = journal.tickets.get(key);
    if (known !== undefined && known !== "intended" && known !== issueId) return true;
    for (const [other, recordedId] of journal.tickets) {
      if (other !== key && recordedId !== "intended" && recordedId === issueId) return true;
    }
    for (const other of created.values()) {
      if (other.key !== key && other.issueId === issueId) return true;
    }
    return false;
  };
  let conflict: { readonly key: string; readonly identifier: string } | undefined;
  for (const entry of [...created.values()]) {
    if (conflictsWith(entry.key, entry.issueId)) {
      conflict ??= entry;
      created.delete(entry.key);
    }
  }
  if (conflict !== undefined) {
    return stop(
      `another ticket (${conflict.identifier}) has the marker of ${conflict.key}; remove the marker line from it, then run again`,
      conflict.key,
    );
  }
  const missing = planned.filter(({ ticket }) => !created.has(ticket.key));
  const mayReplay = new Set<string>();
  for (const {
    ticket: { key },
  } of missing) {
    const known = journal.tickets.get(key);
    if (known === undefined || retry.includes(key)) continue;
    const advice = `look for the ticket of ${key} in the tracker`;
    if (!recovery) return stop(`${advice}; only if there is none, run again with ${key} in retry`, key);
    if (known !== "intended")
      return stop(`${advice}; a created ticket is missing from search`, key, { action: "repair" });
    const previous = journal.attempts.get(key) ?? newAttempt();
    if (previous.token === recovery.confirmedAbsent) {
      mayReplay.add(key);
      continue;
    }
    if (previous.notSent && previous.refusals < 3) continue;
    if (!previous.notSent && !previous.replayed) {
      const now = recovery.now();
      const observed =
        previous.lastSearch === undefined || now - previous.lastSearch >= MINUTE
          ? { ...previous, firstSearch: previous.firstSearch ?? now, lastSearch: now, searches: previous.searches + 1 }
          : previous;
      if (observed.searches < 3 || now - (observed.firstSearch ?? now) < 5 * MINUTE) {
        journal.attempts.set(key, observed);
        if (!(await writeJournal(journalFile, planId, journal))) return stop(unwritten, key);
        return stop(`${advice}; waiting for repeated complete searches`, key, { action: "search" });
      }
      mayReplay.add(key);
      continue;
    }
    const reason = previous.notSent ? "three attempts were refused before dispatch" : advice;
    return stop(reason, key, { action: "confirm_absent", attempt: previous.token });
  }

  let stateId: string | undefined;
  if (missing.length > 0) {
    const states = await source.listWorkflowStates(teamId);
    if (!states.ok)
      return stop(
        `read the team's states again (${because(states.error)})`,
        undefined,
        recovery && { action: "search" },
      );
    stateId = states.value.find(({ category }) => category === "backlog")?.id;
    if (stateId === undefined) return stop("add a backlog state to the team in Linear, then run again");
  }

  // Found tickets are remembered too: a later search may not show one of them.
  let changed = false;
  for (const { key, issueId } of created.values()) {
    if (journal.tickets.get(key) === issueId) continue;
    journal.tickets.set(key, issueId);
    journal.attempts.delete(key);
    changed = true;
  }
  if (changed && !(await writeJournal(journalFile, planId, journal))) return stop(unwritten);

  for (const plan of missing) {
    const { ticket, markerKey } = plan;
    const { key } = ticket;
    const rendered = render(ticket, stateId);
    if (!rendered.ok) return refused(key, rendered.error);
    if (mayReplay.has(key)) {
      const latest = await listPlanned(source, teamId, markerKey);
      if ("problem" in latest)
        return stop(`read the ticket of ${key} again (${latest.problem})`, key, { action: "search" });
      const [issue, second] = latest.issues.filter(({ description }) => hasMarker(description, markerKey));
      if (second !== undefined)
        return stop(`two tickets have the key ${key}; remove the marker line from all but one, then run again`, key);
      if (issue !== undefined) {
        const { id: issueId, identifier } = issue;
        if (conflictsWith(key, issueId))
          return stop(
            `another ticket (${identifier}) has the marker of ${key}; remove the marker line from it, then run again`,
            key,
          );
        created.set(key, { key, issueId, identifier, differs: differences(issue, fieldsOf(plan)) });
        const moved = elsewhere(projectId, key, issue);
        if (moved.length > 0) return misplaced(moved, key);
        journal.tickets.set(key, issueId);
        journal.attempts.delete(key);
        if (!(await writeJournal(journalFile, planId, journal))) return stop(unwritten, key);
        continue;
      }
    }
    const previous = journal.attempts.get(key);
    const clientId =
      previous?.clientId ??
      (recovery && !journal.tickets.has(key) && source.capabilities().clientSuppliedIds ? randomUUID() : undefined);
    const attempt = {
      ...newAttempt(clientId),
      refusals: previous && previous.token !== recovery?.confirmedAbsent ? previous.refusals : 0,
      replayed: (previous?.replayed ?? false) || mayReplay.has(key) || retry.includes(key),
    };
    journal.tickets.set(key, "intended");
    if (recovery) journal.attempts.set(key, attempt);
    if (!(await writeJournal(journalFile, planId, journal))) return stop(unwritten, key);
    const result = await source.createIssue({ rendered: rendered.value, ...(clientId && { clientIssueId: clientId }) });
    let made: CreatedTicket;
    let first: string;
    let moved: readonly string[] = [];
    if (result.ok) {
      const { issueId, identifier } = result.value;
      // The connector confirms the title and the text of what it created.
      made = { key, issueId, identifier, differs: [] };
      const { title, description } = fieldsOf(plan);
      first = textDigest(title, description);
    } else {
      if (recovery && result.error.notSent) {
        const refusals = attempt.refusals + 1;
        journal.attempts.set(key, { ...attempt, notSent: true, refusals });
        if (!(await writeJournal(journalFile, planId, journal))) return stop(unwritten, key);
        return stop(
          because(result.error),
          key,
          refusals < 3 ? { action: "retry" } : { action: "confirm_absent", attempt: attempt.token },
        );
      }
      // The tracker may have rewritten the text, so that only the marker still shows that the ticket is there.
      const found =
        recovery || result.error.kind === "ambiguous_uncertain"
          ? await listPlanned(source, teamId, markerPrefix)
          : undefined;
      const [issue, second] =
        found === undefined || "problem" in found
          ? []
          : found.issues.filter(({ description }) => hasMarker(description, markerKey));
      if (issue === undefined || second !== undefined) {
        const advice = recovery
          ? `could not confirm creation of ${key}`
          : `look for the ticket of ${key} in Linear and run again; if there is none, add ${key} to retry`;
        return stop(
          `${advice} (${because(result.error)})` +
            (recovery && found && "problem" in found ? `; search failed (${found.problem})` : ""),
          key,
          recovery &&
            (second !== undefined
              ? { action: "repair" }
              : attempt.replayed
                ? { action: "confirm_absent", attempt: attempt.token }
                : { action: "search" }),
        );
      }
      const { id: issueId, identifier } = issue;
      made = { key, issueId, identifier, differs: differences(issue, fieldsOf(plan)) };
      first = textDigest(issue.title, issue.description);
      // The list is new, so every ticket of the plan in it is checked again, not only this one.
      moved = planned.flatMap((other) =>
        found === undefined || "problem" in found
          ? []
          : found.issues
              .filter(({ description }) => hasMarker(description, other.markerKey))
              .flatMap((listedIssue) => elsewhere(projectId, other.ticket.key, listedIssue)),
      );
    }
    if (conflictsWith(key, made.issueId)) {
      return stop(
        `another ticket (${made.identifier}) has the marker of ${key}; remove the marker line from it, then run again`,
        key,
      );
    }
    created.set(key, made);
    const { issueId } = made;
    journal.tickets.set(key, issueId);
    journal.texts.set(key, first);
    journal.attempts.delete(key);
    if (!(await writeJournal(journalFile, planId, journal))) return stop(unwritten, key);
    if (moved.length > 0) return misplaced(moved, key);
  }
  const texts = new Map<string, PlannedText>();
  for (const plan of planned) {
    const { key } = plan.ticket;
    const { title, description } = fieldsOf(plan);
    const first = journal.texts.get(key);
    texts.set(key, { title, description, ...(first === undefined ? {} : { first }) });
  }
  return { ok: true, created: inListOrder(), texts };
}
