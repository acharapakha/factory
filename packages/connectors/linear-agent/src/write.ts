// Look, write once, look again. Writes to one target wait for each other.

import {
  type IssueStatus,
  type RenderedCommentFields,
  type RenderedCreateIssueFields,
  type RenderedUpdateIssueFields,
  UUID_V4,
  type WorkSourceError,
  type WorkSourceIssue,
} from "@acharapakha/factory-ports/work-source";
import type { Arguments, LinearAgent, WriteTool } from "./agent.ts";
import { decodeWrittenComment, decodeWrittenIssue } from "./answers.ts";
import { Fault, invalid, notFound, unsupported } from "./fault.ts";
import { canonical } from "./gate.ts";
import { hasMarker, sameText } from "./markdown.ts";
import { unavailable } from "./stream.ts";
import { id, type TicketReader } from "./tickets.ts";

type Wanted = Partial<Omit<RenderedCreateIssueFields, "kind" | "milestoneId">> & { milestoneId?: string | null };
const conflict = (resource: "issue" | "relation", message: string) =>
  new Fault({ kind: "conflict", resource, message });
const unclear = (operation: string, reason: string) => new Fault({ kind: "ambiguous_uncertain", operation, reason });

/** Names the wanted fields that the ticket does not have. */
export function differences(issue: WorkSourceIssue, wanted: Wanted): string[] {
  const sorted = (ids: readonly string[]) => ids.toSorted().join();
  const same: Readonly<Record<string, boolean>> = {
    teamId: wanted.teamId === undefined || issue.teamId === wanted.teamId,
    title: wanted.title === undefined || issue.title.trim() === wanted.title.trim(),
    description: wanted.description === undefined || sameText(issue.description, wanted.description),
    stateId: wanted.stateId === undefined || issue.state.id === wanted.stateId,
    labelIds: wanted.labelIds === undefined || sorted(issue.labelIds) === sorted(wanted.labelIds),
    milestoneId: wanted.milestoneId === undefined || (issue.milestoneId ?? null) === wanted.milestoneId,
    priority: wanted.priority === undefined || issue.priority === wanted.priority,
    projectId: wanted.projectId === undefined || issue.projectId === wanted.projectId,
  };
  return Object.keys(same).filter((field) => same[field] === false);
}

/** Classify the edges between two tickets for a blocking write. */
export function between(issue: Pick<WorkSourceIssue, "id" | "relations">, relatedIssueId: string) {
  const all = issue.relations.filter(
    (edge) => edge.type !== "related" && [edge.issueId, edge.relatedIssueId].includes(relatedIssueId),
  );
  const isWanted = (edge: (typeof all)[number]) =>
    edge.type === "blocks" && edge.issueId === issue.id && edge.relatedIssueId === relatedIssueId;
  return { wanted: all.find(isWanted), other: all.find((edge) => !isWanted(edge)) };
}

const receiptOf = (issue: WorkSourceIssue) => ({
  issueId: issue.id,
  identifier: issue.identifier,
  teamId: issue.teamId,
  sourceRevision: issue.sourceRevision,
  updatedAtMs: issue.updatedAtMs,
});

interface Step<T, S> {
  readonly operation: string;
  /** What must not be written by two calls at the same time. */
  readonly targets: readonly string[];
  /** Returns the receipt when the wanted state is there. */
  readonly look: () => Promise<{ readonly receipt?: T; readonly seen: S }>;
  readonly dispatch: (seen: S) => readonly [WriteTool, Arguments];
  /** Whether Linear's answer to the write names what the second look found. */
  readonly names: (answer: unknown, receipt: T) => boolean;
}

/** Gives equal requests that are under way at the same time one run and one outcome, also an unclear one. */
function shared<A extends readonly unknown[], T>(work: (...args: A) => Promise<T>): (...args: A) => Promise<T> {
  const running = new Map<string, Promise<T>>();
  return (...args) => {
    const key = canonical(args);
    const run = running.get(key) ?? work(...args).finally(() => running.delete(key));
    running.set(key, run);
    return run;
  };
}

export function ticketWriter(agent: LinearAgent, reader: TicketReader) {
  const turns = new Map<string, Promise<unknown>>();

  /** Starts the work when all earlier work on the same targets has ended. */
  function inTurn<T>(targets: readonly string[], work: () => Promise<T>): Promise<T> {
    const turn = Promise.allSettled(targets.map((target) => turns.get(target))).then(work);
    for (const target of targets) turns.set(target, turn);
    const leave = () => {
      for (const target of targets) if (turns.get(target) === turn) turns.delete(target);
    };
    turn.then(leave, leave);
    return turn;
  }

  /** Whatever is unclear once the write may have been sent is ambiguous, and is never sent again. */
  const writeOnce = <T, S>({ operation, targets, look, dispatch, names }: Step<T, S>): Promise<T> =>
    inTurn(targets, async () => {
      const before = await look().catch((error: unknown) => {
        if (!(error instanceof Fault)) throw error;
        const refusal =
          error.error.kind === "malformed_payload"
            ? unclear(operation, "the state before the write is unclear; nothing was sent")
            : error;
        if (operation === "createIssue") throw new Fault({ ...refusal.error, notSent: true });
        throw refusal;
      });
      if (before.receipt !== undefined) return before.receipt;
      const [tool, args] = dispatch(before.seen);
      let confirmed = false;
      let dispatched = false;
      let after: { readonly receipt?: T };
      try {
        const answer = await agent.write(tool, args);
        dispatched = true;
        after = await look();
        confirmed = after.receipt !== undefined && names(answer, after.receipt);
      } catch (error) {
        if (!dispatched && error instanceof Fault && error.error.notSent) throw error;
        const detail =
          error instanceof Fault
            ? "reason" in error.error
              ? `${error.error.kind}: ${error.error.reason}`
              : error.error.kind
            : "unknown";
        throw unclear(operation, `the write could have been sent without confirmation: ${detail}`);
      }
      if (after.receipt === undefined || !confirmed) {
        throw unclear(operation, "the write was sent and its effect was not found");
      }
      return after.receipt;
    });
  const namesIssue = (answer: unknown, receipt: { readonly issueId: string }) =>
    decodeWrittenIssue(answer) === receipt.issueId;

  function requireMarker(markerKey: string | undefined): string {
    if (markerKey !== undefined) return markerKey;
    throw invalid("markerKey", "is needed: without it a lost write cannot be found again");
  }
  function noClientId(value: string | undefined, field: string) {
    if (value === undefined) return;
    if (!UUID_V4.test(value)) throw invalid(field, "is not a lowercase UUIDv4");
    throw unsupported("clientSuppliedIds", "Linear's agent tools choose the ID");
  }

  const changeIssue = (
    ...[operation, issueId, wanted, sourceRevision]:
      | [operation: "updateIssue", issueId: string, wanted: Wanted]
      | [operation: "updateIssueStatus", issueId: string, wanted: Wanted, sourceRevision: string | undefined]
  ) =>
    writeOnce({
      operation,
      targets: [id(issueId, "issueId")],
      names: namesIssue,
      async look() {
        const issue = await reader.readIssue({ kind: "id", id: issueId });
        return differences(issue, wanted).length === 0 ? { receipt: receiptOf(issue), seen: issue } : { seen: issue };
      },
      dispatch(issue) {
        if (sourceRevision !== undefined && issue.sourceRevision !== sourceRevision)
          throw conflict("issue", "the ticket has changed since it was read");
        const changed = differences(issue, wanted);
        const { labelIds = issue.labelIds, milestoneId } = wanted;
        const labels = [
          { type: "add", ids: labelIds.filter((label) => !issue.labelIds.includes(label)) },
          { type: "remove", ids: issue.labelIds.filter((label) => !labelIds.includes(label)) },
        ].filter(({ ids }) => ids.length > 0);
        const milestone =
          milestoneId === null || milestoneId === undefined ? null : { id: id(milestoneId, "milestoneId") };
        return [
          "UpdateIssue",
          {
            issue: { id: issueId },
            ...(changed.includes("title") ? { title: wanted.title } : {}),
            ...(changed.includes("description") ? { description: wanted.description } : {}),
            ...(changed.includes("stateId") ? { state: { id: wanted.stateId } } : {}),
            ...(changed.includes("labelIds") ? { labels } : {}),
            ...(changed.includes("milestoneId") ? { milestone } : {}),
            ...(changed.includes("priority") ? { priority: wanted.priority } : {}),
          },
        ];
      },
    });

  return {
    createIssue: shared(async (fields: RenderedCreateIssueFields, clientIssueId?: string) => {
      noClientId(clientIssueId, "clientIssueId");
      const team = reader.requireTeam(fields.teamId);
      const marker = requireMarker(fields.markerKey);
      return writeOnce({
        operation: "createIssue",
        targets: [`${team} ${marker}`],
        names: namesIssue,
        async look() {
          const found = await reader.findByMarker(marker, [team]);
          const [issue] = found;
          if (issue === undefined) return { seen: null };
          const different = found.length > 1 ? ["markerKey"] : differences(issue, fields);
          if (different.length === 0) return { receipt: receiptOf(issue), seen: null };
          throw conflict("issue", `a ticket with this marker differs in ${different.join(", ")}`);
        },
        dispatch: () => [
          "CreateIssue",
          {
            team: { id: team },
            title: fields.title,
            description: fields.description,
            ...(fields.stateId !== undefined ? { state: { id: id(fields.stateId, "stateId") } } : {}),
            ...(fields.labelIds?.length
              ? { labels: fields.labelIds.map((label) => ({ id: id(label, "labelIds") })) }
              : {}),
            ...(fields.milestoneId !== undefined ? { milestone: { id: id(fields.milestoneId, "milestoneId") } } : {}),
            ...(fields.priority !== undefined ? { priority: fields.priority } : {}),
            ...(fields.projectId !== undefined ? { project: { id: id(fields.projectId, "projectId") } } : {}),
          },
        ],
      });
    }),

    updateIssue: shared(async ({ kind: _kind, issueId, markerKey: _marker, ...wanted }: RenderedUpdateIssueFields) => {
      if (Object.keys(wanted).length === 0) throw invalid("rendered", "changes nothing");
      for (const label of wanted.labelIds ?? []) id(label, "labelIds");
      return changeIssue("updateIssue", issueId, wanted);
    }),

    updateIssueStatus: shared(async (issueId: string, stateId: string, revision?: string) =>
      changeIssue("updateIssueStatus", issueId, { stateId: id(stateId, "stateId") }, revision),
    ),

    // Let the durable claim decide on the last read inside the ticket's turn. A lost reply still needs a read.
    syncIssueStatus: (
      issueId: string,
      claim: (current: IssueStatus) => Promise<string | undefined>,
      writeFailed?: (error: WorkSourceError) => void,
    ) =>
      inTurn([id(issueId, "issueId")], async () => {
        const before = await reader.readStatus(issueId);
        const stateId = await claim(before);
        if (stateId === undefined) return;
        if (before.archived || before.stateId === stateId) return before;
        const args = { issue: { id: issueId }, state: { id: id(stateId, "stateId") } };
        await agent.write("UpdateIssue", args, "claimed").catch((error: unknown) => {
          writeFailed?.(error instanceof Fault ? error.error : unavailable("the status write failed").error);
        });
        return reader.readStatus(issueId, "claimed");
      }),

    createComment: shared(async (fields: RenderedCommentFields) => {
      const marker = requireMarker(fields.markerKey);
      const issueId = id(fields.issueId, "issueId");
      return writeOnce({
        operation: "createComment",
        targets: [`${issueId} ${marker}`],
        names(answer, receipt: { commentId: string; issueId: string; sourceRevision: string; updatedAtMs: number }) {
          const comment = decodeWrittenComment(answer);
          return comment.id === receipt.commentId && comment.parent.id === issueId;
        },
        async look() {
          const issue = await reader.readIssue({ kind: "id", id: issueId });
          const found = issue.comments.filter(({ body }) => hasMarker(body, marker));
          const [comment] = found;
          if (comment === undefined) return { seen: null };
          if (found.length > 1 || !sameText(comment.body, fields.body)) {
            throw conflict("issue", "another comment has this marker");
          }
          const { id: commentId, sourceRevision, updatedAtMs } = comment;
          return { receipt: { commentId, issueId, sourceRevision, updatedAtMs }, seen: null };
        },
        dispatch: () => ["PostComment", { body: fields.body, target: { type: "Issue", id: issueId } }],
      });
    }),

    createRelation: shared(async (issueId: string, relatedIssueId: string, clientRelationId?: string) => {
      const targets = [id(issueId, "issueId"), id(relatedIssueId, "relatedIssueId")];
      if (issueId === relatedIssueId) throw invalid("relatedIssueId", "is the same ticket");
      noClientId(clientRelationId, "clientRelationId");
      return writeOnce({
        operation: "createBlockingRelation",
        targets,
        names: namesIssue,
        async look() {
          const issue = (await reader.readFacts([issueId, relatedIssueId])).find(({ id }) => id === issueId);
          if (issue === undefined) throw notFound("issue", issueId);
          const { wanted, other } = between(issue, relatedIssueId);
          if (other !== undefined) throw conflict("relation", "the tickets are already related in another way");
          if (wanted === undefined) return { seen: null };
          const receipt = { relationId: wanted.id, issueId, relatedIssueId, relationType: "blocks" as const };
          return { receipt, seen: null };
        },
        dispatch: () => ["UpdateIssue", { issue: { id: issueId }, issueRelations: [{ isBlocking: relatedIssueId }] }],
      });
    }),
  };
}
