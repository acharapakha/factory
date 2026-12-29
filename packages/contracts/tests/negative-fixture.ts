import { expect } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compatibilityFixture } from "./compat-fixture.ts";

const { run, writeOasdiffStub, commitAll, forget } = compatibilityFixture();

export { run };

/** Builds a minimal git-tracked contracts package with baseline committed at HEAD. */
export function withCompatBase(body: (dir: string, stub: string) => void): void {
  const outer = mkdtempSync(join(tmpdir(), "contracts-nx-compat-"));
  const dir = join(outer, "pkg");
  const stub = writeOasdiffStub(outer);
  try {
    mkdirSync(join(dir, "schemas", "demo"), { recursive: true });
    mkdirSync(join(dir, "fixtures", "valid", "demo", "Item"), { recursive: true });
    mkdirSync(join(dir, "fixtures", "valid", "demo", "Status"), { recursive: true });
    mkdirSync(join(dir, "temporal", "activities"), { recursive: true });
    mkdirSync(join(dir, "documents"), { recursive: true });
    writeFileSync(
      join(dir, "schemas", "demo", "Status.schema.yaml"),
      `$schema: https://json-schema.org/draft/2020-12/schema
$id: urn:factory:demo:Status:1
title: Status
description: Closed status enum.
type: string
enum: [open, closed]
`,
    );
    writeFileSync(
      join(dir, "schemas", "demo", "Item.schema.yaml"),
      `$schema: https://json-schema.org/draft/2020-12/schema
$id: urn:factory:demo:Item:1
title: Item
description: Demo item.
type: object
additionalProperties: false
required: [id, status]
properties:
  id: { type: string, pattern: "^[a-z0-9-]+$" }
  status: { $ref: "urn:factory:demo:Status:1" }
  note: { type: string, maxLength: 100 }
`,
    );
    writeFileSync(join(dir, "fixtures", "valid", "demo", "Status", "open.json"), JSON.stringify({ value: "open" }));
    writeFileSync(
      join(dir, "fixtures", "valid", "demo", "Item", "base.json"),
      JSON.stringify({ value: { id: "item-1", status: "open", note: "hello" } }),
    );
    writeFileSync(
      join(dir, "temporal", "activities", "demo.getItem.v1.yaml"),
      `id: demo.getItem.v1
kind: activity
execution: control
owner: demo
callers: [demo.Worker]
input: urn:factory:demo:Item:1
output: urn:factory:demo:Status:1
identity: none
authority: none
evidence: []
failures: []
lifecycle: published
version: 1.0.0
semantics: "open means active; closed means finished"
`,
    );
    const emptyOas = (title: string) =>
      JSON.stringify({ openapi: "3.1.0", info: { title, version: "1.0.0" }, paths: {}, components: { schemas: {} } });
    writeFileSync(join(dir, "documents", "openapi.public.v1.json"), emptyOas("Public"));
    writeFileSync(join(dir, "documents", "openapi.instance.v1.json"), emptyOas("Instance"));

    const base = run(["baseline", "--root", dir]);
    expect(base.code, base.err).toBe(0);

    commitAll(dir, "base");
    body(dir, stub);
  } finally {
    forget(dir);
    rmSync(outer, { recursive: true, force: true });
  }
}

export const COMPAT_CASES: readonly {
  readonly name: string;
  readonly rule: string;
  readonly oasdiffBreaks: boolean;
  readonly mutate: (dir: string) => void;
}[] = [
  {
    name: "nx-removed-field",
    rule: "directional-old-to-new",
    oasdiffBreaks: true,
    mutate: (dir) => {
      const p = join(dir, "schemas", "demo", "Item.schema.yaml");
      writeFileSync(p, readFileSync(p, "utf8").replace(/ {2}note:.*\n/, ""));
    },
  },
  {
    name: "nx-new-required-input",
    rule: "directional-old-to-new",
    oasdiffBreaks: true,
    mutate: (dir) => {
      const p = join(dir, "schemas", "demo", "Item.schema.yaml");
      writeFileSync(
        p,
        readFileSync(p, "utf8")
          .replace("required: [id, status]", "required: [id, status, owner]")
          .concat("  owner: { type: string, minLength: 1 }\n"),
      );
    },
  },
  {
    name: "nx-changed-enum-meaning",
    rule: "semantics-changed",
    oasdiffBreaks: false,
    mutate: (dir) => {
      const p = join(dir, "temporal", "activities", "demo.getItem.v1.yaml");
      writeFileSync(p, readFileSync(p, "utf8").replace("closed means finished", "closed means cancelled"));
    },
  },
  {
    name: "nx-new-output-enum-member",
    rule: "directional-new-to-old",
    oasdiffBreaks: true,
    mutate: (dir) => {
      const p = join(dir, "schemas", "demo", "Status.schema.yaml");
      writeFileSync(p, readFileSync(p, "utf8").replace("[open, closed]", "[open, closed, paused]"));
      writeFileSync(
        join(dir, "fixtures", "valid", "demo", "Status", "paused.json"),
        JSON.stringify({ value: "paused" }),
      );
    },
  },
];
