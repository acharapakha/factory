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

# ADR-0015: A provider adapter is enabled only after a credential-access probe; every provider CLI runs native on its own login, under a recorded readable-token exception where the probe finds the token readable; a CLI's own sandbox may get a reviewed, image-only profile exception

Source: architecture review, 2026-12; credential probe runs in the sandbox images, 2026-12.

> **Amended 2026-12-28.** For `claude` and `codex` the probe no longer runs at each start of the runner, and since 2026-12-29 the same holds for `agy`. Their closed start settings are tested by hand, once for each new version of the program, before a release: with `scripts/start-options.ts` for Claude and Codex, and with the runtime-agy connector’s `runCheck` for Antigravity. A turn that still uses a tool of the host fails. Where this record requires the probe before an adapter is enabled, that now holds only for a connector that brings a `probe` of its own.

## What changed from v1

- **Native mode for every provider.** v1 kept the readable-token exception off and preferred `proxy_injected`. The owner has now taken the exception for `claude`, `codex` and `agy`: each runs native on its own login, with narrowed preconditions. `proxy_injected` is kept as a fallback and is not built in the first milestones.
- **A per-image container profile exception.** v1 assumed one container profile for every sandbox image. A CLI whose own sandbox is its credential boundary may now get the least loosening that sandbox needs to start, for its image only, when the owner decides so. The section below states the rule and the trade-off.

## Context

Agents must never hold raw credentials. Subscription provider CLIs (`claude`, `codex`, `agy`) keep a login token on disk or in memory, and an agent's generated code may be able to read it. Whether each CLI keeps the token from its own tool processes is not known in advance.

## Decision

**Rule.** Every provider adapter runs in native mode, on its own login, and is enabled only after the **credential-access probe** has run for the exact image, adapter version and config: `isolated` enables it as `native_isolated`; `readable_compensated` enables it only under the recorded token-in-sandbox exception below; anything else is `AUTH_ISOLATION_UNSUPPORTED`. `proxy_injected` is kept as a fallback design and is not built in the first milestones. The probe is `WorkerRuntime.probe()` (ADR-0007).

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

**The token-in-sandbox exception** (taken by a recorded owner decision for `claude`, `codex` and `agy`; any other provider stays off until decided the same way):

1. The verification spikes run the probe for each required provider and record the outcome.
2. The requirement that agents never hold raw credentials names the exception per provider, with the owner decision recorded, **before** the key is set.
3. Only then may `auth.allow_token_in_sandbox.<provider>: true` be set (`max_layer: user`; the settings tool requires the recorded owner decision and a privileged grant).
4. Three preconditions, checked at provisioning:
   - no session discovery across projects or assignments: probe vector 6 must still pass;
   - one provider login per runner;
   - exact-value scanning of everything the run outputs (gateway payloads, pushes, transcripts, messages) for the provider token.
5. Each such session records the exception's reference in its assembly.

A `failed` probe can never be lifted this way.

**Per-image profile exception for a CLI's own sandbox.** Some CLIs keep the token on disk in their home and rely on their own sandbox (namespaces around every tool command) to keep it from the agent. The container profile denies what that sandbox needs, so it does not start, and the CLI may then fail open: it warns and runs tools without it. Then:

1. The exception is decided by the owner per CLI, and recorded.
2. It applies to that CLI's image only; every other image runs the profile unchanged.
3. It holds only the least the sandbox needs to start and to finish its setup for a command, found by measurement: each syscall, flag, argument and path is dropped in turn, and anything whose removal does not stop the sandbox is left out. Where a rule can name arguments (syscall flags, filesystem types, mount targets), it names the measured ones only. An entry may also tighten a base rule for that image. Each entry carries its reason.
4. The image's entry point makes the CLI fail closed from the kernel's view, never from anything the CLI or the agent can write, such as a log:
   - **Before the CLI starts**, it takes the same steps the CLI's sandbox takes for a command: namespaces, mounts, the new root. If the kernel refuses any step, the CLI is never started, so nothing of the agent's can run.
   - **While the CLI runs**, every process under it is traced. A process about to run any program but the CLI's own binary must be in a **finished** sandbox, or everything under the CLI is killed at that exec, before the program's first instruction. A new user namespace alone is not enough: a sandbox half built has one too. Finished is the measured end state of the CLI's setup: its own user, mount, PID, UTS and network namespaces, one new read-only root, on a filesystem the container does not have, with the old one gone from every path, no capability in any set, and a seccomp filter added to the container's, which the CLI loads last. Everything under the CLI dies with the entry point.
   - **A helper the CLI runs itself, outside its sandbox,** gets no exemption: it never runs either. Where the CLI is known to start one in ordinary use and to go on without it, only that process is killed, not the run. The one case is `git` for `agy`, which asks for the branch, the remotes and the merge base of the repository it works in. The agent can write that repository's config, and git runs programs the config names (measured: `git merge-base HEAD origin/main` ran one), so letting even those exact calls run would be a way out of the sandbox. Commands inside the sandbox use git as usual.
   - It passes on only an allowlist of subcommands, flags and environment variables, and refuses a changed config, so nothing that could turn the sandbox off reaches the CLI. A CLI flag that refuses to run unsandboxed is preferred where one exists.
5. The images test pins the exception list exactly, checks the other images are unchanged, checks from inside the container which namespaces and mounts the image can and cannot make, and checks each fail-closed path. It also runs the CLI's own sandbox setup to its end under the exception, and checks that the result is the state the entry point requires.
6. The adapter stays `unprobed` until probe vectors 1–7 pass with a real login under the exception; only then is it `isolated`.

**The trade-off.** The exception moves the credential boundary from the container to the CLI's own sandbox, and weakens defence in depth for everything in that container:

- **Gained:** the CLI's sandbox starts, so its tool commands run in their own namespaces and cannot reach the token the CLI holds, if that sandbox is sound (probe vectors 1–3 and 5).
- **Lost:**
  - Code in the container may create user namespaces. That exposes kernel paths a namespaced root can reach, which have a history of privilege-escalation bugs. Mounting, `pivot_root` and the other setup calls stay limited to namespaces the caller owns, since every capability is dropped.
  - `agy` gives each command a network namespace, so code in the container may create one, and is root over it. That opens the kernel's network configuration (such as packet filter rules), which has one of the longest histories of privilege-escalation bugs. It gives no way out to a network. No setting of `agy` was found that avoids it.
  - The container runtime's masked and read-only paths under `/proc` go, because the kernel refuses a new `/proc` while any are mounted over it. Some kernel information becomes readable, such as key descriptions and interrupt counts. Writes to the kernel tunables still fail without capabilities. The other masks (`/sys`) stay; the runtime sets the masks per path through the Engine API, since the docker CLI can only drop them all together.
  - The entry point traces the CLI. A tracer is one more component on the boundary, and the CLI cannot trace its own processes.
  - The credential now rests on one vendor sandbox whose behaviour per command is known only from the probe.
- **Not changed:** the network (one internal network per run, egress only through the proxy), the environment allowlist, the mounts, the read-only root, the dropped capabilities, `no-new-privileges`, and the seccomp policy for everything not listed.
- **Host dependence:** a host whose kernel or security module restricts unprivileged user namespaces, mounts or ptrace may stop the sandbox or the tracer. The entry point then refuses to start the CLI. On a host with AppArmor, the image's own AppArmor profile allows only the CLI's measured mounts, and binds and remounts only under its sandbox's new root; elsewhere the seccomp flags and the kernel are the limit.
- **Residual gaps:**
  - The entry point catches a command run outside the sandbox. It does not judge what the CLI does in its own process: a CLI tool that reads files itself, not through a command, is not covered by the CLI's terminal sandbox. Probe vector 1 settles that per CLI.
  - The entry point sees that the CLI's sandbox is finished, not how good it is: it cannot see what the added seccomp filter denies, or whether the paths the CLI put in the new root hide the login. The probe settles that.
  - `agy` lets the model ask for a command outside the sandbox. When permissions are skipped it grants that; the entry point then stops the whole run before the command runs.
  - `no-new-privileges` is set on the whole container, so it says nothing about the CLI's sandbox and is not checked.
  - A child started with `CLONE_UNTRACED` has no tracer. So the seccomp policy of an image with a tracer refuses that flag in every clone rule, and `clone3` stays refused, because seccomp cannot see its flags.
  - Some of the exception stays wide, because the values come from the CLI's rules for a run and the paths of its container: which host paths it binds, which targets under its new root it binds, hides or covers with a tmpfs. AppArmor limits these to targets under that root. The fixed paths (`/dev/shm`, the new root, its `/proc`, `pivot_root`, the CA file it remounts read-only, and the one unmount, at `/`) are pinned. Any process that makes the allowed namespaces can use these calls, inside its own namespaces only.
  - Seccomp cannot see arguments in memory: the attributes of `mount_setattr`, and every path. A host without AppArmor therefore has no path limit; the kernel still confines each call to namespaces the caller owns.

The alternative, `proxy_injected` for that CLI, keeps the strict profile. It is kept as a fallback design and is not built in the first milestones.

## Alternatives considered

- **Owner-enabled exception first, editing the requirement afterwards.** Not adopted: it would enable a provider while claiming compliance with a requirement it breaks. Requirement first costs nothing while the default is off.
- **Trusting harness permission rules to hide the token.** Rejected: they are a convenience layer, never the boundary.
- **Relaxing isolation for all providers when one cannot meet it.** Rejected: one provider's failure never relaxes another.
- **Running a CLI whose sandbox cannot start with the container as its only boundary.** Rejected: the CLI's own sandbox is part of the isolation the native mode relies on, alongside the container and the exception's preconditions. So the sandbox must start, and the entry point fails closed when it cannot.
- **Confirming the CLI's sandbox from the CLI's log.** Rejected: the agent's processes run as the same user and can write or replace that log, so a forged line could confirm a sandbox that never started.
- **Polling the process table for processes outside the sandbox.** Rejected: measured, a short command ran and finished between two polls 20 ms apart and was never seen. Tracing stops it at its exec instead.
- **A broad profile for that image (seccomp unconfined, every namespace allowed).** Rejected: the measured least is far smaller, and each extra permission is kernel surface with no use.

## Consequences

- A required provider may be unavailable until its probe passes; that is reported as a delivery gap, not worked around.
- Every image promotion reruns the probe (ADR-0017 covers revocation when evidence stops matching).
- An image with a profile exception is less hardened than the others. A CLI version bump returns its exception to review, since the sandbox's needs may change.

## Seam or foundational

**Foundational:** probe-first enablement, the outcomes, and "a failed probe is never liftable" are not settings. The exception is an owner decision per provider: taken for `claude`, `codex` and `agy`, and **disabled** by default for any other provider. It applies only when the probe returns `readable_compensated`.

## How it's enforced and tested

- Acceptance: probe vectors 1–7 per adapter and image, rerun after config mutation and after resume. Then, by outcome and exception state:
  - `isolated`: schedulable once healthy;
  - `readable_compensated`, exception **not taken** for that provider: the adapter stays `disabled` with `AUTH_ISOLATION_UNSUPPORTED` and is never scheduled;
  - `readable_compensated`, exception **taken** (requirement edited, owner decision, privileged grant, key set): schedulable only when all three preconditions hold at provisioning; a session with one missing is refused; each admitted session records the exception's reference;
  - `failed`: never schedulable, with the key set or not;
  - a promoted image returns the probe to `unprobed`: nothing is admitted on that adapter until the probe finishes.
- The scheduler checks probe evidence against the session assembly before every placement.
- The settings tool rejects `auth.allow_token_in_sandbox.<provider>` without a recorded owner decision and privileged grant.
- Per-image profile exceptions: the images test pins each image's list and asserts every other image keeps the strict profile. From inside each container it checks which namespaces it can create (every subset of the allowed sets, the other namespace flags, `clone3`) and which mounts it can make (the measured ones succeed, other flags, types and targets fail). For the CLI with an exception it checks: the entry point never starts the CLI under the strict profile; it runs the CLI traced under its own, with the fixed flags and environment; it refuses other flags, subcommands and config; the CLI dies with the entry point; and a program run outside the sandbox (at once, later, through a shell, after a double fork), or in a sandbox whose setup left out any one step, is killed before it runs, while one in a finished sandbox is not. It also lets the CLI take a turn with a fake model, without a login or a network: in a repository with a hostile git config, the command the CLI starts runs in its sandbox and the CLI's own git does not run; a command the model asks to run outside the sandbox stops the run.
- **UNVERIFIED:** that the CLI starts commands the same way with a real login as with its API-key mode and a fake model, which is how it is measured; whether a CLI's own sandbox, once started under its exception, keeps the token from its tool commands (needs a real login; settled by the probe); that an agent can or cannot mutate the native sandbox config mid-run; that a given provider's terms allow `proxy_injected`. Settled by the probe itself per CLI and image, and by reading the provider terms with owner confirmation.
