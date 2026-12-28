---
kind: pack
name: ticket
purpose: "Read-only research and three ticket work types: the planned one from intake to closure, and two small ones that are implemented and shipped, one of them after a review."
imports: []
external: []
---

# pack-ticket (pack)

Defines read-only research and three ticket work types: the planned one from intake through verified PR merge and closure, a small one that is implemented and shipped without a validator, and the same with a review in between.

## Boundary

- **Owns** the ticket pack manifest and declarative work types.
- **Does not own** output payload schemas. The pack names required outputs by ID, including `validation_contract`, `change_set`, and `shipping_verification`.
- **Does not own** tainted or untainted shipping order. The ship workflow sequences steps, and the pack declares the allowed effects, gates, and CI policy, including `update_pr` for re-shipping.
- **Does not own** pack validation, work-type routing, or project override composition.
- **May import** nothing. The pack contains only data and has zero runtime or development dependencies.

## Interface

- `pack.yaml` declares the pack identity, core pack compatibility, and included work types.
- `work-types/ticket.yaml` declares stages, role bindings, routes, permitted effects, and completion requirements.
- `work-types/ticket-first.yaml` declares `ticket_without_validation`: implement, then ship. No second agent validates the work, which its type ID says on every item. Its merge policy is `human_only`, it requires no output or checkpoint, and its stages add no tool of their own. It shares nothing with `ticket.yaml`, so either can change or go alone.
- `work-types/ticket-with-review.yaml` declares `ticket_with_review`: implement, review, ship. The reviewer reads the finished change without editing it. The desk may accept an independent review as approval of that exact version. The newest join since the writer finished can keep that review with the same diff and separate paths from its reviewed base. If the join displaces a completed yes and no rule needs the owner, `ship_review_again` returns to review up to three times. Ship asks for approval when the cap is spent. Before approval the gate can send a correctable objection to the writer. A returned change goes through review again. If it can't go back any more, the objection stays on the card. The fourteen transitions also allow both writer returns. Even a failed review leads to ship, where the change waits for another approval.
- `work-types/research.yaml` requires a brief, an owner direction and a report. Neither stage permits effects.

In both types, the owner and eligible failed checks share two returns to `implement` on `ship_sent_back`. With a review, the gate shares that same allowance for review findings. The writer receives the owner's notes, the scanned check output or the review finding. A failed check that cannot send the change back, including when both returns are spent, ends the item on `ship_ci_failed`.

## State

none
