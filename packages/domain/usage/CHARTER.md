---
kind: domain
name: usage
purpose: Price reported token usage and compare spend limits exactly.
owner: core
imports: [contracts]
external: []
---

# domain-usage (domain)

Estimates the USD list price of reported usage. The caller supplies the pinned provider and model, usage counts, model prices, and effective settings.
The domain has no clock or I/O.

## Boundary

- **Owns** per-attempt estimates, project and ticket grouping, exact sums, display rounding, limit comparisons and the spend decision for a proposed invocation.
- Callers supply prices and own usage capture, storage, enforcement and presentation.
- May import contract types.

## Interface

- `findModelPrice` matches the exact provider and model. Unlisted pairs are unpriced.
- `priceAttempt` subtracts writes from new input and charges cache reads separately.
  Missing or invalid counts leave a gap.
  Without a split it prices all new input at the higher write rate and marks upper-bound counts or a nonzero bound as `atMost`, including on unpriced models.
- `sumUsage` combines attempts or group totals.
  It carries the count of missing reports and unpriced attempts, and propagates the upper-bound flag across attempts.
- `rollupSpend` groups one project's rows by connector and source object, keeping each start and its limit separate. Unlinked items contribute to the project. UTC months follow admission, then receipt, then unknown. Pending and missing attempts stay separate from legacy turns with gaps. Both supported ticket types use their 500,000-token soft limit when the cap is off.
- `formatUsd` rounds the sum half up to two decimals for display.
- `assessLimit` uses the enabled USD or token cap, or the caller's soft token budget when the cap is off. It compares unrounded amounts, including upper bounds, and returns all distinct crossed positive warning fractions, including equality. A limit that the known part already reaches is reached. Below it, missing counts make the assessment unknown. An unpriced model with valid counts can still be assessed against a token limit.
- `decideTurnSpend` checks earlier attempts and the proposed model against the effective hard cap. A reached cap stops work. Otherwise missing counts or an invalid cap give `spend_unknown`. Money also requires a price for every model. With the cap off, gaps never stop work.

## Estimates

The estimate uses the higher tier when a turn exceeds a model’s listed prompt threshold, since it may contain several smaller requests.
The estimate also uses the higher 1-hour write rate as an upper bound for reported writes because their lifetime is unknown.

The supplied prices apply to all dates.
A price update reprices history.
Estimates cover reported tokens and may omit work such as conversation shortening.

## State

None.

## Language

- **Priced subtotal** includes only attempts with a calculated price. Unpriced attempts are counted separately.
- **Upper bound** uses the highest applicable listed rates when the report lacks the detail needed to choose a lower rate, or prices counts that are themselves an upper bound.
