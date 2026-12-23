// A stand-in for the ticket tracker: the tickets are in one JSON file of the test, read again for every question, so
// a test can change a ticket while the service runs. It answers reads of one ticket and lists the open ones.

import { readFileSync } from "node:fs";
import type {
  ObjectAuthorshipEvidence,
  QueueDependencyState,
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
  /** The tickets that must be closed first. One that is not in the file has an unknown state. */
  readonly dependsOn?: readonly string[];
}

const stateOf = (ticket: FileTicket | undefined): QueueDependencyState => {
  if (ticket === undefined || ticket.state === "duplicate") return "unknown";
  if (ticket.state === "canceled") return "cancelled";
  return ticket.state === "completed" ? "closed" : "open";
};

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
  const read = (): readonly FileTicket[] => JSON.parse(readFileSync(file, "utf8"));
  return {
    health: async () => ({ status: "ok", workspaceId: "organization", actorId: "owner", actorKind: "service" }),
    async listQueue() {
      const all = read();
      const tickets = all.flatMap(({ identifier: key, title, state: category = "unstarted", dependsOn = [] }) =>
        category === "unstarted" || category === "started"
          ? [
              {
                key,
                title,
                url: `https://tracker.example/${key}`,
                category,
                priority: 0,
                createdAtMs: 1,
                dependsOn: dependsOn.map((other) => ({
                  key: other,
                  state: stateOf(all.find(({ identifier }) => identifier === other)),
                })),
              },
            ]
          : [],
      );
      const count = all.filter(({ state }) => state === "triage" || state === "backlog").length;
      return { ok: true, value: { tickets, complete: true, backlog: { count, complete: true } } };
    },
    async getIssue(ref) {
      const wanted = ref.kind === "id" ? ref.id : `ticket-${ref.identifier}`;
      const ticket = read().find(({ identifier }) => `ticket-${identifier}` === wanted);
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
