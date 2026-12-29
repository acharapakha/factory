// The real operator checks the login, both grants and the answer against local stand-ins.
import { afterEach, mock } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import * as auth from "@acharapakha/factory-connectors/client-auth-file";
import { memoryStepUpStore } from "@acharapakha/factory-connectors/stepup-local";
import { digest } from "@acharapakha/factory-contracts/digest";
import * as database from "@acharapakha/factory-platform-db";
import { principal } from "../fixtures/client-sessions.ts";

afterEach(() => {
  mock.restore();
});

const mode = process.env.MODE;
let answered = false;
const clientAuth = () => ({
  authenticate: async () => ({
    ok: true,
    value: {
      ...principal(answered && mode === "renewed" ? "replacement" : "owner"),
      verifiedOwnerChannel: mode !== "delegated",
      ...(mode === "web" && { channel: "web" }),
    },
  }),
});
mock.module("@acharapakha/factory-connectors/client-auth-file", {
  exports: { ...auth, deviceLogins: () => ({ clientAuth }) },
});

// RFC 6238, first test instant. Only made-up credentials in this process.
const seedHex = Buffer.from("12345678901234567890").toString("hex");
const revealText = () => JSON.stringify({ version: 1, seedHex, recoveryHashes: ["a".repeat(64)] });
const fileSecretStore = () => ({
  get: async (name: string) =>
    name === "stepup/owner" && process.env.FACTORY_APPROVAL_CODE === "false"
      ? { ok: false, error: { kind: "not_found" } }
      : { ok: true, value: { revealText } },
});
mock.module("@acharapakha/factory-connectors/secrets-file", { exports: { fileSecretStore } });

const store = memoryStepUpStore();
if (mode === "spent") await store.transact((state) => state.usedSteps.add(1));
const now = () => 59_000 + (answered && mode === "expired" ? 300_000 : 0);
mock.module("@acharapakha/factory-platform-db", {
  exports: {
    ...database,
    readiness: () => ({ selfCheck: () => true, close() {} }),
    keepReady: () => () => {},
    openRepositories: () => ({
      resolveScope: async (_: unknown, ref: string) => ({ ok: true, value: ref }),
      close() {},
    }),
    isOwner: (ref: string) =>
      ref === "_instance" ? mode !== "other-installation" : ref === process.env.PROJECT && mode !== "member",
    stepUpStore: () => ({ store, now, monotonicNow: now }),
  },
});

Object.assign(process.stdout, { isTTY: mode !== "pipe" });
Object.assign(process.stdin, {
  isTTY: true,
  setRawMode(raw: boolean) {
    if (raw) return;
    answered = true;
    if (mode === "changed") {
      const path = process.env.FACTORY_INCIDENT_REGISTER ?? "";
      const record = JSON.parse(readFileSync(path, "utf8"));
      record.cases[0].rotationEvidenceDigest = digest("changed");
      writeFileSync(path, JSON.stringify(record));
    }
  },
});
