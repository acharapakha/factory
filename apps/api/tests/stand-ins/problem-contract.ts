import { afterEach, mock } from "bun:test";
import * as auth from "@acharapakha/factory-connectors/client-auth-file";
import * as scan from "@acharapakha/factory-platform/scan";
import * as storage from "@acharapakha/factory-platform-db";
import { principal } from "../fixtures/client-sessions.ts";

afterEach(() => {
  mock.restore();
});

const projectId = "00000000-0000-4000-8000-000000000001";
const caller = principal("owner");
let mode: string;

// The service resolves the owner and target, then scans before it writes.
mock.module("@acharapakha/factory-platform-db", {
  exports: {
    ...storage,
    readiness: () => ({ selfCheck: async () => true, close() {} }),
    keepReady: () => () => {},
    openRepositories: () => ({
      resolveScope: async (_caller: unknown, ref: string) =>
        ref === projectId || ref === "_instance"
          ? { ok: true, value: { projectId } }
          : { ok: false, error: "not_found" },
      close: async () => {},
    }),
    isOwner: () => true,
    readApproval: async () => ({ waiter: { kind: "item" }, bundle: {} }),
    readWork: async () => ({}),
    readTogether: async (_context: unknown, read: (snapshot: object) => unknown) =>
      read({ deliveryOrder: async () => ({ holder: { variant: "none" }, next: { variant: "ordered", itemIds: [] } }) }),
  },
});
mock.module("@acharapakha/factory-connectors/client-auth-file", {
  exports: {
    ...auth,
    deviceLogins: () => ({
      owner: async () => caller.actor,
      clientAuth: (token: string) => ({
        authenticate: async () => {
          mode = token;
          return { ok: true, value: caller };
        },
      }),
    }),
  },
});
const revealText = () => "synthetic@example.com";
mock.module("@acharapakha/factory-connectors/secrets-file", {
  exports: {
    fileSecretStore: () => ({
      get: async () => ({ ok: true, value: { revealText, reveal: () => Buffer.from(revealText()) } }),
    }),
  },
});
const scanner: scan.Scanner = {
  scan: async () => {
    if (mode === "synthetic-timeout") return { ok: false, error: { kind: "timeout", limitMs: 1 } };
    if (mode === "synthetic-unavailable") return { ok: false, error: { kind: "report-malformed" } };
    return {
      ok: true,
      value: [{ kind: "rule", rule: "test", startLine: 1, startColumn: 1, endLine: 1, endColumn: 2 }],
    };
  },
};
mock.module("@acharapakha/factory-platform/scan", {
  exports: { ...scan, openScanner: async () => ({ ok: true, value: scanner }) },
});
Object.assign(process.env, {
  PGHOST: "unused",
  FACTORY_ACCOUNT_FILE: "/unused/account",
  FACTORY_SECRETS_ROOT: "/unused",
  FACTORY_PROJECTS: projectId,
  FACTORY_INSTANCE_ID: caller.actor.instanceId,
  FACTORY_API_PORT: "0",
  FACTORY_OWN_ROOT: "/unused/own",
});
