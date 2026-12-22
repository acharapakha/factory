// HTTP declarations through the contracts CLI and the published documents.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";

const PACKAGE = resolve(import.meta.dirname, "..");
const CLI = join(PACKAGE, "scripts", "cli.ts");
const FILE = "http/operations.yaml";
const stop = "urn:factory:work:StopWork:1";
const project = "/v1/projects/{projectId}";
const operations = readFileSync(join(PACKAGE, FILE), "utf8");
const rows = operations.split("  - operationId: ").slice(1);

function check(from: string, to: string) {
  const dir = mkdtempSync(join(tmpdir(), "contracts-http-"));
  try {
    for (const part of ["schemas", "settings", "http"])
      cpSync(join(PACKAGE, part), join(dir, part), { recursive: true });
    const text = readFileSync(join(dir, FILE), "utf8");
    assert.ok(text.includes(from), from);
    writeFileSync(join(dir, FILE), text.replace(from, to));
    const r = spawnSync(process.execPath, [CLI, "check", "--only", "http", "--root", dir, "--json"], {
      encoding: "utf8",
    });
    assert.equal(r.status, 1, r.stdout + r.stderr);
    const result: unknown = JSON.parse(r.stdout);
    assert.ok(result && typeof result === "object" && "findings" in result && Array.isArray(result.findings));
    return result.findings.map((f: unknown) => {
      assert.ok(f && typeof f === "object" && "rule" in f);
      return f.rule;
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// Why: a placeholder must neither publish a missing contract nor keep a finished one hidden.
test("pending lasts exactly until the last schema exists", () => {
  assert.deepEqual(check("    pending: true\n", ""), ["unknown-schema"]);
  assert.deepEqual(check(stop, "urn:factory:common:Id:1"), ["pending-resolved"]);
});

// Why: even a pending operation must have its own literal route and unique client name.
test("command paths cannot dispatch by name, wildcard or duplicate route", () => {
  for (const path of ["{name}", "{id}", "*", "stop"]) {
    assert.deepEqual(check("/commands/pause\n", `/commands/${path}\n`), [path === "stop" ? "duplicate-route" : "path"]);
  }
  assert.deepEqual(check("operationId: StopWork", "operationId: PauseWork"), ["duplicate-id"]);
});

// Why: clients must recover every write through the receipt in its own namespace.
test("a pending mutation must accept asynchronously with the correct receipt", () => {
  assert.deepEqual(check("status: 202", "status: 200"), ["receipt"]);
  assert.deepEqual(
    check(
      "outputSchemaId: urn:factory:commands:MachineCommandReceipt:1",
      "outputSchemaId: urn:factory:commands:CommandReceipt:1",
    ),
    ["receipt"],
  );
});

// Why: authority comes from the authenticated session, even through nested references.
test("a resolved input cannot give the caller authority", () => {
  assert.deepEqual(check(`inputSchemaId: ${stop}\n    pending: true`, "inputSchemaId: urn:factory:common:Ref:1"), [
    "input-authority",
  ]);
});

// Why: the pending list is actionable without blocking a clean check or leaking into client discovery.
test("the gate reports each missing schema and only ready operations are published", () => {
  const r = spawnSync(process.execPath, [CLI, "check", "--only", "http"], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(rows.length, 33);
  const pending = rows.filter((row) => row.includes("pending: true"));
  assert.equal(pending.length, 28);
  for (const row of pending) {
    const id = row.split("\n")[0];
    const schema = row.match(/(?:input|output)SchemaId: (urn:factory:[^\s]+)/)?.[1];
    assert.ok(id && schema && r.stdout.split("\n").some((line) => line.includes(id) && line.includes(schema)), row);
  }
  const read = (file: string) => readFileSync(join(PACKAGE, "documents", file), "utf8");
  const pub = read("openapi.public.v1.json");
  const instance = read("openapi.instance.v1.json");
  for (const [doc, paths] of [
    [
      pub,
      ["/versions", ...["work/{id}/context", "work/{id}/spend", "commands/{commandId}"].map((p) => `${project}/${p}`)],
    ],
    [instance, ["/v1/instance/commands/{commandId}"]],
  ] as const) {
    const parsed: unknown = JSON.parse(doc);
    assert.ok(
      parsed && typeof parsed === "object" && "paths" in parsed && parsed.paths && typeof parsed.paths === "object",
    );
    assert.deepEqual(Object.keys(parsed.paths).sort(), [...paths].sort());
    assert.match(doc, /"scheme": "bearer"/);
    assert.doesNotMatch(doc, /"\$ref": "(?!#\/components\/schemas\/)/);
  }
  assert.match(pub, /"security": \[\]/);
  assert.match(pub, /"404":/);
  for (const doc of [pub, instance]) assert.match(doc, /"503": *\{\s*"description": "POLICY_STORE_UNAVAILABLE"/);
  const ids = (text: string) => [...text.matchAll(/"operationId": "(\w+)"/g)].map((m) => m[1]).sort();
  assert.deepEqual(ids(read("catalogue.json")), ids(pub + instance));
});

// Why: a parameter reference into the wrong result would silently publish a dangling JSON pointer.
test("query parameters must resolve to a field of the declared result", () => {
  assert.deepEqual(check("urn:factory:usage:SpendRollup:1", "urn:factory:common:Id:1"), ["query"]);
});

// Why: a template is present but cannot be sent directly or used to defer an operation forever.
test("pending cannot name an existing template as a missing payload", () => {
  assert.deepEqual(check(stop, "urn:factory:commands:Command:1"), ["template"]);
});

// Why: the checks also cover operations awaiting schemas, absent from both documents.
test("authenticated reads declare their failure codes", () => {
  assert.deepEqual(
    rows
      .filter(
        (row) =>
          row.includes("method: GET") && !row.includes("scope: bootstrap") && !row.includes("POLICY_STORE_UNAVAILABLE"),
      )
      .map((row) => row.split("\n")[0]),
    [],
  );
});

test("leases and messaging report stale attempts", () => {
  for (const name of ["AcquireLease", "SubmitMessage"])
    assert.ok(rows.find((row) => row.startsWith(name))?.includes("attempt_superseded"), name);
});

test("a read cannot publish an unrelated result", () => {
  const pending = "urn:factory:work:WorkStatus:1\n    pending: true";
  for (const shape of ["common:Id", "work:ItemLink", "work:LinkedOutcome"])
    assert.deepEqual(check(pending, `urn:factory:${shape}:1`), ["target"], shape);
  assert.deepEqual(
    check("urn:factory:session:AttachInstructions:1\n    pending: true", "urn:factory:evidence:WorkContext:1"),
    ["target"],
  );
});

test("the pending SSE route cannot accidentally be served as JSON", () => {
  assert.deepEqual(
    check("urn:factory:events:EventStream:1\n    pending: true", "urn:factory:events:StreamSnapshot:1"),
    ["event-stream"],
  );
});

test("the client cannot become a thenable or replace its polling method", () => {
  assert.deepEqual(check("operationId: StopWork", "operationId: Bad-Name"), ["malformed"]);
  assert.deepEqual(check("operationId: StopWork", "operationId: Then"), ["reserved-id"]);
  assert.deepEqual(check("operationId: StopWork", "operationId: AwaitDisposition"), ["duplicate-id"]);
});

function generated(text: string, exercise: string) {
  const dir = mkdtempSync(join(tmpdir(), "contracts-sdk-"));
  try {
    // The SDK's cross-field rules import the schema registry emitted with the Temporal declarations.
    for (const part of ["schemas", "settings", "http", "temporal", "src"])
      cpSync(join(PACKAGE, part), join(dir, part), { recursive: true });
    symlinkSync(join(PACKAGE, "node_modules"), join(dir, "node_modules"), "dir");
    writeFileSync(join(dir, FILE), text);
    const r = spawnSync(process.execPath, [CLI, "generate", "--root", dir], { encoding: "utf8" });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    cpSync(join(PACKAGE, "fixtures/valid/commands/CommandReceipt/accepted-pending.json"), join(dir, "receipt.json"));
    cpSync(join(PACKAGE, "fixtures/valid/evidence/WorkContext/briefing.json"), join(dir, "context.json"));
    const run = spawnSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `
      import assert from "node:assert/strict";
      import { createClient } from "./src/sdk.ts";
      import fixture from "./receipt.json" with {type:"json"};
      import context from "./context.json" with {type:"json"};
      const client=createClient({baseUrl:"https://factory.example",token:"example",projectId:"proj-1"});
      ${exercise}
    `,
      ],
      { cwd: dir, encoding: "utf8" },
    );
    assert.equal(run.status, 0, run.stderr);
    return readFileSync(join(dir, "documents/openapi.public.v1.json"), "utf8");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("helper names cannot shadow path encoding", () => {
  generated(
    operations.replace("GetSpend", "Segment"),
    `
    globalThis.fetch=async url=>{
      assert.equal(url,"https://factory.example/v1/projects/proj-1/commands/cmd-1");
      return Response.json(fixture.value);
    };
    assert.deepEqual(await client.getCommand("cmd-1"),fixture.value);
  `,
  );
});

test("locals and keywords can be emitted as client methods", () => {
  generated(
    operations.replace("GetWorkContext", "Request").replace("GetSpend", "Delete"),
    `
    for(const key of ["request","delete"]) assert.equal(typeof client[key],"function");
  `,
  );
});

test("a newly served item read must match its path even without a query", () => {
  generated(
    operations.replace("urn:factory:work:WorkStatus:1\n    pending: true", "urn:factory:evidence:WorkContext:1"),
    `
    globalThis.fetch=async ()=>Response.json(context.value);
    assert.deepEqual(await client.getWorkStatus("item-1"),context.value);
    await assert.rejects(client.getWorkStatus("other"),/Invalid response target/);
  `,
  );
});

// Why: the real writes are pending. Exercise a ready row with a known payload so a command can
// never bypass the closed envelope or turn acceptance into a synchronous result.
test("a resolved write publishes the command and validates it before sending", () => {
  const payload = "urn:factory:common:Id:1";
  const doc = generated(
    operations.replace(`${stop}\n    pending: true`, payload),
    `
      const body={commandId:"cmd-1",schemaId:"${payload}",payload:"item-1"};
      const receipt={...fixture.value,originalSchemaId:body.schemaId};
      let calls=0;
      globalThis.fetch=async (url,init)=>{
        calls++;
        assert.equal(init.method,"POST");
        assert.deepEqual(JSON.parse(init.body),body);
        return Response.json(receipt,{status:202});
      };
      await assert.rejects(client.stopWork("item-1",{...body,actor:"foreign"}),/invalid/i);
      assert.equal(calls,0);
      assert.deepEqual(await client.stopWork("item-1",body),receipt);
      receipt.operationName="CancelWork";
      await assert.rejects(client.stopWork("item-1",body),/Invalid response target/);
    `,
  );
  assert.match(doc, /"202":/);
  assert.match(doc, /"\$ref": "#\/components\/schemas\/CommandOfId_v1"/);
});
