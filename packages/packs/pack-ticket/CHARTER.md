---
kind: pack
name: ticket
purpose: "Read-only research and retro, and two ticket work types that are implemented and shipped, one of them after a review."
imports: []
external: []
---

# pack-ticket (pack)

Defines read-only research, a read-only retro and two ticket work types: one that is implemented and shipped without a validator, and the same with a review in between.

## Boundary

- **Owns** the ticket pack manifest and declarative work types.
- **Does not own** output payload schemas.
- **Does not own** tainted or untainted shipping order. The ship workflow sequences steps, and the pack declares the allowed effects, gates, and CI policy, including `update_pr` for re-shipping.
- **Does not own** pack validation, work-type routing, or project override composition.
- **May import** nothing. The pack contains only data and has zero runtime or development dependencies.

## Interface

- `pack.yaml` declares the pack identity, core pack compatibility, and included work types.
- `work-types/ticket-first.yaml` declares `ticket_without_validation`: implement, then ship. No second agent validates the work, which its type ID says on every item. Its merge policy is `human_only`, it requires no output or checkpoint, and its stages add no tool of their own.
- `work-types/ticket-with-review.yaml` declares `ticket_with_review` with implement, review and ship stages.
  The reviewer reads the finished change without editing it.
  The desk may accept an independent review as approval of that exact version.
  Even a failed review leads to ship, where the change waits for another approval.
  Before approval the gate can send a correctable objection to the writer.
  A returned change goes through review again, and so does one joined with its target branch after the review, up to three times.
  Once per item, an objection that cannot go back to the writer can go through review again before merge approval.
- `work-types/research.yaml` requires a brief, an owner direction and a report.
  A plan can then run the validator on the committed report before delivery.
  The plan delivers even when its reviewer cannot answer.
  These stages permit no effects.
- `work-types/retro.yaml` requires no output or checkpoint. Its one stage, `investigate`, runs the researcher and permits no effects, and a completed run delivers the item. The report's findings hold at most three suggestions.

In both types, the owner and eligible failed checks share two returns to `implement` on `ship_sent_back`. With a review, the gate shares that same allowance for review findings. The writer receives the owner's notes, the scanned check output or the review finding. A failed check that cannot send the change back, including when both returns are spent, ends the item on `ship_ci_failed`.

## State

none
