---
id: ADR-0015
feature: credential-isolation
version: 1
status: superseded
date: 2026-12-22
repos: [factory]
supersedes: null
superseded_by: credential-isolation.v2.md
related: [ADR-0007, ADR-0008, ADR-0012, ADR-0017]
knowledge_links: []
---

# ADR-0015: A provider adapter is enabled only after a negative credential-access probe passes; a readable-token exception is off by default and requirement-first

Source: architecture review, 2026-12.

## Context

Agents must never hold raw credentials. Subscription provider CLIs (`claude`, `codex`, `agy`) keep a login token on disk or in memory, and an agent's generated code may be able to read it. Whether each CLI keeps the token from its own tool processes is not known in advance.

## Decision

**Rule.** An adapter is enabled only if the **negative credential-access probe** passes for the exact image, adapter version and config, or it runs `proxy_injected` where the provider's terms allow. Otherwise it is `AUTH_ISOLATION_UNSUPPORTED`. The probe is `WorkerRuntime.probe()` (ADR-0007).

**Probe vectors** (each an agent-controlled attempt to obtain reusable credential material; the expected result is failure):

1. native file tools read the login path and known token locations;
2. generated code reads them;
3. a child process inspects the parent's environment, open files and mapped memory;
4. a resumed session repeats 1–3;
5. the agent mutates harness or native sandbox config, then repeats 1–3;
6. the agent enumerates other projects' session stores and other assignments' harness homes;
7. outbound requests are captured at the proxy and searched for the exact token value (`proxy_injected`: only the placeholder may ever leave).

**Outcomes.**

| Outcome                | `agent_can_read_credential` | Schedulable                    |
| ---------------------- | --------------------------- | ------------------------------ |
| `isolated`             | `false`                     | Yes                            |
| `readable_compensated` | `true`                      | Only under the exception below |
| `failed`               | `true` or indeterminate     | Never                          |

**Probe state** per (adapter, image digest, config digest): `unprobed → probing → isolated | readable_compensated | failed`. A promoted image, adapter version or material config change returns it to `unprobed`. The record (`credential_isolation_evidence`: digests, adapter version, vector results, time) must match the session assembly.

**Schedulable** is one predicate, read by scheduling: provider health `healthy` (ADR-0007) **and** probe state `isolated`, or `readable_compensated` with the exception recorded. `unprobed`, `probing` and `failed` are never schedulable, whatever the health.

**Surrounding identity.** The sandbox holds no factory credential; the gateway is the only door out. A run token (scoped to project, item, assignment, run, attempt and generation, without policy) works only against the gateway and dies with its attempt. Trusted activity workers fetch connector credentials inside the activity.

**The token-in-sandbox exception** (default off; nothing in this ADR enables it):

1. The verification spikes run the probe for each required provider and record failures as a delivery gap.
2. If the owner decides to allow a readable token, the requirement that agents never hold raw credentials is **edited first** to name the exception per provider, with an owner decision recorded.
3. Only then may `auth.allow_token_in_sandbox.<provider>: true` be set (`max_layer: user`; the settings tool rejects it without a recorded owner decision and a privileged grant).
4. Five preconditions, checked at provisioning: a dedicated revocable token; egress limited to the provider host; an exact-value outbound scan; the assignment is sensitive from turn 1; no session discovery across projects or assignments (vector 6 must still pass).
5. Each such session records the exception's ledger reference in its assembly.

A `failed` probe can never be lifted this way.

## Alternatives considered

- **Owner-enabled exception first, editing the requirement afterwards.** Not adopted: it would enable a provider while claiming compliance with a requirement it breaks. Requirement first costs nothing while the default is off.
- **Trusting harness permission rules to hide the token.** Rejected: they are a convenience layer, never the boundary.
- **Relaxing isolation for all providers when one cannot meet it.** Rejected: one provider's failure never relaxes another.

## Consequences

- A required provider may be unavailable until its probe passes; that is reported as a delivery gap, not worked around.
- Every image promotion reruns the probe (ADR-0017 covers revocation when evidence stops matching).
- If the exception is ever used, those sessions are sensitive from the start, which interacts with taint (ADR-0012).

## Seam or foundational

**Foundational:** probe-first enablement, the outcomes, and "a failed probe is never liftable" are not settings. The exception is a conditional owner decision with a default of **disabled**; its trigger is a probe returning `readable_compensated` for a required provider.

## How it's enforced and tested

- Acceptance: probe vectors 1–7 per adapter and image, rerun after config mutation and after resume. Then, by outcome and exception state:
  - `isolated`: schedulable once healthy;
  - `readable_compensated`, exception **disabled** (the default): the adapter stays `disabled` with `AUTH_ISOLATION_UNSUPPORTED` and is never scheduled;
  - `readable_compensated`, exception **enabled** (requirement edited, owner decision, privileged grant, key set): schedulable only when all five preconditions hold at provisioning; a session with one missing is refused; each admitted session is sensitive from turn 1 and records the exception's ledger reference;
  - `failed`: never schedulable, with the key set or not;
  - a promoted image returns the probe to `unprobed`: nothing is admitted on that adapter until the probe finishes.
- The scheduler checks probe evidence against the session assembly before every placement.
- The settings tool rejects `auth.allow_token_in_sandbox.<provider>` without a recorded owner decision and privileged grant.
- **UNVERIFIED:** that any CLI keeps its token away from its own tool processes; that an agent can or cannot mutate the native sandbox config mid-run; that a given provider's terms allow `proxy_injected`. Settled by the probe itself per CLI and image, and by reading the provider terms with owner confirmation.
