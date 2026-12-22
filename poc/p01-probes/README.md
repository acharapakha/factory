# PoC: P01 probes (boundary toolchain, workflow sandbox globals)

Throwaway proof of concept (work type PoC). It lives on a `poc/*` branch and never merges to main.
A standalone pnpm workspace (its own `pnpm-workspace.yaml` and lockfile) outside the repo's workspace,
with three tiny workspace packages under `packages/` linked by pnpm symlinks and resolved through `exports`.

Node 26, pnpm 12, TypeScript 7.1.2, dependency-cruiser 18.9.1, Biome 2.6.11, @swc/core 1.16.32, Temporal SDK 1.28.0.

```sh
pnpm install
pnpm exec depcruise packages --output-type err-long   # (a) import forms across workspace packages
pnpm exec biome lint packages                          # (b) extends + per-glob purity overrides (+ GritQL plugin)
node src/swc/probe.ts                                  # (c) @swc/core and typescript/sync on TS 7 syntax
node src/bundle/probe.ts                               # (d) module list of bundleWorkflowCode, two ways
node src/sandbox/run.ts live && node src/sandbox/run.ts replay   # T03, needs the local stack (pnpm stack:up)
```

Recorded command output is in `out/`. Findings are in the private findings note.
