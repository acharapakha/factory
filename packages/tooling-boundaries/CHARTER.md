---
kind: tooling
name: boundaries
purpose: Generate boundary rules from charters and contracts, and run the boundary checks.
owner: core
imports: [kernel]
external:
  - { name: dependency-cruiser, verdict: direct, reason: "standard import-rule engine; reads TypeScript 7.1" }
  - { name: ajv, verdict: direct, reason: "standard JSON Schema validator for charter front matter" }
  - { name: yaml, verdict: direct, reason: "front matter parsing" }
entries: ["."]
bin: [boundaries]
---

# tooling-boundaries (tooling)

Reads every `CHARTER.md` and the contract declarations, generates the committed rule files (dependency-cruiser rules, Biome purity overrides, allowlists, typed `calls.ts` per workflow zone, per-feature database types), and runs the boundary checks, including the proof that each rule still catches its fixture. It exists so boundaries are enforced by a machine, from one source.

## Boundary

- **Owns:** the charter schema (`src/charter.schema.json`), the generator, checks C1–C3 and C5–C11, the negative fixtures, the fixture runner.
- **Does not own:** the charters (each unit), contract content (`contracts`), the table registry (`platform-db`), Biome itself (the `lint` job runs C4 from the generated file).
- **May import:** `kernel`; its external tools. Dev-only: never a runtime dependency of anything (C9).

## Interface

- `boundaries check [--only <check>] [--json] [--root <dir>]` exits 0 when every check passes and 1 otherwise. It prints one line per finding, `<check> <rule> <file>: <what is wrong>. <how to fix>`, then a verdict line; `--json` prints the run instead.
- `boundaries generate [--root <dir>]` writes the generated files under `packages/tooling-boundaries/generated/` from the charters and removes any other file there. Generated files are committed and never edited by hand. It fails, and C2 is `unavailable`, while any unit lacks a valid charter. So far it writes `units.json` (each unit's path, kind, name and package name) and `depcruise.json` (C3's dependency-cruiser options and rules; the root `.dependency-cruiser.cjs` loads it, to run dependency-cruiser by hand).
- `boundaries fixtures [--isolated | --combined] [--dir <fixtures>]` proves the checks bite: the clean tree passes; each `fx-*` fixture fails its own check alone with only its rule, and fails the whole gate; every rule has a fixture. Each tree is built in a temporary folder, with each unit's workspace dependencies linked into its `node_modules` as `pnpm install` does; fixture sources may hold no symlinks.
- `boundaries protected --base <rev> [--root <dir>]` prints, as Markdown, every protected path changed from `<rev>` to HEAD and the diff of the generated files; the `boundaries` CI job writes it to its summary.
- `boundaries new <kind> <name> --purpose <text> [--entry <entry>]... [--root <dir>]` creates `packages/<kind>-<name>` (`packages/<kind>` for kernel, contracts, ports and testkit; `apps/<name>` for an app) with `package.json` (named `@acharapakha/factory-<folder>`, `exports` and scripts by kind), `tsconfig.json`, an empty source file per entry, and a `CHARTER.md` whose front matter is valid and whose sections hold placeholder text (the purpose under the title, the entries under Interface), then regenerates. The untouched unit passes every check. `--entry` picks a feature's zones (default all four) or names each port of the ports unit (each with its `conformance` entry). It refuses, before reading the units or writing anything: an unknown kind, a malformed name or purpose, a feature named `platform`, a folder name already in use (case ignored), a package name already in use, a symlink anywhere on the path to the new folder, an area or the generated folder, and a file in the generated folder that is not generated; it never overwrites. `generate` also refuses a symlinked folder above the generated folder.
- A check that cannot run reports `unavailable` and fails the run; it is never a pass.
- Implemented so far:
  - C1: charter present, front matter valid, kind and name match the folder, no empty section.
  - C2: generated files are fresh; runtime workspace dependencies equal the units the charter imports (`imports`, `domains`, `ports` and each zone's `imports`); third-party dependencies equal `external` (`dev: true` ones in `devDependencies`), each dependency is resolved from its spec, never its key alone (an `npm:` alias is checked by its target, a path by the unit it reaches; git and URL specs fail); a workspace unit in `devDependencies` never satisfies an import; workspace `devDependencies` other than testkit and tooling units must be imported too; ports and pack units have no runtime dependencies; `exports` equal `entries` (without `entries`, kernel, domain, platform, connector, tooling and testkit units export `"."`); `tables` match the registry `packages/platform-db/schema/tables.yaml` (a feature's `owns` equals what the registry gives it, `appends` are platform tables, `reads` are registered, only features own or co-write, and no feature is named `platform`), and a charter with `tables` fails while there is no registry; exactly one charter, the feature whose activity it is, declares `co_writes`, and it matches the registry's `co_writes` entry, whose tables the registry gives to its `owner` (until that feature exists, none does).
  - C3: the import matrix, run by dependency-cruiser over every unit folder. Nothing is excluded: `node_modules` and the fixture trees are only not followed, so an import into either still shows. Every import form counts: static, type-only, dynamic, re-export, and imports in tests. Rules match on paths, since workspace imports resolve through their symlinks to `packages/...`; an import that cannot be resolved keeps its specifier as its path. The rules:
    - `no-domain-to-domain`, `no-feature-to-feature`, `no-feature-to-connector`.
    - `workflow-zone-pure`: a feature's `src/workflows/` imports only kernel, contracts' `./temporal` (and `.` type-only), the domains its `workflow.imports` lists, its own workflow files and `@temporalio/workflow`. `workflow-not-own-activities`.
    - `host-zone-no-db` (`src/activities/host/` never reaches platform-db, `pg` or `kysely`) and `api-zone-no-temporal` (`src/api/` never reaches platform-temporal or `@temporalio/*`): reachability, so a zone cannot get there through its unit's other files.
    - `app-not-to-domain` and `app-ports-type-only` for server apps; `client-contracts-only` for client apps (an app whose charter has `bin`): its own files, the contracts `./sdk` entry, installed packages and Node built-ins.
    - `connector-own-port-only`: only the ports entries of its `implements_port`. `ports-no-runtime`: ports code imports at run time only kernel and ports, and never a conformance suite (suites are dev-only code and exempt themselves).
    - `entry-points-only`: any import that does not resolve, other than of a third-party package the unit declares (a deep import past `exports`, an undeclared unit, an alias only the type checker follows); a relative import into another unit; an import of anything outside every unit and the root `node_modules`, of a package folder inside a unit, or of a fixture tree; `node:module` (`createRequire`) in domain, feature, connector, platform and app code; and a feature zone entry whose `exports` target is outside its zone folder (`./src/<zone>/`).
    - `tests-through-entry-points`: a unit's test code (`tests/`, `test/`, `__tests__/`, `*.test.*`, `*.spec.*`) reaches its `src/` only through the files its `exports` name.
    - `cowrite-type-confined`: for the `co_writes` activity `<feature>.<method>`, only `src/activities/<method-kebab>.ts` imports `src/generated/<method-kebab>-tx.ts`, and that file exports no types, lists or re-exports.
    - `sql-tag-in-platform-db-only`: only platform-db imports `kysely` at run time.
    - `no-circular`: cycles of runtime imports; a cycle with a type-only step is allowed.
    - The rules are cut so that one import breaks one rule where they can be; the fixtures prove each rule alone. Zero modules cruised makes C3 unavailable.
  - C9: no dev-only unit in runtime dependencies.
  - C10: every protected glob has its own owned line in `.github/CODEOWNERS`, with no owner-less line after it.
- The registry fields C2 reads: `tables.<table>.owner` (a feature name, or `platform` for platform-appended tables) and `co_writes: { activity, tables, owner }`.
- The other checks and `bundle` arrive with their own changes.

## State

The gate run: `checking → passed | failed` for `check`, `proving → passed | failed` for `fixtures`. `check` regenerates in memory and C2 fails on any difference, rather than running a separate `generating` step. Nothing is stored between runs.
