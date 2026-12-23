---
kind: feature
name: ship
purpose: Plan a ship operation, bind evidence for owner review and record the proved merge.
owner: core
imports: []
entries: ["./activities"]
tables:
  owns: [ship_records]
activities:
  imports: [contracts, domain-decisions, domain-policy, platform-db, ports/code-host]
  implements:
    - gate.assess.v1
    - gate.planShip.v1
    - gate.recordAccepted.v1
---

# feature-ship (feature)

The ship gate gathers evidence for a single revision. It never grants dispatch authority.

## Boundary

The store selects committed outputs on the current route, the pinned stage, broker records
and authenticated actors within the requested project. The code host supplies live branch,
ancestry and check observations. The decisions and policy domains own the rules.
The broker renders and dispatches steps and checks their conditions again before use.

## Interface

`./activities` exports `shipActivities(store, host)` and the storage types.
`shipStore(context, { source, facts, shipment })` is the store on the project's database.
The app resolves the source and the remaining facts through the `read` it receives, and passes
the broker's `readShipment` as `shipment`. The gate reads all of them on one snapshot.
`acceptedLookup(context)` returns a function that tells whether a revision reference was accepted for
a given item and traversal. It answers false on a miss and throws when storage fails.

- `gate.planShip.v1` resolves a stage request to a push, a pull request creation or update,
  and a merge. The store pins the first answer per project and request, including the
  source behind the opaque target references. A missing head raises `stale_revision`.
- `gate.assess.v1` commits the assessment before returning a failure or a single gate
  scope for owner review. The stored findings name unresolved inputs. With the scope it
  stores whether the change is critical, by the rules of `domain/policy`, and the evidence
  that the approval covers names that mark. Once the owner sent a change of the item back, every
  later one is critical (`sent_back`). A changed file that the rules did not see leaves
  the inputs unresolved. `contentMatters` tells the app which files need their texts.
  The record also says whether the work type can take the change back (`mayReturn`, from the
  app). The desk offers that way only then.
- `gate.recordAccepted.v1` binds a verified merge to its decision and carries forward
  labels from the approved change and accepted first parent. An approval that a cancel
  voided still counts for the complete operation it was used for: the merge was sent before
  the cancel. Any other voided approval is refused.

## State

The store saves the assessment with its review copy. The desk opens the approval from that
record. Without it no approval exists and dispatch is refused. The store commits assessments by assessment ID and revisions by target identity.
Identical writes replay. Conflicting writes must leave the first record intact.
