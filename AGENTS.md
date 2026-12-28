# Agent instructions

Every unit has a `CHARTER.md`; read it before changing the unit. `pnpm run boundaries` enforces the charters; a charter change is a boundary change. Its reviewer checks that the charter describes the change truly and that it loosens no boundary. Ask the owner only about a fork: a choice that came up in the work, that neither the architecture nor common sense decides, and whose options pull later work in directions that don't fit together.

Git hooks (`scripts/git-hooks.ts`, entered by `pnpm install`, Git 2.54 or newer) run Biome on the staged files before a commit, writing corrections except to partly staged files (those are checked as they are on disk), and `turbo run typecheck`, `tsc -p scripts` and `tsc -p deploy/local` before a push of a branch. Without installed dependencies they check nothing.
