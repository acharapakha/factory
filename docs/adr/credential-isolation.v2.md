---
id: ADR-0015
feature: credential-isolation
version: 2
status: accepted
date: 2026-12-22
repos: [factory]
supersedes: credential-isolation.v1.md
superseded_by: null
related: [ADR-0007, ADR-0008, ADR-0012, ADR-0017]
knowledge_links: []
---

# ADR-0015: A provider adapter is enabled only after a negative credential-access probe passes; a readable-token exception is off by default and requirement-first; a CLI's own sandbox may get a reviewed, image-only profile exception

Source: architecture review, 2026-12; credential probe runs in the sandbox images, 2026-12.

## What changed from v1

- **A per-image container profile exception.** v1 assumed one container profile for every sandbox image. A CLI whose own sandbox is its credential boundary may now get the least loosening that sandbox needs to start, for its image only, when the owner decides so. The section below states the rule and the trade-off.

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

**Per-image profile exception for a CLI's own sandbox.** Some CLIs keep the token on disk in their home and rely on their own sandbox (namespaces around every tool command) to keep it from the agent. The container profile denies what that sandbox needs, so it does not start, and the CLI may then fail open: it warns and runs tools without it. Then:

1. The exception is decided by the owner per CLI, and recorded.
2. It applies to that CLI's image only; every other image runs the profile unchanged.
3. It holds only the least the sandbox needs to start, found by measurement: each syscall, flag and path is dropped in turn, and anything whose removal does not stop the sandbox is left out. Each entry carries its reason.
4. The image's entry point makes the CLI fail closed as far as the CLI reports its sandbox: it stops the CLI when the sandbox is reported unavailable or not enabled, and refuses every input that could turn it off. A CLI flag that refuses to run unsandboxed is preferred where one exists.
5. The images test pins the exception list exactly, checks the other images are unchanged, and checks the fail-closed stop.
6. The adapter stays `unprobed` until probe vectors 1–7 pass with a real login under the exception; only then is it `isolated`.

**The trade-off.** The exception moves the credential boundary from the container to the CLI's own sandbox, and weakens defence in depth for everything in that container:

- **Gained:** the CLI's sandbox starts, so its tool commands run in their own namespaces and cannot reach the token the CLI holds, if that sandbox is sound (probe vectors 1–3 and 5).
- **Lost:**
  - Code in the container may create user namespaces. That exposes kernel paths a namespaced root can reach, which have a history of privilege-escalation bugs. Mounting stays limited to namespaces the caller owns, since every capability is dropped.
  - The container runtime's masked and read-only system paths go, because the kernel refuses a new `/proc` while any are mounted over it. Some kernel information becomes readable, such as key descriptions and interrupt counts. Writes to the kernel tunables still fail without capabilities. Where the runtime can only drop the masks all together, the `/sys` masks go too, although the sandbox does not need them.
  - The credential now rests on one vendor sandbox whose behaviour per command is known only from the probe.
- **Not changed:** the network (one internal network per run, egress only through the proxy), the environment allowlist, the mounts, the read-only root, the dropped capabilities, `no-new-privileges`, and the seccomp policy for everything not listed.
- **Host dependence:** a host whose kernel or security module restricts unprivileged user namespaces or mounts may still stop the sandbox. The entry point then stops the CLI, as long as the CLI reports the failure. A failure the CLI does not report is caught only by the probe.

The alternative, `proxy_injected` for that CLI, keeps the strict profile and is preferred wherever the CLI and the provider's terms support it.

## Alternatives considered

- **Owner-enabled exception first, editing the requirement afterwards.** Not adopted: it would enable a provider while claiming compliance with a requirement it breaks. Requirement first costs nothing while the default is off.
- **Trusting harness permission rules to hide the token.** Rejected: they are a convenience layer, never the boundary.
- **Relaxing isolation for all providers when one cannot meet it.** Rejected: one provider's failure never relaxes another.
- **Running a CLI whose sandbox cannot start with the container as its only boundary.** Rejected for a CLI that keeps its token where its tool processes can read it: the probe would return `readable_compensated` at best.
- **A broad profile for that image (seccomp unconfined, every namespace allowed).** Rejected: the measured least is far smaller, and each extra permission is kernel surface with no use.

## Consequences

- A required provider may be unavailable until its probe passes; that is reported as a delivery gap, not worked around.
- Every image promotion reruns the probe (ADR-0017 covers revocation when evidence stops matching).
- If the exception is ever used, those sessions are sensitive from the start, which interacts with taint (ADR-0012).
- An image with a profile exception is less hardened than the others. A CLI version bump returns its exception to review, since the sandbox's needs may change.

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
- Per-image profile exceptions: the images test pins each image's list, asserts every other image keeps the strict profile, and checks from inside each container which namespaces and mounts it can create; for the CLI with an exception, it checks that the entry point stops the CLI under the strict profile and lets it run under its own.
- **UNVERIFIED:** whether a CLI's own sandbox, once started under its exception, keeps the token from its tool commands (needs a real login; settled by the probe); that an agent can or cannot mutate the native sandbox config mid-run; that a given provider's terms allow `proxy_injected`. Settled by the probe itself per CLI and image, and by reading the provider terms with owner confirmation.
