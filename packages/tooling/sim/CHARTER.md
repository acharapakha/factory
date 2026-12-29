---
kind: tooling
name: sim
purpose: Generate typed transition tables from machine files, check the files, and run cross-machine scenarios.
owner: core
imports: []
external:
  - { name: typescript, verdict: direct, dev: true, reason: "typechecks generated tables in tests" }
  - {
      name: "@typescript/typescript-wasip1-wasm",
      verdict: direct,
      dev: true,
      reason: "in-process TypeScript for tests",
    }
  - {
      name: "@acharapakha/statechart",
      verdict: direct,
      reason: "validator and simulator the machines were designed with",
    }
entries: ["."]
bin: [sim]
---

# tooling-sim (tooling)

Turns each validated machine file into a typed transition table, checks that the files still validate, that the tables match them and that their text is public-safe, and runs the cross-machine scenarios through the statechart simulator. It exists so domain code cannot drift from the machine it implements, and flows are simulated before and after they are built.

## Boundary

- **Owns:** the generator and the shape of the generated table, the scenario format and runner, the staging folder for machine files whose owner unit does not exist yet (`machines/<owner unit>/`), the scenarios (`scenarios/*.json`), and the public-text rule.
- **Does not own:** the machines (each owner unit's `machines/`), the hand-written guards and builders (each domain), the validator and simulator (`@acharapakha/statechart`), Temporal (not used).
- **May import:** its external tool only. Dev-only: never a runtime dependency of anything.

## Interface

- `sim gen [--check] [--root <dir>]` writes `<unit>/src/machines/<name>.generated.ts` for every `<unit>/machines/<name>.machine.json` (a unit is a folder of `packages/` or `apps/`, or a folder with a charter inside a package) and removes generated files no machine file stands behind; `--check` writes nothing and exits 1 when any is missing, different or orphaned. Generated files are committed and never edited by hand. `gen` refuses, before writing or removing anything, a target path with a symlink at or below the unit (the unit, `src`, `src/machines` or the file). A table holds the state, event and guard unions, `<NAME>_INITIAL` and `<NAME>_FINAL`, one id per transition (`from.event.to`, with `.when_<guard>` where two transitions share all three), `FromOf`, `EventOf` and `ToOf`, and `<name>Step(tag, type, guard)`, which returns the transition that fires or null: transitions are tried in file order, the first whose guard is true fires, an unguarded one always fires.
- `sim check [--root <dir>]` prints one line per finding, `<file>: <rule>: <detail>`, then a verdict, and exits 0 or 1. Rules: `machine-file` (unreadable or malformed), `validate` (the statechart tool's errors), `fresh`, `unique-name`, `staged-placement` (a staged file outside an owner folder, or whose owner unit exists), `public-text` (design-document references, section signs and identifier tokens in machine files and scenarios).
- `sim scenarios [--root <dir>]` runs every scenario, one `statechart simulate --from` call per step, then fires every declared transition once and checks one rejected event per machine. It prints the traces and both coverage tables as Markdown, then a verdict, and exits 1 when a step ends in another state than expected, an event is refused unexpectedly, a negative rerun still passes, or a transition does not fire as declared.
- `.` exports the same as functions (`generate`, `check`, `runScenarios`, `renderMachine`, `parseMachine`, `parseScenario`).
- Exit 2 on bad usage, or when the root (`--root`, else the nearest folder above) holds no `pnpm-workspace.yaml`.

## State

The run: `checking → passed | failed` for `check` and `scenarios`. Each scenario instance holds its current state and each bound effect step its invocation row while the scenario runs; nothing is stored between runs.
