# tooling-boundaries

The `boundaries` CLI reads every unit's `CHARTER.md` and checks that the code keeps the boundaries the charter declares. CI runs it as its own job, and it fails closed: input it cannot read is a failure.

A unit is a folder with a charter: a package of its own, or a folder of a package that holds one kind (`packages/domain/work`).

## Commands

Run these from the repo root:

| Command                                                                       | What it does                                                                                                                      |
| ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm run boundaries`                                                         | Runs every check except the bundle check (`boundaries check`).                                                                    |
| `pnpm run boundaries:bundle`                                                  | Checks each workflow bundle and the exact third-party files in the contracts root (`boundaries bundle`).                          |
| `pnpm run boundaries:fixtures`                                                | Proves each rule: every `fixtures/fx-*` tree must fail its own check alone, and the clean tree must pass (`boundaries fixtures`). |
| `pnpm run boundaries:protected`                                               | Lists changed protected paths (`boundaries protected`).                                                                           |
| `node packages/tooling-boundaries/src/cli.ts generate`                        | Rewrites the generated files from the charters. Never edit those files by hand.                                                   |
| `node packages/tooling-boundaries/src/cli.ts new <kind> <name> --purpose "…"` | Scaffolds a unit.                                                                                                                 |

Add `--only <check>` to `check` to run one check, and `--root <dir>` to check another tree.

## Where things are

- `CHARTER.md`: what each check enforces, rule by rule.
- `src/`: one file per check.
- `fixtures/`:
  - `clean`: a tree that passes every check.
  - `fx-*`: overlays on `clean` that each break one rule.
  - `ok-*`: overlays that must pass.
- `tests/`: black-box tests of the CLI.
