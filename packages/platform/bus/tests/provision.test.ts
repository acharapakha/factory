import { describe, expect, it } from "bun:test";
import { inspect } from "node:util";
import type { ProjectId } from "@acharapakha/factory-contracts";
import { createAccount, issueCredentials, pushAccount, rotateAccount } from "@acharapakha/factory-platform/bus";
import { parseCreds } from "@nats-io/jwt";

const keys = createAccount("10000000-0000-4000-8000-000000000001" as ProjectId);

describe("provision", () => {
  // A logged or attached provisioning result must not hand over an account.
  it("printing a provisioning result never shows a seed", async () => {
    const issued = await issueCredentials(keys, "api", ["lease.granted"]);
    for (const value of [keys, rotateAccount(keys.account), issued]) {
      for (const text of [JSON.stringify(value), inspect(value, { depth: null, showHidden: true })]) {
        expect(text).not.toMatch(/\bS[AU][A-Z2-7]{40}/);
      }
    }
  });

  // A narrow allow list also refuses system requests, so only the signed claim proves the explicit denial.
  it("signs an explicit system denial into both identities", async () => {
    for (const service of ["api", "worker"] as const) {
      const { credentials } = await issueCredentials(keys, service, ["lease.granted"]);
      const { uc } = await parseCreds(new TextEncoder().encode(credentials.revealText()));
      expect(uc.nats.pub?.deny?.includes("$SYS.>")).toBeTruthy();
      expect(uc.nats.sub?.deny?.includes("$SYS.>")).toBeTruthy();
    }
  });

  // The server reads an empty allow list as permission for every subject.
  it("refuses to sign empty or wildcard topics", async () => {
    for (const topics of [[], ["lease.*"], ["lease.>"], ["lease.granted", ">"]]) {
      await expect(issueCredentials(keys, "worker", topics)).rejects.toThrow(/Invalid wake topics/);
    }
  });

  // An invalid revision could never be compared with a later one.
  it("refuses an invalid revision before connecting", async () => {
    const unused = { revealText: () => "" };
    const admin = { servers: "127.0.0.1:1", systemCredentials: unused, operatorSigningSeed: unused };
    for (const revision of [0, Number.NaN, 1.5]) {
      await expect(pushAccount(admin, { ...keys.account, revision })).rejects.toThrow(/Invalid account revision/);
    }
  });
});
