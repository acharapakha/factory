// Strict decoders for Linear's tool results. Every object must hold exactly the fields that were asked for.

import { WORKFLOW_STATE_CATEGORIES, type WorkflowStateCategory } from "@acharapakha/factory-ports/work-source";
import { malformed } from "./fault.ts";
import { isRecord } from "./stream.ts";

type Decode<T> = (value: unknown, at: string) => T;
type Shape<S extends Record<string, Decode<unknown>>> = { readonly [K in keyof S]: ReturnType<S[K]> };

const wrong = (at: string) => malformed(`unexpected value at ${at}`);

const text: Decode<string> = (value, at) => {
  if (typeof value !== "string") throw wrong(at);
  return value;
};
const flag: Decode<boolean> = (value, at) => {
  if (typeof value !== "boolean") throw wrong(at);
  return value;
};
const time: Decode<number> = (value, at) => {
  const ms = Date.parse(text(value, at));
  if (!Number.isFinite(ms)) throw wrong(at);
  return ms;
};
const count: Decode<number> = (value, at) => {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) throw wrong(at);
  return value;
};
const anyRecord: Decode<true> = (value, at) => {
  if (!isRecord(value)) throw wrong(at);
  return true;
};
const exactly =
  <const T extends string>(...options: readonly T[]): Decode<T> =>
  (value, at) => {
    const found = options.find((option) => option === value);
    if (found === undefined) throw wrong(at);
    return found;
  };
const nullable =
  <T>(decode: Decode<T>): Decode<T | null> =>
  (value, at) =>
    value === null ? null : decode(value, at);
/** A field that Linear leaves out in some answers. */
const optional = <T>(decode: Decode<T>): Decode<T | undefined> =>
  Object.assign((value: unknown, at: string) => (value === undefined ? undefined : decode(value, at)), {
    optional: true,
  });
const array =
  <T>(decode: Decode<T>): Decode<readonly T[]> =>
  (value, at) => {
    if (!Array.isArray(value)) throw wrong(at);
    return value.map((item: unknown, index) => decode(item, `${at}[${index}]`));
  };
const object =
  <S extends Record<string, Decode<unknown>>>(shape: S): Decode<Shape<S>> =>
  (value, at) => {
    if (!isRecord(value)) throw wrong(at);
    // The unknown name comes from outside, so only the place is reported.
    if (!Object.keys(value).every((key) => Object.hasOwn(shape, key))) throw malformed(`unexpected field in ${at}`);
    const decoded = Object.entries(shape).map(([key, decode]) => {
      if (!Object.hasOwn(value, key) && !("optional" in decode)) throw malformed(`missing field ${at}.${key}`);
      return [key, decode(value[key], `${at}.${key}`)];
    });
    return Object.fromEntries(decoded);
  };

const PAGE = object({ offset: count, count, totalCount: optional(count), hasMore: flag });
/** A page must agree with itself: an item that is left out or given twice hides a change or a marker. */
function checkPage(page: ReturnType<typeof PAGE>, items: readonly unknown[], at: string) {
  const ids = items.flatMap((item) => (isRecord(item) && typeof item.id === "string" ? [item.id] : []));
  const end = page.offset + page.count;
  const agrees = page.totalCount === undefined || (page.hasMore ? end < page.totalCount : end === page.totalCount);
  if (page.count !== items.length || new Set(ids).size !== ids.length || !agrees)
    throw malformed(`wrong page at ${at}`);
}
const window =
  <T>(item: Decode<T>) =>
  (value: unknown, at: string) => {
    const decoded = object({ page: PAGE, items: array(item) })(value, at);
    checkPage(decoded.page, decoded.items, at);
    return decoded;
  };
/** A list that the ticket can do without: a cut list is undefined, never a shorter list. */
const wholeOrNone =
  <T>(item: Decode<T>): Decode<readonly T[] | undefined> =>
  (value, at) => {
    const { page, items } = window(item)(value, at);
    return page.hasMore || page.offset !== 0 ? undefined : items;
  };
/** A list that must fit in one page: a cut list is a failure. */
const whole =
  <T>(item: Decode<T>): Decode<readonly T[]> =>
  (value, at) => {
    const items = wholeOrNone(item)(value, at);
    if (items === undefined) throw malformed(`cut list at ${at}`);
    return items;
  };

export const ID = /^[A-Za-z0-9_-]{1,64}$/;
const ticketId: Decode<string> = (value, at) => {
  const id = text(value, at);
  if (!ID.test(id)) throw wrong(at);
  return id;
};
const REF = object({ id: text });
const ROLE = object({ id: text, type: optional(text), role: optional(nullable(text)) });
const PRIORITY = exactly("No priority", "Urgent", "High", "Medium", "Low");
const PRIORITIES = ["No priority", "Urgent", "High", "Medium", "Low"];
export const priorityNumber = (label: ReturnType<typeof PRIORITY>): number => PRIORITIES.indexOf(label);

const LIMIT = 50;
const REF_FIELDS = { select: { id: true } };
const LABEL_FIELDS = { limit: LIMIT, select: { name: true } };
const LABEL = object({ id: text, name: text });
const COMMENT_FIELDS = {
  body: true,
  createdAt: true,
  updatedAt: true,
  author: { select: { role: true } },
  onBehalfOf: REF_FIELDS,
  botActor: true,
};
const COMMENT = {
  id: text,
  body: nullable(text),
  createdAt: time,
  updatedAt: time,
  author: nullable(ROLE),
  onBehalfOf: nullable(REF),
  botActor: nullable(anyRecord),
};
const comments = (offset: number) => ({
  offset,
  limit: LIMIT,
  select: { ...COMMENT_FIELDS, replies: { limit: LIMIT, select: COMMENT_FIELDS } },
});
const COMMENTS = window(object({ ...COMMENT, replies: whole(object(COMMENT)) }));

const SCOPE_FIELDS = { url: true, trashed: true, team: REF_FIELDS };
const SCOPE = { id: text, url: text, trashed: flag, team: REF };
const STATE = object({ id: text, name: text, stateType: text });

export const FACT_FIELDS = {
  ...SCOPE_FIELDS,
  identifier: true,
  statusType: true,
  archivedAt: true,
  updatedAt: true,
  relations: { limit: LIMIT, select: { relationType: true, direction: true, issue: REF_FIELDS } },
};

export const BLOCKER_FIELDS = { url: true, trashed: true, identifier: true, statusType: true };

export const ISSUE_FIELDS = {
  ...SCOPE_FIELDS,
  identifier: true,
  title: true,
  description: true,
  project: REF_FIELDS,
  projectMilestone: REF_FIELDS,
  creator: { select: { role: true } },
  stateHistory: true,
  labels: LABEL_FIELDS,
  priority: true,
  archivedAt: true,
  createdAt: true,
  updatedAt: true,
  relations: FACT_FIELDS.relations,
  comments: comments(0),
};
const ISSUE = {
  ...SCOPE,
  identifier: text,
  title: text,
  description: nullable(text),
  project: nullable(REF),
  projectMilestone: nullable(REF),
  creator: nullable(ROLE),
  stateHistory: array(object({ state: STATE, startedAt: time, endedAt: optional(nullable(time)) })),
  labels: whole(LABEL),
  priority: PRIORITY,
  archivedAt: nullable(time),
  createdAt: time,
  updatedAt: time,
  relations: whole(object({ relationType: text, direction: text, issue: REF })),
  comments: COMMENTS,
};

export const commentFields = (offset: number) => ({ ...SCOPE_FIELDS, comments: comments(offset) });

/** Only when each comment changed, to find the tickets whose comments are worth reading. */
export const COMMENT_TIME_FIELDS = {
  ...SCOPE_FIELDS,
  comments: { limit: LIMIT, select: { updatedAt: true, replies: { limit: LIMIT, select: { updatedAt: true } } } },
};
const COMMENT_TIME = { id: text, updatedAt: time };
const COMMENT_TIMES = { ...SCOPE, comments: window(object({ ...COMMENT_TIME, replies: whole(object(COMMENT_TIME)) })) };

/** What a queue needs of a ticket. The tool gives the state of a related ticket in the same answer. */
export const QUEUE_FIELDS = {
  ...SCOPE_FIELDS,
  identifier: true,
  title: true,
  statusType: true,
  priority: true,
  labels: LABEL_FIELDS,
  createdAt: true,
  updatedAt: true,
  relations: {
    limit: LIMIT,
    select: { relationType: true, direction: true, issue: { select: { identifier: true, statusType: true } } },
  },
};
const QUEUE_TICKET = {
  ...SCOPE,
  id: ticketId,
  identifier: text,
  title: text,
  statusType: text,
  priority: PRIORITY,
  labels: wholeOrNone(LABEL),
  createdAt: time,
  updatedAt: time,
  relations: whole(
    object({
      relationType: text,
      direction: text,
      issue: object({ id: ticketId, identifier: text, statusType: optional(nullable(text)) }),
    }),
  ),
};
/** Only enough to count tickets of the allowed teams. */
export const COUNT_FIELDS = SCOPE_FIELDS;

export const TEAM_SEARCH_FIELDS = { key: true, name: true, url: true };
export const TEAM_FIELDS = { url: true, private: true };
export const TEAM_STATE_FIELDS = { url: true, issueStates: { limit: LIMIT, select: { name: true, stateType: true } } };
export const USER_FIELDS = { role: true, organization: { select: { slug: true } } };
export const MEMBER_FIELDS = { role: true };

const entities = <S extends Record<string, Decode<unknown>>>(type: string, shape: S) => {
  const decode = object({ entities: array(object({ ...shape, type: exactly(type), entityName: exactly(type) })) });
  return (value: unknown) => decode(value, "result").entities;
};
const page = <S extends Record<string, Decode<unknown>>>(shape: S) => {
  const decode = object({ generatedFilter: optional(text), page: PAGE, issues: array(object(shape)) });
  return (value: unknown) => {
    const decoded = decode(value, "result");
    checkPage(decoded.page, decoded.issues, "result");
    return decoded;
  };
};

export const decodeBlockerStates = entities("Issue", {
  id: text,
  url: text,
  trashed: flag,
  identifier: text,
  statusType: text,
});
export const decodeFacts = entities("Issue", {
  ...SCOPE,
  identifier: text,
  statusType: text,
  archivedAt: nullable(time),
  updatedAt: time,
  relations: ISSUE.relations,
});
export const QUEUE_OBSERVATION_FIELDS = { ...SCOPE_FIELDS, statusType: true };
export const decodeQueueObservations = entities("Issue", { ...SCOPE, statusType: text });
export const decodeIssues = entities("Issue", ISSUE);
export const STATUS_FIELDS = { ...SCOPE_FIELDS, archivedAt: true, stateHistory: true };
export const decodeStatus = entities("Issue", {
  ...SCOPE,
  archivedAt: ISSUE.archivedAt,
  stateHistory: ISSUE.stateHistory,
});
export const decodeIssuePage = page(ISSUE);
export const decodeComments = entities("Issue", { ...SCOPE, comments: COMMENTS });
export const decodeCommentTimes = page(COMMENT_TIMES);
export const decodeQueuePage = page(QUEUE_TICKET);
export const decodeCountPage = page(SCOPE);
export const decodeTeams = entities("Team", { id: text, url: text, private: flag });
export const decodeTeamStates = entities("Team", { id: text, url: text, issueStates: whole(STATE) });
export function decodeTeamSearch(value: unknown) {
  const team = object({ id: ticketId, key: text, name: text, url: text });
  // Linear puts the total beside the page here, unlike in its other lists.
  const found = object({ totalCount: optional(count), page: PAGE, teams: array(team) })(value, "result");
  const page = { ...found.page, totalCount: found.totalCount ?? found.page.totalCount };
  checkPage(page, found.teams, "result");
  const inner = found.page.totalCount;
  const totalsDiffer = inner !== undefined && inner !== page.totalCount;
  return { page, teams: found.teams, totalsDiffer };
}
export const decodeMembers = (value: unknown) => {
  const shape = {
    teamId: text,
    totalCount: count,
    page: PAGE,
    members: array(object({ id: text, role: text, owner: flag })),
  };
  const decoded = object(shape)(value, "result");
  checkPage({ ...decoded.page, totalCount: decoded.totalCount }, decoded.members, "result");
  return decoded;
};
export const decodeUser = (value: unknown) =>
  object({ user: object({ id: text, role: text, organization: object({ id: text, slug: text }) }) })(value, "result")
    .user;

const WARNINGS = optional(array(text));
/** The ID of the ticket that a write says it made or changed. */
export const decodeWrittenIssue = (value: unknown) =>
  object({ issue: object({ id: text, title: text, identifier: text }), warnings: WARNINGS })(value, "result").issue.id;
/** The ID of the comment that a write says it made, and the ticket it is on. */
export const decodeWrittenComment = (value: unknown) => {
  const parent = object({ type: exactly("Issue"), id: text });
  return object({ comment: object({ type: exactly("Comment"), id: text, parent }), warnings: WARNINGS })(
    value,
    "result",
  ).comment;
};

export type RawQueueTicket = ReturnType<typeof decodeQueuePage>["issues"][number];
export type RawIssue = ReturnType<typeof decodeIssues>[number] | ReturnType<typeof decodeIssuePage>["issues"][number];
export type RawComments = RawIssue["comments"];

export function category(stateType: string): WorkflowStateCategory {
  const found = WORKFLOW_STATE_CATEGORIES.find((known) => known === stateType);
  if (found === undefined) throw malformed("unknown workflow state category");
  return found;
}
