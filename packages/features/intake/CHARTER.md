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
- `buildWorkItemStart(project, workType, ticket, tryNumber = 1)` uses the project's chosen profile and type. Each single execution stage gets one assignment. The workflow accepts a start with a ship gate once it plans the ship step. Item identity stays stable across ticket edits within a try. Increment the try number to restart an ended item.

## State

None.
