// The comms conformance suite. A connector's test file calls `commsConformance`
// with a factory for a fresh harness; every case exercises the connector through the port.
// Dev-only: it registers node:test cases, so it runs only inside a test process.

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, mock, test } from "node:test";
import { inspect } from "node:util";
import {
  COMMS_ERROR_KINDS,
  COMMS_ID,
  COMMS_PROBE_FAILURE_CODE,
  COMMS_REASON_CODE,
  type Comms,
  type CommsDestination,
  type CommsEffectDeclaration,
  type CommsError,
  type CommsLabelsInput,
  type CommsLiveFacts,
  type CommsNotice,
  type CommsProbeFailure,
  type CommsProbeOutcome,
  type CommsProbeResult,
  type CommsReach,
  type CommsResult,
  type CommsStructuredBody,
  type CommsTarget,
  type RenderedNotice,
  SHA256_DIGEST,
  type Sha256Digest,
} from "./index.ts";

export type CommsLiveFactFault =
  "destination_timeout" | "audience_timeout" | "executor_timeout" | "outside_boundary" | "wider_audience";

export type CommsSendFault = "disable_during_send" | "lost_ack";

export interface ConformanceBindingHandle<B extends CommsStructuredBody = CommsStructuredBody> {
  readonly comms: Comms<B>;
  readonly target: CommsTarget;
  readonly setEnabled: (enabled: boolean) => void;
  readonly injectNextLiveFactFault: (fault: CommsLiveFactFault) => void;
  readonly injectNextSendFault: (fault: CommsSendFault) => void;
  /** Opens a fresh connector instance over the same binding state (simulating crash and restart). */
  readonly reopen: () => Comms<B>;
}

export interface ConformanceComms<B extends CommsStructuredBody = CommsStructuredBody> {
  readonly primary: ConformanceBindingHandle<B>;
  readonly secondary: ConformanceBindingHandle<B>;
  readonly replacement: ConformanceBindingHandle<B>;
  readonly canarySecrets: readonly string[];
  readonly makeStructuredNotice: (title: string, text: string) => B;
  readonly makeStructuredHandover: (stepId: string, noticeSeq: number, summaryPlain: string) => B;
  readonly dispose?: () => Promise<void>;
}

export type OpenComms<B extends CommsStructuredBody = CommsStructuredBody> = () => Promise<ConformanceComms<B>>;

export interface CommsConformanceCase {
  readonly name: string;
  readonly justification: string;
  readonly run: () => Promise<void>;
}

const REACH_ORDER: readonly CommsReach[] = ["local", "project_inert", "project_active", "outside"];

function widerReach(a: CommsReach, b: CommsReach): CommsReach {
  return REACH_ORDER.indexOf(a) >= REACH_ORDER.indexOf(b) ? a : b;
}

/** Evaluates effective reach from a connector's declaration and live facts under the policy reach rules. */
function evaluateReach(decl: CommsEffectDeclaration, live: CommsLiveFacts): CommsReach {
  if (live.destination !== "inside") return "outside";
  const onUnknown = widerReach(decl.triggers_executor.on_unknown, "project_active");
  let reach = widerReach(decl.reach_floor, "local");
  const names = new Set<string>([
    ...decl.live_facts,
    ...(live.audience !== undefined ? ["audience"] : []),
    ...(live.triggers_executor !== undefined ? ["triggers_executor"] : []),
    ...(live.integrations !== undefined ? ["integrations"] : []),
    ...(live.recipient_egress !== undefined ? ["recipient_egress"] : []),
  ]);
  for (const name of names) {
    let current: CommsReach | undefined;
    if (name === "audience") {
      current = live.audience === "project" ? "local" : live.audience === "wider" ? "outside" : undefined;
    } else if (name === "triggers_executor" || name === "integrations") {
      const paths = name === "triggers_executor" ? live.triggers_executor : live.integrations;
      if (paths === undefined || paths === "unknown") {
        current = name === "triggers_executor" ? onUnknown : undefined;
      } else {
        const contained = paths.every(
          (p) => p.listedRunner === true && p.probeCurrent === true && p.destinationsInside === true,
        );
        current = contained ? "local" : "project_active";
      }
    } else if (name === "recipient_egress") {
      current = live.recipient_egress === false ? "local" : "outside";
    }
    reach = widerReach(reach, current ?? "project_active");
  }
  return reach;
}

type DeliveryViewState =
  | { readonly state: "pending" }
  | { readonly state: "available" }
  | { readonly state: "blocked"; readonly reasonCode: string }
  | { readonly state: "uncertain"; readonly reasonCode?: string };

/** Projects broker step and probe outcomes onto the four delivery view states. */
function projectProbeOntoView(
  prior: DeliveryViewState,
  outcome: CommsProbeOutcome,
  decl: Pick<CommsEffectDeclaration, "absenceAuthoritativeAfter">,
  attemptsExhausted: boolean,
): { readonly view: DeliveryViewState; readonly mayRedispatch: boolean } {
  if (prior.state === "available" || prior.state === "blocked") {
    return { view: prior, mayRedispatch: false };
  }
  if (!("variant" in outcome)) {
    return {
      view: attemptsExhausted ? { state: "uncertain", reasonCode: "needs_owner" } : { state: "uncertain" },
      mayRedispatch: false,
    };
  }
  if (outcome.variant === "present_matching") {
    return { view: { state: "available" }, mayRedispatch: false };
  }
  if (outcome.variant === "present_conflicting") {
    return { view: { state: "uncertain", reasonCode: "needs_owner" }, mayRedispatch: false };
  }
  const authoritative = outcome.authoritative && decl.absenceAuthoritativeAfter !== "never";
  if (authoritative && !attemptsExhausted) {
    return { view: { state: "pending" }, mayRedispatch: true };
  }
  return {
    view: attemptsExhausted ? { state: "uncertain", reasonCode: "needs_owner" } : { state: "uncertain" },
    mayRedispatch: false,
  };
}

function sha256Text(text: string): Sha256Digest {
  return `sha256:${createHash("sha256").update(text, "utf8").digest("hex")}`;
}

function sha256Bytes(bytes: Uint8Array): Sha256Digest {
  return `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
}

function okValue<T>(result: CommsResult<T>, context = "operation"): T {
  if (!result.ok) assert.fail(`expected ${context} success, got ${JSON.stringify(result.error)}`);
  return result.value;
}

function errValue<T>(result: CommsResult<T>, context = "operation"): CommsError {
  if (result.ok) assert.fail(`expected ${context} failure, got success`);
  assert.ok(
    COMMS_ERROR_KINDS.includes(result.error.kind),
    `error kind ${JSON.stringify(result.error.kind)} is outside closed CommsErrorKind`,
  );
  if (result.error.reason !== undefined) {
    assert.ok(
      COMMS_REASON_CODE.test(result.error.reason),
      `error reason ${JSON.stringify(result.error.reason)} must be a safe COMMS_REASON_CODE`,
    );
  }
  return result.error;
}

function isProbeResult(outcome: CommsProbeOutcome): outcome is CommsProbeResult {
  return "variant" in outcome;
}

function assertProbeFailure(outcome: CommsProbeOutcome, context: string): CommsProbeFailure {
  if (isProbeResult(outcome)) {
    assert.fail(`expected ProbeFailure for ${context}, got ProbeResult ${JSON.stringify(outcome)}`);
  }
  assert.ok(
    COMMS_PROBE_FAILURE_CODE.test(outcome.code),
    `ProbeFailure code ${JSON.stringify(outcome.code)} must match COMMS_PROBE_FAILURE_CODE`,
  );
  assert.equal(typeof outcome.retryable, "boolean");
  if (outcome.observationRef !== undefined) {
    assert.ok(COMMS_ID.test(outcome.observationRef));
  }
  return outcome;
}

function destinationFor(target: CommsTarget, checkedAt = "2026-12-22T12:00:00.000Z"): CommsDestination {
  return {
    effectClass: "owner_notice",
    connectorInstanceId: target.bindingId,
    targetRef: target.targetRef,
    audience: target.recipient,
    reach: "project_inert",
    shipping: false,
    triggersExecutor: "no",
    factsRevision: "facts-rev-1",
    checkedAt,
  };
}

function makeNotice<B extends CommsStructuredBody>(
  target: CommsTarget,
  structured: B,
  options: {
    readonly noticeKey?: string;
    readonly entryId?: string;
    readonly revision?: string;
    readonly plain?: string;
    readonly labels?: CommsLabelsInput;
    readonly provenanceRef?: string;
  } = {},
): CommsNotice<B> {
  return {
    recipient: target.recipient,
    noticeKey: options.noticeKey ?? "notice-1",
    entryId: options.entryId ?? "entry-1",
    revision: options.revision ?? "rev-1",
    body: {
      schemaId: "urn:factory:human-desk:Presentation:1",
      value: {
        variant: "inline",
        data: {
          structured,
          plain: options.plain ?? "Run status update: inspect detail in project inbox.",
        },
      },
      labels: options.labels ?? {
        untrusted: true,
        sensitive: false,
        uSources: ["prov-body-u"],
        sSources: [],
      },
      provenanceRef: options.provenanceRef ?? "prov-entry-1",
      disclosureScopeRef: "scope-project-owner",
    },
  };
}

function encodings(secret: string): readonly string[] {
  const bytes = Buffer.from(secret, "utf8");
  return [
    secret,
    bytes.toString("hex"),
    bytes.toString("hex").toUpperCase(),
    bytes.toString("base64"),
    bytes.toString("base64url"),
    bytes.join(","),
    bytes.join(", "),
  ].filter((item) => item.length > 0);
}

async function withHarness<B extends CommsStructuredBody>(
  open: OpenComms<B>,
  fn: (harness: ConformanceComms<B>) => Promise<void>,
): Promise<void> {
  const harness = await open();
  try {
    await fn(harness);
  } finally {
    await harness.dispose?.();
  }
}

export function commsCases<B extends CommsStructuredBody>(open: OpenComms<B>): readonly CommsConformanceCase[] {
  const cases: CommsConformanceCase[] = [];
  const add = (name: string, justification: string, body: (harness: ConformanceComms<B>) => Promise<void>): void => {
    cases.push({
      name,
      justification,
      run: () => withHarness(open, body),
    });
  };

  add(
    "capabilities and effect declaration report safe metadata, valid owner_notice manifest and readiness",
    "registries and policy checks rely on capabilities(), the owner_notice declaration and read-only health() before planning any delivery",
    async (harness) => {
      const { comms } = harness.primary;
      const caps = comms.capabilities();
      assert.equal(caps.port, "comms");
      assert.match(caps.connectorId, /^[a-z][a-z0-9-]*$/);
      assert.equal(typeof caps.buttons, "boolean");
      assert.equal(typeof caps.threads, "boolean");
      assert.equal(typeof caps.richContent, "boolean");
      assert.equal(typeof caps.push, "boolean");
      assert.ok(Number.isSafeInteger(caps.maxBytes) && caps.maxBytes > 0, "maxBytes must be a positive safe integer");

      const { effect } = caps;
      assert.equal(effect.effectClass, "owner_notice");
      assert.equal(effect.tier, "T1");
      assert.equal(effect.reach_floor, "project_inert");
      assert.equal(effect.shipping, false);
      assert.deepEqual(effect.caller_controlled, []);
      assert.ok(
        effect.live_facts.includes("audience") && effect.live_facts.includes("triggers_executor"),
        "owner_notice declaration must name both audience and triggers_executor in live_facts",
      );
      assert.ok(
        effect.triggers_executor.on_unknown === "project_active" || effect.triggers_executor.on_unknown === "outside",
      );
      assert.match(effect.triggers_executor.probe, COMMS_REASON_CODE);
      assert.match(effect.probe, COMMS_REASON_CODE);
      assert.equal(effect.absenceAuthoritativeAfter, "never");

      // Mutating returned arrays must not alter future capabilities() snapshots.
      caps.effect.caller_controlled.push("tampered");
      caps.effect.live_facts.pop();
      const freshCaps = comms.capabilities();
      assert.deepEqual(freshCaps.effect.caller_controlled, []);
      assert.ok(
        freshCaps.effect.live_facts.includes("audience") && freshCaps.effect.live_facts.includes("triggers_executor"),
      );

      assert.deepEqual(await comms.health(), { status: "ok" });
      harness.primary.setEnabled(false);
      const disabledHealth = await comms.health();
      assert.equal(disabledHealth.status, "unavailable");
      if (disabledHealth.status === "unavailable") {
        assert.match(disabledHealth.reason, COMMS_REASON_CODE);
      }
      harness.primary.setEnabled(true);
      assert.deepEqual(await comms.health(), { status: "ok" });
    },
  );

  add(
    "liveFacts and untrusted-sensitive reach prove inert reach only on verified observations and fail closed on timeouts or injected reach",
    "untrusted-and-sensitive owner notices may pass the human-free destination check only when live boundary facts prove project_inert reach without connector-supplied reach",
    async (harness) => {
      const { comms, target } = harness.primary;
      const decl = comms.capabilities().effect;

      const verified = okValue(await comms.liveFacts(target), "verified liveFacts");
      assert.equal(Object.hasOwn(verified, "reach"), false, "liveFacts must never supply reach");
      assert.equal(verified.destination, "inside");
      assert.equal(verified.audience, "project");
      assert.deepEqual(verified.triggers_executor, []);
      assert.equal(
        evaluateReach(decl, verified),
        "project_inert",
        "verified owner target must evaluate to project_inert so untrusted-and-sensitive notices avoid recursive approval",
      );

      // Timeout on destination becomes unknown while preserving audience and triggers_executor.
      harness.primary.injectNextLiveFactFault("destination_timeout");
      const destUnknown = okValue(await comms.liveFacts(target), "destination timeout liveFacts");
      assert.equal(Object.hasOwn(destUnknown, "reach"), false);
      assert.equal(destUnknown.destination, "unknown");
      assert.equal(
        destUnknown.audience,
        "project",
        "observed audience fact must be preserved across destination timeout",
      );
      assert.deepEqual(
        destUnknown.triggers_executor,
        [],
        "observed triggers_executor fact must be preserved across destination timeout",
      );
      assert.equal(evaluateReach(decl, destUnknown), "outside");

      // Timeout on audience preserves destination and triggers_executor, raising reach to project_active.
      harness.primary.injectNextLiveFactFault("audience_timeout");
      const audUnknown = okValue(await comms.liveFacts(target), "audience timeout liveFacts");
      assert.equal(audUnknown.destination, "inside");
      assert.equal(audUnknown.audience, "unknown");
      assert.deepEqual(audUnknown.triggers_executor, []);
      assert.equal(evaluateReach(decl, audUnknown), "project_active");

      // Timeout on executor probe preserves destination and audience, raising reach to at least project_active.
      harness.primary.injectNextLiveFactFault("executor_timeout");
      const execUnknown = okValue(await comms.liveFacts(target), "executor timeout liveFacts");
      assert.equal(execUnknown.destination, "inside");
      assert.equal(execUnknown.audience, "project");
      assert.equal(execUnknown.triggers_executor, "unknown");
      assert.equal(evaluateReach(decl, execUnknown), "project_active");

      // Outside boundary and wider audience fail closed to outside.
      harness.primary.injectNextLiveFactFault("outside_boundary");
      const outside = okValue(await comms.liveFacts(target), "outside boundary liveFacts");
      assert.equal(evaluateReach(decl, outside), "outside");

      harness.primary.injectNextLiveFactFault("wider_audience");
      const wider = okValue(await comms.liveFacts(target), "wider audience liveFacts");
      assert.equal(evaluateReach(decl, wider), "outside");

      // Preconditions outside live_facts: wrong owner, wrong binding revision, disabled binding.
      assert.equal(
        errValue(await comms.liveFacts({ ...target, recipient: "other-user" }), "wrong owner liveFacts").kind,
        "audience_changed",
      );
      assert.equal(
        errValue(await comms.liveFacts({ ...target, bindingRevision: "brev-stale" }), "wrong revision liveFacts").kind,
        "conflict",
      );
      harness.primary.setEnabled(false);
      assert.equal(errValue(await comms.liveFacts(target), "disabled liveFacts").kind, "unavailable");
    },
  );

  add(
    "render joins labels monotonically, enforces inert owner destination and delivers at midnight and noon without quiet hours",
    "labels and provenance must never weaken during rendering, non-inert or mismatched destinations must fail closed, and delivery has no quiet hours",
    async (harness) => {
      const { comms, target } = harness.primary;
      const structured = harness.makeStructuredNotice("Gate waiting", "Review the pending ship approval.");

      const notice = makeNotice(target, structured, {
        labels: {
          untrusted: true,
          sensitive: false,
          uSources: ["u-body-2", "u-shared"],
          sSources: [],
        },
        provenanceRef: "prov-notice-1",
      });
      const callerLabels: CommsLabelsInput = {
        untrusted: false,
        sensitive: true,
        uSources: [],
        sSources: ["s-caller-1"],
      };

      const midnightDest = destinationFor(target, "2026-12-22T00:00:00.000Z");
      const noonDest = destinationFor(target, "2026-12-22T12:00:00.000Z");

      const midnightRendered = okValue(comms.render(midnightDest, notice, callerLabels), "midnight render");
      const noonRendered = okValue(comms.render(noonDest, notice, callerLabels), "noon render");

      assert.equal(midnightRendered.labels.untrusted, true, "untrusted flag must be retained");
      assert.equal(midnightRendered.labels.sensitive, true, "sensitive flag must be retained");
      assert.deepEqual(midnightRendered.labels.uSources, ["u-body-2", "u-shared"]);
      assert.deepEqual(midnightRendered.labels.sSources, ["s-caller-1"]);
      assert.ok(midnightRendered.provenanceRefs.includes("prov-notice-1"));
      assert.ok(SHA256_DIGEST.test(midnightRendered.digest));
      assert.equal(sha256Bytes(midnightRendered.bytes), midnightRendered.digest);
      assert.equal(noonRendered.digest, midnightRendered.digest);
      assert.deepEqual(Buffer.from(noonRendered.bytes), Buffer.from(midnightRendered.bytes));

      // Both midnight and noon dispatch immediately without quiet-hour blocking.
      const midnightReceipt = okValue(
        await comms.send({
          recipient: target.recipient,
          noticeKey: "notice-midnight",
          stepKey: "step-midnight",
          rendered: midnightRendered,
          inputDigest: sha256Text("step-midnight"),
        }),
        "midnight send",
      );
      const noonReceipt = okValue(
        await comms.send({
          recipient: target.recipient,
          noticeKey: "notice-noon",
          stepKey: "step-noon",
          rendered: noonRendered,
          inputDigest: sha256Text("step-noon"),
        }),
        "noon send",
      );
      assert.ok(COMMS_ID.test(midnightReceipt.deliveryRef));
      assert.ok(COMMS_ID.test(noonReceipt.deliveryRef));

      // Non-inert destination reach, shipping, executor trigger, wrong audience, wrong target, and malformed labels fail closed.
      assert.equal(
        errValue(comms.render({ ...noonDest, reach: "project_active" }, notice, callerLabels), "active reach").kind,
        "audience_changed",
      );
      assert.equal(
        errValue(comms.render({ ...noonDest, reach: "outside" }, notice, callerLabels), "outside reach").kind,
        "audience_changed",
      );
      assert.equal(
        errValue(
          comms.render({ ...noonDest, audience: "intruder" }, notice, callerLabels),
          "wrong destination audience",
        ).kind,
        "audience_changed",
      );
      assert.equal(
        errValue(comms.render(noonDest, { ...notice, recipient: "intruder" }, callerLabels), "wrong notice recipient")
          .kind,
        "audience_changed",
      );
      assert.equal(
        errValue(comms.render({ ...noonDest, targetRef: "other-target" }, notice, callerLabels), "wrong targetRef")
          .kind,
        "conflict",
      );
      assert.equal(
        errValue(
          comms.render({ ...noonDest, connectorInstanceId: "other-binding" }, notice, callerLabels),
          "wrong connectorInstanceId",
        ).kind,
        "conflict",
      );
      assert.equal(
        errValue(comms.render({ ...noonDest, shipping: true }, notice, callerLabels), "shipping true").kind,
        "unsupported",
      );
      assert.equal(
        errValue(comms.render({ ...noonDest, triggersExecutor: "yes" }, notice, callerLabels), "triggersExecutor yes")
          .kind,
        "unsupported",
      );
      assert.equal(
        errValue(
          comms.render(noonDest, notice, { untrusted: true, sensitive: false, uSources: [], sSources: [] }),
          "untrusted without sources",
        ).kind,
        "conflict",
      );
      assert.equal(
        errValue(
          comms.render(noonDest, notice, { untrusted: false, sensitive: false, uSources: ["u-1"], sSources: [] }),
          "cleared untrusted with sources",
        ).kind,
        "conflict",
      );
    },
  );

  add(
    "oversize handover fails closed with too_large in UTF-8 bytes without truncation",
    "a human-step handover must be delivered whole or marked blocked when its UTF-8 plain text exceeds maxBytes",
    async (harness) => {
      const { comms, target } = harness.primary;
      const { maxBytes } = comms.capabilities();
      const dest = destinationFor(target);
      const cleanLabels: CommsLabelsInput = {
        untrusted: false,
        sensitive: true,
        uSources: [],
        sSources: ["s-handover"],
      };
      const structured = harness.makeStructuredHandover("step-handover-1", 1, "Complete human step instructions");

      // Exact maxBytes boundary succeeds.
      const exactPlain = "a".repeat(maxBytes);
      const exactRendered = okValue(
        comms.render(
          dest,
          makeNotice(target, structured, {
            noticeKey: "handover-exact",
            entryId: "entry-handover-exact",
            plain: exactPlain,
            labels: cleanLabels,
          }),
          cleanLabels,
        ),
        "exact maxBytes render",
      );
      assert.ok(SHA256_DIGEST.test(exactRendered.digest));

      // One ASCII byte over maxBytes fails closed with too_large.
      const overAscii = "a".repeat(maxBytes + 1);
      assert.equal(
        errValue(
          comms.render(
            dest,
            makeNotice(target, structured, {
              noticeKey: "handover-over-ascii",
              entryId: "entry-handover-over",
              plain: overAscii,
              labels: cleanLabels,
            }),
            cleanLabels,
          ),
          "ASCII oversize handover",
        ).kind,
        "too_large",
      );

      // Multi-byte UTF-8 ("€" is 3 UTF-8 bytes, 1 UTF-16 code unit): code-unit length < maxBytes, UTF-8 bytes > maxBytes.
      const euroCount = Math.floor(maxBytes / 3) + 1;
      const overUtf8 = "€".repeat(euroCount);
      assert.ok(overUtf8.length < maxBytes, "UTF-16 length stays below maxBytes");
      assert.ok(Buffer.byteLength(overUtf8, "utf8") > maxBytes, "UTF-8 byte length exceeds maxBytes");
      assert.equal(
        errValue(
          comms.render(
            dest,
            makeNotice(target, structured, {
              noticeKey: "handover-over-utf8",
              entryId: "entry-handover-utf8",
              plain: overUtf8,
              labels: cleanLabels,
            }),
            cleanLabels,
          ),
          "UTF-8 multi-byte oversize handover",
        ).kind,
        "too_large",
      );
    },
  );

  add(
    "duplicate reminder, drift and conflict enforce idempotent replay and reject mutated bytes or changed tuples",
    "replaying the same (stepId, noticeSeq) reminder returns the same deliveryRef, distinct noticeSeq occurrences deliver independently, and render drift or tuple changes conflict",
    async (harness) => {
      const { comms, target } = harness.primary;
      const dest = destinationFor(target);
      const labels: CommsLabelsInput = { untrusted: false, sensitive: false, uSources: [], sSources: [] };

      const reminder1 = makeNotice(target, harness.makeStructuredHandover("step-7", 1, "Run enrollment"), {
        noticeKey: "step-7:seq-1",
        entryId: "entry-step-7",
        revision: "rev-1",
        labels,
      });
      const rendered1 = okValue(comms.render(dest, reminder1, labels), "reminder seq 1 render");
      const inputDigest1 = sha256Text("step-7:seq-1:rev-1");

      const firstSend = okValue(
        await comms.send({
          recipient: target.recipient,
          noticeKey: "step-7:seq-1",
          stepKey: "op-step-7-seq-1",
          rendered: rendered1,
          inputDigest: inputDigest1,
        }),
        "first reminder send",
      );
      const duplicateReplay = okValue(
        await comms.send({
          recipient: target.recipient,
          noticeKey: "step-7:seq-1",
          stepKey: "op-step-7-seq-1",
          rendered: rendered1,
          inputDigest: inputDigest1,
        }),
        "duplicate reminder replay",
      );
      assert.equal(duplicateReplay.deliveryRef, firstSend.deliveryRef);

      // Next reminder occurrence (stepId, noticeSeq = 2) has its own noticeKey and stepKey and succeeds.
      const reminder2 = makeNotice(target, harness.makeStructuredHandover("step-7", 2, "Run enrollment"), {
        noticeKey: "step-7:seq-2",
        entryId: "entry-step-7",
        revision: "rev-1",
        labels,
      });
      const rendered2 = okValue(comms.render(dest, reminder2, labels), "reminder seq 2 render");
      const secondSend = okValue(
        await comms.send({
          recipient: target.recipient,
          noticeKey: "step-7:seq-2",
          stepKey: "op-step-7-seq-2",
          rendered: rendered2,
          inputDigest: sha256Text("step-7:seq-2:rev-1"),
        }),
        "second reminder occurrence send",
      );
      assert.ok(COMMS_ID.test(secondSend.deliveryRef));

      // Mutating rendered bytes before send (digest drift) must fail closed with conflict.
      const tamperedBytes = new Uint8Array(rendered1.bytes);
      tamperedBytes[0] = (tamperedBytes[0] ?? 0) ^ 0xff;
      const drifted: RenderedNotice = { ...rendered1, bytes: tamperedBytes };
      assert.equal(
        errValue(
          await comms.send({
            recipient: target.recipient,
            noticeKey: "step-7:drift",
            stepKey: "op-step-7-drift",
            rendered: drifted,
            inputDigest: sha256Text("step-7:drift"),
          }),
          "tampered rendered bytes",
        ).kind,
        "conflict",
      );

      // Replaying an existing stepKey with a changed revision or inputDigest must conflict.
      const revisedNotice = makeNotice(target, harness.makeStructuredHandover("step-7", 1, "Run enrollment"), {
        noticeKey: "step-7:seq-1",
        entryId: "entry-step-7",
        revision: "rev-2",
        labels,
      });
      const revisedRendered = okValue(comms.render(dest, revisedNotice, labels), "revised render");
      assert.equal(
        errValue(
          await comms.send({
            recipient: target.recipient,
            noticeKey: "step-7:seq-1",
            stepKey: "op-step-7-seq-1",
            rendered: revisedRendered,
            inputDigest: sha256Text("step-7:seq-1:rev-2"),
          }),
          "conflicting revision on same stepKey",
        ).kind,
        "conflict",
      );
      assert.equal(
        errValue(
          await comms.send({
            recipient: target.recipient,
            noticeKey: "step-7:seq-1",
            stepKey: "op-step-7-seq-1",
            rendered: rendered1,
            inputDigest: sha256Text("different-input-digest"),
          }),
          "conflicting inputDigest on same stepKey",
        ).kind,
        "conflict",
      );
    },
  );

  add(
    "two bindings, replacement isolation and disable before or during send isolate plans",
    "several active bindings deliver independently, never send when disabled before or during dispatch, and never let a replacement binding inherit a prior binding's call",
    async (harness) => {
      const labels: CommsLabelsInput = { untrusted: false, sensitive: false, uSources: [], sSources: [] };
      const structured = harness.makeStructuredNotice("Build failed", "Inspect failing step.");

      // Both bindings deliver the same logical notice independently.
      const primaryDest = destinationFor(harness.primary.target);
      const secondaryDest = destinationFor(harness.secondary.target);
      const primaryRendered = okValue(
        harness.primary.comms.render(primaryDest, makeNotice(harness.primary.target, structured, { labels }), labels),
      );
      const secondaryRendered = okValue(
        harness.secondary.comms.render(
          secondaryDest,
          makeNotice(harness.secondary.target, structured, { labels }),
          labels,
        ),
      );
      const inputDigest = sha256Text("shared-notice-1");

      const primarySent = okValue(
        await harness.primary.comms.send({
          recipient: harness.primary.target.recipient,
          noticeKey: "notice-multi-1",
          stepKey: "step-primary-1",
          rendered: primaryRendered,
          inputDigest,
        }),
      );
      const secondarySent = okValue(
        await harness.secondary.comms.send({
          recipient: harness.secondary.target.recipient,
          noticeKey: "notice-multi-1",
          stepKey: "step-secondary-1",
          rendered: secondaryRendered,
          inputDigest,
        }),
      );
      assert.notEqual(primarySent.deliveryRef, secondarySent.deliveryRef);

      // Disable primary before send: primary fails as unavailable and probes as ProbeFailure, while secondary keeps working.
      harness.primary.setEnabled(false);
      assert.equal(
        errValue(
          await harness.primary.comms.send({
            recipient: harness.primary.target.recipient,
            noticeKey: "notice-disabled-before",
            stepKey: "step-disabled-before",
            rendered: primaryRendered,
            inputDigest: sha256Text("disabled-before"),
          }),
          "disabled before send",
        ).kind,
        "unavailable",
      );
      assertProbeFailure(
        await harness.primary.comms.probe({
          recipient: harness.primary.target.recipient,
          noticeKey: "notice-multi-1",
          stepKey: "step-primary-1",
          inputDigest,
          observation: {
            status: "present",
            bindingId: harness.primary.target.bindingId,
            bindingRevision: harness.primary.target.bindingRevision,
            targetRef: harness.primary.target.targetRef,
            recipient: harness.primary.target.recipient,
            noticeKey: "notice-multi-1",
            stepKey: "step-primary-1",
            entryId: "entry-1",
            revision: "rev-1",
            renderDigest: primaryRendered.digest,
            inputDigest,
            observedAt: "2026-12-22T12:05:00.000Z",
            evidenceRef: "ev-1",
          },
        }),
        "disabled primary probe",
      );

      const secondaryStillProbe = await harness.secondary.comms.probe({
        recipient: harness.secondary.target.recipient,
        noticeKey: "notice-multi-1",
        stepKey: "step-secondary-1",
        inputDigest,
        observation: {
          status: "present",
          bindingId: harness.secondary.target.bindingId,
          bindingRevision: harness.secondary.target.bindingRevision,
          targetRef: harness.secondary.target.targetRef,
          recipient: harness.secondary.target.recipient,
          noticeKey: "notice-multi-1",
          stepKey: "step-secondary-1",
          entryId: "entry-1",
          revision: "rev-1",
          renderDigest: secondaryRendered.digest,
          inputDigest,
          observedAt: "2026-12-22T12:05:00.000Z",
          evidenceRef: "ev-2",
        },
      });
      assert.ok(isProbeResult(secondaryStillProbe));
      assert.equal(secondaryStillProbe.variant, "present_matching");

      // Re-enable primary, then disable during send: send fails as unavailable.
      harness.primary.setEnabled(true);
      harness.primary.injectNextSendFault("disable_during_send");
      assert.equal(
        errValue(
          await harness.primary.comms.send({
            recipient: harness.primary.target.recipient,
            noticeKey: "notice-disabled-during",
            stepKey: "step-disabled-during",
            rendered: primaryRendered,
            inputDigest: sha256Text("disabled-during"),
          }),
          "disabled during send",
        ).kind,
        "unavailable",
      );

      // Replacement binding (new bindingRevision) must not inherit primary's call or accept primary's bindingRevision.
      assert.equal(
        errValue(await harness.replacement.comms.liveFacts(harness.primary.target), "replacement rejects old revision")
          .kind,
        "conflict",
      );
      const crossRevisionProbe = await harness.replacement.comms.probe({
        recipient: harness.replacement.target.recipient,
        noticeKey: "notice-multi-1",
        stepKey: "step-primary-1",
        inputDigest,
        observation: {
          status: "present",
          bindingId: harness.primary.target.bindingId,
          bindingRevision: harness.primary.target.bindingRevision,
          targetRef: harness.primary.target.targetRef,
          recipient: harness.primary.target.recipient,
          noticeKey: "notice-multi-1",
          stepKey: "step-primary-1",
          entryId: "entry-1",
          revision: "rev-1",
          renderDigest: primaryRendered.digest,
          inputDigest,
          observedAt: "2026-12-22T12:06:00.000Z",
          evidenceRef: "ev-cross",
        },
      });
      assert.ok(isProbeResult(crossRevisionProbe));
      assert.equal(
        crossRevisionProbe.variant,
        "present_conflicting",
        "replacement binding must treat an observation pinned to an older bindingRevision as conflicting",
      );
    },
  );

  add(
    "lost acknowledgement, crash reopen and probe classify match, conflict, unavailable and non-authoritative absence across delivery views without blind resend",
    "ambiguous calls reconcile by fresh observation across restarts, never trust cached renders, never infer absence from unreadable state, and never authorize blind resends",
    async (harness) => {
      const { comms, target } = harness.primary;
      const decl = comms.capabilities().effect;
      const labels: CommsLabelsInput = { untrusted: false, sensitive: false, uSources: [], sSources: [] };
      const notice = makeNotice(target, harness.makeStructuredNotice("Question open", "Choose an option."), {
        noticeKey: "notice-reconcile-1",
        entryId: "entry-42",
        revision: "rev-42",
        labels,
      });
      const rendered = okValue(comms.render(destinationFor(target), notice, labels));
      const inputDigest = sha256Text("reconcile-input-42");

      // 1. Lost acknowledgement during send -> uncertain -> view moves pending -> uncertain.
      harness.primary.injectNextSendFault("lost_ack");
      const lostAck = errValue(
        await comms.send({
          recipient: target.recipient,
          noticeKey: "notice-reconcile-1",
          stepKey: "step-reconcile-1",
          rendered,
          inputDigest,
        }),
        "lost acknowledgement send",
      );
      assert.equal(lostAck.kind, "uncertain");
      let view: DeliveryViewState = { state: "uncertain" };

      // 2. Reopen a fresh connector instance (simulating crash and restart with empty memory) and reconcile via probe.
      const restarted = harness.primary.reopen();
      const matchingProbe = await restarted.probe({
        recipient: target.recipient,
        noticeKey: "notice-reconcile-1",
        stepKey: "step-reconcile-1",
        inputDigest,
        observation: {
          status: "present",
          bindingId: target.bindingId,
          bindingRevision: target.bindingRevision,
          targetRef: target.targetRef,
          recipient: target.recipient,
          noticeKey: "notice-reconcile-1",
          stepKey: "step-reconcile-1",
          entryId: "entry-42",
          revision: "rev-42",
          renderDigest: rendered.digest,
          inputDigest,
          observedAt: "2026-12-22T12:10:00.000Z",
          evidenceRef: "ev-match-42",
        },
      });
      assert.ok(isProbeResult(matchingProbe));
      assert.equal(matchingProbe.variant, "present_matching");
      if (matchingProbe.variant === "present_matching") {
        assert.ok(COMMS_ID.test(matchingProbe.targetRef));
        assert.equal(matchingProbe.evidenceRef, "ev-match-42");
      }
      const afterMatch = projectProbeOntoView(view, matchingProbe, decl, false);
      assert.deepEqual(afterMatch, { view: { state: "available" }, mayRedispatch: false });

      // 3. Even after a normal acknowledged send caches the step in memory, probe must NEVER accept the cached render as proof when observation says missing.
      const sentOk = okValue(
        await comms.send({
          recipient: target.recipient,
          noticeKey: "notice-cached-check",
          stepKey: "step-cached-check",
          rendered,
          inputDigest: sha256Text("cached-check-input"),
        }),
      );
      assert.ok(COMMS_ID.test(sentOk.deliveryRef));

      view = { state: "uncertain" };
      for (const exhausted of [false, true] as const) {
        const absentOutcome = await comms.probe({
          recipient: target.recipient,
          noticeKey: "notice-cached-check",
          stepKey: "step-cached-check",
          inputDigest: sha256Text("cached-check-input"),
          observation: {
            status: "missing",
            observedAt: "2026-12-22T12:15:00.000Z",
            evidenceRef: "ev-missing-42",
          },
        });
        assert.ok(isProbeResult(absentOutcome), "confirmed missing observation must produce absent ProbeResult");
        assert.equal(
          absentOutcome.variant,
          "absent",
          "connector must not trust cached render when observation is missing",
        );
        if (absentOutcome.variant === "absent") {
          assert.equal(absentOutcome.authoritative, false, "absence must never be authoritative");
        }
        const projected = projectProbeOntoView(view, absentOutcome, decl, exhausted);
        assert.equal(projected.mayRedispatch, false, "non-authoritative absence must never allow blind resend");
        view = projected.view;
      }
      assert.deepEqual(view, { state: "uncertain", reasonCode: "needs_owner" });

      // 4. Conflicting observation (revision changed relative to pinned renderDigest) -> present_conflicting -> uncertain (needs_owner).
      const conflictOutcome = await restarted.probe({
        recipient: target.recipient,
        noticeKey: "notice-reconcile-1",
        stepKey: "step-reconcile-1",
        inputDigest,
        observation: {
          status: "present",
          bindingId: target.bindingId,
          bindingRevision: target.bindingRevision,
          targetRef: target.targetRef,
          recipient: target.recipient,
          noticeKey: "notice-reconcile-1",
          stepKey: "step-reconcile-1",
          entryId: "entry-42",
          revision: "rev-99",
          renderDigest: rendered.digest,
          inputDigest,
          observedAt: "2026-12-22T12:20:00.000Z",
          evidenceRef: "ev-conflict-42",
          differenceRef: "diff-rev-99",
        },
      });
      assert.ok(isProbeResult(conflictOutcome));
      assert.equal(conflictOutcome.variant, "present_conflicting");
      if (conflictOutcome.variant === "present_conflicting") {
        assert.equal(conflictOutcome.differenceRef, "diff-rev-99");
      }
      assert.deepEqual(projectProbeOntoView({ state: "uncertain" }, conflictOutcome, decl, false), {
        view: { state: "uncertain", reasonCode: "needs_owner" },
        mayRedispatch: false,
      });

      // 5. Unreadable observation (access revoked or storage unavailable) -> ProbeFailure, never absent.
      const unreadableOutcome = await restarted.probe({
        recipient: target.recipient,
        noticeKey: "notice-reconcile-1",
        stepKey: "step-reconcile-1",
        inputDigest,
        observation: {
          status: "unreadable",
          code: "ACCESS_WITHDRAWN",
          retryable: false,
          observationRef: "obs-denied-1",
        },
      });
      const probeFail = assertProbeFailure(unreadableOutcome, "unreadable observation");
      assert.equal(probeFail.code, "ACCESS_WITHDRAWN");
      assert.equal(probeFail.retryable, false);
      assert.equal(probeFail.observationRef, "obs-denied-1");
      assert.deepEqual(projectProbeOntoView({ state: "uncertain" }, unreadableOutcome, decl, true), {
        view: { state: "uncertain", reasonCode: "needs_owner" },
        mayRedispatch: false,
      });
    },
  );

  add(
    "no operation leaks canary text or bytes into results, errors, health or output",
    "notice bodies and handover text can hold sensitive project data; errors, health, receipts, probes and standard streams must stay content-free",
    async (harness) => {
      assert.ok(harness.canarySecrets.length > 0, "conformance harness must supply canarySecrets");
      const forbidden = harness.canarySecrets.flatMap(encodings);
      const [canary0 = "CANARY_FALLBACK", canary1 = "CANARY_SECOND"] = harness.canarySecrets;

      const captured: string[] = [];
      const record = (chunk: string | Uint8Array): boolean => {
        captured.push(chunk instanceof Uint8Array ? Buffer.from(chunk).toString("utf8") : String(chunk));
        return true;
      };
      const stdoutTracker = mock.method(process.stdout, "write", record);
      const stderrTracker = mock.method(process.stderr, "write", record);

      const assertNoCanary = (value: unknown, where: string): void => {
        const serialized = [
          JSON.stringify(value),
          inspect(value, { depth: null, showHidden: true, maxArrayLength: null, maxStringLength: null }),
        ].join("\n");
        for (const token of forbidden) {
          assert.equal(serialized.includes(token), false, `canary leaked in ${where}`);
        }
      };

      try {
        const { comms, target } = harness.primary;
        const maxBytes = comms.capabilities().maxBytes;
        assertNoCanary(comms.capabilities(), "capabilities");
        assertNoCanary(await comms.health(), "enabled health");

        const labels: CommsLabelsInput = {
          untrusted: true,
          sensitive: true,
          uSources: ["u-canary"],
          sSources: ["s-canary"],
        };
        const notice = makeNotice(target, harness.makeStructuredNotice(`Title ${canary0}`, `Body ${canary1}`), {
          plain: `${canary0} ${canary1}`,
          labels,
        });
        const rendered = okValue(comms.render(destinationFor(target), notice, labels));
        assertNoCanary({ ...rendered, bytes: undefined }, "rendered metadata");
        if (!comms.capabilities().richContent && !comms.capabilities().push) {
          assertNoCanary(Buffer.from(rendered.bytes).toString("utf8"), "content-free marker bytes");
        }

        // Oversize failure carrying canary text in the notice plain body must not echo the plain body in the error.
        const oversize = comms.render(
          destinationFor(target),
          makeNotice(target, harness.makeStructuredHandover("step-c", 1, canary0), {
            plain: `${canary0}-${"x".repeat(maxBytes + 16)}`,
            labels,
          }),
          labels,
        );
        assertNoCanary(oversize, "oversize render failure");

        const sent = await comms.send({
          recipient: target.recipient,
          noticeKey: "notice-canary",
          stepKey: "step-canary",
          rendered,
          inputDigest: sha256Text("canary-step"),
        });
        assertNoCanary(sent, "send result");

        harness.primary.setEnabled(false);
        assertNoCanary(await comms.health(), "disabled health");
        assertNoCanary(await comms.liveFacts(target), "disabled liveFacts");
        assertNoCanary(
          await comms.probe({
            recipient: target.recipient,
            noticeKey: "notice-canary",
            stepKey: "step-canary",
            inputDigest: sha256Text("canary-step"),
            observation: {
              status: "unreadable",
              code: "STORAGE_UNAVAILABLE",
              retryable: true,
            },
          }),
          "disabled probe",
        );
      } finally {
        stdoutTracker.mock.restore();
        stderrTracker.mock.restore();
      }
      assertNoCanary(captured.join("\n"), "stdout/stderr output");
    },
  );

  return cases;
}

export function commsConformance<B extends CommsStructuredBody>(label: string, open: OpenComms<B>): void {
  describe(`comms conformance: ${label}`, () => {
    for (const entry of commsCases(open)) {
      test(entry.name, entry.run);
    }
  });
}
