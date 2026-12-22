---
kind: domain
name: channel
purpose: The rules of staged messages, delivery, questions and owner steers.
owner: core
imports: [kernel, contracts]
external: []
entries: ["."]
machines: [staged_message, delivery, ask, steer_publication, steer_compliance]
---

# domain-channel (domain)

The channel keeps publication, recipient custody, waits and owner decisions consistent across turn recovery.

## Boundary

- **Owns:** staging and adoption rules, recipient selection, delivery custody, ask resolution and steer publication and compliance rules.
- **May import:** kernel and contracts. All decisions use supplied data. The caller supplies scoped lookups, current authority, policy verdicts, trusted time and evidence, and writes the resulting changes atomically.
- **Does not own:** authentication, disclosure, storage, policy evaluation, work routing or run control.

## Interface

- `stagedMessageTransition`, `deliveryTransition`, `askTransition`, `steerPublicationTransition` and `steerComplianceTransition` apply the generated machine tables and return kernel transition results.
- `resolveAddress`, `validateMessage`, `redirect`, `askDeadlineDue`, `spawnKey` and `evaluateSteerConflict` decide from scoped roster, message, lifecycle, clock and review inputs.
- `checkpointMutations` plans updates for a reserved turn from its exact staged rows and bound deliveries. The interpreter supplies the verified reservation, digest replay decision, and binding snapshot, and applies the plan under the checkpoint lock. `publicationMutations` plans the corresponding message, delivery, wait and spawn inserts.
- When the owner command is published, its steer variant needs `reviewedThrough` alongside `baseRevision`.

## State

The five machine files live in `machines/`. Their transition tables are generated into `src/machines/` by `sim gen`.

## Language

- **Delivery:** one recipient's custody of a posted message.
- **Ask:** a question and its wait, independent of delivery acknowledgement.
- **Review watermark:** the pipeline sequence through which the owner reviewed the proposed steer.
