---
kind: domain
name: policy
purpose: The rules that decide who may do what, how sensitive content is labelled, and when a human must approve.
owner: core
imports: [kernel, contracts]
external: []
machines: [authorization, approval]
---

# domain-policy (domain)

Evaluates an identity against a policy revision, assigns risk tiers, joins and propagates labels (untrusted, sensitive), computes reach, and runs the authorization and approval machines. Compiles a policy into the rules that enforcers load. It exists so every permission decision is made in one place and only enforced elsewhere.

So far it holds the label rules, the presentation check, the authorization and approval machines, step-scope matching, reach, the decision matrices, tiers and the compiled policy; the rest of the interface arrives with the units that need it.

## Boundary

- **Owns:** identities, policy revisions, risk tiers, labels and their propagation, reach, authorization state, approvals, remember rules, compiled policy.
- **Does not own:** enforcement (`gateway`, `broker`, the sandbox, harness configuration), storage of labels and approvals (`gateway` commits context label events, `human-desk` persists approvals), live facts and resolved settings (the caller fetches them and passes them in), the wire shapes (`contracts`).
- **May import:** `kernel`, `contracts`. Pure: no I/O, no Temporal, no SQL, no clock, randomness or locale (C4).

## Interface

Entry `.` only. `Labels`, `Provenance`, `Destination` and `ReleaseReceipt` are the `contracts` types.

- `joinLabels(a: Labels, b: Labels): Labels`: OR of each flag and union of each source list, sorted by code unit and deduplicated. Commutative, associative, idempotent; never lowers either side.
- `labelOnIngest(p: Provenance, trust: TrustSources, cfg: TaintConfig, proof?: AuthorshipProof): Labels`: labels for content entering through a connector, joined with `p.labels`.
  - Not untrusted only for an `owner_channel` or `owner_verified_tracker` revision whose `proof` (the connector-verified record) is bound to it: the same proof reference, connector, source object and revision, and an author that is the producer, a human account in `trust` (the resolved `project.trust.sources`) acting for itself (no `via`, no `onBehalfOf`). Any field absent or different leaves it untrusted; for a `dependency` when `cfg.pinnedDependencies` is `trusted`; and for `factory_session` content, which carries the labels it was written under in `p.labels`. Any other source kind, known or not, is untrusted.
  - Sensitive unless it comes from the `web`, is `factory_session` content, or names a connector listed in `cfg.publicSources`. A source of unknown sensitivity is sensitive.
  - A label it sets names `p.provenanceId` as its source.
- `snapshotLabels(parents: readonly Labels[], changeSet: Labels): Labels`: a mounted revision's labels, the join over its parents and its change set. An accepted revision clears nothing.
- `contextAfterReceive(ctx: ContextFacts, received: Labels, access: AccessGrants): ContextFacts`: the context joins what it received; any grant in `access.sensitive` sets sensitive, naming the grant. It revokes nothing by itself.
- `capabilitiesToRevoke(ctx: ContextFacts): readonly CapabilityId[]`: every held discretionary egress capability when the context is both untrusted and sensitive; otherwise none.
- `presentationCheck(recipient: ContextFacts, content: Labels, released?: ReleasedCopy, access?: AccessGrants): Presentation`: the one check every path from stored content to a context goes through. `content` is the labels of the copy being delivered; `access` is the sensitive grants the read itself resolves (a restricted artifact reference), empty when there are none. Omitted, access is unresolved and fails closed: every discretionary capability is stripped, and no label is invented.
  - Result `present` with `after`, or `strip` with `revoke` and `after` (which no longer holds the revoked capabilities). `after.labels` is what the enforcer commits.
  - The enforcer revokes, then commits the label event, then returns the content. If revoking or committing fails, it refuses the read.
  - Invariant: no `after` is untrusted, sensitive and holding discretionary egress at once. Egress is revoked only when that invariant needs it.
  - A released copy does not seed the sensitive sources its receipt covers (`receipt.sourceLabels.sSources`); any other sensitive source on the copy stays. This holds only when its payload digest is the receipt's, the receipt's audience is its destination's, and the delivery destination equals the receipt's in every field except when its facts were checked (`factsRevision`, `checkedAt`). Unknown consequences (`triggersExecutor: "unknown"`) on the receipt or the delivery never authorize a release. A field added to `Destination` fails typecheck until it is bound or named as unbound. A release never removes untrusted.
- `authorize: Transition<AuthorizationState, AuthorizationEvent, AuthorizationEffect, "invalid_transition">`, started by `receiveRequest(step: StepFacts)`: the authorization of one proposed step. Guards read the event's facts:
  - `request` carries the `IdentityCheck`; anything but `valid` is `rejected` (`attempt_superseded` for a stale fence, else `unauthenticated`).
  - `evaluate` carries the ACL result and the current policy revision; a hard deny or ACL deny ends `denied` with no prompt.
  - `decide` carries the `Requirement` (`need`, `floor`, `approverConfigured`). A floor always needs a human approval: it bars both automatic routes, and with no approver it is `no_approver`. A request no rule decides is denied. Flags are read with `=== true` / `=== false`: a missing or malformed `floor` is a floor, a missing approver is none.
  - `approved` carries the approval's live `ApprovalState` and its invocation rows; it allows only while that approval is `approved` under this request's policy revision, through `matchStepScope` (a free entry that is exactly this step), else `approval_not_live`, `policy_changed`, `digest_changed`, `scope_mismatch` or `at_limit`. The state then holds the invocation key (`approvalId`, `stepScopeDigest`) of that approval.
  - Every final-check event carries its whole `FinalCheck`. In `rechecking` it is refused as `final_check_not_bound` unless the check names this operation, step and approval, and as `final_check_mismatch` unless it is the event `finalCheckEvent` derives from that check. A reassessment re-evaluates under the check's policy revision.
  - Effects: `rejected`, `denied` (typed `DenialReason`), `record_decision`, `run_deterministic_checks`, `open_approval`, `run_final_check`, `hand_to_receipt`, `void_approval` (reassessment), `release_invocation` (a dispatch that reserved and ended without effect), `consume_invocation` (an observed effect). A consumed or denied authorization accepts nothing; a retry is a new authorization.
- `finalCheckEvent(state, check: FinalCheck): FinalCheckEvent`: the one event a final check sends an authorization in `rechecking`. Every field is read with `=== true`. A revocation or a stale fence is always `final_check_denied`, whatever the result; `reassessment_required` otherwise re-evaluates; `allowed` only when every check field holds (else denied), and under another policy revision than the request's it is a reassessment; a `denied` result whose only false field is `conditionsSatisfied` is `final_check_condition_unmet` (the approval stands); any other denial is `final_check_denied`. A boolean field added to `FinalCheck` fails typecheck until listed.
- `approval: Transition<ApprovalState, ApprovalEvent, ApprovalEffect, ApprovalRejection>`, started by `openApproval(scope: ApprovalScope)`. `approve` holds only when the approver saw this `scopeDigest`, is eligible and, above T2 (or at an unknown tier), has a verified step-up, each flag read with `=== true`; otherwise it is refused as `digest_mismatch`, `ineligible_approver` or `step_up_required` and the approval stays pending. Only an action approval expires. `step_consumed` carries the approval's invocation rows and finalizes it only when every scope has its limit in `consumed` rows of this approval. An answer to a closed approval is a `late_answer`. `deny` is unguarded, as in the machine file: a denial only ever closes an approval (fails closed); the feature authenticates who may send it. Every transition into `approved`, `denied`, `expired` or `voided` notifies the waiting authorizations.
- `matchStepScope(scope: ApprovalScope, step: StepFacts, rows: readonly InvocationRow[]): Result<ApprovalStepScope, "scope_mismatch" | "at_limit">`: the one entry that is exactly this step (operation, step, action, target including its revision, final representation digest), if its `reserved` and `consumed` rows under this approval are below its limit. Anything but exactly one matching entry is a mismatch. `approvalValid(state, step, rows)` is the final check's `approvalValid`: approved, and `matchStepScope` succeeds.
- `causeOf(causes: readonly [UntrustedCause, ...UntrustedCause[]]): CauseClass`: `baseline_only`, `pinned_dependencies_only`, `accepted_history_only`, `third_party_content`, or `mixed`, for measuring what taint costs. The caller maps each untrusted source to its cause kind from the stored provenance.
- Types: `StepFacts`, `InvocationRow`, `InvocationKey`, `IdentityCheck`, `Requirement`, `Approver`, `DenialReason`, `RejectionReason`, `VoidCause`, `ContextFacts` (`labels`, `discretionaryEgress`), `CapabilityId`, `TrustSources`, `TaintConfig` (`pinnedDependencies`, `publicSources`), `AuthorshipProof` (`proofRef`, `connectorInstanceId`, `sourceObjectId`, `sourceRevision`, `authorAccountId`), `AccessGrants` (`sensitive`), `ReleasedCopy` (`receipt`, `payloadDigest`, `destination`), `Presentation`, `UntrustedCause`, `CauseClass`.
- Labels never clear. Unknown is treated as untrusted.

Reach, matrices, tiers and compiled policy (`EffectDeclaration` and `ToolCatalogueEntry` are the `contracts` types):

- `reachOf(decl: EffectDeclaration, live: LiveFacts): Reach`: the wider of the declared floor and the live facts. A destination not verified inside the boundary is `outside`. Every fact present in `live` is evaluated, whether the declaration names it or not, so a manifest that omits a fact never lowers reach. A fact named in `decl.live_facts` that is absent, `unknown`, or a name this domain does not know gives `project_active` (an unknown executor trigger gives the declared `on_unknown`, clamped to at least `project_active`). A delivery into a context whose discretionary egress is present or unknown is `outside`. A triggered path (workflow job, webhook, integration) is contained only when its runner is listed, its probe is current and its destinations stay inside, all proven.
- `checkDeclaration(input: unknown): Result<EffectDeclaration, string[]>`: accepts a connector's declaration only when it is well formed and its `on_unknown` is no weaker than `project_active`.
- `confidentialityCell(proposer: Labels, reach: Reach, effect: EffectShape): ConfidentialityCell` and `integrityCell(changeSet: Labels, shipping: boolean): IntegrityCell`: the two decision matrices, cell for cell. The human-free `destination_check` applies only to an inert, non-shipping effect of an untrusted and sensitive proposer. A sensitive delivery into a context with discretionary egress takes `release_path`.
- `tierHandling(tier: Tier): TierHandling` and `decide(tier, confidentiality, integrity): Decision`: tier and floors compose by taking the stricter; a floor needs an approval from an untainted principal and never lowers a tier, and a shipping change goes to the owner whether its change set is untrusted or not.
- `deterministicEligible(decl: EffectDeclaration, source: ValueSource): Eligibility`: eligible only when all six conditions hold; otherwise it names the failing ones.
- `outageSafe(tool: ToolCatalogueEntry): boolean`: admitted on a cached policy only when flagged, on the closed outage list, local, with no stored content, approval, rendering or effect, only read or recorded evidence, and a run audience.
- `compile(values: PolicyValues, floor: HardDenyFloor): CompiledPolicy`: takes the resolved policy values (resolution and widening gates happen before) and never drops an entry: the hard-deny list is the floor's and the values' together, and the protected paths add the catalogue default too, each once and sorted.
- `matchProtected(paths: readonly string[], rules: readonly string[]): ProtectedHit[]`: every rule each changed path hits. `**` spans segments (any character but `/`, control characters included), `*` and `?` stay within one. Rule and path are folded to one spelling first (NFKC and case folding), so an equivalent spelling cannot slip past. A path that is not a plain relative path is a hit, and a rule that is not a plain relative glob (anchored, a directory form, `..`, edge whitespace) or uses other glob syntax covers every path.
- Types: `Reach`, `Fact`, `LiveFacts`, `TriggeredPath`, `EffectShape`, `ConfidentialityCell`, `IntegrityCell`, `Tier`, `TierHandling`, `ApprovalLevel`, `Decision`, `ValueSource`, `DeterministicConditionNumber`, `Eligibility`, `PolicyValues`, `HardDenyFloor`, `CompiledPolicy`, `ProtectedHit`; `widerReach`.

## State

Machines `authorization` and `approval`: their files in `machines/` and the tables `sim gen` writes to `src/machines/*.generated.ts`. `authorize` and `approval` are the typed transitions over those tables; the guards and builders are hand-written here. The state is persisted by the features that drive them (the broker per step, the human desk per approval).

## Language

- **Identity**: who acts: a person, a run, a client, the factory itself. _Avoid_: user (ambiguous).
- **Label**: a monotonic mark on content or a context: untrusted (U) or sensitive (S). _Avoid_: tag, taint flag.
- **Discretionary egress**: a capability whose destination or outgoing content the context chooses (a web fetch, a web search, a new connection). _Avoid_: network access (the provider API and the gateway are not discretionary).
- **Release**: an approved, digest-bound copy of sensitive content for one destination and audience. It changes no label. _Avoid_: declassify (nothing is relabelled).
- **Reach**: who could see the result of an effect. _Avoid_: audience (that is a presentation target).
- **Approval**: a human's recorded consent to one scoped action. _Avoid_: permission.
- **Risk tier**: the class of an action that sets how much confirmation it needs.
