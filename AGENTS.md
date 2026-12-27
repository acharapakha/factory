# Agent instructions

Every unit has a `CHARTER.md`; read it before changing the unit. `pnpm run boundaries` enforces the charters; a charter change is a boundary change and needs owner review.

Git hooks (`scripts/git-hooks.ts`, entered by `pnpm install`, Git 2.54 or newer) run Biome on the staged files before a commit, writing corrections except to partly staged files, and `turbo run typecheck` before a push. They don't check `scripts/` or `deploy/local/` types; CI does.
