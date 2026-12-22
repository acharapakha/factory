---
kind: feature
name: intake
purpose: Read a scoped issue and prepare an item for admission.
owner: core
imports: []
entries: ["./api"]
api:
  imports: [contracts, kernel, domain-work, ports/work-source]
---

# Intake

Prepare reproducible starts without trusting external ticket text.

## Boundary

The app supplies a project-scoped reader. The reader must refuse incomplete pages and cut fields. Intake retains at most 64 KiB of quoted JSON including labels and provenance. Storage, dispatch and shipping belong to the caller and workflow.

## Interface

- `readTicket(reader, scope, identifier)` asks for one issue. Scope selects the connector and allowed teams. Only the quoted objective carries external text.
- `buildWorkItemStart(project, workType, ticket)` uses the project's chosen profile and type. Each single execution stage gets one assignment. A ship gate has no run and needs a plan at execution time. Item identity follows the project, connector and immutable issue ID across revisions.

## State

None.
