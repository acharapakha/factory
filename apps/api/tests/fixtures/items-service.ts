// What the item operations get from outside: logins, the project's setup and a tracker.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { type ClientPrincipal, validateProjectId, validateWorkTypePackEntry } from "@acharapakha/factory-contracts";
import type { buildWorkItemStart, readQueue, readTicket } from "@acharapakha/factory-features/intake/api";
import type { ClientAuth } from "@acharapakha/factory-ports/client-auth";
import { parse } from "yaml";
import { principal } from "./client-sessions.ts";

const file = new URL("../../../../packages/packs/pack-ticket/work-types/ticket-first.yaml", import.meta.url);
const connectorInstanceId = "tracker:workspace-1";

/** The phone and unverified logins share the owner's actor. Other names identify different people. */
export function clientAuth(projectId: string) {
  return (credential: string): ClientAuth<ClientPrincipal> => ({
    async authenticate() {
      const owner = principal(`owner-${projectId}`);
      if (credential === "token-phone" && owner.verifiedOwnerChannel)
        return { ok: true, value: { ...owner, channel: "ios", clientId: "phone", sessionId: "mobile" } };
      if (credential === "token-unverified") {
        const { channel, ...identity } = owner;
        return { ok: true, value: { ...identity, verifiedOwnerChannel: false } };
      }
      return { ok: true, value: principal(`${credential.slice("token-".length)}-${projectId}`) };
    },
  });
}

/** The tracker answers twice for each ticket, so a third read fails its test. `EX-3` is closed, and `EX-4` times out at first. */
export function itemSource(projectId: string) {
  const workType: unknown = parse(readFileSync(file, "utf8"));
  assert.ok(validateWorkTypePackEntry(workType) && validateProjectId(projectId));
  const asked = new Map<string, number>();
  const project: Parameters<typeof buildWorkItemStart>[0] = {
    projectId,
    connectorInstanceId,
    allowedTeamIds: ["team-1"],
    provider: "claude",
    profileId: "profile-1",
    workType: workType.definition.typeId,
    riskRef: "risk-1",
    confidenceThreshold: 1,
    observeWindowMs: 1000,
    values: { "item.history_soft_limit": 10_000 },
  };
  const reader: Parameters<typeof readTicket>[0] & Parameters<typeof readQueue>[0] = {
    async listQueue() {
      const tickets = ["EX-1", "EX-2"].map((key, index) => ({
        key,
        sourceId: `id-${key}`,
        title: "Title",
        url: `https://tracker.example/${key}`,
        priority: 0,
        createdAtMs: index,
        category: "unstarted" as const,
        dependsOn: [],
      }));
      return { ok: true, value: { tickets, complete: true, backlog: { count: 0, complete: true } } };
    },
    async getIssue(ref) {
      assert.ok(ref.kind === "identifier");
      const { identifier } = ref;
      const times = (asked.get(identifier) ?? 0) + 1;
      asked.set(identifier, times);
      assert.ok(times <= 2, "the ticket was read again");
      if (identifier === "EX-4" && times === 1)
        return { ok: false, error: { kind: "timeout", operation: "getIssue", timeoutMs: 1 } };
      const id = `id-${identifier}`;
      return {
        ok: true,
        value: {
          id,
          identifier,
          teamId: "team-1",
          title: "Title",
          description: "Body",
          state: {
            id: "state",
            teamId: "team-1",
            name: "State",
            category: identifier === "EX-3" ? "completed" : "unstarted",
          },
          labelIds: [],
          priority: 0,
          archived: false,
          createdAtMs: 1,
          updatedAtMs: 1,
          sourceRevision: "rev-1",
          authorship: {
            connectorInstanceId,
            sourceObjectId: id,
            sourceRevision: "rev-1",
            objectKind: "issue",
            verdict: "unattributed",
          },
          comments: [],
          relations: [],
        },
      };
    },
  };
  return { workType, project, reader };
}
