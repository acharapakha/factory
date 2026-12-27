// Run the service with a synthetic tracker and the rows it would find after a restart.
import { mock } from "node:test";
import { setImmediate } from "node:timers/promises";
import * as auth from "@acharapakha/factory-connectors/client-auth-file";
import * as linear from "@acharapakha/factory-connectors/linear-agent";
import * as scan from "@acharapakha/factory-platform/scan";
import * as database from "@acharapakha/factory-platform-db";

const projectId = "11111111-aaaa-4111-8111-111111111111";
const connectorInstanceId = "linear:agent:org:address";
const teamId = "team";
const record = (line: string) => process.stdout.write(`event ${line}\n`);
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

const rows = [
  update("other-team", { teamId: "other" }),
  update("other-connector", { connectorInstanceId: "linear:agent:other:address" }),
  update("interrupted", { state: "sending", claims: 1, targetStateId: "working" }),
  update("edited"),
  update("archived"),
  update("missing"),
  update("gone", { state: "verifying", claims: 1, targetStateId: "working" }),
  update("removed"),
  update("corrected", { state: "needs_owner", reason: "state_conflict" }),
  update("uncertain"),
  update("unchanged"),
  update("active"),
  update("later"),
];
mock.module("@acharapakha/factory-platform-db", {
  exports: {
    ...database,
    readiness: () => ({ selfCheck: () => true, close() {} }),
    keepReady: () => () => {},
    openRepositories: () => ({
      resolveScope: async () => ({ ok: true, value: { projectId } }),
      close: () => record("closed"),
    }),
    isProjectActive: async () => true,
    readProjectSetup: async () => ({
      digest: "setup",
      snapshot: { values: { "project.bindings.{role}": {} } },
      setup: {
        allowedTeamIds: [teamId, "other"],
        configuration: { connectors: [{ port: "work-source", connectorInstanceId }] },
      },
    }),
    reconcileTrackerUpdates: async (...args: Parameters<typeof database.reconcileTrackerUpdates>) => {
      record("scan");
      return args[2] ? rows.filter(args[2]) : rows;
    },
    advanceTrackerUpdate: async (...args: Parameters<typeof database.advanceTrackerUpdate>) => {
      const [, seen, , observe] = args;
      const decision = observe(seen);
      if (!decision) return;
      record(
        [seen.issueId, seen.state, seen.claims, decision.state, "reason" in decision && decision.reason]
          .filter(Boolean)
          .join(" "),
      );
      if (decision.state === "sending") return { issueId: seen.issueId, stateId: decision.targetStateId };
    },
  },
});
mock.module("@acharapakha/factory-platform/scan", {
  exports: { ...scan, openScanner: async () => ({ ok: true, value: {} }) },
});
mock.module("@acharapakha/factory-connectors/client-auth-file", {
  exports: { ...auth, deviceLogins: () => ({ owner: async () => undefined, clientAuth: {} }) },
});
const revealText = () => "synthetic@example.com";
const fileSecretStore = () => ({
  get: async () => ({ ok: true, value: { revealText, reveal: () => Buffer.from(revealText()) } }),
});
mock.module("@acharapakha/factory-connectors/secrets-file", { exports: { fileSecretStore } });

Object.assign(process.env, {
  PGHOST: "unused",
  FACTORY_ACCOUNT_FILE: "/unused/account",
  FACTORY_SECRETS_ROOT: "/unused",
  FACTORY_PROJECTS: projectId,
  FACTORY_INSTANCE_ID: "instance",
  FACTORY_API_PORT: "0",
  FACTORY_CLAUDE_PROGRAM: "/unused",
  ...(process.env.MODE === "on" && {
    FACTORY_TRACKER_STATUS: JSON.stringify([{ projectId, connectorInstanceId, teamIds: [teamId] }]),
  }),
});

const tracker: linear.StatusSync = {
  async syncIssueStatus(issueId, claim) {
    const missing = { ok: false, error: { kind: "not_found", resource: "issue", id: issueId } } as const;
    if (issueId === "missing" || issueId === "gone") return missing;
    const stateId = ["interrupted", "corrected"].includes(issueId) ? "working" : issueId === "edited" ? "done" : "todo";
    const before = { issueId, teamId, stateId, archived: issueId === "archived" };
    const target = await claim(before);
    if (!target) return { ok: true, value: undefined };
    record(`write ${issueId} ${target}`);
    if (issueId === "removed") return missing;
    if (issueId === "uncertain")
      return { ok: false, error: { kind: "unavailable", statusCode: null, reason: "no read" } };
    if (issueId === "unchanged") return { ok: true, value: before };
    if (issueId === "active") {
      process.emit("SIGTERM", "SIGTERM");
      await setImmediate();
      record("read back");
    }
    return { ok: true, value: { ...before, stateId: target } };
  },
};
mock.module("@acharapakha/factory-connectors/linear-agent", {
  exports: {
    ...linear,
    linearAgentWorkSource: () => ({
      ...tracker,
      listWorkflowStates: async () => ({
        ok: true,
        value: [
          { teamId, id: "todo", name: "To Do", category: "unstarted" },
          { teamId, id: "working", name: "In Progress", category: "started" },
          { teamId, id: "done", name: "Done", category: "completed" },
        ],
      }),
    }),
  },
});
