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
  - {
      name: typescript,
      verdict: direct,
      reason: "parses sources for what the import graph cannot show (loaders, exports, path mappings)",
    }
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

- **Owns:** the charter schema (`src/charter.schema.json`), the generator, checks C1–C11, the negative fixtures, the fixture runner, and the `boundary_change` machine file with its generated table.
- **Does not own:** the charters (each unit), contract content (`contracts`), the table registry (`platform-db`), Biome itself (the `lint` job applies the generated purity config to every file; C4 runs the same config so its fixtures prove it).
- **May import:** `kernel`; its external tools. Dev-only: never a runtime dependency of anything (C9).

## Interface

- `boundaries check [--only <check>] [--json] [--root <dir>]` runs every check but C7 (or the ones named) and exits 0 when they pass and 1 otherwise. It prints one line per finding, `<check> <rule> <file>: <what is wrong>. <how to fix>`, then a verdict line; `--json` prints the run instead.
- `boundaries generate [--root <dir>]` writes the generated files under `packages/tooling-boundaries/generated/` from the charters and removes any other file there. Generated files are committed and never edited by hand. It fails, and C2 is `unavailable`, while any unit lacks a valid charter. So far it writes `units.json` (each unit's path, kind, name and package name), `depcruise.json` (C3's dependency-cruiser options and rules; the root `.dependency-cruiser.cjs` loads it, to run dependency-cruiser by hand), C4's Biome purity config `biome.purity.json` with its GritQL plugin `no-math-random.grit`, which the root `biome.json` extends, and `allowlists/<feature>.json` for each feature whose charter declares a workflow zone (C7).
- `boundaries bundle [--json] [--root <dir>]` runs C7 alone, as `check` does; it has its own CI step because it bundles real code.
- `boundaries fixtures [--isolated | --combined] [--dir <fixtures>]` proves the checks bite: the clean tree passes every check; each `fx-*` fixture fails its own check alone with only its rule, and fails the gate (the checks `check` runs, plus its own); each `ok-*` fixture passes its own check alone (other checks may reject it on purpose); every rule has a fixture. Each tree is built in a temporary folder, with each unit's dependencies linked into its `node_modules` as `pnpm install` does (workspace ones to their unit, registry ones to a stub that exports only its root); fixture sources may hold no symlinks.
- `boundaries protected --base <rev> [--root <dir>]` prints, as Markdown, every protected path changed from `<rev>` to HEAD and the diff of the generated files; the `boundaries` CI job writes it to its summary.
- `boundaries new <kind> <name> --purpose <text> [--entry <entry>]... [--root <dir>]` creates `packages/<kind>-<name>` (`packages/<kind>` for kernel, contracts, ports and testkit; `apps/<name>` for an app) with `package.json` (named `@acharapakha/factory-<folder>`, `exports` and scripts by kind), `tsconfig.json`, an empty source file per entry, and a `CHARTER.md` whose front matter is valid and whose sections hold placeholder text (the purpose under the title, the entries under Interface), then regenerates. The untouched unit passes every check. `--entry` picks a feature's zones (default all four) or names each port of the ports unit (each with its `conformance` entry). It refuses, before reading the units or writing anything: an unknown kind, a malformed name or purpose, a feature named `platform`, a folder name already in use (case ignored), a package name already in use, a symlink anywhere on the path to the new folder, an area or the generated folder, and a file in the generated folder that is not generated; it never overwrites. `generate` also refuses a symlinked folder above the generated folder.
- A check that cannot run reports `unavailable` and fails the run; it is never a pass.
- Implemented so far:
  - C1: charter present, front matter valid, kind and name match the folder, no empty section.
  - C2: generated files are fresh; runtime workspace dependencies equal the units the charter imports (`imports`, `domains`, `ports` and each zone's `imports`); third-party dependencies equal `external` (`dev: true` ones in `devDependencies`), each dependency is resolved from its spec, never its key alone (an `npm:` alias is checked by its target, a path by the unit it reaches; git and URL specs fail); a workspace unit in `devDependencies` never satisfies an import; workspace `devDependencies` other than testkit and tooling units must be imported too; ports and pack units have no runtime dependencies; `exports` equal `entries` (without `entries`, kernel, domain, platform, connector, tooling and testkit units export `"."`); `tables` match the registry `packages/platform-db/schema/tables.yaml` (a feature's `owns` equals what the registry gives it, `appends` are platform tables, `reads` are registered, only features own or co-write, and no feature is named `platform`), and a charter with `tables` fails while there is no registry; exactly one charter, the feature whose activity it is, declares `co_writes`, and it matches the registry's `co_writes` entry, whose tables the registry gives to its `owner` (until that feature exists, none does).
  - C3: the import matrix, in three passes over every unit folder. It fails closed: an import it cannot trace or resolve is a finding.
    - dependency-cruiser runs the generated per-edge rules twice: once with the conditions Node 26 resolves an `import` with by default (`node-addons`, `node`, `import`, `module-sync`, `default`), and once with the type checker's (`types` first). An `exports` map that sends the two to different files is checked both ways. The other passes read Node's view. Nothing is excluded: `node_modules` (whole path segments) and the fixture trees are only not followed, so an import into either still shows. Every import form counts: static, type-only, dynamic, re-export, and imports in tests. Only `import type { … }` and `export type { … }` count as type-only: a declaration whose names are all inline types (`import { type A } from "x"`) still loads its module under Node's type stripping and `verbatimModuleSyntax`, though dependency-cruiser calls it type-only, so it fails as `inline-type-import` in every unit. Rules match on paths, since workspace imports resolve through their symlinks to `packages/...`. An import that cannot be resolved keeps its specifier as its path.
    - A graph walk over the cruise checks the matrix per kind and feature zone. A feature's zone carries through the feature's own files that the zone reaches, so a shared file is held to every zone that uses it. The walk also checks that a cross-unit import uses the target's package name with a subpath it exports, and lands on the file that subpath names. It finds cycles, and it follows the runtime graph from host and api zones across every unit.
    - The TypeScript compiler parses sources for loaders, exports and path mappings.
  - Its rules:
    - `no-domain-to-domain`, `no-feature-to-feature`, `no-feature-to-connector`.
    - `workflow-zone-pure`: a workflow zone imports only these:
      - kernel;
      - contracts' `./temporal` (and `.` type-only);
      - the domains its `workflow.imports` lists;
      - its own workflow files;
      - `@temporalio/workflow`.
    - `workflow-not-own-activities`.
    - `host-zone-no-db`: host activities never reach platform-db, `pg` or `kysely`, directly or by any runtime path. A transitive finding names the file whose import completes the path.
    - `api-zone-no-temporal`: an api zone never reaches platform-temporal or `@temporalio/*`, by the same test.
    - `app-not-to-domain` and `app-ports-type-only` apply to server apps.
    - `client-contracts-only` applies to client apps (an app whose charter has `bin`). A client app imports only these:
      - its own files;
      - the contracts `./sdk` entry;
      - installed packages;
      - Node built-ins.
    - `connector-own-port-only`: a connector imports only the ports entries of its `implements_port`.
    - `ports-no-runtime`: ports code imports at run time only kernel and ports, and never a conformance suite. Suites are dev-only code and exempt themselves. Beyond `src/`, every file the unit's runtime entries reach (a `*` entry stands for every file it matches), wherever it sits in the unit, imports at run time only kernel and the unit's own files.
    - `import-matrix`: the matrix cells no rule above covers:
      - kernel and pack import nothing;
      - contracts imports kernel;
      - domain imports kernel and contracts;
      - ports imports kernel and contracts;
      - a connector imports kernel, contracts, ports, and platform except platform-temporal;
      - platform imports kernel, contracts and platform;
      - a control-activities zone imports kernel, contracts, its declared domains, ports and platform;
      - a host zone imports kernel, contracts, its declared domains, ports, platform-otel and platform-scan;
      - an api zone imports kernel, contracts, its declared domains, ports, and platform except platform-temporal;
      - only platform-temporal, server apps, and the activity zones (`@temporalio/activity` only) import `@temporalio/*`;
      - testkit and tooling are imported only from tests and dev-only units, and a test file that production code imports loses that allowance;
      - nothing imports an app;
      - a feature file that no zone reaches breaks only what every zone forbids.
    - `entry-points-only`, the ways past a unit's entry points:
      - any import that does not resolve, third-party subpaths included: a deep import past `exports`, an undeclared package, or an alias only the type checker follows;
      - a relative import into another unit;
      - a cross-unit import that does not use the target's package name and an exported subpath, or that lands on another file than that subpath names (a link under the same name to another folder, say);
      - an import of anything outside every unit and the root `node_modules`, of a package folder inside a unit, or of a fixture tree;
      - a loader the import graph cannot trace, in one of these forms:
        - a computed `import()`;
        - `import.meta.resolve`;
        - `require`, `createRequire` or `getBuiltinModule`, named, by dot or by literal key. In a unit's `generated/` files only, a property named `require` (a schema field) is data; `module.require` never is;
        - any reference to a CommonJS global (`module`, `require`, `exports`, `__filename`, `__dirname`), since units are ES modules;
        - a member of `process`, `module`, `require` or `globalThis` read by a computed key;
        - importing `node:module`.

        Tooling and testkit units are exempt, and so is a unit's `scripts/` folder until production code (neither a test nor a script) imports a file from it. The aim is to stop careless code; deliberately obfuscated code is out of scope;
      - `compilerOptions.paths` in a unit's effective `tsconfig.json`;
      - a feature zone entry whose `exports` target is outside its zone folder (`./src/<zone>/`).
    - `tests-through-entry-points`: a unit's test code reaches its `src/` only through the files its `exports` name. Test code is `tests/`, `test/`, `__tests__/`, `*.test.*` and `*.spec.*`.
    - `cowrite-type-confined`: take the `co_writes` activity `<feature>.<method>`.
      - Only `src/activities/<method-kebab>.ts` imports `src/generated/<method-kebab>-tx.ts`.
      - That file exports only functions, classes and constants: no types, export lists, re-exports or defaults (checked on its syntax tree).
    - `sql-tag-in-platform-db-only`: only platform-db imports `kysely` at run time.
    - `no-circular`: cycles of runtime imports. `import type` and a type-position `import()` are erased; a cycle that needs them is none.
  - How C3 reports:
    - Each import is reported once. The graph walk skips an edge a dependency-cruiser rule already reported.
    - The fixtures prove each rule alone.
    - Zero modules cruised makes C3 unavailable.
  - C4: purity of every domain's `src/` and every feature's `src/workflows/`. Both zones forbid Node built-ins, I/O packages (`pg`, `kysely`, `nats`, `@opentelemetry/*`), the global objects (`globalThis`, `global`, `self`, `window`), `.constructor`, `.prototype` and `__proto__` access, a computed member access with a non-literal key unless the chain is rooted in a name the file binds itself (`items[i]` and `byId[key]` pass; a global or built-in, a function or class expression, a literal or a call result fails), `valueOf`, `call`, `bind` and `apply` on `Math`, `Date` or a global object, and the globals `process`, `fetch`, `XMLHttpRequest`, `WebSocket`, `require`, `module`, `exports`, `Buffer`, `crypto`, `performance`, `setTimeout`, `setInterval`, `setImmediate`, `queueMicrotask`, `eval`, `Function`, `WeakRef`, `FinalizationRegistry`, `SharedArrayBuffer`, `Atomics` and `console`, used or shadowed. Domains also forbid `Date`, TC39 `Temporal`, `Intl` and `toLocaleString`, `toLocaleDateString` and `toLocaleTimeString` calls (they read the clock or the host locale), any `@temporalio/*` import, and any use of `Math` other than `Math.<member>` with a member other than `random`; an alias, destructuring, or computed member of `Math` fails. Workflows may read `Date`, `Temporal` and `Math.random`, which the workflow sandbox makes replay-deterministic (ADR-0002), but may not import the activity, client or worker SDKs. C4 guards against ordinary code drifting into nondeterminism or I/O; deliberately obfuscated code is left to the workflow sandbox, C7's real-bundle check and review, so C4 prefers one generic fail-closed rule to a list of spellings. It parses every file of the zones itself with `@swc/core`, so a folder Biome skips (`generated/`) is still checked, and it fails closed: an import whose module is not a literal string, a URL module (`data:`, `blob:` and any other scheme but `node:`), a type-position `import("…")` naming a forbidden package, a subpath import (`#…`), an alias resolved through the unit's manifest to a forbidden package, a `biome-ignore` comment (`purity-suppressed`), and a file it cannot parse, a symlink or a file of another type (`zone-unanalysable`) are findings. The `lint` job applies the same lists through the generated Biome config for fast feedback; C4 also lints canary files with a copy of the root `biome.json` and fails as `purity-not-wired` when any canary line goes unflagged: a missing `extends`, or an override or `includes` that turns the rules off for a zone. Fixture trees are kept out of the formatter and linter, so their bypass shapes stay as written.
  - C6: contract integrity. Declarations live in the contracts unit, one file per contract: `temporal/{activities,children,signals,updates}/<id>.yaml`, each with `id` (`<family>.<operation>.v<major>`, also the file name), `kind` (`activity`, `child`, `signal` or `update`, matching the folder), `execution` (`control` or `host` for an activity, `workflow` for a child), `owner` (the implementing feature), `callers` (at least one `<family>.<WorkflowType>` or `<family>.dispatcher`, where the family is the feature name in camel case), `receivers` (signals and Updates only, at least one `<family>.<WorkflowType>`) and `input` (a schema `$id` under the unit's `schemas/`); other fields are the contracts unit's own. A file that does not parse or lacks those fields, any other file there, a repeated id, a symlink and a folder that holds no declarations are `contracts-unreadable`. Charters name contracts in `workflow.calls` (`activities`, `children`, `signals`, `cancels`), `workflow.receives` (`signals`, `updates`), `activities.implements` and `host_activities.implements`, and `api.dispatches` (the signals and Updates its handlers deliver through the outbox); a workflow zone names its workflow types in `workflow.types`. Every name must be declared (`provisional-name`, which also fails a name marked ` (p)`, declared or not, and every name while there are no declarations), with the kind its field expects, a control or host activity in the matching zone (`contract-kind-mismatch`). Each contract has exactly one implementer, the feature its `owner` names: activities by `implements`, children by `workflow.types`, signals and Updates by `workflow.receives` (`two-implementers`; `wrong-implementer`, also when the owner exists and implements nothing). Callers and receivers agree both ways: a charter's call, dispatch or receive must be listed in the declaration (`caller-not-authorized`, `receiver-mismatch`), and every caller and receiver a declaration lists must declare its part in its charter (`undeclared-caller`, `receiver-mismatch`); a party whose feature does not exist yet is not checked. The owner must be a feature or domain of the workspace, whether or not anything implements the contract yet (`wrong-implementer` otherwise). Every input is a closed shape, never a generic envelope. At its root that is an object with `additionalProperties: false` and at least one property, a `$ref` to one, or a `oneOf`/`anyOf` of them (a `discriminator` beside it is fine); every property, item and map value is closed in turn, where below the root a scalar (a `type` of string, number, integer, boolean or null, a `const` or an `enum`), an array with closed `items`, a nullable closed object (never the root) and a declared map (`type: object`, `x-factory-map` with a `key`, closed values, and no other keys such as `properties`) are closed too. Other `x-` keys only annotate. A root map, `x-factory-generic`, a key C6 does not follow (`allOf`, `not`, conditionals, pattern properties, `prefixItems`, `contains`), a `$ref` no schema declares, a schema C6 cannot read and an input no schema declares are `open-input`. Every file under `schemas/` is a `.schema.yaml` with a string `$id` (`contracts-unreadable` otherwise), and two features whose names give the same family are `contracts-unreadable`. Zones (`workflow`, `activities`, `host_activities`, `api`) belong to feature charters only; on any other kind they fail C1. A provisional name may leave out its version (`run.stop (p)`).
  - C7: no file in the tree outside `packages/tooling-boundaries/fixtures/` (and, matched exactly, this checker's own `src/bundle.ts` and its `tests/` folder, which name the option) names the bundler's `ignoreModules`. Files are read with `@swc/core`, with no text prefilter: an identifier anywhere (key, member, shorthand, class field, binding; escapes decoded), or any string an expression may evaluate to (literals, templates, `+`, `concat`, `join` and `const` names, a name bound by several `const`s counting as any of them and a name the file also binds any other way (a parameter, `let`, `var`, function, class, import or catch binding) counting as unknown; folds are memoized, cycles are unknown, and past a budget of values, length or steps the file is `scan-unanalysable`: computed keys, `Reflect.set`, code passed to `eval` or `Function`). C7 guards against ordinary code drifting, not deliberate obfuscation, so what it cannot read fails as `scan-unanalysable`: bundler options (an object with `workflowsPath`, `webpackConfigHook` or another bundler key) with a computed key it cannot fold, `eval` or `Function` (bare, through `globalThis`, `global`, `self` or `window`, or indirect as `(0, eval)`) given code that is not a constant, and a parsed input that does not parse. The scan covers `dist/`, extensionless scripts and files reached through symlinks; JSON is read as data (as a JavaScript expression when it has comments); an extensionless script is parsed when its shebang runs node and read as raw text otherwise; a name built at run time from anything else is out of reach. `workflow.imports` may name only the kernel, contracts and domains (`workflow-import-not-allowed` otherwise, including the feature itself), and every unit's package name must be an npm name (`unit-name-invalid`), checked before C7 links units by name. Every workflow zone (a feature whose charter declares one, that has `src/workflows/`, or that exports `./workflows`) is bundled from the real targets of its `./workflows` export (every condition but `types`); a zone with no such target, or a target that does not exist, is `zone-without-entry`. Each target is bundled with Temporal's own bundler; a webpack hook lists every module it built, and each must be on the feature's allowlist: the zone's own files, the units its charter's `workflow.imports` may name, and the `@temporalio/workflow` closure (`@temporalio/workflow`, `@temporalio/common`, `nexus-rpc`, `ms`, `long`). A module with no file is allowed only when it is one the SDK itself ignores, or a dynamic-import context inside the allowlist. A file under a `node_modules` folder inside a unit counts as workspace code, not as a package. A type-only import is erased and passes. The worker must return exactly one result per target, holding its entry; otherwise, or when a bundle fails with nothing outside the allowlist, C7 is `unavailable`. Outcomes are reused for an identical tree, so the fixture runs bundle each tree once. Workspace packages resolve by name through temporary links, so a fixture tree needs no install.
  - C8: a server app only registers and binds. C8 allowlists what a server app may hold and use; anything else fails. An app is a client app, which C8 leaves to the import rules, when its charter's `bin` lists exactly the commands its `package.json` `bin` ships, each to a file of the app; any other app, including one whose charter is invalid or whose two lists differ, is a server app. Its code is `src/main.ts` and `src/bindings/*.ts`: any other file in the app is `app-extra-module`, and so is a relative import, `require` or literal `import()` from either into any other file (such as one under `tests/`), a `#` subpath import, and an absolute path or URL. From the modules that start or load code it may import only `fork` (`child_process`), `Worker` and the thread's own state (`worker_threads`) and `createRequire` (`module`), each by a named import under its own name; `fork` and `new Worker` take only a literal path to `src/main.ts` or a binding (`new URL(literal, import.meta.url)` for a worker) and no other argument (no `execArgv`, `env` or `argv`), and a loader made by `createRequire` counts as `require`. Of the Node built-ins it may import only assert, async_hooks, buffer, child_process, crypto, diagnostics_channel, dns, events, fs, http, http2, https, module, net, os, path, perf_hooks, process, querystring, stream, string_decoder, timers, tls, url, util, worker_threads and zlib (and their subpaths); any other (`test`, `vm`, `repl`, ...) is `app-extra-module`. Its `package.json` scripts are exactly `start: node src/main.ts`, `typecheck: tsc -p tsconfig.json` and `test: node --test 'tests/**/*.test.ts'`, or a subset. The only other files allowed are `CHARTER.md`, `README.md`, `package.json`, `tsconfig.json` and `tests/`, and the git-ignored `node_modules/`, `dist/` and `.turbo/` at the app's root, which are not read: code reaches them only by a relative import, reported above, or by package name, which the import rules govern. `src/main.ts` exports nothing (no `export` but `export {}`, no `export =`, no `module.exports` or `exports.x` assignment, and neither handed to a call such as `Object.assign`), and `package.json` has no `exports`, `imports`, `main`, `module`, `types` or `bin` (`app-exports`); bindings may export what `main.ts` calls. A server app with no `src/main.ts` is `app-no-main`. A symlink anywhere in the app (never followed), a code file that does not parse, an `import()` or `require` of a computed name, and a manifest that is not JSON are `app-unanalysable`. Which units a server app may import (no domain) is the import rules' part, not C8's.
  - C9: no dev-only unit in runtime dependencies.
  - C10: every protected glob has its own owned line in `.github/CODEOWNERS`, with no owner-less line after it.
- The registry fields C2 reads: `tables.<table>.owner` (a feature name, or `platform` for platform-appended tables) and `co_writes: { activity, tables, owner }`.
- The other checks arrive with their own changes.

## State

The gate run: `checking → passed | failed` for `check`, `proving → passed | failed` for `fixtures`. `check` regenerates in memory and C2 fails on any difference, rather than running a separate `generating` step. Nothing is stored between runs.

A boundary change, the process this unit gates, is the machine `machines/boundary_change.machine.json`, with its generated table in `src/machines/` (`sim gen`).
