# Agent instructions

Every unit has a `CHARTER.md`; read it before changing the unit. `pnpm run boundaries` enforces the charters; a charter change is a boundary change. Its reviewer checks that the charter describes the change truly and that it loosens no boundary. Ask the owner only about a fork: a choice that came up in the work, that neither the architecture nor common sense decides, and whose options pull later work in directions that don't fit together. Such a question names the options, what each would commit later work to, and your recommendation. Decide everything else yourself, also a hard or critical change that follows the design, and say so in the change.

Tests run on `bun test` and start no process: call the public function and pass a stand-in as a parameter. Files named `*.postgres.ts` run on a real database in the isolation jobs, and `images/test` runs on real containers in the images job. No other file starts a program. Before a push, run `pnpm run test:changed`, using `BASE` or `origin/main` as the base. Bun picks the affected test files from the imports, also across packages through `tsconfig.tests.json`. A test that only reads a file without importing it is not picked; CI runs all tests.

In `CHARTER.md` files and `docs/adr/README.md`, write one sentence per line in each paragraph that your change edits, and leave the other paragraphs as they are.
If `packages/contracts/published` clashes with the target branch, take the target's version of the folder, then run `pnpm run generate` and `pnpm run baseline` in `packages/contracts`.

Git hooks (`scripts/git-hooks.ts`, entered by `pnpm install`, Git 2.54 or newer) run Biome on the staged files before a commit, writing corrections except to partly staged files (those are checked as they are on disk), and `turbo run typecheck`, `tsc -p scripts` and `tsc -p deploy/local` before a push of a branch. Without installed dependencies they check nothing.
