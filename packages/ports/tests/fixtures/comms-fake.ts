// Minimal in-memory pull-only comms fake for port conformance and defective-connector checks.
// Declares all four native capability flags false and holds no external storage or write grant.

import { createHash } from "node:crypto";
import {
  COMMS_ID,
  COMMS_PROBE_FAILURE_CODE,
  type Comms,
  type CommsCapabilities,
  type CommsDestination,
  type CommsErrorKind,
  type CommsFact,
  type CommsHealth,
  type CommsLabels,
  type CommsLabelsInput,
  type CommsLiveFacts,
  type CommsNotice,
  type CommsProbeFailure,
  type CommsProbeInput,
  type CommsProbeOutcome,
  type CommsResult,
  type CommsSendInput,
  type CommsSendReceipt,
  type CommsStructuredBody,
  type CommsTarget,
  DESK_BODY_VARIANTS,
  INSTANT_UTC,
  type RenderedNotice,
  SHA256_DIGEST,
  type Sha256Digest,
} from "@acharapakha/factory-ports/comms";
import type {
  CommsLiveFactFault,
  CommsSendFault,
  ConformanceBindingHandle,
  ConformanceComms,
} from "@acharapakha/factory-ports/comms/conformance";

export type FakeCommsDefect =
  | "missing_live_fact_declaration"
  | "injects_reach_fact"
  | "drops_observed_facts_on_timeout"
  | "weakens_labels"
  | "allows_active_destination"
  | "truncates_oversize_plain"
  | "ignores_render_drift_on_send"
  | "replays_conflicting_step"
  | "sends_when_disabled"
  | "inherits_across_replacement_binding"
  | "trusts_cached_render_in_probe"
  | "authoritative_absent_in_probe"
  | "absent_on_unreadable_probe"
  | "leaks_canary_in_error";

export interface FakeStructuredNotice extends CommsStructuredBody {
  readonly variant: "notice" | "human_step";
  readonly title?: string;
  readonly text?: string;
  readonly causeRef?: string;
  readonly stepId?: string;
  readonly noticeSeq?: number;
  readonly plain?: string;
}

export interface OpenMinimalFakeOptions {
  readonly maxBytes?: number;
  readonly defect?: FakeCommsDefect;
}

interface BindingControl {
  enabled: boolean;
  nextLiveFactFault: CommsLiveFactFault | undefined;
  nextSendFault: CommsSendFault | undefined;
}

interface PinnedStep {
  readonly recipient: string;
  readonly noticeKey: string;
  readonly stepKey: string;
  readonly entryId: string;
  readonly revision: string;
  readonly renderDigest: Sha256Digest;
  readonly targetRef: string;
  readonly inputDigest: Sha256Digest;
  readonly deliveryRef: string;
}

const CANARY_A = "CANARY_SECRET_NOTICE_PAYLOAD_91f7c2";
const CANARY_B = "CANARY_TOKEN_HANDOVER_STEP_44a8e1";

function sha256Bytes(bytes: Uint8Array): Sha256Digest {
  return `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
}

function markerBytes(entryId: string, revision: string): Uint8Array {
  return new Uint8Array(
    Buffer.from(`{"entryId":${JSON.stringify(entryId)},"revision":${JSON.stringify(revision)}}`, "utf8"),
  );
}

function deliveryRefFor(target: CommsTarget, entryId: string, revision: string, defect?: FakeCommsDefect): string {
  const revPart = defect === "inherits_across_replacement_binding" ? "any" : target.bindingRevision;
  const hex = createHash("sha256")
    .update(`${target.projectId}\0${target.bindingId}\0${revPart}\0${entryId}\0${revision}`, "utf8")
    .digest("hex");
  return `fake:${hex}`;
}

function validLabels(input: CommsLabelsInput): boolean {
  if (typeof input.untrusted !== "boolean" || typeof input.sensitive !== "boolean") return false;
  if (!Array.isArray(input.uSources) || !Array.isArray(input.sSources)) return false;
  if (!input.uSources.every((s) => COMMS_ID.test(s)) || !input.sSources.every((s) => COMMS_ID.test(s))) return false;
  if (input.untrusted && input.uSources.length === 0) return false;
  if (!input.untrusted && input.uSources.length > 0) return false;
  if (input.sensitive && input.sSources.length === 0) return false;
  if (!input.sensitive && input.sSources.length > 0) return false;
  return true;
}

function joinLabelPair(a: CommsLabelsInput, b: CommsLabelsInput): CommsLabels {
  return {
    untrusted: a.untrusted || b.untrusted,
    sensitive: a.sensitive || b.sensitive,
    uSources: [...new Set([...a.uSources, ...b.uSources])].sort(),
    sSources: [...new Set([...a.sSources, ...b.sSources])].sort(),
  };
}

function fail<T>(kind: CommsErrorKind, reason?: string): CommsResult<T> {
  return reason === undefined ? { ok: false, error: { kind } } : { ok: false, error: { kind, reason } };
}

function createFakeBinding(
  target: CommsTarget,
  control: BindingControl,
  sharedPinnedAcrossRevisions: Map<string, PinnedStep>,
  options: OpenMinimalFakeOptions,
): Comms<FakeStructuredNotice> {
  const maxBytes = options.maxBytes ?? 4096;
  const defect = options.defect;
  const byStepKey =
    defect === "inherits_across_replacement_binding" ? sharedPinnedAcrossRevisions : new Map<string, PinnedStep>();
  const byNoticeKey = new Map<string, PinnedStep>();

  function capabilities(): CommsCapabilities {
    return {
      port: "comms",
      connectorId: "connector-comms-fake",
      buttons: false,
      threads: false,
      richContent: false,
      push: false,
      maxBytes,
      effect: {
        effectClass: "owner_notice",
        tier: "T1",
        reach_floor: "project_inert",
        shipping: false,
        caller_controlled: [],
        live_facts: defect === "missing_live_fact_declaration" ? ["audience"] : ["audience", "triggers_executor"],
        triggers_executor: {
          probe: "fake_executor",
          on_unknown: "project_active",
        },
        probe: "fake_availability",
        absenceAuthoritativeAfter: "never",
      },
    };
  }

  async function health(): Promise<CommsHealth> {
    if (!control.enabled) {
      return {
        status: "unavailable",
        reason: defect === "leaks_canary_in_error" ? `disabled_${CANARY_A}` : "connector_disabled",
      };
    }
    return { status: "ok" };
  }

  async function liveFacts(given: CommsTarget): Promise<CommsResult<CommsLiveFacts>> {
    if (
      !COMMS_ID.test(given.projectId) ||
      !COMMS_ID.test(given.bindingId) ||
      !COMMS_ID.test(given.bindingRevision) ||
      !COMMS_ID.test(given.targetRef) ||
      !COMMS_ID.test(given.recipient)
    ) {
      return fail("unsupported", "invalid_target");
    }
    if (!control.enabled) return fail("unavailable", "connector_disabled");
    if (given.recipient !== target.recipient) return fail("audience_changed", "owner_mismatch");
    if (
      given.bindingId !== target.bindingId ||
      (defect !== "inherits_across_replacement_binding" && given.bindingRevision !== target.bindingRevision)
    ) {
      return fail("conflict", "binding_revision_mismatch");
    }

    const fault = control.nextLiveFactFault;
    control.nextLiveFactFault = undefined;

    let destination: CommsFact<"inside" | "outside"> =
      given.projectId === target.projectId && given.targetRef === target.targetRef ? "inside" : "outside";
    let audience: CommsFact<"project" | "wider"> = "project";
    let triggersExecutor: CommsFact<readonly []> = [];

    if (fault === "outside_boundary") destination = "outside";
    if (fault === "wider_audience") audience = "wider";
    if (fault === "destination_timeout") {
      destination = "unknown";
      if (defect === "drops_observed_facts_on_timeout") {
        return { ok: true, value: { destination } };
      }
    }
    if (fault === "audience_timeout") audience = "unknown";
    if (fault === "executor_timeout") triggersExecutor = "unknown";

    const facts: CommsLiveFacts = {
      destination,
      audience,
      triggers_executor: triggersExecutor,
    };
    if (defect === "injects_reach_fact") {
      Reflect.set(facts, "reach", "local");
    }
    return { ok: true, value: facts };
  }

  function render(
    destination: CommsDestination,
    notice: CommsNotice<FakeStructuredNotice>,
    labels: CommsLabelsInput,
  ): CommsResult<RenderedNotice> {
    if (
      destination.effectClass !== "owner_notice" ||
      destination.shipping ||
      destination.triggersExecutor !== "no" ||
      !COMMS_ID.test(destination.factsRevision) ||
      !INSTANT_UTC.test(destination.checkedAt)
    ) {
      return fail("unsupported", "invalid_destination");
    }
    if (destination.audience !== target.recipient || notice.recipient !== target.recipient) {
      return fail("audience_changed", "recipient_mismatch");
    }
    if (destination.targetRef !== target.targetRef) {
      return fail("conflict", "target_mismatch");
    }
    if (destination.connectorInstanceId !== undefined && destination.connectorInstanceId !== target.bindingId) {
      return fail("conflict", "binding_mismatch");
    }
    if (
      defect !== "allows_active_destination" &&
      destination.reach !== "local" &&
      destination.reach !== "project_inert"
    ) {
      return fail("audience_changed", "destination_reach_not_inert");
    }
    if (
      !COMMS_ID.test(notice.noticeKey) ||
      !COMMS_ID.test(notice.entryId) ||
      !COMMS_ID.test(notice.revision) ||
      !COMMS_ID.test(notice.body.provenanceRef) ||
      !COMMS_ID.test(notice.body.disclosureScopeRef)
    ) {
      return fail("unsupported", "invalid_notice_ids");
    }
    if (notice.body.value.variant !== "inline") {
      return fail("unsupported", "inline_content_required");
    }
    const { structured, plain } = notice.body.value.data;
    if (!DESK_BODY_VARIANTS.includes(structured.variant)) {
      return fail("unsupported", "invalid_body_variant");
    }
    if (typeof plain !== "string" || plain.length === 0 || !plain.isWellFormed()) {
      return fail("unsupported", "invalid_plain_text");
    }
    const effectivePlain = defect === "truncates_oversize_plain" ? plain.slice(0, maxBytes) : plain;
    if (Buffer.byteLength(effectivePlain, "utf8") > maxBytes) {
      return fail("too_large", defect === "leaks_canary_in_error" ? effectivePlain : "plain_exceeds_max_bytes");
    }
    if (!validLabels(labels) || !validLabels(notice.body.labels)) {
      return fail("conflict", "invalid_labels");
    }
    const joined: CommsLabels =
      defect === "weakens_labels"
        ? { untrusted: false, sensitive: false, uSources: [], sSources: [] }
        : joinLabelPair(labels, notice.body.labels);
    const bytes = markerBytes(notice.entryId, notice.revision);
    return {
      ok: true,
      value: {
        entryId: notice.entryId,
        revision: notice.revision,
        targetRef: destination.targetRef,
        audience: destination.audience,
        contentType: "application/json",
        rendererRevision: "fake-marker-v1",
        bytes,
        digest: sha256Bytes(bytes),
        labels: joined,
        provenanceRefs: [notice.body.provenanceRef],
      },
    };
  }

  async function send(input: CommsSendInput): Promise<CommsResult<CommsSendReceipt>> {
    const fault = control.nextSendFault;
    control.nextSendFault = undefined;

    if (fault === "disable_during_send") {
      control.enabled = false;
    }
    if (!control.enabled && defect !== "sends_when_disabled") {
      return fail("unavailable", "connector_disabled");
    }
    if (
      !COMMS_ID.test(input.recipient) ||
      !COMMS_ID.test(input.noticeKey) ||
      !COMMS_ID.test(input.stepKey) ||
      !SHA256_DIGEST.test(input.inputDigest)
    ) {
      return fail("unsupported", "invalid_send_input");
    }
    if (input.recipient !== target.recipient || input.rendered.audience !== input.recipient) {
      return fail("audience_changed", "recipient_mismatch");
    }
    if (input.rendered.targetRef !== target.targetRef) {
      return fail("conflict", "target_mismatch");
    }
    if (!validLabels(input.rendered.labels)) {
      return fail("conflict", "invalid_labels");
    }
    if (defect !== "ignores_render_drift_on_send") {
      const expected = markerBytes(input.rendered.entryId, input.rendered.revision);
      const actualDigest = sha256Bytes(input.rendered.bytes);
      if (
        input.rendered.contentType !== "application/json" ||
        input.rendered.rendererRevision !== "fake-marker-v1" ||
        actualDigest !== input.rendered.digest ||
        Buffer.compare(Buffer.from(input.rendered.bytes), Buffer.from(expected)) !== 0
      ) {
        return fail("conflict", "render_drift");
      }
    }

    const deliveryRef = deliveryRefFor(target, input.rendered.entryId, input.rendered.revision, defect);
    const candidate: PinnedStep = {
      recipient: input.recipient,
      noticeKey: input.noticeKey,
      stepKey: input.stepKey,
      entryId: input.rendered.entryId,
      revision: input.rendered.revision,
      renderDigest: input.rendered.digest,
      targetRef: input.rendered.targetRef,
      inputDigest: input.inputDigest,
      deliveryRef,
    };

    const existingStep = byStepKey.get(input.stepKey);
    if (existingStep !== undefined) {
      const same =
        existingStep.recipient === candidate.recipient &&
        existingStep.noticeKey === candidate.noticeKey &&
        existingStep.entryId === candidate.entryId &&
        existingStep.revision === candidate.revision &&
        existingStep.renderDigest === candidate.renderDigest &&
        existingStep.targetRef === candidate.targetRef &&
        existingStep.inputDigest === candidate.inputDigest;
      if (!same && defect !== "replays_conflicting_step") {
        return fail("conflict", "step_conflict");
      }
      return { ok: true, value: { deliveryRef: existingStep.deliveryRef } };
    }

    const existingNotice = byNoticeKey.get(input.noticeKey);
    if (existingNotice !== undefined) {
      const sameNotice =
        existingNotice.recipient === candidate.recipient &&
        existingNotice.entryId === candidate.entryId &&
        existingNotice.revision === candidate.revision &&
        existingNotice.renderDigest === candidate.renderDigest &&
        existingNotice.targetRef === candidate.targetRef;
      if (!sameNotice && defect !== "replays_conflicting_step") {
        return fail("conflict", "notice_conflict");
      }
    }

    byStepKey.set(input.stepKey, candidate);
    byNoticeKey.set(input.noticeKey, candidate);
    if (fault === "lost_ack") {
      return fail("uncertain", "ack_lost");
    }
    return { ok: true, value: { deliveryRef } };
  }

  async function probe(input: CommsProbeInput): Promise<CommsProbeOutcome> {
    const failProbe = (code: string, retryable: boolean, observationRef?: string): CommsProbeFailure =>
      observationRef !== undefined && COMMS_ID.test(observationRef)
        ? { code, retryable, observationRef }
        : { code, retryable };

    if (!control.enabled) {
      if (defect === "absent_on_unreadable_probe") {
        return {
          variant: "absent",
          authoritative: false,
          observedAt: "2026-12-22T12:00:00.000Z",
          evidenceRef: "ev-disabled",
        };
      }
      return failProbe("CONNECTOR_DISABLED", false);
    }
    if (
      !COMMS_ID.test(input.recipient) ||
      !COMMS_ID.test(input.noticeKey) ||
      !COMMS_ID.test(input.stepKey) ||
      !SHA256_DIGEST.test(input.inputDigest)
    ) {
      return failProbe("INVALID_PROBE_INPUT", false);
    }

    const cached = byStepKey.get(input.stepKey);
    if (defect === "trusts_cached_render_in_probe" && cached !== undefined) {
      return {
        variant: "present_matching",
        targetRef: cached.deliveryRef,
        evidenceRef: "ev-cached",
      };
    }

    const { observation } = input;
    if (observation.status === "unreadable") {
      if (defect === "absent_on_unreadable_probe") {
        return {
          variant: "absent",
          authoritative: false,
          observedAt: "2026-12-22T12:00:00.000Z",
          evidenceRef: observation.observationRef ?? "ev-unreadable",
        };
      }
      const code = COMMS_PROBE_FAILURE_CODE.test(observation.code) ? observation.code : "OBSERVATION_UNREADABLE";
      return failProbe(code, observation.retryable, observation.observationRef);
    }
    if (observation.status === "missing") {
      if (!INSTANT_UTC.test(observation.observedAt) || !COMMS_ID.test(observation.evidenceRef)) {
        return failProbe("INVALID_OBSERVATION", false);
      }
      return {
        variant: "absent",
        authoritative: defect === "authoritative_absent_in_probe",
        observedAt: observation.observedAt,
        evidenceRef: observation.evidenceRef,
      };
    }

    if (
      !COMMS_ID.test(observation.bindingId) ||
      !COMMS_ID.test(observation.bindingRevision) ||
      !COMMS_ID.test(observation.targetRef) ||
      !COMMS_ID.test(observation.recipient) ||
      !COMMS_ID.test(observation.noticeKey) ||
      !COMMS_ID.test(observation.stepKey) ||
      !COMMS_ID.test(observation.entryId) ||
      !COMMS_ID.test(observation.revision) ||
      !SHA256_DIGEST.test(observation.renderDigest) ||
      !SHA256_DIGEST.test(observation.inputDigest) ||
      !INSTANT_UTC.test(observation.observedAt) ||
      !COMMS_ID.test(observation.evidenceRef)
    ) {
      return failProbe("INVALID_OBSERVATION", false);
    }

    const expectedMarkerDigest = sha256Bytes(markerBytes(observation.entryId, observation.revision));
    const computedRef = deliveryRefFor(target, observation.entryId, observation.revision, defect);
    const revisionMatches =
      defect === "inherits_across_replacement_binding" || observation.bindingRevision === target.bindingRevision;
    const pinnedMatches =
      cached === undefined ||
      (cached.entryId === observation.entryId &&
        cached.revision === observation.revision &&
        cached.renderDigest === observation.renderDigest &&
        cached.targetRef === observation.targetRef &&
        cached.inputDigest === observation.inputDigest);

    const matches =
      input.recipient === target.recipient &&
      observation.recipient === input.recipient &&
      observation.bindingId === target.bindingId &&
      revisionMatches &&
      observation.targetRef === target.targetRef &&
      observation.noticeKey === input.noticeKey &&
      observation.stepKey === input.stepKey &&
      observation.inputDigest === input.inputDigest &&
      observation.renderDigest === expectedMarkerDigest &&
      pinnedMatches;

    if (matches) {
      return {
        variant: "present_matching",
        targetRef: computedRef,
        evidenceRef: observation.evidenceRef,
      };
    }
    return {
      variant: "present_conflicting",
      targetRef: cached?.deliveryRef ?? computedRef,
      differenceRef:
        observation.differenceRef !== undefined && COMMS_ID.test(observation.differenceRef)
          ? observation.differenceRef
          : observation.evidenceRef,
    };
  }

  return { capabilities, health, liveFacts, render, send, probe };
}

function makeHandle(
  target: CommsTarget,
  sharedPinned: Map<string, PinnedStep>,
  options: OpenMinimalFakeOptions,
): ConformanceBindingHandle<FakeStructuredNotice> {
  const control: BindingControl = {
    enabled: true,
    nextLiveFactFault: undefined,
    nextSendFault: undefined,
  };
  return {
    comms: createFakeBinding(target, control, sharedPinned, options),
    target,
    setEnabled: (enabled) => {
      control.enabled = enabled;
    },
    injectNextLiveFactFault: (fault) => {
      control.nextLiveFactFault = fault;
    },
    injectNextSendFault: (fault) => {
      control.nextSendFault = fault;
    },
    reopen: () => createFakeBinding(target, control, sharedPinned, options),
  };
}

export async function openMinimalFakeComms(
  options: OpenMinimalFakeOptions = {},
): Promise<ConformanceComms<FakeStructuredNotice>> {
  const sharedPinned = new Map<string, PinnedStep>();
  const primaryTarget: CommsTarget = {
    projectId: "proj-alpha",
    bindingId: "bind-cli-1",
    bindingRevision: "brev-1",
    targetRef: "cli:proj-alpha:bind-cli-1",
    recipient: "owner-1",
  };
  const secondaryTarget: CommsTarget = {
    projectId: "proj-alpha",
    bindingId: "bind-cli-2",
    bindingRevision: "brev-1",
    targetRef: "cli:proj-alpha:bind-cli-2",
    recipient: "owner-1",
  };
  const replacementTarget: CommsTarget = {
    projectId: "proj-alpha",
    bindingId: "bind-cli-1",
    bindingRevision: "brev-2",
    targetRef: "cli:proj-alpha:bind-cli-1",
    recipient: "owner-1",
  };

  return {
    primary: makeHandle(primaryTarget, sharedPinned, options),
    secondary: makeHandle(secondaryTarget, sharedPinned, options),
    replacement: makeHandle(replacementTarget, sharedPinned, options),
    canarySecrets: [CANARY_A, CANARY_B],
    makeStructuredNotice: (title, text) => ({
      variant: "notice",
      title,
      text,
      causeRef: "cause-1",
    }),
    makeStructuredHandover: (stepId, noticeSeq, summaryPlain) => ({
      variant: "human_step",
      stepId,
      noticeSeq,
      plain: summaryPlain,
    }),
  };
}
