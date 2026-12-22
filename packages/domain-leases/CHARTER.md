---
kind: domain
name: leases
purpose: Decide lease lifecycles, resource health, and queued grants.
owner: core
imports: [kernel, contracts]
external: []
entries: ["."]
machines: [verification_lease, resource_lifecycle]
---

# domain-leases (domain)

Decides when leases change hands and when a resource can serve its next waiter.

## Boundary

- **Owns** lease and resource transitions, canonical resource ordering, and grant selection for eligible waiters.
- **May import** kernel and contracts. The caller supplies scoped state, trusted time, authorization evidence and provider results. The verification lease machine uses the kernel transition helper.
- **Does not own** authentication, provider calls, persistence, fact publication, or wait-for cycle detection.

## Interface

- `leaseTransition` and `resourceTransition` return the next state and effects for the caller to apply.
- `expiryTransition` applies due run expiry, verification deadlines or expired reset claims.
- `acquisitionOrder` orders a resource bundle. `selectNextGrant` applies `DEFAULT_LEASE_POLICY` to an eligible queue and its free-slot snapshot under the caller's lock.

## State

Machine files live in `machines/`. Their transition tables are generated into `src/machines/` by `sim gen`.

## Language

- **Lease generation** fences one grant of access.
- **Reset claim** binds a reset attempt to its claimant and deadline.
