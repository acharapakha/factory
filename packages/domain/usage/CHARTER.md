---
kind: domain
name: usage
purpose: Price reported token usage and compare spend limits exactly.
owner: core
imports: [contracts]
external: []
---

# domain-usage (domain)

Estimates the USD list price of reported usage. The caller supplies the pinned provider and model, usage counts, and effective settings. The domain has no clock or I/O.

## Boundary

- **Owns** the dated price list, per-attempt estimates, project and ticket grouping, exact sums, display rounding, limit comparisons and the spend decision for a proposed invocation.
- Callers own usage capture, storage, enforcement and presentation.
- May import contract types.

## Interface

- `findModelPrice` matches the exact provider and model. Unlisted pairs are unpriced.
- `priceAttempt` subtracts writes from new input and charges cache reads separately. Missing or invalid counts leave a gap. Without a split it prices all new input at the higher write rate and marks a nonzero bound as `atMost`.
- `sumUsage` combines attempts or group totals. It carries the count of missing reports and unpriced attempts, and propagates the upper-bound flag on the priced subtotal.
- `rollupSpend` groups one project's rows by connector and source object, keeping each start and its limit separate. Unlinked items contribute to the project. UTC months follow admission, then receipt, then unknown. Pending and missing attempts stay separate from legacy turns with gaps. Both supported ticket types use their 500,000-token soft limit when the cap is off.
- `formatUsd` rounds the sum half up to two decimals for display.
- `assessLimit` uses the enabled USD or token cap, or the caller's soft token budget when the cap is off. It compares unrounded amounts, including upper bounds, and returns all distinct crossed positive warning fractions, including equality. A limit that the known part already reaches is reached. Below it, missing counts make the assessment unknown. An unpriced model with valid counts can still be assessed against a token limit.
- `decideTurnSpend` checks earlier attempts and the proposed model against the effective hard cap. A reached cap stops work. Otherwise missing counts or an invalid cap give `spend_unknown`. Money also requires a price for every model. With the cap off, gaps never stop work.

## Prices

Rates are USD per million tokens at standard speed and global routing, checked 2026-12-27. [Claude Platform pricing](https://platform.claude.com/docs/en/about-claude/pricing)

| Model                                          | Fresh input | 5-minute writes | 1-hour writes | Cache reads | Output |
| ---------------------------------------------- | ----------: | --------------: | ------------: | ----------: | -----: |
| `claude-fable-5-2`                             |           8 |              10 |            16 |        0.20 |     40 |
| `claude-opus-5-6`                              |           4 |               5 |             8 |        0.20 |     20 |
| `claude-sonnet-5-6`                            |           2 |            2.50 |             4 |        0.10 |     10 |
| `claude-haiku-5-5` up to 100,000 prompt tokens |        0.10 |           0.125 |          0.20 |        0.01 |   0.50 |
| `claude-haiku-5-5` above 100,000 prompt tokens |        0.50 |           0.625 |             1 |        0.05 |   2.50 |

Haiku 5.5 charges by total prompt input per request, including cache writes and reads. A turn above 100,000 input tokens may contain several smaller requests. The estimate uses the high tier and marks it as an upper bound. The estimate also uses the higher 1-hour write rate as an upper bound for reported writes because their lifetime is unknown.

The selected list applies to all dates. A list update reprices history. Estimates cover reported tokens and may omit work such as conversation shortening.

## State

None. The price list is static data, and each calculation uses the supplied facts.

## Language

- **Priced subtotal** includes only attempts with a calculated price. Unpriced attempts are counted separately.
- **Upper bound** uses the highest applicable listed rates when the report lacks the detail needed to choose a lower rate.
