---
id: ADR-0007
feature: worker-runtime
version: 1
status: accepted
date: 2026-12-22
repos: [factory]
supersedes: null
superseded_by: null
related: [ADR-0004, ADR-0005, ADR-0006, ADR-0008, ADR-0015]
knowledge_links: []
---

# ADR-0007: Every provider CLI sits behind one capability-declared `WorkerRuntime` port

Source: the factory architecture review — final design for area A3 (§2.1, §2.5, §4.1–4.2) and the review verdict.

## Context

The factory drives several coding-agent CLIs (`claude`, `codex`, `agy`, more later). They differ in transport, resume, fork, quota reporting and credential handling. Scheduling, the lifecycle and security must not depend on which CLI runs. Adding a provider must not change the core.

## Decision

- **One port, `ports/worker-runtime`**, implemented by one connector package per provider (`connector-runtime-claude`, `-codex`, `-agy`). It is called only by the `session` feature's host activities on the runner — never by workflows, never by agents.

```ts
interface WorkerRuntime {
  readonly provider: ProviderId;
  probe(input: ProbeInput): Promise<RuntimeProbeResult>;
  start(spec: SessionSpec): Promise<SessionHandle>;
  resume(ref: SessionRef, spec: SessionSpec): Promise<SessionHandle>;
  pollQuota?(account: ProviderAccountRef): Promise<QuotaObservation | null>;
}
```

- **Structured protocol only.** Each adapter speaks its CLI's structured stream (`stream-json`, `exec-jsonl` or ACP) and emits typed `RuntimeEvent`s (`session.started`, `tool.requested`, `usage`, `turn.completed`, `turn.limit`, `error{class}`, …). A terminal is never scraped.
- **`probe()`** returns adapter and CLI versions, the image digest, a self-test result, the credential probe outcome (`isolated | readable_compensated | failed`) and the declared capabilities. The credential probe and quota polling are folded into this port; they are not separate ports.
- **Declared capabilities** (`RuntimeCapabilities`): transport, `nativeResume`, `nativeResumeBatchProof`, `nativeFork`, `nativeInteractiveAttach`, `harnessHomeRelocation`, `structuredOutput`, `usageReporting`, `interrupt`, `quotaPolling`. Every unverified capability defaults to its safe or disabled value until its test passes.
- **`SessionSpec`** carries the fence (`runId`, `attemptId`, `generation`), the isolated workspace, the assignment's harness home, one gateway MCP endpoint (the run token is injected, never in workflow history), the model profile, the authority ceiling and the context labels.
- **Turn sub-machine.** Inside the lifecycle's run states `in_turn` and `recovering`, a turn runs `binding_batch → presenting → executing → committing`. It hands back to the run machine's own state names — `idle`, `suspended`, `awaiting_input`, `awaiting_approval`, `attached`, `completed`, `failed` — through the boundary events `turn.reserved`, `turn.committed`, `turn.limit`, `turn.lost` and `delivery.refused`. A rate or quota limit is a normal result, never a failure count. Failover is a new successor run. Every wait releases the execution slot.
- **Provider health machine** per provider and machine: `unverified → healthy | degraded_incompatible | disabled`; `healthy → rate_limited | down | degraded_behaviour | degraded_incompatible | disabled`; `down → recovering → healthy`. `disabled → healthy` only with a passing credential probe, or through the owner exception path when the probe result is `readable_compensated`. A `failed` probe is never lifted by a setting (see ADR-0015).
- **Adapter traps are encoded in the adapter**, e.g. always close stdin for `codex exec`, never pass `--bare` to `claude`, treat any denied action or an empty success from `agy` as failure.
- **Adding a provider** is one new `connector-runtime-<x>` package and one registration line.

## Alternatives considered

- **Driving CLIs through a scraped terminal.** Rejected: unstructured, fragile to CLI changes, and no reliable usage, limit or tool-call events.
- **Separate ports for the quota probe and the credential probe.** Dropped: each provider answers both through its own CLI, so they belong to the runtime port (`probe()`, optional `pollQuota()`).
- **A separate run lifecycle machine for the runtime area**, with its own state names (`ready`, `waiting_quota`, `done`, …). Rejected: there is one run machine, owned by the lifecycle design; the runtime area owns only the turn sub-machine and uses the run machine's names.
- **In-place failover inside one run.** Rejected: one run has one provider, one assembly, one home and one probe result; failover is a new run with a successor link.

## Consequences

- The core never branches on provider. Scheduling reads capabilities and health, not CLI names.
- Capabilities that are not proven stay off. For example, without batch-marker proof a resumed session is always re-presented its batch with `possiblySeen: true`.
- Each adapter must ship a self-test and the negative credential probe; CLI drift moves the provider to `degraded_incompatible` until a fixed adapter or pin is promoted.

## Seam or foundational

The port shape is foundational. Each adapter is a seam: chosen by provider bindings in settings, swappable without core changes.

## How it's enforced and tested

- Boundary checks (ADR-0002): only `session` host activities import `ports/worker-runtime`; workflows and agents cannot.
- Each adapter runs its self-test on start and on CLI version change; a failure drives the health machine.
- Contract tests per adapter against the port's typed events.
- UNVERIFIED, each settled by a named platform spike, with a safe fallback:
  - `agy` session load and fork preserve history (fallback: `nativeResume` and `nativeFork` off);
  - resumed histories can be searched for the batch marker (fallback: `nativeResumeBatchProof` off);
  - each CLI accepts a relocated per-assignment home with a shared login (see ADR-0008);
  - each CLI can disable auto-update (fallback: read-only binary and egress block);
  - limit events and exit codes per CLI (fallback: error classification, estimated measurement);
  - the negative credential probe per CLI (see ADR-0015).
