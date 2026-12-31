// Run the service with a synthetic tracker and the rows it would find after a restart.
import { jest, mock, spyOn } from "bun:test";
import { tmpdir } from "node:os";
import * as timers from "node:timers/promises";
import * as auth from "@acharapakha/factory-connectors/client-auth-file";
import * as linear from "@acharapakha/factory-connectors/linear-agent";
import { validateProjectId } from "@acharapakha/factory-contracts";
import * as scan from "@acharapakha/factory-platform/scan";
import * as database from "@acharapakha/factory-platform-db";
import type { WorkSource } from "@acharapakha/factory-ports/work-source";

const realTimers = { ...timers };
const realDatabase = { ...database };
const realAuth = { ...auth };
const realLinear = { ...linear };
const realScan = { ...scan };

export async function trackerScenario(
  mode: string,
  plugin?: string,
  registerCleanup?: (cleanup: () => Promise<void>) => void,
) {
  const events: string[] = [];
  const errors: string[] = [];
  let stopService: (() => void) | undefined;
  const closed = Promise.withResolvers<void>();
  const output = spyOn(process.stderr, "write").mockImplementation((chunk) => {
    errors.push(String(chunk));
    return true;
  });
  try {
    const projectId = "11111111-aaaa-4111-8111-111111111111";
    if (!validateProjectId(projectId)) throw new Error("Invalid test project");
    const ownTracker = mode === "open-done" || mode === "read-only";
    const connector = ownTracker ? "connector-example" : "connector-linear";
    const connectorInstanceId = ownTracker ? "example:team" : "linear:agent:org:address";
    let trackerState = "open";
    const teamId = "team";
    const record = (line: string) => events.push(line);
    const update = (issueId: string, fields: Partial<database.TrackerUpdate> = {}): database.TrackerUpdate => ({
      connectorInstanceId,
      issueId,
      itemId: issueId,
      teamId,
      desired: "started",
      expectedStateId: "todo",
      targetStateId: null,
      reason: null,
      state: "pending",
      claims: 0,
      ...fields,
    });

    let pass = 0;
    let resting: database.TrackerUpdate["desired"] | undefined;
    let active = mode !== "disabled";
    jest.useFakeTimers({ now: Date.now() });
    const stopped = Promise.withResolvers<void>();
    const stop = () => stopService?.();
    async function waitForStop() {
      stop();
      await Promise.race([
        stopped.promise,
        realTimers.setImmediate().then(() => {
          if (!cancelled) record("still waiting");
        }),
      ]);
    }
    let cancelled = false;

    mock.module("node:timers/promises", () => ({
      ...realTimers,
      setTimeout: async (ms: number) => {
        if (ms < 60_000) return realTimers.setTimeout(ms);
        if (cancelled) return;
        jest.advanceTimersByTime(ms);
        if (mode === "retry" || mode === "disabled") record(`wait ${ms / 60_000}`);
        active = true;
        if (pass >= (mode === "retry" ? 9 : mode === "isolated" ? 92 : mode === "open-done" ? 4 : 3)) stop();
        await realTimers.setImmediate();
      },
    }));

    const owner = update("corrected", { state: "needs_owner", reason: "state_conflict" });
    const rows = [
      update("other-team", { teamId: "other" }),
      update("other-connector", { connectorInstanceId: "linear:agent:other:address" }),
      update("interrupted", { state: "sending", claims: 1, targetStateId: "working" }),
      update("edited"),
      update("archived"),
      update("missing"),
      update("gone", { state: "verifying", claims: 1, targetStateId: "working" }),
      update("removed"),
      owner,
      update("unchanged"),
      update("active"),
      update("later"),
    ];
    mock.module("@acharapakha/factory-platform-db", () => ({
      ...realDatabase,
      readiness: () => ({ selfCheck: () => true, close() {} }),
      keepReady: () => () => {},
      openRepositories: () => ({
        resolveScope: async () => ({ ok: true, value: { projectId } }),
        close: async () => {
          record("closed");
          closed.resolve();
        },
      }),
      isProjectActive: async () => active,
      readProjectSetup: async () => ({
        digest: "setup",
        snapshot: { values: { "project.bindings.{role}": {} } },
        setup: {
          allowedTeamIds: [teamId, "other", "lost"],
          configuration: {
            connectors: mode === "removed" ? [] : [{ port: "work-source", connector, connectorInstanceId }],
          },
        },
      }),
      settleTrackerUpdates: async (...args: Parameters<typeof database.settleTrackerUpdates>) => {
        pass++;
        if (mode === "disabled") setImmediate(stop);
        if (pass !== 1 || !["disabled", "partial", "removed", "unavailable"].includes(mode ?? "")) return [];
        const warnings = [];
        for (const row of [
          update("waiting", { teamId: "other" }),
          update("claimed", { teamId: "other", state: "sending", claims: 1, targetStateId: "working" }),
          update("enabled"),
        ]) {
          const state = args[1](row);
          if (!state) continue;
          record(`${row.itemId} ${state}`);
          if (state === "needs_owner")
            warnings.push({ itemId: row.itemId, desired: row.desired, reason: "status_updates_off" });
        }
        return warnings;
      },
      reconcileTrackerUpdates: async (...args: Parameters<typeof database.reconcileTrackerUpdates>) => {
        record("scan");
        if (ownTracker) {
          const desired = args[1]({
            status: pass <= 2 ? null : "delivered",
            accepted: pass > 2,
            takenOver: false,
            ownerCompleted: false,
            deliveredReport: false,
            unsettledMerge: false,
          });
          return pass < 4 && desired !== resting && (desired === "started" || desired === "completed")
            ? [update("ticket", { desired, expectedStateId: "open" })]
            : [];
        }
        if (mode === "partial") return [];
        if (mode === "idle") return pass === 2 ? [] : [owner];
        if (mode === "repeat")
          return pass === 1
            ? [update("missing"), update("edited"), update("a", { teamId: "lost" }), update("b", { teamId: "lost" })]
            : [owner];
        if (mode === "retry") return pass === 8 ? [update("edited")] : [update("uncertain"), update("later")];
        if (mode === "isolated")
          return [
            update("a", { teamId: "lost" }),
            update("b", { teamId: "lost" }),
            update("broken"),
            update("denied"),
            ...(pass === 1 ? [update("later")] : []),
            ...(pass === 2
              ? [update("landed", { teamId: "lost", state: "sending", claims: 1, targetStateId: "working" })]
              : []),
          ];
        if (mode === "verify")
          return pass === 1
            ? [
                update("interrupted", { state: "verifying", claims: 1, targetStateId: "working" }),
                update("exhausted", { state: "verifying", claims: 3, targetStateId: "working" }),
                update("stopping", { state: "sending", claims: 3, targetStateId: "working", verifyOnly: true }),
              ]
            : [];
        if (mode !== "on") return [update("active")];
        return args[2] ? rows.filter(args[2]) : rows;
      },
      advanceTrackerUpdate: async (...args: Parameters<typeof database.advanceTrackerUpdate>) => {
        const [, seen, , observe] = args;
        const decision =
          typeof observe === "function" ? observe(seen) : ({ state: "needs_owner", reason: observe.missing } as const);
        if (!decision) return;
        record(
          [seen.issueId, seen.state, seen.claims, decision.state, "reason" in decision && decision.reason]
            .filter(Boolean)
            .join(" "),
        );
        if (decision.state === "needs_owner") {
          if (ownTracker) resting = seen.desired;
          return { desired: seen.desired, reason: decision.reason };
        }
        if (decision.state === "sending" && mode === "commit") stop();
        if (decision.state === "sending") return { issueId: seen.issueId, stateId: decision.targetStateId };
      },
    }));
    mock.module("@acharapakha/factory-platform/scan", () => ({
      ...realScan,
      openScanner: async () => ({ ok: true, value: {} }),
    }));
    mock.module("@acharapakha/factory-connectors/client-auth-file", () => ({
      ...realAuth,
      deviceLogins: () => ({ owner: async () => undefined, clientAuth: {} }),
    }));
    const revealText = () => "synthetic@example.com";
    const fileSecretStore = () => ({
      get: async () => ({ ok: true, value: { revealText, reveal: () => Buffer.from(revealText()) } }),
    });
    mock.module("@acharapakha/factory-connectors/secrets-file", () => ({ fileSecretStore }));

    const env = {
      ...(plugin && { FACTORY_LINEAR_PLUGIN: plugin }),
      ...(ownTracker && { FACTORY_OWN_ROOT: tmpdir() }),
      PGHOST: "unused",
      FACTORY_ACCOUNT_FILE: "/unused/account",
      FACTORY_SECRETS_ROOT: "/unused",
      FACTORY_PROJECTS: projectId,
      FACTORY_INSTANCE_ID: "instance",
      FACTORY_API_PORT: "0",
      FACTORY_CLAUDE_PROGRAM: mode === "unavailable" ? "" : "/unused",
      ...(mode !== "off" && {
        FACTORY_TRACKER_STATUS: JSON.stringify(
          mode === "disabled" ? [] : [{ projectId, connectorInstanceId, teamIds: [teamId, "lost"] }],
        ),
      }),
    };

    const tracker: Required<Pick<WorkSource, "syncIssueStatus">> = {
      async syncIssueStatus(issueId, claim, writeFailed) {
        if (mode !== "on") record(`read ${issueId}`);
        if (issueId === "broken") return { ok: false, error: { kind: "malformed_payload", reason: "bad answer" } };
        if (mode === "issue") await waitForStop();
        if (mode === "retry" && pass === 2) return { ok: false, error: { kind: "unauthenticated", reason: "login" } };
        const missing = { ok: false, error: { kind: "not_found", resource: "issue", id: issueId } } as const;
        if (issueId === "missing" || issueId === "gone") return missing;
        const stateId = ownTracker
          ? trackerState
          : ["interrupted", "corrected", "landed"].includes(issueId)
            ? "working"
            : issueId === "edited"
              ? "done"
              : "todo";
        const before = {
          issueId,
          teamId: issueId === "landed" ? "lost" : teamId,
          stateId,
          archived: issueId === "archived",
        };
        const target = await claim(before);
        if (!target) return { ok: true, value: undefined };
        record(`write ${issueId} ${target}`);
        if (ownTracker) trackerState = target;
        if (issueId === "removed") return missing;
        if (issueId === "denied") {
          writeFailed?.({ kind: "forbidden", reason: "refused" });
          return { ok: true, value: before };
        }
        if (mode === "retry" && pass === 3) writeFailed?.({ kind: "timeout", operation: "write", timeoutMs: 1000 });
        else if (mode === "retry")
          return { ok: false, error: { kind: "unavailable", statusCode: null, reason: "no read" } };
        if (issueId === "unchanged") return { ok: true, value: before };
        if (issueId === "active") {
          if (mode === "on") stop();
          await realTimers.setImmediate();
          record("read back");
        }
        return { ok: true, value: { ...before, stateId: target } };
      },
    };
    mock.module("@acharapakha/factory-connectors/linear-agent", () => ({
      ...realLinear,
      linearAgentWorkSource: () => ({
        ...tracker,
        stopReads() {
          cancelled = true;
          stopped.resolve();
        },
        dispose: async () => record("disposed"),
        listWorkflowStates: async (id: string) => {
          record(`states ${id}`);
          if (mode === "team") await waitForStop();
          if (mode === "retry" && pass === 1) return { ok: false, error: { kind: "rate_limited", retryAfterMs: 2000 } };
          if (mode === "isolated" && id === "lost")
            return { ok: false, error: { kind: "malformed_payload", reason: "bad answer" } };
          if (id === "lost") return { ok: false, error: { kind: "not_found", resource: "team", id } };
          return {
            ok: true,
            value: [
              { teamId, id: "todo", name: "To Do", category: "unstarted" },
              { teamId, id: "working", name: "In Progress", category: "started" },
              { teamId, id: "done", name: "Done", category: "completed" },
            ],
          };
        },
      }),
    }));

    if (ownTracker) {
      const { loadTrackers } = await import("../../src/bindings/trackers.ts");
      const { trackerDelivery } = await import("../../src/bindings/tracker-updates.ts");
      const entries = await loadTrackers(env, undefined, async (_root, _kind, _ids, parse) => {
        const entry = parse({
          id: connector,
          title: "Example",
          open: () => ({
            ...(mode === "open-done" && tracker),
            listWorkflowStates: async () => {
              record("states team");
              return {
                ok: true,
                value: [
                  { teamId, id: "open", name: "Open", category: "unstarted" },
                  { teamId, id: "done", name: "Done", category: "completed" },
                ],
              };
            },
          }),
        });
        if (!entry) throw new Error("The own tracker did not load");
        return { entries: [entry], problems: new Map() };
      });
      const project = { connectorInstanceId, allowedTeamIds: [teamId] };
      const reader = entries.find(({ id }) => id === connector)?.connect()(project);
      if (!reader) throw new Error("The own tracker did not open");
      const delivery = trackerDelivery(
        env,
        { resolveScope: async () => ({ ok: true, value: { projectId } }) },
        async () => ({ reader, project }),
        [projectId],
      );
      stopService = () => {
        void delivery.stop().then(closed.resolve);
      };
      registerCleanup?.(delivery.stop);
      delivery.start();
      await closed.promise;
      return { events, errors };
    }

    const { serve } = await import("../../src/bindings/serve.ts");
    const server = {
      address: () => ({ address: "127.0.0.1", family: "IPv4", port: 8080 }),
      close: (done: () => void) => done(),
      closeIdleConnections() {},
      closeAllConnections() {},
    };
    await serve(
      env,
      { listen: async () => server },
      {
        out() {},
        err: (line) => {
          errors.push(line);
        },
        onSignal: (_signal, handler) => {
          stopService = handler;
        },
      },
    );
    if (mode === "off") stop();
    await closed.promise;
    return { events, errors };
  } finally {
    output.mockRestore();
    jest.useRealTimers();
  }
}
