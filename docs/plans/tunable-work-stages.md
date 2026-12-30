# Multi-stage user-defined workflows

## Summary: what becomes data, what stays fixed, and why

Today the customization layer already loads user-authored workflow files, refuses unusable definitions with one sentence before admission, and pins the admitted definition on the item so running work survives edits and factory upgrades. Domain classification and worker execution also already carry a narrow two-writer reviewed shape—an initial `implement` writer followed by one second writing stage, then `review`, then `ship`—starting the second writer from the first writer's sealed commit and counting both writers' model providers for independent review.

Three gaps still prevent users from freely shaping how work runs in one readable file while sharing a single mechanism with every built-in workflow:

1. An admission guard on user-authored workflows still blocks a second writing stage, and stage assessment rejects any intermediate writer whose commit leaves newly added checks failing (blocking test-first authoring) while shipping requires two distinct commits.
2. Beyond two writers, stage routing, workspace carryover, return targets, and stage-scoped user instructions still rely on hardcoded stage identifiers, a two-writer cap, and workflow-name special cases.
3. Both user-authored and built-in workflows—including secret-incident remediation—are still written as verbose low-level state-machine tables with duplicated stage bindings and completion predicates rather than one concise stage-and-handoff description.

Extracting only the process choices that vary across workflows into one readable YAML format—and compiling every user-defined and built-in workflow through the same loader and validator—removes those barriers without adding any new service, custom language, or mandatory user setting.

### What becomes data

Each workflow is one concise YAML document whose identifier comes from its entry name and that captures five process choices (with defaults for every optional detail so common workflows need no extra fields):

1. **Workflow summary (`description`, plus optional tighter bounds)** — states the overall workflow intent passed to every stage alongside stage-specific guidance. Standard factory token, duration, and transition defaults apply automatically when omitted; optional tighter bounds (such as incident-remediation transition and duration caps) may narrow—never raise—factory ceilings.
2. **Ordered stages and objectives (`stages`)** — an ordered list of stages, each with an identifier (`id`) and an optional plain `goal`. List order sets the initial stage and normal `passed` forward flow without manual transition tables, and user instructions scoped to a stage's `id` apply automatically whenever that stage runs.
3. **Stage participant and stage-scoped permissions (`role`, plus optional `skills`, `tools`, `gates`, and non-shipping `effects`)** — assigns one of the factory's roles (omitted on the built-in shipping stage) and optionally selects approved skills, tools, stage gates (`check_in`, `validator`, `human_checkpoint`), or governed non-shipping effects (such as `tombstone` during secret-incident remediation) strictly within that role's ceiling. External repository shipping effects stay reserved exclusively for the shipping stage.
4. **Stage handoff and checkpoints (`handsOff`, plus optional `checkpoint`)** — declares what the stage passes forward when it finishes and automatically derives any required-output and checkpoint completion predicates:
   - `commit`: a task-branch commit built on top of the latest branch head (or the intake base revision for the first writer) and sealed in the host mirror. An intermediate writer may hand forward a commit with failing checks so a downstream writer makes them pass, and a downstream writer that needs no edits may leave the preceding commit intact; the final branch state leaving the writing chain must pass repository checks.
   - `notes`: a scanned, size-bounded read-only note recorded in the shared work context while leaving any branch commit untouched.
   - `brief` or a named required `output` record: a scanned investigation brief, research report, or named structured stage record (such as incident quarantine, containment, rotation-verification, rebuild, or closure records). Pairing any stage with `checkpoint` (such as owner direction, rotation confirmation, or step-up tombstone approval) requires that human checkpoint and its completion predicate before the workflow can finish.
   - `verdict`: an independent validator review bound by digest to the latest commit, report, or verification target.
   - `report`: a final read-only report delivered without modifying the repository (non-shipping workflows may also name an explicit final resolution `outcome`, defaulting to `delivered`, or `resolved` on incident closure).
   - `delivery`: the built-in shipping stage enforcing the shipping gate, green repository checks, merge authorization, and pull-request merge into the target branch.
5. **Return and early-exit routing (`returnTo`, plus optional `exits`)** — declares where work goes back to or exits early: on a review or shipping stage, names the earlier writing stage that receives the latest branch commit plus scanned feedback when work is sent back (defaulting to the immediately preceding writer); on a verification stage, supports an outcome-triggered capped return to an earlier stage (such as returning from rotation verification to rotation up to three times while a secret remains active before escalating); and `exits` declares any explicit non-successful early termination outcome (such as clearing a false positive during incident triage), while standard escalation edges derive automatically.

Example of a multi-writer workflow definition:

```yaml
description: Author failing checks first, implement the behavior, update documentation, and review before shipping.
stages:
  - id: verify_red
    role: lead
    goal: Add or update automated checks that fail without the requested behavior.
    handsOff: commit
  - id: implement
    role: lead
    goal: Make the smallest code change that brings every check to green.
    handsOff: commit
  - id: document
    role: lead
    goal: Update public documentation where externally visible behavior changed.
    handsOff: commit
  - id: review
    role: validator
    goal: Check correctness, architectural boundaries, and scope against the request.
    handsOff: verdict
    returnTo: implement
  - id: ship
    handsOff: delivery
    returnTo: implement
```

_Why only these become data:_ Stage order, participant role within its ceiling, forward handoff or checkpoint, and return or early-exit routing are the exact degrees of freedom that distinguish single-pass changes, multi-writer test-first pipelines, read-only research and retrospectives, and checkpointed secret-incident remediation. Every low-level graph edge, stage binding, and completion predicate compiles deterministically from them.

### What stays fixed

1. **Shipping gate, step-up approvals, and project review floor** — every commit-producing workflow must end at `delivery` under the shipping gate. Critical-change and protected-path scrutiny, merge policy, T3 step-up approval for destructive remediation effects such as tombstoning, and a project's minimum requirement for independent review cannot be omitted, moved to ordinary stages, or weakened. _Why:_ Workflow files coordinate stages, not trust boundaries; allowing data to bypass gates or step-up approvals would turn workflow authoring into privilege escalation.
2. **Cumulative writer tracking for independent review** — every model provider that authors commits in any writing stage across all passes and returns is recorded as a writer of the change, ensuring independent review uses a provider that wrote none of it, while an unavailable or timed-out review on a change or report advances safely rather than losing completed work. _Why:_ Splitting authoring across stages must never let a provider approve its own earlier commit.
3. **Passing repository verification before delivery** — although an intermediate writer may hand a failing commit to a later writer, the change leaving the final writing stage and entering shipping must pass repository verification before any push or merge. _Why:_ Intermediate red states enable test-first passes without ever publishing broken commits.
4. **Secret, private-identifier, and taint scanning** — every commit, stage note, brief, output record, review finding, report, and pull request undergoes mandatory secret, private-path, and taint-label checks. _Why:_ Leaked secrets or private identifiers cannot be undone by reverting a branch.
5. **Container sandbox, credential isolation, egress proxy, and role ceilings** — only writing roles receive a writable task-branch checkout; read-only and validator roles receive a read-only clone without network reach; provider credentials stay outside containers; egress remains proxy-governed; and no stage can exceed its role's tool or effect ceiling. _Why:_ Rearranging stages must never widen filesystem, credential, or network privileges.
6. **Resource ceilings, round pacing, and single-agent stage execution** — token, spend, and duration ceilings, review time caps, progressive backoff across consecutive rounds without a new commit, transition ceilings, and single-agent stage execution remain enforced by factory policy with automatic defaults. _Why:_ Fixed operational bounds prevent runaway cost and infinite loops without requiring users to fill in tuning settings.
7. **Single-sentence pre-start refusal and intake pinning** — validation compiles and checks every workflow before a work item starts, refusing any malformed, policy-violating, or uncarried ticket workflow upfront with one clear sentence, and pins the compiled definition on the admitted item so active work continues unaffected across factory updates or later file edits. _Why:_ Mistakes fail immediately before spending model turns, and upgrades never strand work in progress.

---

## Tickets

### Ticket 1: Carry an own two-writer workflow end to end to a green main branch

- **Waits for:** Nothing.
- **Result:** Using the existing own-workflow loader, intake pinning, and two-writer runtime path, a user-defined workflow with two sequential writing stages followed by independent review and shipping runs an admitted item all the way to a merged pull request on a passing main branch. The own-workflow block on a second writing stage is lifted; the first writing stage can hand its committed branch state forward to the second writing stage even when newly added verification checks fail; the second writing stage opens on top of that commit, brings verification to green (or preserves the branch head when already complete and green), and hands the combined change to independent review—excluding every provider that wrote in either stage—and shipping. Items already running continue uninterrupted on their pinned definitions across the update.
- **How to see it:** Place a two-writer reviewed workflow in the user's customization layer and start an item where the first writing stage commits failing verification checks and the second writing stage makes them pass, while a pre-existing item is already active. Observe in the item timeline and merged pull request that the second writer starts from the first writer's commit rather than the base revision, the reviewer uses a provider distinct from both writers, verification passes on the combined change, the pull request merges into a green main branch, and the pre-existing active item finishes without disruption.

### Ticket 2: Compile one readable stage-and-handoff workflow format and refuse mistakes in one sentence before start

- **Waits for:** Ticket 1.
- **Result:** A user can describe an own workflow in one concise stage-and-handoff definition—naming the summary and ordered stages with their roles, optional stage permissions, handoffs or checkpoints, and return or early-exit routing—without writing raw transition tables, duplicate stage bindings, or mandatory tuning settings. Before any item starts, the factory compiles the concise definition into the pinned runtime structure and refuses any syntactic, structural, permission, review-floor, or uncarried ticket-capability mistake with one clear sentence, while already-running items continue on their previously pinned definitions.
- **How to see it:** Define a two-writer own workflow in the concise stage-and-handoff format and run an item through it to a merged pull request, then attempt to start items under defective definitions covering each kind of mistake—such as an unknown role, a read-only role paired with a commit handoff, a commit workflow without shipping, shipping permissions on an ordinary stage, a forward or cyclic return target, an unreviewed change on a review-mandated project, or a capability not carried for ticket runs—while another item is active. Observe that the valid concise workflow delivers cleanly, every defective definition is refused prior to starting any session with one clear sentence naming the reason, and the active item continues unaffected.

### Ticket 3: Chain three or more custom-named writing stages with stage-scoped guidance

- **Waits for:** Ticket 2.
- **Result:** A workflow can chain three or more writing stages under custom stage names—such as authoring checks, implementing behavior, and updating documentation—without relying on a hardcoded initial stage name or a two-writer limit. Each writing stage starts from the latest sealed commit on the task branch, receives the workflow summary alongside its own stage goal and any user instructions matching its custom stage identifier, contributes its provider to cumulative writer tracking across the full chain for independent review, permits intermediate red verification states or unchanged downstream passes when no further edits are needed, and requires green verification on the final branch state before review and shipping.
- **How to see it:** Run an item under a custom workflow with three custom-named writing stages, user instructions scoped to one of the custom stage names, independent review, and shipping. Observe that each writer opens with the preceding writer's commit present, the targeted custom stage receives its matching user instructions, independent review excludes every provider that wrote across all three stages, and the pull request merges into a green main branch.

### Ticket 4: Route returned work to the declared earlier writer and replay downstream stages

- **Waits for:** Ticket 3.
- **Result:** Whenever review objections, failed verification, owner send-back remarks, or round restarts return a change, execution routes to the earlier writing stage named as the return destination (or the immediately preceding writer by default). That targeted stage opens with the latest committed branch state intact rather than dropping commits made by later writers, receives the scanned feedback or failure summary, and upon finishing advances sequentially through every downstream writing stage and review stage again before shipping, while consecutive rounds without a new commit follow the fixed progressive pause schedule.
- **How to see it:** Run a three-writer workflow whose review and shipping stages name an earlier writer as their return destination, then trigger both an owner send-back with remarks and a review or verification return. Observe that the targeted earlier writer opens with all prior branch commits preserved alongside the feedback, every downstream writing stage and review stage runs again in order on top of the updated branch state before delivery, and consecutive rounds without a new commit pause on the progressive schedule.

### Ticket 5: Carry read-only notes, owner-checkpointed briefs, and reports across stages by handoff

- **Waits for:** Ticket 3.
- **Result:** Read-only and checkpointed stages are driven by their declared stage handoffs and checkpoints rather than by hardcoded workflow names. A read-only stage handing off notes records scanned, size-bounded findings in the shared work context ahead of or between writing stages without resetting or losing the latest task-branch commit; a brief stage paired with an owner-direction checkpoint pauses for the owner's choice and passes the approved direction forward; and a pure read-only report workflow (with or without an independent review stage) delivers its scanned report without creating branch commits or a pull request.
- **How to see it:** Run one item under a custom workflow that places a read-only analysis stage handing off notes ahead of multiple writing stages, and a second item under a custom read-only workflow with an owner-directed brief and final report. Observe that the writers receive the analysis notes in their work context while preserving unbroken commit continuity, and that the read-only workflow pauses for the owner's direction choice and delivers its final report without branch writes.

### Ticket 6: Author every built-in workflow in the same format with no second mechanism

- **Waits for:** Ticket 2, Ticket 4, Ticket 5.
- **Result:** All five built-in workflows—reviewed ticket changes, unreviewed ticket changes, owner-directed research, retrospective reporting, and secret-incident remediation (including its required stage records, owner confirmation and step-up approval checkpoints, capped active-secret return loop, false-positive early exit, tombstone permission, and resolved outcome)—are authored in the exact same concise stage-and-handoff format as user-defined workflows and loaded through the single shared compiler and validator. No second authoring mechanism remains for shipped or newly admitted workflows, ticket admission still refuses starting ordinary ticket work under incident-only capabilities with one clear sentence, and items already running on previously pinned definitions continue cleanly to completion across the upgrade.
- **How to see it:** Inspect all five built-in workflow definitions alongside a user-defined workflow to confirm they share the identical structure and single loader, verify that attempting to start ordinary ticket work under the secret-incident workflow is still refused before start with one clear sentence while incident remediation traversal preserves every checkpoint, output, capped return, and early exit, and admit new items under built-in and custom multi-writer workflows while an older pre-upgrade item is still running so both the in-flight item and newly admitted items complete cleanly.
