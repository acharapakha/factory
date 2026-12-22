# PoC: Temporal spikes (versioning, bundler guard, fan-out)

Throwaway proof of concept (work type PoC). It lives on a `poc/*` branch and never merges to main.

Runs against the local stack (`pnpm stack:up`; Temporal server 1.33.0) with Temporal TypeScript SDK 1.28.0 on Node 26.
It is a standalone package (its own `pnpm-workspace.yaml` and lockfile), outside the repo's workspace.

```sh
pnpm install
node src/versioning/run.ts   # 1. worker deployment versioning, PINNED, replay of A history on B
node src/guard/run.ts        # 2. does the workflow bundler reject pg, directly and transitively?
node src/fanout/run.ts       # 3. six-task stage: activities vs child workflows (ITER, TASKS env)
node src/p02/versioning/run.ts  # P02-T01 V4, V6, V8: continue-as-new across builds, abandon child, runner queue
node src/p02/dispatch/run.ts    # P02-T01 V7: max-attempts-1 activity after a worker SIGKILL (control: 3)
node src/p02/guard/run.ts       # P02-T02: replay args guard on changed activity / child arguments
```

P02 probes name every deployment, task queue and workflow ID with a `p02-` prefix.

## Files

- `src/versioning/{a,b}/workflows.ts`: two builds of the `stage` workflow; B adds an `audit` activity first.
- `src/versioning/run.ts`: workers with `workerDeploymentOptions` (deployment `spike-*`, build IDs `A`, `B`),
  `setWorkerDeploymentCurrentVersion`, in-flight A executions, a stopped A worker, and `Worker.runReplayHistory`.
- `src/guard/*.ts`: workflow files that import `pg` directly, transitively, type-only, and not at all.
- `src/fanout/*`: `stageActivities` and `stageChildren` (one child workflow per task).
- `src/p02/versioning/`: `defs.ts` built as A and B (`item`, `humanStep`, `parent`, `hostCall`).
- `src/p02/dispatch/`: `dispatch` workflow and a worker process that `run.ts` kills.
- `src/p02/guard/`: `interceptor.ts` (outbound interceptor to a sink), `check.ts` (`replayWithArgsGuard`),
  builds `wf-a`, `wf-b-args`, `wf-b-child`.

Findings, commands and outputs are in the private findings note.
