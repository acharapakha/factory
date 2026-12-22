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

Source: architecture review, 2026-12.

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
- **`probe()`** returns adapter and CLI versions, the image digest, a self-test result, the credential probe outcome (`isolated | readable_compensated | failed`) and the declared capabilities.
- **Declared capabilities** (`RuntimeCapabilities`): transport, `nativeResume`, `nativeResumeBatchProof`, `nativeFork`, `nativeInteractiveAttach`, `harnessHomeRelocation`, `structuredOutput`, `usageReporting`, `interrupt`, `quotaPolling`. Every unverified capability defaults to its safe or disabled value until its test passes.
- **`SessionSpec`** carries the fence (`runId`, `attemptId`, `generation`), the project and assignment, a `workspace`, the assignment's harness home, one gateway MCP endpoint (the run token is injected, never in workflow history), the compiled harness rules and skills directory, the model profile, the authority ceiling and the context labels. The workspace is a tagged variant:

```ts
type SessionWorkspace =
  | { kind: "clone"; path: string } // the assignment's isolated clone, read-write
  | { kind: "none" }; // a fresh web researcher for a released question
```

`none` is valid only for a researcher assignment created for a release receipt (ADR-0014); provisioning refuses `none` for any other assignment and `clone` for that one. Mount rules for both variants are in ADR-0008.

- **Turn sub-machine.** Inside the run states `in_turn` and `recovering`, a turn runs `binding_batch → presenting → executing → committing`. It starts after the run's `admitting` state has reserved the turn (`turn.reserved`) and hands back through the run machine's own events: `turn.committed`, `turn.abandoned` (nothing presented), `turn.limit`, `turn.lost`, `delivery.refused`; `run.fenced{reason}` crosses inwards. Stop, cancel and `run.fenced` are one parent-level interrupt, accepted in every non-final turn substate and ending in `stopping_handoff`; in `committing` it waits for any in-flight checkpoint, so a committed turn stays committed (ADR-0005). A commit that cannot reach the database retries in `committing`. A rate or quota limit is a normal result, never a failure count. No wait or attached session holds an execution slot.
- **Provider health machine** per provider and machine: `unverified`, `healthy`, `rate_limited`, `down`, `recovering`, `degraded_behaviour`, `degraded_incompatible`, `disabled`. `disabled → healthy` needs a passing credential probe, or the owner exception when the probe is `readable_compensated`; a `failed` probe is never lifted (ADR-0015).
- **Schedulable is one predicate:** health `healthy` **and** a credential probe of `isolated`, or `readable_compensated` with the exception recorded. After an image promotion nothing is admitted until the probe finishes. It is part of `provider_eligible`, the guard on a recovery attempt and an explicit resume.
- **Adapter traps live in the adapter**, e.g. always close stdin for `codex exec`; never pass `--bare` to `claude`.
- **Adding a provider** is one new `connector-runtime-<x>` package and one registration line.

## Alternatives considered

- **Driving CLIs through a scraped terminal.** Rejected: unstructured, fragile to CLI changes, and no reliable usage, limit or tool-call events.
- **Separate ports for the quota probe and the credential probe.** Dropped: each provider answers both through its own CLI, so they are `probe()` and `pollQuota()`.
- **A mandatory workspace path for every session.** Rejected: a fresh web researcher must get no workspace; an empty directory would still be a mount.
- **A separate run lifecycle machine for the runtime**, with its own state names (`ready`, `waiting_quota`, `done`, …). Rejected: there is one run machine; the runtime owns only the turn sub-machine and uses the run machine's names.
- **In-place failover inside one run.** Rejected: one run has one provider, one assembly, one home and one probe result; failover is a new run with a successor link.

## Consequences

- The core never branches on provider. Scheduling reads capabilities and health, not CLI names.
- Capabilities that are not proven stay off. For example, without batch-marker proof a resumed session is always re-presented its batch with `possiblySeen: true`.
- CLI drift moves the provider to `degraded_incompatible` until a fixed adapter or pin is promoted.

## Seam or foundational

The port shape is foundational. Each adapter is a seam: chosen by provider bindings in settings, swappable without core changes.

## How it's enforced and tested

- Boundary checks (ADR-0002): only `session` host activities import `ports/worker-runtime`; workflows and agents cannot.
- Each adapter runs its self-test on start and on CLI version change; a failure drives the health machine.
- Contract tests per adapter against the port's typed events.
- Provisioning tests: a `none` workspace for an ordinary assignment, and a `clone` for a released-question researcher, are both refused.
- UNVERIFIED, each settled by a platform spike with a safe fallback: `agy` load and fork keep history (else `nativeResume`, `nativeFork` off); the batch marker is findable in resumed history (else `nativeResumeBatchProof` off); a relocated per-assignment home with a shared login (ADR-0008); auto-update can be disabled (else read-only binary and egress block); limit events and exit codes (else error classification, estimated usage); the credential probe (ADR-0015).
