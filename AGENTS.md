# Agent instructions

Every unit has a `CHARTER.md`; read it before changing the unit. `pnpm run boundaries` enforces the charters; a charter change is a boundary change. Its reviewer checks that the charter describes the change truly and that it loosens no boundary. Ask the owner only about a fork: a choice that came up in the work, that neither the architecture nor common sense decides, and whose options pull later work in directions that don't fit together. Such a question names the options, what each would commit later work to, and your recommendation. Decide everything else yourself, also a hard or critical change that follows the design, and say so in the change.

Locally, run `pnpm run test:changed` and the test files that your ticket names, never the whole suite of a package or an app: CI runs those.

In `CHARTER.md` files and `docs/adr/README.md`, write one sentence per line in each paragraph that your change edits, and leave the other paragraphs as they are.
Git can then join changes to different sentences of a paragraph.
If `packages/contracts/published` clashes with the target branch, take the target's version of the folder and run `pnpm run baseline` in `packages/contracts`.

Git hooks (`scripts/git-hooks.ts`, entered by `pnpm install`, Git 2.54 or newer) run Biome on the staged files before a commit, writing corrections except to partly staged files (those are checked as they are on disk), and `turbo run typecheck`, `tsc -p scripts` and `tsc -p deploy/local` before a push of a branch. Without installed dependencies they check nothing.
