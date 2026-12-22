---
id: ADR-0015
feature: credential-isolation
version: 1
status: accepted
date: 2026-12-22
repos: [factory]
supersedes: null
superseded_by: null
related: [ADR-0007, ADR-0008, ADR-0012, ADR-0017]
knowledge_links: []
---

# ADR-0015: A provider adapter is enabled only after a negative credential-access probe passes; a readable-token exception is off by default and requirement-first

Source: the factory architecture review — final design for areas A6 (§9.1–9.3) and A3 (§6.7), and the review verdict (§5, §6).

## Context

Agents must never hold raw credentials. Subscription provider CLIs (`claude`, `codex`, `agy`) keep a login token on disk or in process memory, and an agent's generated code may be able to read it. Whether each CLI keeps the token away from its own tool processes is not known in advance. A provider's failure must never weaken another provider's isolation.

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

The probe record (`credential_isolation_evidence`: image digest, adapter version, config digest, vector results, time) is rerun on every promoted image. The scheduler refuses an adapter whose evidence does not match the session assembly. A credential the agent can read makes the context sensitive from turn 1.

**Surrounding identity and sandbox.** The sandbox holds no factory credential; the gateway is the only door out. A run token (scoped to project, item, assignment, run, attempt and generation, without policy) works only against the gateway and dies with its attempt. Trusted activity workers fetch connector credentials from the secret store inside the activity.

**The token-in-sandbox exception** (default off; nothing in this ADR enables it):

1. The verification spikes run the probe for each required provider and record failures as a delivery gap.
2. If the owner decides to allow a readable token, the requirement that agents never hold raw credentials is **edited first** to name the exception per provider, with an owner decision recorded.
3. Only then may `auth.allow_token_in_sandbox.<provider>: true` be set (`max_layer: user`; the settings tool rejects it without a recorded owner decision and a privileged grant).
4. Five preconditions, checked at provisioning: a dedicated revocable token; egress limited to the provider host; an exact-value outbound scan; the assignment is sensitive from turn 1; no session discovery across projects or assignments (vector 6 must still pass).
5. Each such session records the exception's ledger reference in its assembly.

A `failed` probe can never be lifted this way.

## Alternatives considered

- **Owner-enabled exception first, with the same compensations, editing the requirement afterwards** (the majority's earlier position). Not adopted: it would enable a provider while claiming compliance with a requirement it breaks. The adopted order, requirement first, costs nothing while the default is off; the review records that adopting it removes the dissent.
- **Trusting harness-level permission rules to hide the token.** Rejected: harness rules are a convenience layer, never the boundary; the probe tests actual reachability.
- **Relaxing isolation for all providers when one cannot meet it.** Rejected: one provider's failure never relaxes another.

## Consequences

- A required provider may be unavailable until its probe passes; that is reported as a delivery gap, not worked around.
- Every image promotion reruns the probe (ADR-0017 covers revocation when evidence stops matching).
- If the exception is ever used, those sessions are sensitive from the start, which interacts with taint (ADR-0012).

## Seam or foundational

**Foundational:** probe-first enablement, the outcomes, and "a failed probe is never liftable" are not settings. The exception is a conditional owner decision with a default of **disabled**; its trigger is a probe returning `readable_compensated` for a required provider.

## How it's enforced and tested

- Acceptance: probe vectors 1–7 per adapter and image, rerun after config mutation and after resume; the result is `isolated` or the adapter stays disabled.
- The scheduler checks probe evidence against the session assembly before every placement.
- The settings tool rejects `auth.allow_token_in_sandbox.<provider>` without a recorded owner decision and privileged grant.
- Harness-home isolation is tested by the isolation suite (ADR-0008, ADR-0018).
- **UNVERIFIED:** that any CLI keeps its token away from its own tool processes; that an agent can or cannot mutate the native sandbox config mid-run; that a given provider's terms allow `proxy_injected`. Settled by the probe itself per CLI and image, and by reading the provider terms with owner confirmation.
