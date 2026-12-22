# PoC: Temporal spikes (versioning, bundler guard, fan-out)

Throwaway proof of concept (work type PoC). It lives on a `poc/*` branch and never merges to main.

Runs against the local stack (`pnpm stack:up`; Temporal server 1.33.0) with Temporal TypeScript SDK 1.28.0 on Node 26.
It is a standalone package (its own `pnpm-workspace.yaml` and lockfile), outside the repo's workspace.

```sh
pnpm install
node src/versioning/run.ts   # 1. worker deployment versioning, PINNED, replay of A history on B
node src/guard/run.ts        # 2. does the workflow bundler reject pg, directly and transitively?
node src/fanout/run.ts       # 3. six-task stage: activities vs child workflows (ITER, TASKS env)
```

## Files

- `src/versioning/{a,b}/workflows.ts`: two builds of the `stage` workflow; B adds an `audit` activity first.
- `src/versioning/run.ts`: workers with `workerDeploymentOptions` (deployment `spike-*`, build IDs `A`, `B`),
  `setWorkerDeploymentCurrentVersion`, in-flight A executions, a stopped A worker, and `Worker.runReplayHistory`.
- `src/guard/*.ts`: workflow files that import `pg` directly, transitively, type-only, and not at all.
- `src/fanout/*`: `stageActivities` and `stageChildren` (one child workflow per task).

Findings, commands and outputs are in the private findings note.
