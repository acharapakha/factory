// Finds what changed in a window, page by page, first tickets and then comments.

import type { PollBatch, PollCursor, PolledChange } from "@acharapakha/factory-ports/work-source";
import type { LinearAgent } from "./agent.ts";
import { COMMENT_TIME_FIELDS, decodeCommentTimes } from "./answers.ts";
import { invalid } from "./fault.ts";
import type { TicketReader } from "./tickets.ts";

const CURSOR = /^\d{1,7}$/;
const SCAN_SIZE = 50;
const OVERLAP_MS = 5_000;

export function skipOf(cursor: string | null | undefined): number {
  if (cursor === null || cursor === undefined) return 0;
  if (!CURSOR.test(cursor)) throw invalid("cursor", "is not one of this connector's cursors");
  return Number(cursor);
}

export async function pollChanges(
  agent: LinearAgent,
  reader: TicketReader,
  teams: readonly string[],
  now: () => number,
  cursor: PollCursor,
): Promise<PollBatch> {
  const { watermarkMs } = cursor;
  if (!Number.isSafeInteger(watermarkMs) || watermarkMs < 0) throw invalid("watermarkMs", "is not a time");
  const window = cursor.inProgress ?? {
    windowStartMs: Math.max(0, watermarkMs - OVERLAP_MS),
    windowEndMs: Math.max(now(), watermarkMs),
    phase: "issues",
    endCursor: null,
  };
  const { windowStartMs, windowEndMs, phase } = window;
  if (![windowStartMs, windowEndMs].every((ms) => Number.isSafeInteger(ms) && ms >= 0)) {
    throw invalid("inProgress", "is not a window");
  }
  const skip = skipOf(window.endCursor);
  const inWindow = (ms: number) => ms >= windowStartMs && ms <= windowEndMs;
  const changes: PolledChange[] = [];
  let next: string | null;

  if (phase === "issues") {
    // Linear filters by day, so the exact window is applied here.
    const updatedAt = { $after: new Date(windowStartMs).toISOString().slice(0, 10) };
    const page = await reader.issuePage(teams, { updatedAt }, skip, true);
    next = page.next;
    for (const issue of page.issues.filter(({ updatedAtMs }) => inWindow(updatedAtMs))) {
      const { id: issueId, updatedAtMs: observedAtMs } = issue;
      changes.push({ kind: "issue", sourceEventId: `poll:issue:${issueId}:${observedAtMs}`, observedAtMs, issue });
    }
  } else {
    // Nothing says that a comment moves its ticket's time, so the comment times of every ticket are read.
    const args = reader.listArguments(teams, {}, skip, SCAN_SIZE, true, COMMENT_TIME_FIELDS);
    const { issues, page } = decodeCommentTimes(await agent.read("ListIssues", args));
    next = reader.nextSkip(page, issues.length, skip);
    for (const { id: issueId, team, comments } of issues.filter(reader.inScope)) {
      const times = comments.items.flatMap((item) => [item, ...item.replies]);
      if (!comments.page.hasMore && !times.some(({ updatedAt }) => inWindow(updatedAt))) continue;
      for (const comment of await reader.commentsOf(issueId)) {
        const { id: commentId, updatedAtMs: observedAtMs } = comment;
        if (!inWindow(observedAtMs)) continue;
        const sourceEventId = `poll:comment:${commentId}:${observedAtMs}` as const;
        changes.push({ kind: "comment", sourceEventId, observedAtMs, issueId, teamId: team.id, comment });
      }
    }
  }
  if (next === null && phase === "comments") {
    return { changes, nextCursor: { watermarkMs: windowEndMs }, windowCompleted: true };
  }
  const nextPhase = next === null ? "comments" : phase;
  const inProgress = { windowStartMs, windowEndMs, phase: nextPhase, endCursor: next } as const;
  return { changes, nextCursor: { watermarkMs, inProgress }, windowCompleted: false };
}
