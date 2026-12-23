---
kind: pack
name: ticket
purpose: "Two ticket work types: the planned one from intake to closure, and a small one that is implemented and shipped."
imports: []
external: []
---

# pack-ticket (pack)

Defines two ticket work types: the planned one from intake through verified PR merge and closure, and a small one that is implemented and shipped without a validator.

## Boundary

- **Owns** the ticket pack manifest and declarative work types.
- **Does not own** output payload schemas. The pack names required outputs by ID, including `validation_contract`, `change_set`, and `shipping_verification`.
- **Does not own** tainted or untainted shipping order. The ship workflow sequences steps, and the pack declares the allowed effects, gates, and CI policy, including `update_pr` for re-shipping.
- **Does not own** pack validation, work-type routing, or project override composition.
- **May import** nothing. The pack contains only data and has zero runtime or development dependencies.

## Interface

- `pack.yaml` declares the pack identity, core pack compatibility, and included work types.
- `work-types/ticket.yaml` declares stages, role bindings, routes, permitted effects, and completion requirements.
- `work-types/ticket-first.yaml` declares `ticket_without_validation`: implement, then ship. No second agent validates the work, which its type ID says on every item. Its merge policy is `human_only`, it requires no output or checkpoint, and its stages add no tool of their own. Only a change that the owner sends back leads to implement again, at most twice, because that run is told the owner's words. A new run is told nothing else, so red CI, a moved base branch or a missing commit end the item with that reason. It shares nothing with `ticket.yaml`, so either can change or go alone.

## State

none
