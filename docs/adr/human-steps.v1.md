---
id: ADR-0034
feature: human-steps
version: 1
status: accepted
date: 2026-12-22
repos: [factory]
supersedes: null
superseded_by: null
related: [ADR-0001, ADR-0004, ADR-0010, ADR-0021, ADR-0027, ADR-0028]
knowledge_links: []
---

# ADR-0034: Closed connector-authored recipes with external verification and shared waiters for human-only steps

Source: architecture design, 2026-12.

## Context

Some actions cannot be performed by the factory or its agents — for example, installing a connector application or rotating a leaked credential behind interactive authentication. Handing such a step to the project owner requires clear, self-contained instructions, a durable state separate from approvals and blocked work, and a reliable way to know whether the action succeeded even when the owner reports an error or forgets to report back.

Allowing agents to write shell commands or links for the owner would cross a critical trust boundary: the owner executes those instructions on their own host outside every sandbox. Accepting a human's report as proof without checking the external system would also miss partial setups or false failure reports.

## Decision

Foundational.

1. **Closed recipes, never agent-written instructions.** Human steps come from a closed union of typed recipes (`HumanStepRecipe`). The agent supplies only typed parameters, a short reason, prepared input references, and optional plain-text notes (`HumanStepPreparation`), with no field for commands, links, checks, targets, or assignees. Reviewed connector code supplies every command, link, success criterion, and known failure mode.
2. **Deterministic external verification required.** Every recipe must have a deterministic check of the external system. A step that the factory cannot verify is refused (`unsupported_step`); when an agent only needs an answer, it asks a question instead. Verification distinguishes `met`, `unmet` (with structured diagnosis and digest), `not_found`, and `unavailable` (which never becomes a failure).
3. **Connector-owned setup guides injected into `human-desk`.** Each connector exports a `SetupGuide` typed only with `contracts` shapes (`describe`, `observe`, `recheckAfter`). The worker injects a connector-name-to-guide map into `feature-human-desk`, keeping connectors isolated to their own port and keeping write access out of `human-desk`.
4. **Join shared open steps instead of refusing duplicates.** A missing project credential can block several work items at once. Requesting a step with the same recipe and target while one is open joins the existing step by recording an additional waiter row under the step's row lock, so the owner receives one request and every waiter receives a typed closing signal.
5. **Poll at the existing reconciliation interval.** While a step waits with the owner, periodic observation runs on `reconcile.interval` so an action completed outside the report flow is still detected without adding a second polling setting.
6. **Connector-defined re-check schedules.** Each `SetupGuide` declares its own `recheckAfter` schedule because propagation delay depends on the external system (seconds for a connector permission check, minutes for a package registry).

## Alternatives considered

- **Agent-written instructions, optionally reviewed by a model.** Rejected: a reviewer model is not a security boundary for commands run with owner privileges on the host.
- **Closing steps on the owner's word alone.** Rejected: a reported failure can still have changed the external system, and a reported success can still miss a required permission.
- **Exposing code-host or work-source ports to `human-desk`, or adding a new shared port.** Rejected: granting write ports widens `human-desk`'s blast radius, and a second port would violate the single-port connector rule (ADR-0004).
- **Refusing concurrent requests or opening one step per work item.** Rejected: refusing strands waiting items, and opening duplicates asks the owner to repeat the same action.
- **One project-wide re-check schedule.** Rejected: too short for slow registries or too slow for fast permission checks.

## Consequences

- Adding a new kind of human step requires a reviewed code change adding a recipe variant and its `SetupGuide` implementation.
- Until a broker and gateway lock exists to prevent agents from racing an open human step, every recipe must declare `performs: "none"` and a contract test enforces that no served or run-audience tool overlaps recipe capabilities.
- `HumanStepStart` carries only `{ stepId, scope }`; the assignee, target, and instructions live on the durable step row rather than in workflow history.

## Enforcement and tests

- `packages/contracts` schema validation and negative fixtures verify that `HumanStepPreparation` and `RequestHumanStepInput` reject commands, links, checks, targets, and assignees, and that `BindingFacts` rejects secret fields.
- `packages/contracts/tests/human-steps.test.ts` joins `HUMAN_STEP_RECIPES` (each declaring `performs` and explicit human-only capabilities) to `mcp/tools.yaml` and `documents/mcp-catalogue.v1.json` through an exhaustive per-tool capability table, failing if any recipe declares an effect class before the lock exists, if any served or run-audience tool is unclassified, or if any tool's explicit capabilities or effects overlap a recipe's capabilities.
- `contracts check` enforces Temporal declaration closure, MCP tool input authority, and generated document freshness.
