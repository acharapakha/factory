---
id: ADR-0008
feature: harness-home-isolation
version: 1
status: accepted
date: 2026-12-22
repos: [factory]
supersedes: null
superseded_by: null
related: [ADR-0007, ADR-0012, ADR-0015, ADR-0018]
knowledge_links: []
---

# ADR-0008: One harness home per assignment, mounted alone beside the workspace

Source: architecture review, 2026-12.

## Context

Each provider CLI keeps a home directory with transcripts, memory and its session store. Two needs pull against each other:

- **Resume.** A successor run of the same assignment (after a crash, redirect or failover) must find its predecessor's native session to resume it.
- **Independence.** A validator, researcher or quorum member on the same provider in the same project must not read the lead's transcript. Otherwise independent review and sealed ballots break, and a clean session could read sensitive, untrusted content without picking up its labels.

## Decision

- **Granularity: one home per `(project, provider, assignment)`**, at `harness-home/<provider>/<assignmentId>/` under the project's storage root.
- **Mount rule.** The mount list depends on the session's workspace variant (`SessionSpec.workspace`, ADR-0007):
  - `clone`: `runs/<runId>/workspace/` (the isolated clone) and `harness-home/<provider>/<assignmentId>/`, both read-write;
  - `none` (a fresh web researcher for a released question): only its own new, empty `harness-home/<provider>/<assignmentId>/`, read-write;
  - in both, the user-level login as the credential design prescribes (ADR-0015).

  Nothing else from the project root, and never another assignment's home.
- **The turn journal** (`runs/<runId>/journal/`) is host-side and never mounted into the sandbox.
- **Successors share the home.** Successor runs of the same assignment mount the same home, so native resume works across them. Other roles are different assignments and get different homes.
- **Provisioning asserts the mount list** against this rule before start (`session.provision.v1`, host side), after the control plane has recorded the assembly.
- **Resume keeps the authority ceiling.** A resumed native session binds its original authority ceiling; restarting a process around it never widens tools or policy. Live tightening still applies through the gateway and egress proxy.
- **Fresh web researchers** for released questions are new assignments, so they get a new home, the `none` workspace, no inherited knowledge, no artifact access and no readable credential (ADR-0014). They never share a home with the internal researcher.
- **Container baseline** (per run): non-root, read-only root filesystem, no container socket, all traffic through the proxy, no factory credential inside. The gateway is the only door out.
- **Path safety.** The file connector resolves every path with `realpath` and rejects anything outside the project root.

## Alternatives considered

- **One home per `(project, provider)`.** Rejected: a same-provider validator could read the lead's transcript with ordinary file tools, breaking independence, sealed ballots and label propagation.
- **One home per run** (the earlier design). Kept as a recorded stricter alternative. It breaks native resume across successor runs, so it implies the `fresh_from_ledger` resume policy (every successor rehydrates from the ledger).
- **Per-assignment containers** are the fallback if a CLI cannot relocate its home with a shared login.
- **An empty workspace directory for workspace-free sessions.** Rejected: it is still a writable mount; `none` means no workspace mount at all.

## Consequences

- Native resume works across failover and redirect within one assignment.
- Independent roles are isolated by construction, not by instruction.
- A per-project home floor in the requirements is still met; this split is finer.
- Home count grows with assignments; retention of homes and transcripts follows the retention settings.
- If a CLI cannot run with a relocated home and a shared login, that provider needs per-assignment containers or an owner decision on the requirement.

## Seam or foundational

Foundational. Isolation of agent sessions and the resume design depend on it. The resume policy (`resume_same_session` default, `fresh_from_ledger` with the stricter per-run alternative) is the configurable part.

## How it's enforced and tested

- Provisioning refuses to start when the computed mount list differs from the rule for the session's workspace variant. A `none` session's mount list holds its home and the login only.
- Isolation suite case: same provider, same project, lead and validator assignments; the validator's mount list and a native file read of the lead's transcript path both fail. Plus the per-project storage isolation case. Both run in the required `isolation` CI job.
- Message-recovery acceptance test: a successor run of the same assignment resumes the predecessor's native session.
- UNVERIFIED: each CLI accepts a home relocated per assignment while the login stays shared. Settled by a platform spike that runs two assignment homes in one project and across two projects per CLI: zero cross-visibility, both authenticate, and resume works within one assignment. Fallback: per-assignment containers; if neither isolates, an owner decision.
