---
kind: tooling
name: boundaries
purpose: Generate boundary rules from charters and contracts, and run the boundary checks.
owner: core
imports: [kernel]
external:
  - { name: ajv, verdict: direct, reason: "standard JSON Schema validator for charter front matter" }
  - { name: yaml, verdict: direct, reason: "front matter parsing" }
  - { name: "@swc/core", verdict: direct, reason: "AST for the checks that need one: fast and in-process" }
  - { name: "@temporalio/worker", verdict: direct, reason: "the real workflow bundler for C7" }
  - { name: "@temporalio/workflow", verdict: direct, reason: "the workflow SDK a fixture tree's bundle resolves (C7)" }
  - {
      name: pg,
      verdict: direct,
      dev: true,
      reason: "the real persistence client the C7 fixtures must keep out of a bundle",
    }
  - {
      name: "@biomejs/biome",
      verdict: direct,
      reason: "the repo's linter; C4 proves the generated purity config is wired into it",
    }
entries: ["."]
bin: [boundaries]
---

# tooling-boundaries (tooling)

Reads every `CHARTER.md` and the contract declarations, generates the committed rule files (dependency-cruiser rules, Biome purity overrides, allowlists, typed `calls.ts` per workflow zone, per-feature database types), and runs the boundary checks, including the proof that each rule still catches its fixture. It exists so boundaries are enforced by a machine, from one source.

## Boundary

- **Owns:** the charter schema (`src/charter.schema.json`), the generator, checks C1–C11, the negative fixtures, the fixture runner.
- **Does not own:** the charters (each unit), contract content (`contracts`), the table registry (`platform-db`), Biome itself (the `lint` job applies the generated purity config to every file; C4 runs the same config so its fixtures prove it).
- **May import:** `kernel`; its external tools. Dev-only: never a runtime dependency of anything (C9).

## Interface

- `boundaries check [--only <check>] [--json] [--root <dir>]` runs every check but C7 (or the ones named) and exits 0 when they pass and 1 otherwise. It prints one line per finding, `<check> <rule> <file>: <what is wrong>. <how to fix>`, then a verdict line; `--json` prints the run instead.
- `boundaries generate [--root <dir>]` writes the generated files under `packages/tooling-boundaries/generated/` from the charters and removes any other file there. Generated files are committed and never edited by hand. It fails, and C2 is `unavailable`, while any unit lacks a valid charter. So far it writes `units.json` (each unit's path, kind, name and package name), C4's Biome purity config `biome.purity.json` with its GritQL plugin `no-math-random.grit`, which the root `biome.json` extends, and `allowlists/<feature>.json` for each feature whose charter declares a workflow zone (C7).
- `boundaries bundle [--json] [--root <dir>]` runs C7 alone, as `check` does; it has its own CI step because it bundles real code.
- `boundaries fixtures [--isolated | --combined] [--dir <fixtures>]` proves the checks bite: the clean tree passes every check; each `fx-*` fixture fails its own check alone with only its rule, and fails the gate (the checks `check` runs, plus its own); each `ok-*` fixture passes its own check alone (other checks may reject it on purpose); every rule has a fixture.
- `boundaries protected --base <rev> [--root <dir>]` prints, as Markdown, every protected path changed from `<rev>` to HEAD and the diff of the generated files; the `boundaries` CI job writes it to its summary.
- `boundaries new <kind> <name> --purpose <text> [--entry <entry>]... [--root <dir>]` creates `packages/<kind>-<name>` (`packages/<kind>` for kernel, contracts, ports and testkit; `apps/<name>` for an app) with `package.json` (named `@acharapakha/factory-<folder>`, `exports` and scripts by kind), `tsconfig.json`, an empty source file per entry, and a `CHARTER.md` whose front matter is valid and whose sections hold placeholder text (the purpose under the title, the entries under Interface), then regenerates. The untouched unit passes every check. `--entry` picks a feature's zones (default all four) or names each port of the ports unit (each with its `conformance` entry). It refuses, before reading the units or writing anything: an unknown kind, a malformed name or purpose, a feature named `platform`, a folder name already in use (case ignored), a package name already in use, a symlink anywhere on the path to the new folder, an area or the generated folder, and a file in the generated folder that is not generated; it never overwrites. `generate` also refuses a symlinked folder above the generated folder.
- A check that cannot run reports `unavailable` and fails the run; it is never a pass.
- Implemented so far:
  - C1: charter present, front matter valid, kind and name match the folder, no empty section.
  - C2: generated files are fresh; runtime workspace dependencies equal the units the charter imports (`imports`, `domains`, `ports` and each zone's `imports`); third-party dependencies equal `external` (`dev: true` ones in `devDependencies`), each dependency is resolved from its spec, never its key alone (an `npm:` alias is checked by its target, a path by the unit it reaches; git and URL specs fail); a workspace unit in `devDependencies` never satisfies an import; workspace `devDependencies` other than testkit and tooling units must be imported too; ports and pack units have no runtime dependencies; `exports` equal `entries` (without `entries`, kernel, domain, platform, connector, tooling and testkit units export `"."`); `tables` match the registry `packages/platform-db/schema/tables.yaml` (a feature's `owns` equals what the registry gives it, `appends` are platform tables, `reads` are registered, only features own or co-write, and no feature is named `platform`), and a charter with `tables` fails while there is no registry; exactly one charter, the feature whose activity it is, declares `co_writes`, and it matches the registry's `co_writes` entry, whose tables the registry gives to its `owner` (until that feature exists, none does).
  - C4: purity of every domain's `src/` and every feature's `src/workflows/`. Both zones forbid Node built-ins, I/O packages (`pg`, `kysely`, `nats`, `@opentelemetry/*`), the global objects (`globalThis`, `global`, `self`, `window`), `.constructor`, `.prototype` and `__proto__` access, a computed member access with a non-literal key unless the chain is rooted in a name the file binds itself (`items[i]` and `byId[key]` pass; a global or built-in, a function or class expression, a literal or a call result fails), `valueOf`, `call`, `bind` and `apply` on `Math`, `Date` or a global object, and the globals `process`, `fetch`, `XMLHttpRequest`, `WebSocket`, `require`, `module`, `exports`, `Buffer`, `crypto`, `performance`, `setTimeout`, `setInterval`, `setImmediate`, `queueMicrotask`, `eval`, `Function`, `WeakRef`, `FinalizationRegistry`, `SharedArrayBuffer`, `Atomics` and `console`, used or shadowed. Domains also forbid `Date`, TC39 `Temporal`, `Intl` and `toLocaleString`, `toLocaleDateString` and `toLocaleTimeString` calls (they read the clock or the host locale), any `@temporalio/*` import, and any use of `Math` other than `Math.<member>` with a member other than `random`; an alias, destructuring, or computed member of `Math` fails. Workflows may read `Date`, `Temporal` and `Math.random`, which the workflow sandbox makes replay-deterministic (ADR-0002), but may not import the activity, client or worker SDKs. C4 guards against ordinary code drifting into nondeterminism or I/O; deliberately obfuscated code is left to the workflow sandbox, C7's real-bundle check and review, so C4 prefers one generic fail-closed rule to a list of spellings. It parses every file of the zones itself with `@swc/core`, so a folder Biome skips (`generated/`) is still checked, and it fails closed: an import whose module is not a literal string, a URL module (`data:`, `blob:` and any other scheme but `node:`), a type-position `import("…")` naming a forbidden package, a subpath import (`#…`), an alias resolved through the unit's manifest to a forbidden package, a `biome-ignore` comment (`purity-suppressed`), and a file it cannot parse, a symlink or a file of another type (`zone-unanalysable`) are findings. The `lint` job applies the same lists through the generated Biome config for fast feedback; C4 also lints canary files with a copy of the root `biome.json` and fails as `purity-not-wired` when any canary line goes unflagged: a missing `extends`, or an override or `includes` that turns the rules off for a zone. Fixture trees are kept out of the formatter and linter, so their bypass shapes stay as written.
  - C7: no file in the tree outside `packages/tooling-boundaries/fixtures/` (and this checker's own `src/bundle.ts` and `tests/`, which name the option) names the bundler's `ignoreModules`. Files are read with `@swc/core`, with no text prefilter: an identifier anywhere (key, member, shorthand, class field, binding; escapes decoded), or any string an expression always evaluates to (literals, templates, `+`, `concat`, `join` and constants: computed keys, `Reflect.set`, code passed to `eval` or `Function`). The scan covers `dist/`, extensionless scripts and files reached through symlinks; JSON is read as data, and a file that does not parse is read as raw text; a name built at run time from anything else is out of reach. `workflow.imports` may name only the kernel, contracts and domains (`workflow-import-not-allowed` otherwise, including the feature itself), and every unit's package name must be an npm name (`unit-name-invalid`), checked before C7 links units by name. Every workflow zone (a feature whose charter declares one, that has `src/workflows/`, or that exports `./workflows`) is bundled from the real targets of its `./workflows` export (every condition but `types`); a zone with no such target, or a target that does not exist, is `zone-without-entry`. Each target is bundled with Temporal's own bundler; a webpack hook lists every module it built, and each must be on the feature's allowlist: the zone's own files, the units its charter's `workflow.imports` may name, and the `@temporalio/workflow` closure (`@temporalio/workflow`, `@temporalio/common`, `nexus-rpc`, `ms`, `long`). A module with no file is allowed only when it is one the SDK itself ignores, or a dynamic-import context inside the allowlist. A file under a `node_modules` folder inside a unit counts as workspace code, not as a package. A type-only import is erased and passes. The worker must return exactly one result per target, holding its entry; otherwise, or when a bundle fails with nothing outside the allowlist, C7 is `unavailable`. Outcomes are reused for an identical tree, so the fixture runs bundle each tree once. Workspace packages resolve by name through temporary links, so a fixture tree needs no install.
  - C9: no dev-only unit in runtime dependencies.
  - C10: every protected glob has its own owned line in `.github/CODEOWNERS`, with no owner-less line after it.
- The registry fields C2 reads: `tables.<table>.owner` (a feature name, or `platform` for platform-appended tables) and `co_writes: { activity, tables, owner }`.
- The other checks arrive with their own changes.

## State

The gate run: `checking → passed | failed` for `check`, `proving → passed | failed` for `fixtures`. `check` regenerates in memory and C2 fails on any difference, rather than running a separate `generating` step. Nothing is stored between runs.
