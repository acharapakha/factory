---
kind: pack
name: ticket
purpose: Planned ticket work type from intake through verified PR merge and closure.
imports: []
external: []
---

# pack-ticket (pack)

Defines the planned ticket work type from intake through verified PR merge and closure.

## Boundary

- **Owns** the ticket pack manifest and declarative work type.
- **Does not own** output payload schemas. The pack names required outputs by ID, including `validation_contract`, `change_set`, and `shipping_verification`.
- **Does not own** tainted or untainted shipping order. The ship workflow sequences steps, and the pack declares the allowed effects, gates, and CI policy, including `update_pr` for re-shipping.
- **Does not own** pack validation, work-type routing, or project override composition.
- **May import** nothing. The pack contains only data and has zero runtime or development dependencies.

## Interface

- `pack.yaml` declares the pack identity, core pack compatibility, and included work type.
- `work-types/ticket.yaml` declares stages, role bindings, routes, permitted effects, and completion requirements.

## State

none
