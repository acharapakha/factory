import assert from "node:assert/strict";
import { test } from "node:test";
import { aProjectPair } from "@acharapakha/factory-testkit";
import { parseCreds } from "@nats-io/jwt";
import { createAccount, issueCredentials } from "../src/provision.ts";

const account = createAccount(aProjectPair()[0].turn.projectId);

// A narrow allow list also refuses system requests, so only the signed claim proves the explicit denial.
test("signs an explicit system denial into both identities", async () => {
  for (const service of ["api", "worker"] as const) {
    const { credentials } = await issueCredentials(account, service, ["lease.granted"]);
    const { uc } = await parseCreds(new TextEncoder().encode(credentials));
    assert.ok(uc.nats.pub?.deny?.includes("$SYS.>"));
    assert.ok(uc.nats.sub?.deny?.includes("$SYS.>"));
  }
});

// The server reads an empty allow list as permission for every subject.
test("refuses to sign empty or wildcard topics", async () => {
  for (const topics of [[], ["lease.*"], ["lease.>"], ["lease.granted", ">"]]) {
    await assert.rejects(issueCredentials(account, "worker", topics), /Invalid wake topics/);
  }
});
