// What the item operations get from outside: logins, the project's setup and a tracker.
import { expect } from "bun:test";
import { type ClientPrincipal, validateProjectId } from "@acharapakha/factory-contracts";
import {
  type buildWorkItemStart,
  type readQueue,
  type readTicket,
  whyOwnWorkTypeCannotRun,
} from "@acharapakha/factory-features/intake/api";
import { loadOwnWorkTypes } from "@acharapakha/factory-platform/own";
import { loadPacks } from "@acharapakha/factory-platform/packs";
import type { ClientAuth } from "@acharapakha/factory-ports/client-auth";
import { chatOf, principal } from "./client-sessions.ts";

const connectorInstanceId = "tracker:workspace-1";

/** The phone and unverified logins share the owner's actor. Other names identify different people. */
export function clientAuth(projectId: string) {
  const seen = new Set<string>();
  return (credential: string): ClientAuth<ClientPrincipal> => ({
    async authenticate() {
      const owner = principal(`owner-${projectId}`);
      // Withdrawn as soon as its first request has begun.
      if (credential === "token-leaving" || credential === "token-leaving-chat") {
        if (seen.has(credential)) return { ok: false, error: "unauthenticated" };
        seen.add(credential);
        return { ok: true, value: credential === "token-leaving" ? owner : chatOf(owner) };
      }
      if (credential === "token-program") {
        const { channel, ...identity } = owner;
        const actor = {
          ...owner.actor,
          kind: "client",
          actorId: "helper",
          via: "helper",
          onBehalfOf: owner.actor.actorId,
        } as const;
        return { ok: true, value: { ...identity, actor, origin: "connector", verifiedOwnerChannel: false } };
      }
      if (credential === "token-takeover") {
        const delegated = chatOf(owner);
        return {
          ok: true,
          value: { ...delegated, origin: "takeover", actor: { ...delegated.actor, via: "outside-agent" } },
        };
      }
      if (credential === "token-chat") return { ok: true, value: chatOf(owner) };
      if (credential === "token-chat-of-member") return { ok: true, value: chatOf(principal(`member-${projectId}`)) };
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
export async function itemSource(projectId: string, workType = "ticket_without_validation", ownRoot?: string) {
  const packs = await loadPacks();
  const { entries, refused: refusedWorkTypes } = await loadOwnWorkTypes(ownRoot, packs, whyOwnWorkTypeCannotRun);
  const ownWorkTypes = new Set(entries.map(({ definition }) => definition.typeId));
  const workTypes = [...packs.workTypes, ...entries];
  if (!validateProjectId(projectId)) expect.unreachable();
  const asked = new Map<string, number>();
  const project: Parameters<typeof buildWorkItemStart>[0] = {
    projectId,
    connectorInstanceId,
    allowedTeamIds: ["team-1"],
    provider: "claude",
    profileId: "profile-1",
    workType,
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
      if (!(ref.kind === "identifier")) expect.unreachable();
      const { identifier } = ref;
      const times = (asked.get(identifier) ?? 0) + 1;
      asked.set(identifier, times);
      // EX-8 changes text after preview. EX-9 times out at start, then answers with another label.
      if (!(["EX-6", "EX-8", "EX-9"].includes(identifier) || times <= 2))
        expect.unreachable("the ticket was read again");
      if ((identifier === "EX-4" && times === 1) || (identifier === "EX-9" && times === 2))
        return { ok: false, error: { kind: "timeout", operation: "getIssue", timeoutMs: 1 } };
      const id = `id-${identifier === "EX-7" ? "EX-1" : identifier}`;
      return {
        ok: true,
        value: {
          id,
          identifier,
          teamId: "team-1",
          title: identifier === "EX-9" ? "Title".repeat(110) : "Title",
          ...(identifier === "EX-1" && { url: "https://tracker.example/issue/41/original" }),
          ...(identifier === "EX-5" && { url: "https://tracker.example/issue/93/current" }),
          description: identifier === "EX-8" && times > 1 ? "Edited" : "Body",
          state: {
            id: "state",
            teamId: "team-1",
            name: "State",
            category: identifier === "EX-3" ? "completed" : "unstarted",
          },
          labelIds: identifier === "EX-9" && times > 1 ? ["urgent"] : [],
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
          comments: (identifier === "EX-9" ? ["second", "first"] : []).map((body) => ({
            id: body,
            issueId: id,
            body,
            createdAtMs: 1,
            updatedAtMs: 1,
            editedAtMs: null,
            sourceRevision: "rev-1",
            authorship: {
              connectorInstanceId,
              sourceObjectId: body,
              sourceRevision: "rev-1",
              objectKind: "comment" as const,
              verdict: "unattributed" as const,
            },
          })),
          relations: [],
        },
      };
    },
  };
  return { workTypes, shippedPacks: packs.shippedPacks, ownWorkTypes, refusedWorkTypes, project, reader, asked };
}
