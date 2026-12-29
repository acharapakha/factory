import { mock } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { PassThrough } from "node:stream";
import * as auth from "@acharapakha/factory-connectors/client-auth-file";
import { memoryStepUpStore } from "@acharapakha/factory-connectors/stepup-local";
import { digest } from "@acharapakha/factory-contracts/digest";
import type { incidentCommand } from "../../src/bindings/incident.ts";
import { createProcessTerminal } from "../../src/bindings/step-up.ts";
import { principal } from "../fixtures/client-sessions.ts";

const realAuth = { ...auth };

export async function incidentStandIn(mode: string, projectId: string, path: string, input: string) {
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
  mock.module("@acharapakha/factory-connectors/client-auth-file", () => ({
    ...realAuth,
    deviceLogins: () => ({ clientAuth }),
  }));

  const store = memoryStepUpStore();
  if (mode === "spent") await store.transact((state) => state.usedSteps.add(1));
  const now = () => 59_000 + (answered && mode === "expired" ? 300_000 : 0);
  const output: string[] = [];
  const stdin = Object.assign(new PassThrough(), {
    isTTY: true,
    setRawMode(raw: boolean) {
      if (raw) return;
      answered = true;
      if (mode === "changed") {
        const record = JSON.parse(readFileSync(path, "utf8"));
        record.cases[0].rotationEvidenceDigest = digest("changed");
        writeFileSync(path, JSON.stringify(record));
      }
    },
  });
  stdin.end(`${input}\n`);
  const options = {
    terminal: createProcessTerminal(stdin, {
      isTTY: mode !== "pipe",
      write: (text) => output.push(text),
    }),
    open: async () => ({
      async access(_caller, ref) {
        const allowed = ref === "_instance" ? mode !== "other-installation" : ref === projectId && mode !== "member";
        return allowed ? { store, now, monotonicNow: now } : undefined;
      },
      async close() {},
    }),
  } satisfies NonNullable<Parameters<typeof incidentCommand>[2]>;

  return { options, output };
}
