---
kind: contracts
name: contracts
purpose: The authoritative wire schemas and Temporal declarations, with generated types, validators and the client SDK.
owner: core
imports: [kernel]
external:
  - {
      name: ajv,
      verdict: direct,
      reason: "standard JSON Schema validator; runtime helpers of the generated standalone code",
    }
  - {
      name: canonicalize,
      verdict: direct,
      reason: "RFC 8785 canonical JSON, by one of the RFC's authors; the digest profile",
    }
  - { name: json-schema-to-typescript, verdict: direct, reason: "standard schema-to-type generator", dev: true }
  - { name: yaml, verdict: direct, reason: "authoring format parser", dev: true }
  - { name: "@asyncapi/specs", verdict: direct, reason: "official AsyncAPI 3 meta-schemas", dev: true }
entries: [".", "./temporal", "./sdk", "./digest"]
---

# contracts (module)

What crosses every boundary of the factory: JSON Schema 2020-12 shapes, the OpenAPI 3.1 API, AsyncAPI 3 events, the MCP tool catalogue, and one declaration per activity, child workflow, signal and Update. It exists so clients, features, workers and connectors that change on their own schedules share one testable account of the wire.

## Boundary

- **Owns:** schemas, declarations (name, version, input and result schema, implementing feature, allowed callers, identity, failure modes), generated types, generated standalone validators, the client SDK, canonical JSON and the digests over it, compatibility fixtures and published baselines.
- **Does not own:** any behaviour behind a declaration (the implementing feature), any network, storage, Temporal client, authorization decision or routing.
- **May import:** `kernel`; `ajv` and `canonicalize` at runtime. The generator and the gate in `scripts/` are dev-only: never exported, and their tools are devDependencies.

## Interface

- `.`: generated types and `validate<Name>(input: unknown): Result<Name, SchemaError>` per schema.
- `./temporal`: typed activity, child-workflow, signal and Update references (names and types only, safe in workflow code).
- `./sdk`: the public API client for client apps.
- `./digest`: `canonicalJson` (pure), and `digest`, `digestBytes` and `stepScopeDigest`, which use `node:crypto`. A separate entry so that domain and workflow code may import `.` but not this.
- `./readers` (pure readers of earlier majors) is added together with the first major 2; there is no earlier major yet.
- One authoritative declaration per shape; transports refer to it by schema ID and never copy it. Activity inputs are closed objects.
- The gate: `pnpm run check`, or `node scripts/cli.ts check [--only <check>] [--json]`. It exits 0 with no findings, 1 with findings and 2 on a usage error, and prints one line per finding: `<check> <rule> <file>: <what>. <fix>`.

## State

Each declaration moves `draft → published → deprecated → retired` under the compatibility rules; the lifecycle is checked in CI, not at runtime.
