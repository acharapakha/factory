---
kind: tooling
name: boundaries
purpose: Generate boundary rules from charters and contracts, and run the boundary checks.
owner: core
imports: [kernel]
external:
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
- `boundaries fixtures [--isolated | --combined] [--dir <fixtures>]` proves the checks bite: the clean tree passes; each `fx-*` fixture fails its own check alone with only its rule, and fails the whole gate; every rule has a fixture.
- A check that cannot run reports `unavailable` and fails the run; it is never a pass.
- Implemented so far: C1 (charter present, front matter valid, kind and name match the folder, no empty section) and C9 (no dev-only unit in runtime dependencies). The other checks, `generate`, `bundle` and `new` arrive with their own changes.

## State

The gate run: `checking → passed | failed` for `check`, `proving → passed | failed` for `fixtures`; `generating` joins with the generator. Nothing is stored between runs.
