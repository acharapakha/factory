// Exercise the client only through its public entry and fetch.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import * as sdk from "../src/sdk.ts";

function fixture(name: string) {
  const data: unknown = JSON.parse(
    readFileSync(join(import.meta.dirname, "../fixtures/valid", `${name}.json`), "utf8"),
  );
  assert.ok(data && typeof data === "object" && "value" in data && data.value && typeof data.value === "object");
  return data.value;
}
const baseUrl = "https://factory.example";
const options = { baseUrl, token: "example", projectId: "proj-1" };
function replies(t: TestContext, ...responses: Response[]) {
  const requests: Request[] = [];
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    requests.push(new Request(input, init));
    const next = responses.shift();
    assert.ok(next, "unexpected fetch");
    return next;
  });
  return requests;
}

// Why: the unversioned route is public, and discovery must never carry credentials.
test("only ready routes are callable, with scoped paths, queries and one deprecation notice", async (t) => {
  const notices: string[] = [];
  const client = sdk.createClient({ ...options, onDeprecation: (notice: string) => notices.push(notice) });
  assert.deepEqual(Object.keys(client).sort(), [
    "awaitDisposition",
    "getCommand",
    "getMachineCommand",
    "getSpend",
    "getVersions",
    "getWorkContext",
  ]);
  const headers = { Deprecation: "@1800000000", Sunset: "Fri, 01 Jan 2027 00:00:00 GMT" };
  const requests = replies(
    t,
    Response.json(fixture("bootstrap/VersionsResponse/two-families")),
    Response.json(fixture("evidence/WorkContext/briefing"), { headers }),
    Response.json(fixture("usage/SpendRollup/chain-complete"), { headers }),
  );
  assert.equal((await client.getVersions()).bootstrap, 1);
  assert.equal((await client.getWorkContext("item-1", 1)).depth, 1);
  assert.equal((await client.getSpend("item-1", "chain")).scope, "chain");
  assert.deepEqual(
    requests.map((r) => [r.url, r.headers.get("authorization")]),
    [
      [`${baseUrl}/versions`, null],
      [`${baseUrl}/v1/projects/proj-1/work/item-1/context?depth=1`, "Bearer example"],
      [`${baseUrl}/v1/projects/proj-1/work/item-1/spend?scope=chain`, "Bearer example"],
    ],
  );
  assert.equal(notices.length, 1);
  assert.ok(notices[0]?.includes(headers.Sunset));
});

// Why: a successful HTTP status alone proves neither schema validity nor receipt identity.
test("invalid inputs, malformed responses, inconsistent or unrelated receipts fail closed", async (t) => {
  const client = sdk.createClient(options);
  const receipt = fixture("commands/CommandReceipt/applied");
  const requests = replies(
    t,
    Response.json({}),
    Response.json({ ...receipt, disposition: "declined" }),
    Response.json(receipt),
    Response.json({ ...receipt, projectId: "other" }),
    Response.json(receipt, { status: 202 }),
  );
  await assert.rejects(client.getCommand("../other"), /invalid/i);
  await assert.rejects(client.getWorkContext("item-1", -1), /invalid/i);
  assert.equal(requests.length, 0);
  await assert.rejects(client.getVersions(), /invalid/i);
  for (const id of ["cmd-1", "other", "cmd-1", "cmd-1"]) await assert.rejects(client.getCommand(id), /invalid/i);
});

// Why: callers need the frozen upgrade hint even when a newer server adds unfamiliar fields.
test("version problems retain their bootstrap core and reject a mismatched status", async (t) => {
  const client = sdk.createClient(options);
  const core = fixture("bootstrap/BootstrapProblem/client-too-old");
  const headers = { "Content-Type": "application/problem+json" };
  const versions = Response.json(fixture("bootstrap/VersionsResponse/two-families"));
  const requests = replies(
    t,
    Response.json({ ...core, future: true }, { status: 410, headers }),
    versions,
    Response.json(core, { status: 400, headers }),
  );
  await assert.rejects(client.getCommand("cmd-1"), (e: unknown) => {
    assert.ok(e instanceof sdk.ApiError);
    assert.deepEqual(e.problem, core);
    return true;
  });
  assert.equal(requests[1]?.url, `${baseUrl}/versions`);
  await assert.rejects(client.getCommand("cmd-1"), /invalid/i);
});

// Why: accepted is provisional and the same bare ID may have a different outcome in the instance namespace.
test("awaitDisposition polls the selected namespace through application or decline", async (t) => {
  const requests = replies(
    t,
    ...[
      "CommandReceipt/accepted-pending",
      "CommandReceipt/applied",
      "MachineCommandReceipt/accepted",
      "MachineCommandReceipt/declined",
    ].map((n) => Response.json(fixture(`commands/${n}`))),
  );
  assert.equal((await sdk.createClient(options).awaitDisposition("cmd-1")).disposition, "applied");
  assert.equal(
    (await sdk.createClient({ baseUrl, token: "example" }).awaitDisposition("cmd-1")).disposition,
    "declined",
  );
  assert.deepEqual(
    requests.map((r) => r.url),
    ["projects/proj-1", "projects/proj-1", "instance", "instance"].map((s) => `${baseUrl}/v1/${s}/commands/cmd-1`),
  );
});

// Why: discovery can fail independently and must not hide the original upgrade instructions.
test("a failed versions lookup preserves the original problem", async (t) => {
  const client = sdk.createClient(options);
  const core = fixture("bootstrap/BootstrapProblem/client-too-old");
  replies(
    t,
    Response.json(core, { status: 410, headers: { "Content-Type": "application/problem+json" } }),
    Response.error(),
  );
  await assert.rejects(client.getCommand("cmd-1"), (e: unknown) => {
    assert.ok(e instanceof sdk.ApiError);
    assert.deepEqual(e.problem, core);
    return true;
  });
});
