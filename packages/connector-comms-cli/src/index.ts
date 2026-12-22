// Pull-only CLI comms connector: renders content-free canonical { entryId, revision } markers
// and reconciles availability from fresh broker-supplied observations without holding any write grant.

import {
  checkRules,
  type DeskBody,
  formats,
  type Id,
  type Labels,
  type ProjectId,
  validateDeskBody,
  validateDestination,
  validateDigest,
  validateId,
  validateLabels,
  validateProjectId,
} from "@acharapakha/factory-contracts";
import { canonicalJson, digestBytes } from "@acharapakha/factory-contracts/digest";
import {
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
  type CommsTarget,
  type CommsTriggeredPath,
  type RenderedNotice,
  type Sha256Digest,
} from "@acharapakha/factory-ports/comms";

export const CLI_CONNECTOR_ID = "connector-comms-cli";
export const CLI_MAX_PLAIN_BYTES = 1_048_576;
export const CLI_MARKER_CONTENT_TYPE = "application/json";
export const CLI_RENDERER_REVISION = "cli-marker-v1";

export interface CliCommsBindingState {
  readonly enabled: boolean;
  readonly bindingRevision: Id;
  readonly ownerId: Id;
  readonly destination: CommsFact<"inside" | "outside">;
  readonly audience: CommsFact<"project" | "wider">;
  readonly triggersExecutor: CommsFact<readonly CommsTriggeredPath[]>;
  readonly integrations?: CommsFact<readonly CommsTriggeredPath[]>;
  readonly recipientEgress?: CommsFact<boolean>;
}

export type CliSendInterceptOutcome = "ok" | "uncertain" | "unavailable";

export interface CliCommsOptions {
  readonly projectId: ProjectId | string;
  readonly bindingId: Id;
  readonly bindingRevision: Id;
  readonly targetRef: Id;
  readonly ownerId: Id;
  /** Uncached live binding and boundary observer; defaults to enabled inside-project state for `ownerId`. */
  readonly readBindingState?: () => CliCommsBindingState | Promise<CliCommsBindingState>;
  /** Optional fault-injection seam for tests (mid-send disablement or lost acknowledgement). */
  readonly onSend?: (step: {
    readonly stepKey: Id;
    readonly noticeKey: Id;
    readonly deliveryRef: Id;
  }) => CliSendInterceptOutcome | Promise<CliSendInterceptOutcome>;
}

export interface CliDeliveryRefInput {
  readonly projectId: ProjectId | string;
  readonly bindingId: Id;
  readonly bindingRevision: Id;
  readonly entryId: Id;
  readonly revision: Id;
}

interface PinnedCliStep {
  readonly recipient: Id;
  readonly noticeKey: Id;
  readonly stepKey: Id;
  readonly entryId: Id;
  readonly revision: Id;
  readonly renderDigest: Sha256Digest;
  readonly targetRef: Id;
  readonly inputDigest: Sha256Digest;
  readonly deliveryRef: Id;
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function fail<T>(kind: CommsErrorKind, reason: string): CommsResult<T> {
  return { ok: false, error: { kind, reason } };
}

function assertConfigId(field: string, value: unknown, check: (input: unknown) => boolean): void {
  if (!check(value)) {
    throw new RangeError(`connector-comms-cli: invalid ${field}`);
  }
}

function canonicalMarkerBytes(entryId: Id, revision: Id): Uint8Array {
  return new Uint8Array(Buffer.from(canonicalJson({ entryId, revision }), "utf8"));
}

/** Deterministic content-free delivery reference bound to project, binding revision and entry revision. */
export function cliDeliveryRef(input: CliDeliveryRefInput): Id {
  assertConfigId("projectId", input.projectId, validateProjectId);
  assertConfigId("bindingId", input.bindingId, validateId);
  assertConfigId("bindingRevision", input.bindingRevision, validateId);
  assertConfigId("entryId", input.entryId, validateId);
  assertConfigId("revision", input.revision, validateId);
  const fullDigest = digestBytes(
    Buffer.from(
      canonicalJson({
        bindingId: input.bindingId,
        bindingRevision: input.bindingRevision,
        entryId: input.entryId,
        projectId: input.projectId,
        revision: input.revision,
      }),
      "utf8",
    ),
  );
  return `cli:${fullDigest.slice("sha256:".length)}`;
}

function toCheckedLabels(input: unknown): Labels | undefined {
  if (!isRecord(input)) return undefined;
  const candidate = {
    untrusted: input.untrusted,
    sensitive: input.sensitive,
    uSources: Array.isArray(input.uSources) ? [...input.uSources] : input.uSources,
    sSources: Array.isArray(input.sSources) ? [...input.sSources] : input.sSources,
  };
  if (!validateLabels(candidate)) return undefined;
  if (checkRules(candidate, { schemaId: "urn:factory:common:Labels:1" }).length > 0) return undefined;
  return candidate;
}

function looksLikeLabelsObject(node: Readonly<Record<string, unknown>>): boolean {
  return (
    (Object.hasOwn(node, "untrusted") && Object.hasOwn(node, "uSources")) ||
    (Object.hasOwn(node, "sensitive") && Object.hasOwn(node, "sSources"))
  );
}

interface NestedMetadata {
  readonly valid: boolean;
  readonly labels: readonly Labels[];
  readonly provenanceRefs: readonly Id[];
}

function collectNestedMetadata(value: unknown): NestedMetadata {
  const labels: Labels[] = [];
  const provenanceRefs: Id[] = [];
  const open = new Set<object>();
  let valid = true;

  const visit = (current: unknown): void => {
    if (!valid) return;
    if (Array.isArray(current)) {
      if (open.has(current)) {
        valid = false;
        return;
      }
      open.add(current);
      for (const item of current) visit(item);
      open.delete(current);
      return;
    }
    if (!isRecord(current)) return;
    if (open.has(current)) {
      valid = false;
      return;
    }
    open.add(current);
    if (looksLikeLabelsObject(current)) {
      const checked = toCheckedLabels(current);
      if (checked === undefined) {
        valid = false;
        open.delete(current);
        return;
      }
      labels.push(checked);
    }
    if (typeof current.provenanceRef === "string") {
      if (!validateId(current.provenanceRef)) {
        valid = false;
        open.delete(current);
        return;
      }
      provenanceRefs.push(current.provenanceRef);
    }
    for (const child of Object.values(current)) {
      visit(child);
    }
    open.delete(current);
  };

  visit(value);
  return { valid, labels, provenanceRefs };
}

function retainsLabels(outer: Labels, inner: Labels): boolean {
  if (inner.untrusted && !outer.untrusted) return false;
  if (inner.sensitive && !outer.sensitive) return false;
  const outerU = new Set(outer.uSources);
  const outerS = new Set(outer.sSources);
  return inner.uSources.every((s) => outerU.has(s)) && inner.sSources.every((s) => outerS.has(s));
}

function joinAllLabels(items: readonly Labels[]): CommsLabels {
  let untrusted = false;
  let sensitive = false;
  const uSources = new Set<string>();
  const sSources = new Set<string>();
  for (const entry of items) {
    untrusted = untrusted || entry.untrusted;
    sensitive = sensitive || entry.sensitive;
    for (const source of entry.uSources) uSources.add(source);
    for (const source of entry.sSources) sSources.add(source);
  }
  return {
    untrusted,
    sensitive,
    uSources: [...uSources].sort(),
    sSources: [...sSources].sort(),
  };
}

function normalizeFactBoolean(value: unknown): CommsFact<boolean> {
  return typeof value === "boolean" ? value : "unknown";
}

function normalizeTriggeredPaths(value: unknown): CommsFact<readonly CommsTriggeredPath[]> {
  if (value === "unknown") return "unknown";
  if (!Array.isArray(value)) return "unknown";
  const out: CommsTriggeredPath[] = [];
  for (const item of value) {
    if (!isRecord(item)) return "unknown";
    out.push({
      listedRunner: normalizeFactBoolean(item.listedRunner),
      probeCurrent: normalizeFactBoolean(item.probeCurrent),
      destinationsInside: normalizeFactBoolean(item.destinationsInside),
    });
  }
  return out;
}

export function cliComms(options: CliCommsOptions): Comms<DeskBody> {
  if (!isRecord(options)) {
    throw new RangeError("connector-comms-cli: invalid options");
  }
  assertConfigId("projectId", options.projectId, validateProjectId);
  assertConfigId("bindingId", options.bindingId, validateId);
  assertConfigId("bindingRevision", options.bindingRevision, validateId);
  assertConfigId("targetRef", options.targetRef, validateId);
  assertConfigId("ownerId", options.ownerId, validateId);

  const { projectId, bindingId, bindingRevision, targetRef, ownerId } = options;
  const readState =
    options.readBindingState ??
    ((): CliCommsBindingState => ({
      enabled: true,
      bindingRevision,
      ownerId,
      destination: "inside",
      audience: "project",
      triggersExecutor: [],
    }));

  const byStepKey = new Map<Id, PinnedCliStep>();
  const byNoticeKey = new Map<Id, PinnedCliStep>();

  function capabilities(): CommsCapabilities {
    return {
      port: "comms",
      connectorId: CLI_CONNECTOR_ID,
      buttons: false,
      threads: false,
      richContent: false,
      push: false,
      maxBytes: CLI_MAX_PLAIN_BYTES,
      effect: {
        effectClass: "owner_notice",
        tier: "T1",
        reach_floor: "project_inert",
        shipping: false,
        caller_controlled: [],
        live_facts: ["audience", "triggers_executor"],
        triggers_executor: {
          probe: "cli_executor",
          on_unknown: "project_active",
        },
        probe: "cli_availability",
        absenceAuthoritativeAfter: "never",
      },
    };
  }

  async function safeReadState(): Promise<CommsResult<CliCommsBindingState>> {
    try {
      const state = await readState();
      if (typeof state !== "object" || state === null || Array.isArray(state) || typeof state.enabled !== "boolean") {
        return fail("unavailable", "binding_state_invalid");
      }
      return { ok: true, value: state };
    } catch {
      return fail("unavailable", "binding_state_unreadable");
    }
  }

  async function health(): Promise<CommsHealth> {
    const stateResult = await safeReadState();
    if (!stateResult.ok) {
      return { status: "unavailable", reason: stateResult.error.reason ?? "binding_state_unreadable" };
    }
    const state = stateResult.value;
    if (!state.enabled) return { status: "unavailable", reason: "connector_disabled" };
    if (state.ownerId !== ownerId) return { status: "unavailable", reason: "owner_mismatch" };
    if (state.bindingRevision !== bindingRevision) {
      return { status: "unavailable", reason: "binding_revision_mismatch" };
    }
    return { status: "ok" };
  }

  async function liveFacts(target: CommsTarget): Promise<CommsResult<CommsLiveFacts>> {
    if (
      !isRecord(target) ||
      !validateProjectId(target.projectId) ||
      !validateId(target.bindingId) ||
      !validateId(target.bindingRevision) ||
      !validateId(target.targetRef) ||
      !validateId(target.recipient)
    ) {
      return fail("unsupported", "invalid_target");
    }

    const stateResult = await safeReadState();
    if (!stateResult.ok) return stateResult;
    const state = stateResult.value;

    if (!state.enabled) return fail("unavailable", "connector_disabled");
    if (state.ownerId !== ownerId || target.recipient !== ownerId) {
      return fail("audience_changed", "owner_mismatch");
    }
    if (
      target.bindingId !== bindingId ||
      target.bindingRevision !== bindingRevision ||
      state.bindingRevision !== bindingRevision
    ) {
      return fail("conflict", "binding_revision_mismatch");
    }

    const insideBoundary = target.projectId === projectId && target.targetRef === targetRef;
    const destination: CommsFact<"inside" | "outside"> = !insideBoundary
      ? "outside"
      : state.destination === "inside" || state.destination === "outside"
        ? state.destination
        : "unknown";
    const audience: CommsFact<"project" | "wider"> =
      state.audience === "project" || state.audience === "wider" ? state.audience : "unknown";
    const triggersExecutor = normalizeTriggeredPaths(state.triggersExecutor);

    const facts: CommsLiveFacts = {
      destination,
      audience,
      triggers_executor: triggersExecutor,
      ...(state.integrations !== undefined ? { integrations: normalizeTriggeredPaths(state.integrations) } : {}),
      ...(state.recipientEgress !== undefined ? { recipient_egress: normalizeFactBoolean(state.recipientEgress) } : {}),
    };
    return { ok: true, value: facts };
  }

  function render(
    destination: CommsDestination,
    notice: CommsNotice<DeskBody>,
    labels: CommsLabelsInput,
  ): CommsResult<RenderedNotice> {
    if (!validateDestination(destination)) {
      return fail("unsupported", "invalid_destination");
    }
    if (destination.effectClass !== "owner_notice" || destination.shipping || destination.triggersExecutor !== "no") {
      return fail("unsupported", "active_destination_forbidden");
    }
    if (destination.audience !== ownerId) {
      return fail("audience_changed", "destination_audience_mismatch");
    }
    if (destination.targetRef !== targetRef) {
      return fail("conflict", "destination_target_mismatch");
    }
    if (destination.connectorInstanceId !== undefined && destination.connectorInstanceId !== bindingId) {
      return fail("conflict", "destination_binding_mismatch");
    }
    if (destination.reach !== "local" && destination.reach !== "project_inert") {
      return fail("audience_changed", "destination_reach_not_inert");
    }

    if (
      !isRecord(notice) ||
      !validateId(notice.recipient) ||
      !validateId(notice.noticeKey) ||
      !validateId(notice.entryId) ||
      !validateId(notice.revision)
    ) {
      return fail("unsupported", "invalid_notice_envelope");
    }
    if (notice.recipient !== ownerId) {
      return fail("audience_changed", "recipient_mismatch");
    }

    const content = notice.body;
    if (
      !isRecord(content) ||
      typeof content.schemaId !== "string" ||
      content.schemaId.length === 0 ||
      !validateId(content.provenanceRef) ||
      !validateId(content.disclosureScopeRef) ||
      (content.released !== undefined && !validateId(content.released))
    ) {
      return fail("unsupported", "invalid_content_envelope");
    }

    if (!isRecord(content.value) || content.value.variant !== "inline") {
      return fail("unsupported", "inline_content_required");
    }
    const presentation = content.value.data;
    if (!isRecord(presentation)) {
      return fail("unsupported", "invalid_presentation");
    }
    const { structured, plain } = presentation;
    if (typeof plain !== "string" || plain.length === 0 || !plain.isWellFormed()) {
      return fail("unsupported", "invalid_plain_text");
    }
    if (Buffer.byteLength(plain, "utf8") > CLI_MAX_PLAIN_BYTES) {
      return fail("too_large", "plain_exceeds_max_bytes");
    }
    if (!validateDeskBody(structured)) {
      return fail("unsupported", "invalid_desk_body");
    }
    if (checkRules(structured, { schemaId: "urn:factory:human-desk:DeskBody:1" }).length > 0) {
      return fail("unsupported", "desk_body_rule_violation");
    }

    const callerLabels = toCheckedLabels(labels);
    const envelopeLabels = toCheckedLabels(content.labels);
    if (callerLabels === undefined || envelopeLabels === undefined) {
      return fail("conflict", "invalid_labels");
    }

    const nested = collectNestedMetadata(content.value);
    if (!nested.valid) {
      return fail("conflict", "invalid_nested_labels");
    }
    if (!nested.labels.every((inner) => retainsLabels(envelopeLabels, inner))) {
      return fail("conflict", "content_labels_dropped");
    }

    const joinedLabels = joinAllLabels([callerLabels, envelopeLabels, ...nested.labels]);
    const provenanceRefs = [...new Set([content.provenanceRef, ...nested.provenanceRefs])].sort();
    const bytes = canonicalMarkerBytes(notice.entryId, notice.revision);
    const digest = digestBytes(bytes);

    return {
      ok: true,
      value: {
        entryId: notice.entryId,
        revision: notice.revision,
        targetRef: destination.targetRef,
        audience: destination.audience,
        contentType: CLI_MARKER_CONTENT_TYPE,
        rendererRevision: CLI_RENDERER_REVISION,
        bytes,
        digest,
        labels: joinedLabels,
        provenanceRefs,
      },
    };
  }

  async function send(input: CommsSendInput): Promise<CommsResult<CommsSendReceipt>> {
    const stateResult = await safeReadState();
    if (!stateResult.ok) return stateResult;
    const state = stateResult.value;
    if (!state.enabled) return fail("unavailable", "connector_disabled");
    if (state.ownerId !== ownerId) return fail("audience_changed", "owner_mismatch");
    if (state.bindingRevision !== bindingRevision) return fail("conflict", "binding_revision_mismatch");

    if (
      !isRecord(input) ||
      !validateId(input.recipient) ||
      !validateId(input.noticeKey) ||
      !validateId(input.stepKey) ||
      !validateDigest(input.inputDigest) ||
      !isRecord(input.rendered)
    ) {
      return fail("unsupported", "invalid_send_input");
    }
    if (input.recipient !== ownerId || input.rendered.audience !== input.recipient) {
      return fail("audience_changed", "recipient_mismatch");
    }
    if (input.rendered.targetRef !== targetRef) {
      return fail("conflict", "target_mismatch");
    }

    const { rendered } = input;
    if (
      !validateId(rendered.entryId) ||
      !validateId(rendered.revision) ||
      !validateDigest(rendered.digest) ||
      !(rendered.bytes instanceof Uint8Array) ||
      !Array.isArray(rendered.provenanceRefs) ||
      rendered.provenanceRefs.length === 0 ||
      !rendered.provenanceRefs.every((ref) => validateId(ref)) ||
      toCheckedLabels(rendered.labels) === undefined
    ) {
      return fail("conflict", "invalid_rendered_notice");
    }

    const expectedBytes = canonicalMarkerBytes(rendered.entryId, rendered.revision);
    if (
      rendered.contentType !== CLI_MARKER_CONTENT_TYPE ||
      rendered.rendererRevision !== CLI_RENDERER_REVISION ||
      Buffer.compare(Buffer.from(rendered.bytes), Buffer.from(expectedBytes)) !== 0 ||
      digestBytes(rendered.bytes) !== rendered.digest
    ) {
      return fail("conflict", "render_drift");
    }

    const deliveryRef = cliDeliveryRef({
      projectId,
      bindingId,
      bindingRevision,
      entryId: rendered.entryId,
      revision: rendered.revision,
    });
    const candidate: PinnedCliStep = {
      recipient: input.recipient,
      noticeKey: input.noticeKey,
      stepKey: input.stepKey,
      entryId: rendered.entryId,
      revision: rendered.revision,
      renderDigest: rendered.digest,
      targetRef: rendered.targetRef,
      inputDigest: input.inputDigest,
      deliveryRef,
    };

    const existingStep = byStepKey.get(input.stepKey);
    if (existingStep !== undefined) {
      const identical =
        existingStep.recipient === candidate.recipient &&
        existingStep.noticeKey === candidate.noticeKey &&
        existingStep.entryId === candidate.entryId &&
        existingStep.revision === candidate.revision &&
        existingStep.renderDigest === candidate.renderDigest &&
        existingStep.targetRef === candidate.targetRef &&
        existingStep.inputDigest === candidate.inputDigest;
      if (!identical) return fail("conflict", "step_conflict");
      return { ok: true, value: { deliveryRef: existingStep.deliveryRef } };
    }

    const existingNotice = byNoticeKey.get(input.noticeKey);
    if (existingNotice !== undefined) {
      const sameNoticeTuple =
        existingNotice.recipient === candidate.recipient &&
        existingNotice.entryId === candidate.entryId &&
        existingNotice.revision === candidate.revision &&
        existingNotice.renderDigest === candidate.renderDigest &&
        existingNotice.targetRef === candidate.targetRef;
      if (!sameNoticeTuple) return fail("conflict", "notice_conflict");
    }

    if (options.onSend !== undefined) {
      let intercept: CliSendInterceptOutcome;
      try {
        intercept = await options.onSend({
          stepKey: input.stepKey,
          noticeKey: input.noticeKey,
          deliveryRef,
        });
      } catch {
        return fail("unavailable", "send_interrupted");
      }
      if (intercept === "unavailable") {
        return fail("unavailable", "connector_disabled");
      }
      const afterState = await safeReadState();
      if (!afterState.ok) return afterState;
      if (!afterState.value.enabled) {
        return fail("unavailable", "connector_disabled");
      }
      if (afterState.value.ownerId !== ownerId) {
        return fail("audience_changed", "owner_mismatch");
      }
      if (afterState.value.bindingRevision !== bindingRevision) {
        return fail("conflict", "binding_revision_mismatch");
      }
      byStepKey.set(input.stepKey, candidate);
      byNoticeKey.set(input.noticeKey, candidate);
      if (intercept === "uncertain") {
        return fail("uncertain", "ack_lost");
      }
      return { ok: true, value: { deliveryRef } };
    }

    byStepKey.set(input.stepKey, candidate);
    byNoticeKey.set(input.noticeKey, candidate);
    return { ok: true, value: { deliveryRef } };
  }

  async function probe(input: CommsProbeInput): Promise<CommsProbeOutcome> {
    const probeFail = (code: string, retryable: boolean, observationRef?: string): CommsProbeFailure =>
      observationRef !== undefined && validateId(observationRef)
        ? { code, retryable, observationRef }
        : { code, retryable };

    const stateResult = await safeReadState();
    if (!stateResult.ok) {
      return probeFail("BINDING_STATE_UNREADABLE", true);
    }
    const state = stateResult.value;
    if (!state.enabled) return probeFail("CONNECTOR_DISABLED", false);
    if (state.ownerId !== ownerId) return probeFail("OWNER_CHANGED", false);
    if (state.bindingRevision !== bindingRevision) return probeFail("BINDING_REVISION_CHANGED", false);

    if (
      !isRecord(input) ||
      !validateId(input.recipient) ||
      !validateId(input.noticeKey) ||
      !validateId(input.stepKey) ||
      !validateDigest(input.inputDigest) ||
      !isRecord(input.observation)
    ) {
      return probeFail("INVALID_PROBE_INPUT", false);
    }

    const { observation } = input;
    if (observation.status === "unreadable") {
      const code = COMMS_PROBE_FAILURE_CODE.test(observation.code) ? observation.code : "OBSERVATION_UNREADABLE";
      const retryable = typeof observation.retryable === "boolean" ? observation.retryable : false;
      return probeFail(code, retryable, observation.observationRef);
    }
    if (observation.status === "missing") {
      if (
        typeof observation.observedAt !== "string" ||
        !formats["date-time"](observation.observedAt) ||
        !validateId(observation.evidenceRef)
      ) {
        return probeFail("INVALID_OBSERVATION", false);
      }
      return {
        variant: "absent",
        authoritative: false,
        observedAt: observation.observedAt,
        evidenceRef: observation.evidenceRef,
      };
    }
    if (observation.status !== "present") {
      return probeFail("INVALID_OBSERVATION", false);
    }

    if (
      !validateId(observation.bindingId) ||
      !validateId(observation.bindingRevision) ||
      !validateId(observation.targetRef) ||
      !validateId(observation.recipient) ||
      !validateId(observation.noticeKey) ||
      !validateId(observation.stepKey) ||
      !validateId(observation.entryId) ||
      !validateId(observation.revision) ||
      !validateDigest(observation.renderDigest) ||
      !validateDigest(observation.inputDigest) ||
      typeof observation.observedAt !== "string" ||
      !formats["date-time"](observation.observedAt) ||
      !validateId(observation.evidenceRef) ||
      (observation.differenceRef !== undefined && !validateId(observation.differenceRef))
    ) {
      return probeFail("INVALID_OBSERVATION", false);
    }

    const expectedMarkerDigest = digestBytes(canonicalMarkerBytes(observation.entryId, observation.revision));
    const observedDeliveryRef = cliDeliveryRef({
      projectId,
      bindingId,
      bindingRevision,
      entryId: observation.entryId,
      revision: observation.revision,
    });
    const pinned = byStepKey.get(input.stepKey);
    const pinnedMatches =
      pinned === undefined ||
      (pinned.entryId === observation.entryId &&
        pinned.revision === observation.revision &&
        pinned.renderDigest === observation.renderDigest &&
        pinned.targetRef === observation.targetRef &&
        pinned.inputDigest === observation.inputDigest);

    const matches =
      input.recipient === ownerId &&
      observation.recipient === input.recipient &&
      observation.bindingId === bindingId &&
      observation.bindingRevision === bindingRevision &&
      observation.targetRef === targetRef &&
      observation.noticeKey === input.noticeKey &&
      observation.stepKey === input.stepKey &&
      observation.inputDigest === input.inputDigest &&
      observation.renderDigest === expectedMarkerDigest &&
      pinnedMatches;

    if (matches) {
      return {
        variant: "present_matching",
        targetRef: observedDeliveryRef,
        evidenceRef: observation.evidenceRef,
      };
    }
    return {
      variant: "present_conflicting",
      targetRef: pinned?.deliveryRef ?? observedDeliveryRef,
      differenceRef: observation.differenceRef ?? observation.evidenceRef,
    };
  }

  return { capabilities, health, liveFacts, render, send, probe };
}
