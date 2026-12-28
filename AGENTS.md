# Agent instructions

Every unit has a `CHARTER.md`; read it before changing the unit. `pnpm run boundaries` enforces the charters; a charter change is a boundary change and needs owner review.

Run `pnpm run test:changed` locally and leave full test suites to CI.

Git hooks (`scripts/git-hooks.ts`, entered by `pnpm install`, Git 2.54 or newer) run Biome on the staged files before a commit, writing corrections except to partly staged files (those are checked as they are on disk), and `turbo run typecheck`, `tsc -p scripts` and `tsc -p deploy/local` before a push of a branch. Without installed dependencies they check nothing.
