// Run the service with a synthetic tracker and database, and move its clock minute by minute.
import { jest, mock, spyOn } from "bun:test";
import { readFileSync } from "node:fs";
import { setImmediate as settle } from "node:timers/promises";
import * as artifacts from "@acharapakha/factory-connectors/artifacts-fs";
import * as auth from "@acharapakha/factory-connectors/client-auth-file";
import * as linear from "@acharapakha/factory-connectors/linear-agent";
import { validateCommandId } from "@acharapakha/factory-contracts";
import { canonicalJson, digestBytes } from "@acharapakha/factory-contracts/digest";
import { createClient } from "@acharapakha/factory-contracts/sdk";
import { loadPacks } from "@acharapakha/factory-platform/packs";
import * as scan from "@acharapakha/factory-platform/scan";
import * as database from "@acharapakha/factory-platform-db";
import type { QueueTicket, WorkSource } from "@acharapakha/factory-ports/work-source";
import type { serve } from "../../src/bindings/serve.ts";
import { principal } from "../fixtures/client-sessions.ts";
import { baseUrl, serveSdk } from "../fixtures/http.ts";

const first = "11111111-aaaa-4111-8111-111111111111";
const second = "22222222-aaaa-4222-8222-222222222222";
const realArtifacts = { ...artifacts };
const realAuth = { ...auth };
const realLinear = { ...linear };
const realScan = { ...scan };
const realDatabase = { ...database };
const { shippedPacks } = await loadPacks();

// The admission binding retains these functions when it loads.
let currentMode: string;

async function readRuntimeRelease() {
  const adapter = { version: "1", digest: `sha256:${"a".repeat(64)}` };
  return {
    releaseId: "release",
    manifest: {
      profiles:
        currentMode === "retro"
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
}

async function readCapacityPools(_context: database.ProjectContext, id: string) {
  return [
    currentMode === "retro"
      ? id === "main"
        ? { provider: "any", providerAccountRef: "any-host-login" }
        : { provider: "codex", providerAccountRef: "codex-host-login" }
      : { provider: "claude", providerAccountRef: "account" },
  ];
}

export async function playAutoStart(mode: string, env: NodeJS.ProcessEnv) {
  currentMode = mode;
  const events: string[] = [];
  const errors: string[] = [];
  const record = (line: string) => events.push(line);
  const closed = Promise.withResolvers<void>();
  let stop: () => void = () => {
    throw new Error("Shutdown handler is missing");
  };
  const connectorInstanceId = mode === "folder" ? "folder:NOTES" : "linear:agent:org:address";
  const teamId = mode === "folder" ? "NOTES" : "team";
  jest.useFakeTimers({ now: Date.parse("2026-01-05T12:00:00Z") });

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
  const crossTeam = mode === "cross-team-blocker" || mode === "unreadable-blocker" || mode === "stored-blocker";
  const unknownAtList = mode === "unknown-blocker";
  if (crossTeam || unknownAtList)
    tickets = [
      {
        ...queued("EX-1", 1),
        dependsOn: (mode === "unreadable-blocker" ? ["OTHER-8", "OTHER-9"] : ["OTHER-9"]).map((key) => ({
          key,
          sourceId: `id-${key}`,
          state: unknownAtList ? "unknown" : "closed",
        })),
      },
    ];
  const retroMode = mode?.startsWith("retro") === true;
  if (retroMode) tickets = [queued("EX-1", 1)];
  // The last retro is of the day before, and no ticket has ended since.
  const cancelled = mode === "retro-cancelled" || mode === "retro-cancelled-later";
  const yesterday = mode === "retro-no-new-end" || cancelled;
  const onlySensitive = mode.startsWith("retro-sensitive");
  const past = {
    itemId: "past",
    work: {
      item: { status: "failed", endReason: "spend_limit", route: [] },
      movedAt: new Date(Date.now() - (yesterday ? 24 : 1) * 3_600_000),
      intake: {
        workType: "ticket_without_validation",
        record: {
          sourceObject: { connectorInstanceId, sourceObjectId: "id-EX-0" },
          sourceEvent: { observedAt: new Date(Date.now() - 7_200_000).toISOString() },
        },
        ticket: {
          identifier: "EX-0",
          objective: {
            labels: onlySensitive
              ? { untrusted: true, sensitive: true, uSources: ["past"], sSources: ["past"] }
              : { untrusted: true, sensitive: false, uSources: ["past"], sSources: [] },
          },
        },
      },
    },
  };
  let retroStarted = mode === "retro-existing" || yesterday;
  let busyOnce = mode === "retro-sensitive-busy";
  const retryMode = mode === "retro-retry";
  let olderStarted = false;
  const width = mode === "four" ? 4 : mode === "retro-suggestion" || retryMode ? 3 : 2;
  const measurementMode = mode === "retro-measurement";
  const day = 24 * 3_600_000;
  const movedAt = new Date(Date.now());
  const deliveredAt = new Date(Date.now() - 7 * day);
  const suggestion = {
    title: "Shorten checks",
    happened: ["EX-0"],
    cost: "Two runs",
    change: "Reuse checks",
    expect: "One run",
    number: "returns",
    kind: "change",
  };
  const labels = { untrusted: true, sensitive: false, uSources: ["retro-checkpoint"], sSources: [] };
  const reports = ["newer", "older"].map((itemId, index) => {
    const change = mode === "retro-suggestion" || retryMode;
    const suggestions = measurementMode
      ? [suggestion, suggestion, { ...suggestion, number: "tokens" }]
      : change
        ? [suggestion]
        : index === 0
          ? [suggestion, suggestion]
          : [
              { ...suggestion, kind: "setting" },
              { ...suggestion, kind: "factory" },
            ];
    const runId = "run-1";
    const traversalId = "visit";
    const findings = ["```json", JSON.stringify({ version: 1, suggestions }), "```"].join("\n");
    const file = Buffer.from(
      canonicalJson({
        itemId,
        projectId: first,
        kind: "report",
        runId,
        traversalId,
        sourceRevision: "a".repeat(40),
        body: {
          findings,
          references: [{ path: "app.ts", line: 2 }],
          unverified: "No measurements",
          recommendations: "Measure",
          followUps: "Time checks",
        },
      }),
    );
    const resultDigest = digestBytes(file);
    const answer = (number: number, choice: string) => ({
      number,
      choice,
      resultDigest,
      answeredAt: Date.now() - (2 - index) * 1000,
    });
    const answers = measurementMode
      ? [answer(1, "accept"), answer(2, "accept"), answer(3, "accept")]
      : change
        ? [answer(1, "accept")]
        : index === 0
          ? [answer(2, "decline")]
          : [answer(1, "accept"), answer(2, "accept")];
    return { itemId, file, stored: { resultDigest, labels, runId, traversalId }, answers };
  });
  mock.module("@acharapakha/factory-connectors/artifacts-fs", () => ({
    ...realArtifacts,
    fsArtifactStore: () => ({
      get: async (_: string, digest: string) => {
        const report = reports.find(({ stored }) => stored.resultDigest === digest);
        return report && { ok: true, value: report.file };
      },
    }),
  }));
  if (mode === "two" || mode === "four") for (let i = 3; i <= width + 1; i++) tickets.push(queued(`EX-${i}`, 4));
  if (mode === "urgent") tickets.push(queued("EX-3", 1));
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
    maxOpen: width === 3 || planned ? 3 : Math.max(2, tickets.length),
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
      readonly ticket: { readonly identifier: string; readonly tracker?: unknown; readonly objective: unknown };
      readonly setupDigest: string;
      readonly releaseId: string;
      readonly workType: string;
    };
    readonly blockerIds: readonly string[];
    readonly account: unknown;
    readonly build: (tryNumber: number) => { ok: boolean; error?: string };
  }

  mock.module("@acharapakha/factory-platform-db", () => ({
    ...realDatabase,
    readiness: () => ({ selfCheck: () => true, close() {} }),
    keepReady: () => () => {},
    openRepositories: () => ({
      resolveScope: async (_: unknown, projectId: string) => ({ ok: true, value: { projectId } }),
      close: async () => {
        record("closed");
        closed.resolve();
      },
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
        openIntakes: async () =>
          mode === "not-moving" ? [{ itemId: "waiting", ticket: { identifier: "TICKET" } }] : [],
        itemEffects: async () => new Map(),
        waitingForSlot: async () => new Set(),
        missingWorkflows: async () => new Set(),
        standstills: async () => new Map(),
        repairWaits: async () => new Map(),
        providerWaits: async () => new Map(),
        lastReturns: async () => new Map(),
        latestApprovalId: async () => "pending-approval",
        approval: async () => ({ state: { tag: "pending" } }),
        automaticPlaces: async () =>
          admission.mode === "manual" || admission.draining
            ? 0
            : mode === "machine-tickets"
              ? { machinePlaces: atWork.get(projectId)?.size ? 0 : 1 }
              : Math.min(width, admission.maxOpen) - (atWork.get(projectId)?.size ?? 0) - agents,
        retroReports: async () =>
          mode === "retro-suggestion" || mode === "retro-ineligible" || measurementMode || retryMode ? reports : [],
        suggestionTry: async (id: string) => {
          if (retryMode) {
            if (id === "newer.1") return { itemId: "first-try", status: "failed", failed: true, retryable: true };
            if (olderStarted) return { itemId: "suggestion-item", status: null, failed: false, retryable: false };
          }
          if (!measurementMode) return null;
          const number = id.at(-1);
          const status =
            number === "1" ? null : number === "2" ? "failed" : id.startsWith("newer") ? "closed" : "delivered";
          return { itemId: `work-${id}`, status, failed: status === "failed", retryable: false };
        },
        deliveredAt: async () => deliveredAt,
        work: async () =>
          mode === "not-moving"
            ? { item: { status: "running" }, movedAt, runs: [] }
            : { movedAt: new Date(deliveredAt.getTime() + day) },
        startedWork: async () => {
          if (measurementMode)
            return [
              { ...past, work: { ...past.work, movedAt: new Date(deliveredAt.getTime() - day) } },
              { ...past, itemId: "after", work: { ...past.work, movedAt: new Date(deliveredAt.getTime() + day) } },
            ];
          if (retroMode) record("retro history");
          if (mode === "retro-empty" || !retroMode) return [];
          if (!retroStarted) return [past];
          return [
            {
              itemId: "retro-item",
              work: {
                ...(cancelled && { item: { status: "cancelled", endReason: "owner_cancelled", route: [] } }),
                intake: {
                  workType: "retro",
                  record: {
                    sourceObject: {
                      connectorInstanceId: "factory-retro",
                      sourceObjectId: yesterday ? "retro-2026-01-04" : "retro-2026-01-05",
                    },
                    sourceEvent: {
                      observedAt: yesterday ? "2026-01-04T23:59:00Z" : "2026-01-05T12:01:00Z",
                    },
                  },
                },
              },
            },
            past,
          ];
        },
        itemTiming: async () => ({ intervals: [], turns: [] }),
        itemAttemptUsage: async (id: string) =>
          (measurementMode && id === "after") || (mode === "retro-cancelled-later" && id === "retro-item")
            ? [{ counts: { newInputTokens: 3, cachedInputTokens: 0, outputTokens: 0 } }]
            : // A refused turn is on record, but it never reported any use.
              cancelled && id === "retro-item"
              ? [{ counts: null }]
              : [],
        returns: async () => [],
        reviews: async () => [],
        shipRecords: async () => [],
        ticketsAtWork: async () => ({ working: new Map(atWork.get(projectId)), takenOver: new Map() }),
        blockerRefusals: async () =>
          mode === "stored-blocker" ? new Map([["id-OTHER-9", "blocker_unknown"]]) : new Map(),
        // The first ticket's last try failed, the second's never became an item, and the third is at work.
        lastTryStates: async (_tracker: string, [first, second, third]: readonly string[]) =>
          mode === "machine-tickets"
            ? new Map(first === "id-EX-1" ? [[first, "closed"]] : [])
            : new Map([
                [first, "failed"],
                [second, null],
                [third, "running"],
              ]),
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
    readRuntimeRelease,
    readTrackerVersion: async () => 0,
    readCapacityPools,
    submitIntake: async ({ projectId }: database.ProjectContext, { source, blockerIds, account, build }: Claim) => {
      const { sourceObjectId, ticket, setupDigest, releaseId } = source;
      const { identifier } = ticket;
      submitted.resolve();
      record(planned || labeled || refusedLabel ? `submit ${identifier} ${source.workType}` : `submit ${identifier}`);
      if (source.connectorInstanceId === "factory-suggestion") {
        if (identifier === "older.1") olderStarted = true;
        const start = build(retryMode && identifier === "newer.1" ? 2 : 1);
        if (!start.ok && start.error !== "profile_missing:profile")
          throw new Error(`Invalid suggestion start plan: ${String(start.error)}`);
        record(
          JSON.stringify({
            connector: source.connectorInstanceId,
            id: sourceObjectId,
            type: source.workType,
            tracker: ticket.tracker ?? null,
            objective: ticket.objective,
          }),
        );
        return { variant: "applied", resultingRef: { id: "suggestion-item" } };
      }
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
        if (onlySensitive) record(JSON.stringify(ticket.objective));
        if (mode === "retro-refused" || busyOnce) {
          busyOnce = false;
          return { variant: "refused", reason: onlySensitive ? "agent_busy" : "quota_limited" };
        }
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
        stop();
        await settle();
        record("committed");
      }
      atWork.get(projectId)?.set(sourceObjectId, identifier);
      return { variant: "applied", resultingRef: { id: `item-${identifier}` } };
    },
  }));
  mock.module("@acharapakha/factory-platform/scan", () => ({
    ...realScan,
    openScanner: async () => ({ ok: true, value: { scan: async () => ({ ok: true, value: [] }) } }),
  }));
  mock.module("@acharapakha/factory-connectors/client-auth-file", () => ({
    ...realAuth,
    deviceLogins: () => ({
      owner: async () => undefined,
      clientAuth: () => ({ authenticate: async () => ({ ok: true, value: principal("owner") }) }),
    }),
  }));
  const revealText = () => "synthetic@example.com";
  const fileSecretStore = () => ({
    get: async () => ({ ok: true, value: { revealText, reveal: () => Buffer.from(revealText()) } }),
  });
  mock.module("@acharapakha/factory-connectors/secrets-file", () => ({ fileSecretStore }));

  const issue = (id: string) => {
    const identifier = id.replace("id-", "");
    return {
      id: `id-${identifier}`,
      identifier,
      teamId,
      archived: false,
      sourceRevision: "1",
      relations: crossTeam
        ? (tickets[0]?.dependsOn ?? []).map(({ key }) => ({
            id: `dependency-${key}`,
            direction: "inverse" as const,
            type: "blocks" as const,
            issueId: `id-${key}`,
            relatedIssueId: "id-EX-1",
          }))
        : [],
      category: "unstarted" as const,
    };
  };
  // The first project's tracker is the first one to be opened.
  let readers = 0;
  mock.module("@acharapakha/factory-connectors/linear-agent", () => ({
    ...realLinear,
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
        getIssueFacts: async (ids: readonly string[]) => ({
          ok: true,
          value: ids.filter((id) => !crossTeam || id !== "id-OTHER-9").map(issue),
        }),
        ...(crossTeam && {
          getBlockerStates: async () => ({
            ok: true,
            value: mode === "unreadable-blocker" ? [] : [{ id: "id-OTHER-9", identifier: "OTHER-9", completed: true }],
          }),
        }),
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
  }));

  async function minutes(count: number) {
    for (let i = 0; i < count; i++) {
      record("minute");
      jest.advanceTimersByTime(60_000);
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
    if (mode === "unreadable-blocker" || mode === "stored-blocker" || unknownAtList) {
      const client = createClient({ baseUrl, token: "synthetic-owner", projectId: first });
      let readiness: string | undefined;
      const { answer } = await client.getTicketQueue(
        { refresh: "now" },
        {
          onTicketReadiness: (codes) => {
            readiness = codes;
          },
        },
      );
      const ticket = answer?.list.tickets[0];
      record(JSON.stringify({ ready: ticket?.ready, dependsOn: ticket?.dependsOn, readiness }));
      if (mode === "unreadable-blocker") await minutes(1);
    } else if (queueLabels) {
      const response = await fetch(`${baseUrl}/v1/projects/${first}/tickets`, {
        headers: { Authorization: "Bearer synthetic-owner" },
      });
      const header = (name: string) => response.headers.get(`Factory-Ticket-${name}`);
      record(`queue response ${response.status} ${header("Label-Refusals")} ${header("Ended-Tries")}`);
      await response.body?.cancel();
    } else if (mode === "not-moving") {
      admission.mode = "manual";
      await minutes(91);
    } else if (mode === "switched") {
      Object.assign(admission, { mode: "manual" });
      await minutes(1);
      await switchOn(baseUrl);
      await minutes(1);
    } else if (mode === "machine-tickets") {
      await minutes(5);
      if (atWork.get(first)?.delete("id-EX-1")) record("ended EX-1");
      tickets = tickets.filter(({ key }) => key !== "EX-1");
      await minutes(1);
      // The tracker can still list a ticket whose earlier try ended.
      tickets.push(queued("EX-1", 2));
      await minutes(5);
    } else if (mode === "closed") {
      jest.advanceTimersByTime(59_999);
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
    } else if (measurementMode) {
      const client = createClient({ baseUrl, token: "synthetic-owner", projectId: first });
      for (const { id, state, itemId, measurement } of (await client.listSuggestionWork()).suggestions)
        record(JSON.stringify({ id, state, itemId, measurement }));
    } else if (mode === "retro-suggestion" || mode === "retro-ineligible") {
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
  }

  const outside = {
    async listen({ host, port: _port, headersTimeout: _timeout, ...options }, bindings) {
      serveSdk(options, bindings);
      jest.setSystemTime(new Date("2026-01-05T12:00:00Z"));
      return {
        address: () => ({ address: host, family: "IPv4", port: 8080 }),
        close(done) {
          done();
        },
        closeIdleConnections() {},
        closeAllConnections() {},
      };
    },
  } satisfies NonNullable<Parameters<typeof serve>[1]>;

  const recordError = (text: string) => {
    if (text.includes("Not moving since")) record("not moving");
    if (text.includes("waiting for the current ticket")) record("waiting for the machine");
    return errors.push(text);
  };
  const stderr = spyOn(process.stderr, "write").mockImplementation((chunk) => {
    recordError(String(chunk));
    return true;
  });
  try {
    const { serve } = await import("../../src/bindings/serve.ts");
    await serve(
      {
        PGHOST: "unused",
        FACTORY_ACCOUNT_FILE: "/unused/account",
        FACTORY_SECRETS_ROOT: "/unused",
        FACTORY_INSTANCE_ID: "instance",
        FACTORY_API_PORT: "0",
        FACTORY_CLAUDE_PROGRAM: "/unused",
        ...env,
      },
      outside,
      {
        out() {},
        err: recordError,
        onSignal(_signal, handler) {
          stop = handler;
        },
      },
    );
    await play(baseUrl);
    stop();
    await closed.promise;
    return { events, stderr: errors.join("") };
  } finally {
    stderr.mockRestore();
    jest.useRealTimers();
  }
}
