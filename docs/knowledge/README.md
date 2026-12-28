# Knowledge pages

Short explanatory pages live in `docs/knowledge/`, beside the architecture decision records in [`docs/adr/`](../adr/README.md). Coding agents reach them through the normal workspace files; there is no separate knowledge tool and no automatic import from private evidence.

## Conventions

- **Scope:** keep each page short and focused on one topic — how a part works, how pieces fit together or why a rule exists. Keep architecture decisions in [`docs/adr/`](../adr/README.md) as versioned files (`<feature-slug>.v<N>.md`). When a topic spans repositories, keep a copy in each affected repository and cross-reference public copies.
- **Public only:** every page ships with the exact commit that adds or updates it. Cite public commits or ADRs and a checked date. Never put private tracker codes, links, ticket text, private paths or ledger exports in a page: private ticket mappings stay in the factory's ledger, and the publication check only recognizes the current ticket's code and ID.
- **Updates and freshness:** update a page in the commit that changes what it describes. When an architecture decision changes, add a new ADR version and link forward through `superseded_by` (for example, [ADR-0036 v1](../adr/ship-gate.v1.md) is superseded by [ADR-0036 v2](../adr/ship-gate.v2.md)). Keep the checked date visible; there is no automatic freshness or link check.

## Example

```markdown
# Critical ship-gate changes

- **Checked:** 2026-12-27
- **Sources:** [ADR-0036 v2](../adr/ship-gate.v2.md) (supersedes [v1](../adr/ship-gate.v1.md)), commit `b6dd4e392`

The ship gate marks changes that a revert does not undo — such as stored-data changes, breaking contract changes or outside-acting workflow jobs — as critical, so whoever approves has to look at each reason. Only the owner's own open decisions wait for the project owner. A protected path alone asks at the gate instead of ending the work, unless only an earlier commit or a symlink touched it.
```
