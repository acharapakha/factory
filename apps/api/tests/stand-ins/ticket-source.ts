// A stand-in for the ticket tracker: the tickets are in one JSON file of the test, read again for every question, so
// a test can change a ticket while the service runs. It only answers reads of one ticket.

import { readFileSync } from "node:fs";
import type {
  ObjectAuthorshipEvidence,
  WorkflowStateCategory,
  WorkSource,
} from "@acharapakha/factory-ports/work-source";

export interface FileTicket {
  readonly identifier: string;
  readonly teamId: string;
  readonly title: string;
  readonly description: string;
  readonly comments?: readonly string[];
  /** Default: a ticket nobody has started. */
  readonly state?: WorkflowStateCategory;
}

export function fileTicketSource(
  file: string,
  connectorInstanceId: string,
): Pick<WorkSource, "getIssue" | "health" | "listQueue"> {
  const written = (objectKind: "issue" | "comment", sourceObjectId: string): ObjectAuthorshipEvidence => ({
    connectorInstanceId,
    objectKind,
    sourceObjectId,
    sourceRevision: "1",
    verdict: "unattributed",
    unattributedReason: "missing_actor",
  });
  return {
    health: async () => ({ status: "ok", workspaceId: "organization", actorId: "owner", actorKind: "service" }),
    async listQueue() {
      return { ok: false, error: { kind: "unsupported", capability: "listQueue", reason: "one ticket at a time" } };
    },
    async getIssue(ref) {
      const tickets: readonly FileTicket[] = JSON.parse(readFileSync(file, "utf8"));
      const wanted = ref.kind === "id" ? ref.id : `ticket-${ref.identifier}`;
      const ticket = tickets.find(({ identifier }) => `ticket-${identifier}` === wanted);
      if (ticket === undefined) return { ok: false, error: { kind: "not_found", resource: "issue", id: wanted } };
      const { identifier, teamId, title, description, comments = [], state = "unstarted" } = ticket;
      const times = { createdAtMs: 1, updatedAtMs: 1, sourceRevision: "1" };
      return {
        ok: true,
        value: {
          id: wanted,
          identifier,
          teamId,
          title,
          description,
          state: { id: state, teamId, name: state, category: state },
          labelIds: [],
          priority: 0,
          archived: false,
          ...times,
          authorship: written("issue", wanted),
          comments: comments.map((body, index) => {
            const id = `${wanted}-comment-${index + 1}`;
            return { id, issueId: wanted, body, editedAtMs: null, ...times, authorship: written("comment", id) };
          }),
          relations: [],
        },
      };
    },
  };
}
