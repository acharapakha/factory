// The AsyncAPI document: the events check through the contracts CLI on broken copies of the package, and the
// committed document against the official AsyncAPI 3.0.0 schema.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import asyncapiSchema from "@asyncapi/specs/schemas/3.0.0.json" with { type: "json" };
import { Ajv } from "ajv";

const PACKAGE = resolve(import.meta.dirname, "..");
const CLI = join(PACKAGE, "scripts", "cli.ts");
const EVENTS = join("events", "events.yaml");
const DOCUMENT = join("documents", "asyncapi.v1.json");

function isRecord(v: unknown): v is Readonly<Record<string, unknown>> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** A copy of what the events check reads, to break without touching the real tree. */
function copyOfPackage(): string {
  const dir = mkdtempSync(join(tmpdir(), "contracts-events-"));
  for (const part of [
    "package.json",
    "schemas",
    "settings",
    "generated",
    "events",
    "mcp",
    "http",
    "temporal",
    "documents",
  ]) {
    cpSync(join(PACKAGE, part), join(dir, part), { recursive: true });
  }
  return dir;
}

/** The rule and file of each finding of `check --only <check>` on `root`. */
function findings(root: string, check = "events"): { readonly code: number | null; readonly found: readonly string[] } {
  const r = spawnSync(process.execPath, [CLI, "check", "--only", check, "--root", root, "--json"], {
    encoding: "utf8",
  });
  const parsed: unknown = JSON.parse(r.stdout);
  assert.ok(isRecord(parsed) && Array.isArray(parsed.findings), r.stdout + r.stderr);
  return {
    code: r.status,
    found: parsed.findings.map((f: unknown) => (isRecord(f) ? `${String(f.rule)} ${String(f.file)}` : "")),
  };
}

/** Runs `check --only events` on a copy whose events.yaml has `from` replaced by `to`. */
function withEvents(from: string, to: string): ReturnType<typeof findings> {
  const dir = copyOfPackage();
  try {
    const text = readFileSync(join(dir, EVENTS), "utf8");
    assert.ok(text.includes(from), `events.yaml holds ${from}`);
    writeFileSync(join(dir, EVENTS), text.replace(from, to));
    return findings(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// Why: the published event document is only usable by off-the-shelf AsyncAPI tools if it is a valid
// AsyncAPI 3.0.0 document, payloads included (they must be the draft-07 multi-format form).
test("the committed AsyncAPI document validates against @asyncapi/specs 3.0.0", () => {
  // The official schema embeds its own draft-07 meta-schema and names formats it does not define, so it
  // compiles only in a non-strict Ajv without its own meta-schema; contract validators stay strict.
  const validate = new Ajv({
    allErrors: true,
    strict: false,
    validateFormats: false,
    meta: false,
    validateSchema: false,
  }).compile(asyncapiSchema);
  const document: unknown = JSON.parse(readFileSync(join(PACKAGE, DOCUMENT), "utf8"));
  assert.equal(validate(document), true, JSON.stringify(validate.errors?.slice(0, 3)));
});

// Why: an event whose payload schema does not exist would publish a message nobody can validate.
test("an event naming an unknown data schema fails the events check", () => {
  const r = withEvents("urn:factory:settings:SettingsSnapshotActivatedEvent:1", "urn:factory:settings:Nope:1");
  assert.equal(r.code, 1);
  assert.deepEqual(r.found, ["unknown-schema events/events.yaml"]);
});

// Why: a type, its data schema and its version must name one major, or consumers decode the wrong shape.
test("an event type whose major differs from its data schema's fails the events check", () => {
  const r = withEvents("factory.settings.snapshot_activated.v1", "factory.settings.snapshot_activated.v2");
  assert.equal(r.code, 1);
  assert.deepEqual(r.found, ["major-mismatch events/events.yaml"]);
});

// Why: documents/ is generated; a hand edit, a forgotten regeneration or a stray file must fail freshness.
test("an edited or extra document fails the freshness check", () => {
  const dir = copyOfPackage();
  try {
    writeFileSync(join(dir, DOCUMENT), `${readFileSync(join(dir, DOCUMENT), "utf8")} `);
    writeFileSync(join(dir, "documents", "asyncapi.v2.json"), "{}\n");
    const r = findings(dir, "freshness");
    assert.equal(r.code, 1);
    assert.deepEqual(r.found, ["stale documents/asyncapi.v1.json", "extra documents/asyncapi.v2.json"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// Why: the event contract must not disappear silently, whether the document is left behind or deleted too.
test("deleting events.yaml fails the gate, with or without the document", () => {
  const dir = copyOfPackage();
  try {
    rmSync(join(dir, EVENTS));
    assert.deepEqual(findings(dir).found, ["missing events/events.yaml"]);
    assert.deepEqual(findings(dir, "freshness").found, [
      "stale documents/catalogue.json",
      "extra documents/asyncapi.v1.json",
    ]);
    rmSync(join(dir, DOCUMENT));
    const r = findings(dir);
    assert.equal(r.code, 1);
    assert.deepEqual(r.found, ["missing events/events.yaml"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// Why: clients learn that interactive control is ready from the project stream.
test("the project stream carries the attach transition fact", () => {
  const doc: unknown = JSON.parse(readFileSync(join(PACKAGE, DOCUMENT), "utf8"));
  assert.ok(isRecord(doc) && isRecord(doc.channels) && isRecord(doc.channels.projectEvents));
  const name = "factory.run.attach_changed.v1";
  const messages = doc.channels.projectEvents.messages;
  assert.ok(isRecord(messages) && Object.hasOwn(messages, name));
  assert.ok(isRecord(doc.components) && isRecord(doc.components.messages));
  const event = doc.components.messages[name];
  assert.ok(isRecord(event));
  assert.deepEqual(event.payload, { $ref: "#/components/schemas/FactEventOfAttachChangedEvent_v1" });
});
