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
  - {
      name: acorn,
      verdict: direct,
      reason: "standard JavaScript parser; rewrites the require calls of generated validators",
      dev: true,
    }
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

- `.`: generated types and `validate<Name>(input: unknown): input is Name` per schema, a type guard that leaves Ajv's errors on `validate<Name>.errors`; the hand-written generics (`Content<T>`) for the schema templates; and `checkRules(value, { projectId? })` with `RULES` and its types (`RuleName`, `RuleViolation`, `RuleContext`): the cross-field rules a schema cannot state (`sensitive-sources`, `untrusted-sources`, `ref-in-project`, `content-labels-retained`, `evidence-labels-retained`, `partial-disposition`, `step-invocation-key`, `final-check-result`, `release-receipt-bound`, `steps-distinct`, `approval-kind`, `step-target-bound`, `fence-advances`, `staged-in-turn`, `message-identity`, `message-body-kind`, `message-labels-retained`, `ask-deadline`, `delivery-state`, `problem-consistent`: a problem's type names its code and a known code has its mapped status; `instance-consistent`: one value never spans two instances; `command-supersedes-other`; `receipt-disposition`: a receipt records a decline (with its recovery, or explicitly none) exactly when declined, a declined one names no result and an applied one names its result; `event-correlation`, `event-version-consistent` and `event-labels-retained`: an event's correlation is its causation's, its type, schema ID and version name one major, and its labels cover every label set anywhere in its data; `retirement-decision`, `retirement-consumers-bound` and `consumers-distinct`: a retirement report decides `retire` only when its three checks pass and nothing is unresolved, and lists each live consumer of its own family and major once; `retirement-representations-bound`: its retained representations are schemas of that family and major; `live-consumer-state`: a live consumer never consumes a `historical_only` or `retired` major), run after the schema check; and `checkStagedAdoption(stored, adopted)`, which compares a stored `StagedRequest` with its adopted form (`adoption-from-staged`, `adoption-keeps-request`, `fence-advances`).
- `.` also holds the error vocabulary as data: `HTTP_STATUS` (the HTTP status of every `KnownProblemCode`: each `ProblemCode` and named bootstrap code), `problemType(code)` (the `urn:factory:problem:<code>` type URI), and `decodeProblemCore(body)`, which reads the `BootstrapProblem` core of a problem body of any major and drops the members the bootstrap does not know.
- The `bootstrap` family (`BootstrapProblem`, `VersionsResponse`) is frozen at major 1. `check --only frozen` holds the v1 baseline in `published/bootstrap/v1/` to a fixed manifest of files and digests; compares each schema's published form with its baseline, allowing only documentation changes and new codes that match the code pattern; pins the code that builds the validators (`src/formats.ts`, `scripts/generate.ts`, `scripts/schemas.ts` by digest, and the Ajv version), so changing it fails until the digest in `scripts/frozen.ts` is bumped deliberately; and runs the frozen sample corpus (`corpus.json`, with boundary samples for every limit and format) through validators compiled with the current generator and `src/formats.ts`. The family refers to no other family, so no change elsewhere reaches it.
- `./temporal`: typed activity, child-workflow, signal and Update references (names and types only, safe in workflow code).
- `./sdk`: the public API client for client apps.
- `./digest`: `canonicalJson` (pure), and `digest`, `digestBytes`, `stepScopeDigest` and `commandKey`, which use `node:crypto`. `commandKey(key)` is the UUIDv5 over the canonical form of a whole `CommandReceiptKey` (project or machine, variant included), checked by its generated validator first (`InvalidReceiptKey`); it is a command's delivery identity, never the bare `commandId`. Its vectors are in `fixtures/digest/command-key/`. `stepScopeDigest`, `verifyStepScopeDigest` and `toApprovalStepScope` check entries with the generated `ApprovalStepScope` validator (security family). A separate entry so that domain and workflow code may import `.` but not this.
- `./readers` (pure readers of earlier majors) is added together with the first major 2; there is no earlier major yet.
- One authoritative declaration per shape; transports refer to it by schema ID and never copy it. Activity inputs are closed objects.
- The gate: `pnpm run check`, or `node scripts/cli.ts check [--only <check>] [--json]`. It exits 0 with no findings, 1 with findings and 2 on a usage error, and prints one line per finding: `<check> <rule> <file>: <what>. <fix>`.
- The generator: `pnpm run generate` rewrites `generated/` from `schemas/<family>/<Name>.schema.yaml`: one type module per schema, one standalone ESM validator per family (`.js` with a `.d.ts`), and `generated/index.ts`. Never edit `generated/` by hand: the `freshness` check fails on any difference. Authored files must pass `scripts/authoring.schema.json` and the wire-profile lint (`check --only profile`); each rule has a fixture in `fixtures/negative/profile/`. A template is a schema with one `x-factory-param` node; a field instantiates it with `x-factory-generic: { of, arg }`, published as the closed schema `<Template>Of<Arg>`, in which a common `Ref` may only name `<Arg>`.
- Machine shapes (schemas named `Machine<…>`) are content-free: `check --only profile` rule `content-free-machine` walks each one, everything it refers to or instantiates, and every argument a `Machine<…>` template is instantiated with, and rejects a `labels` or `projectId` field, a `Content` envelope, an untyped node, an array with no item schema, an open enum, and any string or map key whose pattern is not on the allowlist of bounded identifier, digest, instant and version patterns in `scripts/machine.ts` (a closed enum, a const and a `uuid` are allowed).
- The command and event templates (`Command`, `MachineCommand`, `FactEvent`, `MachineFactEvent`; TS types in `src/generics.ts`) are proved through the probe family in `fixtures/envelopes/`, which instantiates each one (`tests/envelopes.test.ts`).
- Stored-digest fixtures: `fixtures/negative/step-scope/*.json`, each `{ "description", "value" }`: a stored `ApprovalStepScope` that passes its schema and every rule and is refused only by `verifyStepScopeDigest` (tested in `tests/step-scope.test.ts`). The vectors in `fixtures/digest/step-scope/` are never edited; a new case is a new file.
- Adoption fixtures: `fixtures/negative/messaging/*.json`, each `{ "description", "rejectedBy", "stored", "adopted" }`: two `StagedRequest` rows that each pass their schema and every rule, refused by `checkStagedAdoption` with exactly the named rule (tested in `tests/staged-adoption.test.ts`).
- The settings catalogue: `settings/keys.yaml`, one entry per key (type, default, merge, max layer and optional min layer, machine-settable, widen gate, apply points, optionally conditional on another key's value), checked against `scripts/settings-keys.schema.json` and by `check --only settings`, whose rules each have a fixture in `fixtures/negative/settings/` (apart from `blocked`, given while the profile has findings). An open template parameter's pattern may not admit an `Object.prototype` name. A `pending` key is checked but not published. The generator derives from it the `settings` schemas `SettingsValues`, `SettingsPatch` (every key's patch check, once), `SettingsPatchFor<Layer>` (one per writable layer: `SettingsPatch` limited to that layer's keys), `SettingsProvenance`, `SettingsKeyProvenance`, `PolicyWidenDelta`, `SettingsWriteCommand`, `SettingsKey`, `SettingsLayer` and `SettingsApplyPoint`, with their types and validators (the patches and the write command in `validators/settings-patch.js`), and `generated/settings/keys.ts`: `settingsKeyMeta`, `settingsConstraints`, `SETTINGS_LAYERS`, `WritableSettingsLayer`, `SettingsKeyMeta`, `PolicyKey`, `WidenablePolicyKey`, `SettingsPatchByLayer` and `SettingsPatchFor<L>`. `settingsApplyPoint(key, values)` resolves an unordered key's apply point. A template key with an open parameter is one map-valued key; a closed parameter expands into fixed keys. A `SettingsWriteCommand` that touches a key with widen gate `t3` or `t3_citation` must carry `stepUpProof`, and one that touches a `t3_citation` key must also carry `privilegedGrantRef`. Its user layer is the scope `"_instance"`. A `union_deny` key cannot be unset in a patch. Checks that need the prior or baseline values are left to domain validation: a direct write of a widenable key that loosens it relative to the pack preset (a project may widen only through `policy.widen.{ruleId}`); any loosening above the project layer; a replacement list that drops an entry from a `union_deny` key; whether a `PolicyWidenDelta` names the true baseline; whether the proof and grant are valid for the key and value.
- Family fixtures: `fixtures/valid/<family>/<Name>/*.json` and `fixtures/invalid/<family>/<Name>/*.json`, each `{ "value", "projectId"?, "rejectedBy"? }`. `check --only fixtures` requires a valid fixture per schema, passes every valid one, and requires each invalid one to be rejected by exactly the check its `rejectedBy` names (`schema` or a rule).

## State

Each declaration moves `draft → published → deprecated → retired` under the compatibility rules; the lifecycle is checked in CI, not at runtime.
