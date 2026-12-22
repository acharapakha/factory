---
id: ADR-0008
feature: harness-home-isolation
version: 2
status: proposed
date: 2026-12-22
repos: [factory]
supersedes: harness-home-isolation.v1.md
superseded_by: null
related: [ADR-0007, ADR-0015, ADR-0018]
knowledge_links: []
---

# ADR-0008: An empty home per run

## Context

[v1](harness-home-isolation.v1.md) kept one home per assignment, so that a CLI in the container could resume its session. The CLIs now run on the host and act in the container only through workspace tools. The container holds no login and no session.

## Decision

Keep v1 with these changes:

- **Home.** Every run gets a new, empty folder, `runs/<runId>/home/<assignmentId>/` under the project's storage root, mounted at `/home/sandbox`. A later run of the same assignment gets another one.
- **Workspace.** `runs/<runId>/workspace/` is mounted read-write, or read-only for a run that only checks.
- **Skills.** `runs/<runId>/skills/` is mounted read-only at `/etc/factory/skills` when a run has skills. The connector compares each skill with its digest before the start.

## Consequences

- Nothing an agent leaves in its home reaches another run.
- Resuming a session no longer depends on the container.
- Caches of package tools start empty in every run.

## Seam or foundational

Foundational, as v1.

## How it's enforced and tested

- The workspace connector creates the folders and refuses a run whose folders exist.
- The container connector derives the mount list from the run and compares it with what the engine reports. Its tests on a real engine show that a later run of the same assignment doesn't find what the first one left.
