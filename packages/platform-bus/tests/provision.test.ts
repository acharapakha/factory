import assert from "node:assert/strict";
import { test } from "node:test";
import { inspect } from "node:util";
import { aProjectPair } from "@acharapakha/factory-testkit";
import { parseCreds } from "@nats-io/jwt";
import { createAccount, issueCredentials, rotateAccount } from "../src/provision.ts";

const keys = createAccount(aProjectPair()[0].turn.projectId);

// A logged or attached provisioning result must not hand over an account.
test("printing a provisioning result never shows a seed", async () => {
  const issued = await issueCredentials(keys, "api", ["lease.granted"]);
  for (const value of [keys, rotateAccount(keys.account), issued]) {
    for (const text of [JSON.stringify(value), inspect(value, { depth: null, showHidden: true })]) {
      assert.doesNotMatch(text, /S[AU][A-Z2-7]{40}/);
    }
  }
});

// A narrow allow list also refuses system requests, so only the signed claim proves the explicit denial.
test("signs an explicit system denial into both identities", async () => {
  for (const service of ["api", "worker"] as const) {
    const { credentials } = await issueCredentials(keys, service, ["lease.granted"]);
    const { uc } = await parseCreds(new TextEncoder().encode(credentials.revealText()));
    assert.ok(uc.nats.pub?.deny?.includes("$SYS.>"));
    assert.ok(uc.nats.sub?.deny?.includes("$SYS.>"));
  }
});

// The server reads an empty allow list as permission for every subject.
test("refuses to sign empty or wildcard topics", async () => {
  for (const topics of [[], ["lease.*"], ["lease.>"], ["lease.granted", ">"]]) {
    await assert.rejects(issueCredentials(keys, "worker", topics), /Invalid wake topics/);
  }
});
