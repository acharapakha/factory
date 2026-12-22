// Compares what a write should have left behind with what is in Linear.

import type {
  RenderedWorkSourcePayload,
  WorkSourceIssue,
  WorkSourceProbeConflict,
  WorkSourceProbeQuery,
  WorkSourceProbeResult,
} from "@acharapakha/factory-ports/work-source";
import { invalid, unsupported } from "./fault.ts";
import { hasMarker, sameText } from "./markdown.ts";
import { approved } from "./render.ts";
import { id, type TicketReader } from "./tickets.ts";
import { between, differences } from "./write.ts";

/** Finds out what is there now. Absence is never final: Linear may show a write late. */
export async function probe(
  reader: TicketReader,
  allowedTeamIds: readonly string[],
  now: () => number,
  query: WorkSourceProbeQuery,
): Promise<WorkSourceProbeResult> {
  const absent = (): WorkSourceProbeResult => ({ variant: "absent", authoritative: false, observedAtMs: now() });
  const present = (targetId: string, found?: WorkSourceProbeConflict): WorkSourceProbeResult =>
    found === undefined
      ? { variant: "present_matching", targetId, observedAtMs: now() }
      : { variant: "present_conflicting", targetId, observedAtMs: now(), conflict: found };
  const fieldConflict = (fields: readonly string[]): WorkSourceProbeConflict | undefined =>
    fields.length === 0 ? undefined : { kind: "fields", fields, reason: "the ticket has other values" };
  const forIssue = (rendered: RenderedWorkSourcePayload) => {
    if (rendered.targetRef !== ("issueId" in query ? query.issueId : undefined)) {
      throw invalid("expectedRendered", "is for another ticket");
    }
    return rendered;
  };

  switch (query.kind) {
    case "issue": {
      const wanted = query.expectedRendered && approved(query.expectedRendered, "create_issue");
      const teamId = query.teamId ?? wanted?.teamId;
      if (wanted !== undefined && wanted.teamId !== teamId) throw invalid("expectedRendered", "is for another team");
      const teams = query.teamId === undefined ? allowedTeamIds : [reader.requireTeam(query.teamId)];
      let found: readonly WorkSourceIssue[];
      if (query.mappedExternalId !== undefined) {
        found = [await reader.readIssue({ kind: "id", id: query.mappedExternalId })];
      } else if (query.markerKey !== undefined) {
        found = await reader.findByMarker(query.markerKey, teams);
      } else if (query.clientIssueId !== undefined) {
        throw unsupported("clientSuppliedIds", "Linear's agent tools choose the ID");
      } else {
        throw invalid("query", "needs a ticket ID or a marker");
      }
      const [issue] = found;
      if (issue === undefined) return absent();
      if (found.length > 1) return present(issue.id, fieldConflict(["markerKey"]));
      return present(
        issue.id,
        fieldConflict(differences(issue, { ...wanted, ...(teamId === undefined ? {} : { teamId }) })),
      );
    }
    case "issue_state": {
      const fields =
        query.expectedRendered && approved(forIssue(query.expectedRendered), "update_issue", "update_status");
      const issue = await reader.readIssue({ kind: "id", id: query.issueId });
      const stateId = query.expectedStateId;
      const different = [
        ...differences(issue, fields ?? {}),
        ...differences(issue, stateId === undefined ? {} : { stateId }),
      ];
      return present(issue.id, fieldConflict([...new Set(different)]));
    }
    case "comment": {
      const wanted = query.expectedRendered && approved(forIssue(query.expectedRendered), "comment");
      if (wanted !== undefined && wanted.markerKey !== query.markerKey) {
        throw invalid("expectedRendered", "has another marker");
      }
      const issue = await reader.readIssue({ kind: "id", id: query.issueId });
      const found = issue.comments.filter(({ body }) => hasMarker(body, query.markerKey));
      const [comment] = found;
      if (comment === undefined) return absent();
      if (found.length > 1) return present(comment.id, fieldConflict(["markerKey"]));
      const same = wanted === undefined || sameText(wanted.body, comment.body);
      return present(comment.id, fieldConflict(same ? [] : ["body"]));
    }
    case "blocking_relation": {
      const relatedIssueId = id(query.relatedIssueId, "relatedIssueId");
      if (query.issueId === relatedIssueId) throw invalid("relatedIssueId", "is the same ticket");
      const [issue] = await reader.readIssues({ kind: "id", id: query.issueId }, { kind: "id", id: relatedIssueId });
      if (issue === undefined) return absent();
      const { wanted, other } = between(issue, relatedIssueId);
      if (other !== undefined) {
        const { id: relationId, direction, type: relationType } = other;
        return present(relationId, { kind: "relation", relationId, direction, relationType });
      }
      return wanted === undefined ? absent() : present(wanted.id);
    }
  }
}
