// Run the service with a synthetic tracker and database, and move its clock minute by minute.
import { readFileSync } from "node:fs";
import { mock } from "node:test";
import { setTimeout as pause, setImmediate as settle } from "node:timers/promises";
import * as auth from "@acharapakha/factory-connectors/client-auth-file";
import * as linear from "@acharapakha/factory-connectors/linear-agent";
import { validateCommandId } from "@acharapakha/factory-contracts";
import { createClient } from "@acharapakha/factory-contracts/sdk";
import { loadPacks } from "@acharapakha/factory-platform/packs";
import * as scan from "@acharapakha/factory-platform/scan";
import * as database from "@acharapakha/factory-platform-db";
import type { QueueTicket, WorkSource } from "@acharapakha/factory-ports/work-source";
import { principal } from "../fixtures/client-sessions.ts";

const first = "11111111-aaaa-4111-8111-111111111111";
const second = "22222222-aaaa-4222-8222-222222222222";
const record = (line: string) => process.stdout.write(`event ${line}\n`);
const mode = process.env.MODE;
const connectorInstanceId = mode === "folder" ? "folder:NOTES" : "linear:agent:org:address";
const teamId = mode === "folder" ? "NOTES" : "team";
const { shippedPacks } = await loadPacks();

mock.timers.enable({ apis: ["setInterval", "Date"], now: Date.parse("2026-01-05T12:00:00Z") });

/** A lower number is more urgent. `EX-9` is what an open dependency waits for. */
const queued = (key: string, priority: number, blocked = false): QueueTicket => ({
  key,
  sourceId: `id-${key}`,
  sourceRevision: "1",
  title: "Secret title",
  url: `https://tracker.example/${key}`,
  category: "unstarted",
  priority,
  createdAtMs: priority,
  dependsOn: blocked ? [{ key: "EX-9", sourceId: "id-EX-9", state: "open" }] : [],
});
let tickets = [queued("EX-2", 3), queued("EX-1", 2)];
const retroMode = mode?.startsWith("retro") === true;
if (retroMode) tickets = [queued("EX-1", 1)];
const past = {
  itemId: "past",
  work: {
    item: { status: "failed", endReason: "spend_limit", route: [] },
    movedAt: new Date(Date.now() - (mode === "retro-no-new-end" ? 24 : 1) * 3_600_000),
    intake: {
      workType: "ticket_without_validation",
      record: {
        sourceObject: { connectorInstanceId, sourceObjectId: "id-EX-0" },
        sourceEvent: { observedAt: new Date(Date.now() - 7_200_000).toISOString() },
      },
      ticket: {
        identifier: "EX-0",
        objective: { labels: { untrusted: true, sensitive: false, uSources: ["past"], sSources: [] } },
      },
    },
  },
};
let retroStarted = mode === "retro-existing" || mode === "retro-no-new-end";
const width = mode === "four" ? 4 : 2;
if (mode === "two" || mode === "four") for (let i = 3; i <= width + 1; i++) tickets.push(queued(`EX-${i}`, 4));
if (mode === "urgent") tickets.push(queued("EX-3", 1));
if (mode === "clashed") tickets = [queued("EX-3", 1), queued("EX-2", 3), { ...queued("EX-1", 3), createdAtMs: 9 }];
if (mode === "blocked") tickets = [queued("EX-1", 1, true), queued("EX-2", 3)];
if (mode === "nothing" || mode === "slow") tickets = [];
// The plan modes: one title asks for a plan, and one only mentions it.
const planned = mode?.startsWith("plan") === true;
const labeled = mode === "labeled";
const refusedLabel = mode === "label-unchecked";
const queueLabels = mode === "queue-labels";
if (queueLabels)
  tickets = [
    { ...queued("EX-1", 1), labels: ["research", "retro", "Secret"] },
    { ...queued("EX-2", 2), labels: ["ticket_without_validation"] },
    { ...queued("EX-3", 3), labels: ["research"] },
  ];
const titleOf = (key: string) => {
  if ((planned && key === "EX-1") || (labeled && key === "EX-2")) return "Plan: Secret";
  return planned ? "A plan: Secret" : "Secret title";
};
if (labeled) tickets.push({ ...queued("EX-3", 1), labels: ["research", "ticket_without_validation", "Secret"] });
tickets = tickets.map((ticket) => ({
  ...ticket,
  title: titleOf(ticket.key),
  ...(labeled && ticket.key !== "EX-3" && { labels: [ticket.key === "EX-1" ? "research" : "retro"] }),
  ...(mode === "broken-label" && ticket.key === "EX-1" && { labels: ["docs"] }),
  ...(refusedLabel && ticket.key === "EX-1" && { labels: ["retro"] }),
}));

const admission = {
  mode: "auto" as "auto" | "manual",
  draining: false,
  maxOpen: planned ? 3 : Math.max(2, tickets.length),
  revision: 1,
};
// In one mode a ticket is at work already, although the tracker still lists it as not started.
const atWork = new Map<string, Map<string, string>>([
  [first, new Map(mode === "urgent" ? [["id-EX-3", "EX-3"]] : [])],
  [second, new Map()],
]);
let agents = 0;
let broken = mode === "failure";
const connectors: Record<string, string> = { "no-tracker": "connector-other", folder: "connector-tickets-folder" };
const connector = connectors[mode ?? ""] ?? "connector-linear";
/** Storage refuses a second automatic try of a delivered ticket. */
let delivered = false;
let submitted = Promise.withResolvers<void>();
const gate = Promise.withResolvers<void>();

/** What the start hands to storage. */
interface Claim {
  readonly source: {
    readonly connectorInstanceId: string;
    readonly sourceObjectId: string;
    readonly ticket: { readonly identifier: string; readonly tracker?: unknown };
    readonly setupDigest: string;
    readonly releaseId: string;
    readonly workType: string;
  };
  readonly blockerIds: readonly string[];
  readonly account: unknown;
  readonly build: (tryNumber: number) => { ok: boolean; error?: string };
}

mock.module("@acharapakha/factory-platform-db", {
  exports: {
    ...database,
    readiness: () => ({ selfCheck: () => true, close() {} }),
    keepReady: () => () => {},
    openRepositories: () => ({
      resolveScope: async (_: unknown, projectId: string) => ({ ok: true, value: { projectId } }),
      close: () => record("closed"),
    }),
    isProjectActive: async () => true,
    isOwner: () => true,
    changeAdmission: async (...args: Parameters<typeof database.changeAdmission>) => {
      const [{ projectId }, { commandId, operationName, originalSchemaId, payload }, resultingRef] = args;
      record(`${operationName} ${JSON.stringify(payload)}`);
      Object.assign(admission, payload);
      const file = "../../../../packages/contracts/fixtures/valid/commands/CommandReceipt/applied.json";
      const { value } = JSON.parse(readFileSync(new URL(file, import.meta.url), "utf8"));
      return { ...value, projectId, commandId, operationName, originalSchemaId, resultingRef };
    },
    readTogether: async ({ projectId }: database.ProjectContext, work: (read: unknown) => unknown) =>
      work({
        automaticPlaces: async () =>
          admission.mode === "manual" || admission.draining
            ? 0
            : Math.min(width, admission.maxOpen) - (atWork.get(projectId)?.size ?? 0) - agents,
        startedWork: async () => {
          if (retroMode) record("retro history");
          if (mode === "retro-empty" || !retroMode) return [];
          if (!retroStarted) return [past];
          return [
            {
              itemId: "retro-item",
              work: {
                intake: {
                  workType: "retro",
                  record: {
                    sourceObject: {
                      connectorInstanceId: "factory-retro",
                      sourceObjectId: mode === "retro-no-new-end" ? "retro-2026-01-04" : "retro-2026-01-05",
                    },
                    sourceEvent: {
                      observedAt: mode === "retro-no-new-end" ? "2026-01-04T23:59:00Z" : "2026-01-05T12:01:00Z",
                    },
                  },
                },
              },
            },
            past,
          ];
        },
        itemTiming: async () => ({ intervals: [], turns: [] }),
        itemAttemptUsage: async () => [],
        returns: async () => [],
        shipRecords: async () => [],
        ticketsAtWork: async () => new Map(atWork.get(projectId)),
        clashedTickets: async () => new Set(mode === "clashed" ? ["id-EX-1"] : []),
      }),
    readProjectSetup: async () => {
      const machine = mode === "retro";
      const profile = { provider: "codex", model: "model", effort: "high" };
      return {
        digest: "setup",
        snapshot: {
          values: {
            "project.bindings.{role}": machine
              ? {
                  lead: { chain: ["machine-lead"] },
                  validator: { chain: ["machine-review"] },
                  researcher: { chain: ["machine-research"] },
                }
              : {},
            ...(machine && {
              "user.model_profiles.{id}": {
                "machine-lead": { ...profile, modelClass: "coding" },
                "machine-review": { ...profile, modelClass: "review" },
                "machine-research": { ...profile, modelClass: "research" },
              },
            }),
            "item.history_soft_limit": 10_000,
          },
        },
        setup: {
          provider: machine ? "any" : "claude",
          profileId: machine ? "main" : "profile",
          workType:
            mode === "broken-work-type" ? "docs" : queueLabels ? "ticket_with_review" : "ticket_without_validation",
          allowedTeamIds: [teamId],
          configuration: { connectors: [{ port: "work-source", connector, connectorInstanceId }] },
        },
      };
    },
    readRuntimeRelease: async () => {
      const adapter = { version: "1", digest: `sha256:${"a".repeat(64)}` };
      return {
        releaseId: "release",
        manifest: {
          profiles:
            mode === "retro"
              ? ["machine-lead", "machine-review", "machine-research"].map((profileId) => ({
                  profileId,
                  provider: "codex",
                  adapter,
                  cli: adapter,
                }))
              : [],
          components: shippedPacks.map(({ packId, digest }) => ({ kind: "work_type_pack", family: packId, digest })),
        },
      };
    },
    readTrackerVersion: async () => 0,
    readCapacityPools: async (_: unknown, id: string) => [
      mode === "retro"
        ? id === "main"
          ? { provider: "any", providerAccountRef: "any-host-login" }
          : { provider: "codex", providerAccountRef: "codex-host-login" }
        : { provider: "claude", providerAccountRef: "account" },
    ],
    submitIntake: async ({ projectId }: database.ProjectContext, { source, blockerIds, account, build }: Claim) => {
      const { sourceObjectId, ticket, setupDigest, releaseId } = source;
      const { identifier } = ticket;
      submitted.resolve();
      record(planned || labeled || refusedLabel ? `submit ${identifier} ${source.workType}` : `submit ${identifier}`);
      if (source.connectorInstanceId === "factory-retro") {
        // Without a runner in this stand-in, a valid retro plan stops only at checkStart's check or profile lookup.
        const start = build(1);
        const expected = mode === "retro" ? "profile_not_checked:machine-research" : "profile_missing:profile";
        if (start.error !== expected) throw new Error(`Invalid retro start plan: ${String(start.error)}`);
        record(
          JSON.stringify({
            connector: source.connectorInstanceId,
            id: sourceObjectId,
            type: source.workType,
            tracker: ticket.tracker ?? null,
            account,
          }),
        );
        if (mode === "retro-refused") return { variant: "refused", reason: "quota_limited" };
        retroStarted = true;
        return { variant: "applied", resultingRef: { id: "retro-item" } };
      }
      if (
        (mode === "plan-unchecked" && source.workType === "research") ||
        (refusedLabel && source.workType === "retro")
      )
        return { variant: "refused", reason: "profile_not_checked:profile" };
      const refused = delivered
        ? [identifier]
        : mode === "earlier"
          ? ["EX-1"]
          : mode === "all-earlier"
            ? ["EX-1", "EX-2"]
            : [];
      if (refused.includes(identifier)) return { variant: "refused", reason: "earlier_try" };
      if (mode === "urgent") record(JSON.stringify({ sourceObjectId, setupDigest, releaseId, blockerIds, account }));
      if (mode === "stop") {
        process.emit("SIGTERM", "SIGTERM");
        await pause(200);
        record("committed");
      }
      atWork.get(projectId)?.set(sourceObjectId, identifier);
      return { variant: "applied", resultingRef: { id: `item-${identifier}` } };
    },
  },
});
mock.module("@acharapakha/factory-platform/scan", {
  exports: { ...scan, openScanner: async () => ({ ok: true, value: { scan: async () => ({ ok: true, value: [] }) } }) },
});
mock.module("@acharapakha/factory-connectors/client-auth-file", {
  exports: {
    ...auth,
    deviceLogins: () => ({
      owner: async () => undefined,
      clientAuth: () => ({ authenticate: async () => ({ ok: true, value: principal("owner") }) }),
    }),
  },
});
const revealText = () => "synthetic@example.com";
const fileSecretStore = () => ({
  get: async () => ({ ok: true, value: { revealText, reveal: () => Buffer.from(revealText()) } }),
});
mock.module("@acharapakha/factory-connectors/secrets-file", { exports: { fileSecretStore } });

const issue = (id: string) => {
  const identifier = id.replace("id-", "");
  return {
    id: `id-${identifier}`,
    identifier,
    teamId,
    archived: false,
    sourceRevision: "1",
    relations: [],
    category: "unstarted" as const,
  };
};
// The first project's tracker is the first one to be opened.
let readers = 0;
mock.module("@acharapakha/factory-connectors/linear-agent", {
  exports: {
    ...linear,
    linearAgentWorkSource: () => {
      const project = ++readers;
      return {
        instanceId: connectorInstanceId,
        dispose: async () => record("disposed"),
        stopReads() {},
        async listQueue() {
          record("queue");
          if (mode === "slow") await gate.promise;
          if (broken && project === 1) return { ok: false, error: { kind: "unavailable" } };
          return {
            ok: true,
            value: { tickets, complete: mode !== "incomplete", backlog: { count: 0, complete: true } },
          };
        },
        getIssueFacts: async (ids: readonly string[]) => ({ ok: true, value: ids.map(issue) }),
        async getIssue(ref: Parameters<WorkSource["getIssue"]>[0]) {
          const facts = issue(ref.kind === "identifier" ? ref.identifier : ref.id);
          const { id, sourceRevision } = facts;
          if (mode === "unreadable" && id === "id-EX-1") return { ok: false, error: { kind: "malformed_payload" } };
          return {
            ok: true,
            value: {
              ...facts,
              title: titleOf(facts.identifier),
              description: "Secret text",
              state: { id: "todo", teamId, name: "To Do", category: "unstarted" },
              labelIds: [],
              priority: 0,
              createdAtMs: 1,
              updatedAtMs: 1,
              authorship: {
                connectorInstanceId,
                objectKind: "issue",
                sourceObjectId: id,
                sourceRevision,
                verdict: "unattributed",
              },
              comments: [],
            },
          };
        },
      };
    },
  },
});

Object.assign(process.env, {
  PGHOST: "unused",
  FACTORY_ACCOUNT_FILE: "/unused/account",
  FACTORY_SECRETS_ROOT: "/unused",
  FACTORY_INSTANCE_ID: "instance",
  FACTORY_API_PORT: "0",
  FACTORY_CLAUDE_PROGRAM: "/unused",
});

async function minutes(count: number) {
  for (let i = 0; i < count; i++) {
    record("minute");
    mock.timers.tick(60_000);
    await settle();
  }
}

/** The owner's command, over HTTP as a client sends it. */
async function switchOn(baseUrl: string) {
  const commandId = "switch-on";
  if (!validateCommandId(commandId)) throw new Error("Invalid command ID");
  await createClient({ baseUrl, token: "synthetic-owner", projectId: first }).setAdmission({
    commandId,
    schemaId: "urn:factory:intake:SetAdmission:1",
    payload: { mode: "auto", maxOpen: 1 },
  });
}

async function play(baseUrl: string) {
  if (queueLabels) {
    const response = await fetch(`${baseUrl}/v1/projects/${first}/tickets`, {
      headers: { Authorization: "Bearer synthetic-owner" },
    });
    record(`queue response ${response.status} ${response.headers.get("Factory-Ticket-Label-Refusals")}`);
    await response.body?.cancel();
  } else if (mode === "switched") {
    Object.assign(admission, { mode: "manual" });
    await minutes(1);
    await switchOn(baseUrl);
    await minutes(1);
  } else if (mode === "closed") {
    mock.timers.tick(59_999);
    await settle();
    admission.mode = "manual";
    await minutes(1);
    Object.assign(admission, { mode: "auto", draining: true });
    await minutes(1);
    Object.assign(admission, { draining: false, maxOpen: 0 });
    await minutes(1);
    admission.maxOpen = 1;
    agents = 1;
    await minutes(1);
    agents = 0;
    await minutes(1);
  } else if (retroMode) {
    await minutes(1);
    if (mode === "retro-refused") tickets = [queued("EX-2", 1)];
    atWork.get(first)?.clear();
    await minutes(5);
  } else if (mode === "nothing" || mode === "all-earlier" || mode === "incomplete") await minutes(11);
  else if (mode === "folder") {
    // The files are read from the disk, which takes longer than a turn of the clock.
    await minutes(1);
    await submitted.promise;
    await settle();
    atWork.get(first)?.clear();
    delivered = true;
    submitted = Promise.withResolvers<void>();
    await minutes(5);
    await submitted.promise;
    await settle();
  } else if (mode === "failure") {
    await minutes(11);
    broken = false;
    await minutes(5);
  } else if (mode === "slow") {
    await minutes(7);
    gate.resolve();
    await settle();
    await minutes(5);
  } else await minutes(1);
  if (mode !== "stop") process.emit("SIGTERM", "SIGTERM");
}

const write = process.stdout.write.bind(process.stdout);
process.stdout.write = ((...args: Parameters<typeof write>) => {
  const [, baseUrl] = /^Listening on (\S+)/.exec(String(args[0])) ?? [];
  if (baseUrl) setImmediate(play, baseUrl);
  return write(...args);
}) as typeof write;
