// The pull-only CLI channel. A notice is a fixed marker naming a desk entry revision; the person reads the
// entry itself through the project API. The connector dispatches nothing and remembers nothing: it checks what
// it is given against the pinned operation and the binding it observes.

import { isDeepStrictEqual } from "node:util";
import {
  type Content,
  checkRules,
  type DeskBody,
  type Id,
  type Labels,
  validateDeskBody,
  validateDestination,
  validateDigest,
  validateId,
  validateLabels,
  validateProbeFailure,
  validateProbeResult,
  validateProjectId,
} from "@acharapakha/factory-contracts";
import { canonicalJson, digest, digestBytes } from "@acharapakha/factory-contracts/digest";
import type {
  Comms,
  CommsCapabilities,
  CommsDestination,
  CommsError,
  CommsLiveFacts,
  CommsNotice,
  CommsObservation,
  CommsOperation,
  CommsProbeOutcome,
  CommsResult,
  CommsTarget,
  RenderedNotice,
} from "@acharapakha/factory-ports/comms";

/** A desk entry's body in its labelled envelope. */
export type CliBody = Content<DeskBody, "urn:factory:human-desk:DeskBody:1">;

/** The binding as it is now. */
export interface CliBinding {
  readonly enabled: boolean;
  readonly target: CommsTarget;
  readonly facts: CommsLiveFacts;
}

export interface CliCommsOptions {
  /** The one binding revision this connector serves. */
  readonly target: CommsTarget;
  /** Reads the binding and its facts afresh. A rejection means they could not be read. */
  readonly observe: () => Promise<CliBinding>;
}

const MAX_PLAIN_BYTES = 1_048_576;

/** A change to the marker's form needs a new renderer revision. */
const MARKER = { contentType: "application/json", rendererRevision: "cli-marker-1" } as const;

const CAPABILITIES: CommsCapabilities = {
  port: "comms",
  connectorId: "connector-comms-cli",
  buttons: false,
  threads: false,
  richContent: false,
  push: false,
  maxBytes: MAX_PLAIN_BYTES,
  effect: {
    effectClass: "owner_notice",
    tier: "T1",
    reach_floor: "project_inert",
    shipping: false,
    caller_controlled: [],
    live_facts: ["audience", "recipient_egress", "triggers_executor"],
    triggers_executor: { probe: "cli_executor", on_unknown: "project_active" },
    probe: "cli_availability",
    absenceAuthoritativeAfter: "never",
  },
};

type Failure = { readonly ok: false; readonly error: CommsError };

function fail(kind: CommsError["kind"], reason: string): Failure {
  return { ok: false, error: { kind, reason } };
}

// Each copy below takes the declared fields once and nothing else, so what is checked is what is compared,
// referenced and answered, whatever the caller does with its own record meanwhile.

function targetOf({ projectId, bindingId, bindingRevision, targetRef, recipient }: CommsTarget) {
  return Object.freeze({ projectId, bindingId, bindingRevision, targetRef, recipient });
}

function operationOf(operation: CommsOperation) {
  const { noticeKey, stepKey, entryId, entryRevision, inputDigest, renderDigest } = operation;
  const target = targetOf(operation.target);
  return Object.freeze({ target, noticeKey, stepKey, entryId, entryRevision, inputDigest, renderDigest });
}

type Pinned = ReturnType<typeof operationOf>;

/** Undefined for a status the port does not declare. */
function observationOf(seen: CommsObservation) {
  switch (seen.status) {
    case "present":
      return Object.freeze({
        status: seen.status,
        operation: operationOf(seen.operation),
        evidenceRef: seen.evidenceRef,
      });
    case "missing":
      return Object.freeze({ status: seen.status, observedAt: seen.observedAt, evidenceRef: seen.evidenceRef });
    case "unreadable": {
      const { status, code, retryable, observationRef } = seen;
      return Object.freeze({
        status,
        failure: { code, retryable, ...(observationRef === undefined ? {} : { observationRef }) },
      });
    }
  }
}

const isFlag = (value: unknown) => typeof value === "boolean" || value === "unknown";

/** Undefined unless every declared fact is present and well formed, and no other fact is. */
function factsOf(facts: CommsLiveFacts): CommsLiveFacts | undefined {
  const { destination, audience, triggers_executor: found, recipient_egress } = facts;
  const paths = Array.isArray(found)
    ? found.map((path) => ({
        listedRunner: path?.listedRunner,
        probeCurrent: path?.probeCurrent,
        destinationsInside: path?.destinationsInside,
      }))
    : found;
  const wellFormed =
    Object.keys(facts).length === 4 &&
    ["inside", "outside", "unknown"].includes(destination) &&
    ["project", "wider", "unknown"].includes(audience) &&
    isFlag(recipient_egress) &&
    (paths === "unknown" || (Array.isArray(paths) && paths.every((path) => Object.values(path).every(isFlag))));
  return wellFormed ? { destination, audience, triggers_executor: paths, recipient_egress } : undefined;
}

/** Every field of the envelope and of its inline value. A field added to the contract fails to compile here. */
const ENVELOPE = {
  schemaId: true,
  value: true,
  labels: true,
  provenanceRef: true,
  disclosureScopeRef: true,
  released: true,
} satisfies Record<keyof CliBody, true>;
const INLINE = { variant: true, data: true } satisfies Record<
  keyof Extract<CliBody["value"], { data: DeskBody }>,
  true
>;

/** Whether the envelope around the labels and the desk body is the contract's. No generated validator covers it. */
function closedEnvelope(body: CliBody): boolean {
  return (
    Object.keys(body).every((key) => Object.hasOwn(ENVELOPE, key)) &&
    Object.keys(body.value).every((key) => Object.hasOwn(INLINE, key)) &&
    body.schemaId === "urn:factory:human-desk:DeskBody:1" &&
    validateId(body.disclosureScopeRef) &&
    (body.released === undefined || validateId(body.released))
  );
}

function union(...lists: readonly (readonly Id[])[]): Id[] {
  return [...new Set(lists.flat())].sort();
}

function joined(a: Labels, b: Labels): Labels {
  return {
    untrusted: a.untrusted || b.untrusted,
    sensitive: a.sensitive || b.sensitive,
    uSources: union(a.uSources, b.uSources),
    sSources: union(a.sSources, b.sSources),
  };
}

/** Who made the body, and for an approval also its view and every piece of its evidence. */
function provenance(body: CliBody, data: DeskBody): Id[] {
  if (data.variant !== "approval") return [body.provenanceRef];
  const { view } = data;
  return union(
    [body.provenanceRef, view.provenanceRef],
    view.bundle.items.map((item) => item.ref.provenanceRef),
  );
}

/** The digest over every field of a rendered notice, with the bytes by their own digest. */
function sealOf(notice: Omit<RenderedNotice, "digest">): RenderedNotice["digest"] {
  const { target, labels, provenanceRefs, noticeKey, entryId, entryRevision, contentType, rendererRevision } = notice;
  return digest({
    target: targetOf(target),
    labels: { ...labels },
    provenanceRefs,
    noticeKey,
    entryId,
    entryRevision,
    contentType,
    rendererRevision,
    bytes: digestBytes(notice.bytes),
  });
}

/** The one rendering of an entry revision for a target: a marker of identifiers, bound to its labels. */
function marker(
  target: CommsTarget,
  { noticeKey, entryId, entryRevision }: Pick<CommsOperation, "noticeKey" | "entryId" | "entryRevision">,
  { labels, provenanceRefs }: Pick<RenderedNotice, "labels" | "provenanceRefs">,
): RenderedNotice {
  const bytes = new Uint8Array(Buffer.from(canonicalJson({ entryId, revision: entryRevision })));
  const notice = { target: { ...target }, noticeKey, entryId, entryRevision, ...MARKER, bytes, labels, provenanceRefs };
  return { ...notice, digest: sealOf(notice) };
}

/** The same operation always has the same reference, and any other operation another one. */
function deliveryRef(operation: Pinned): Id {
  return `cli:${digest(operation).slice("sha256:".length)}`;
}

function unsafeFact(facts: CommsLiveFacts): string | undefined {
  if (facts.destination !== "inside") return "destination_not_inside";
  if (facts.audience !== "project") return "audience_not_project";
  if (facts.triggers_executor === "unknown" || facts.triggers_executor.length > 0) return "executor_not_excluded";
  return facts.recipient_egress === false ? undefined : "recipient_egress_not_excluded";
}

/** A channel for the one binding revision `target` names. Throws a RangeError for a malformed identifier. */
export function cliComms({ target: configured, observe }: CliCommsOptions): Comms<CliBody> {
  const target = targetOf(configured);
  for (const field of ["projectId", "bindingId", "bindingRevision", "targetRef", "recipient"] as const) {
    const valid = field === "projectId" ? validateProjectId : validateId;
    if (!valid(target[field])) throw new RangeError(`connector-comms-cli: invalid ${field}`);
  }

  function otherTarget(found: CommsTarget): Failure | undefined {
    if (found.recipient !== target.recipient) return fail("audience_changed", "other_recipient");
    return isDeepStrictEqual(found, target) ? undefined : fail("conflict", "other_binding");
  }

  async function liveFacts(asked: CommsTarget): Promise<CommsResult<CommsLiveFacts>> {
    const foreign = otherTarget(targetOf(asked));
    if (foreign) return foreign;
    try {
      const binding = await observe();
      if (binding.enabled !== true) return fail("unavailable", "connector_disabled");
      const changed = otherTarget(targetOf(binding.target));
      if (changed) return changed;
      const facts = factsOf(binding.facts);
      return facts ? { ok: true, value: facts } : fail("audience_changed", "facts_malformed");
    } catch {
      return fail("unavailable", "binding_unreadable");
    }
  }

  /** Why nothing may be delivered or confirmed for `asked` now, if anything. */
  async function refusal(asked: CommsTarget): Promise<Failure | undefined> {
    const facts = await liveFacts(asked);
    if (!facts.ok) return facts;
    const unsafe = unsafeFact(facts.value);
    return unsafe === undefined ? undefined : fail("audience_changed", unsafe);
  }

  function render(to: CommsDestination, notice: CommsNotice<CliBody>, labels: Labels): CommsResult<RenderedNotice> {
    if (!validateDestination(to)) return fail("unsupported", "invalid_destination");
    if (to.audience !== target.recipient || notice.recipient !== target.recipient)
      return fail("audience_changed", "other_recipient");
    if (to.connectorInstanceId !== target.bindingId || to.targetRef !== target.targetRef)
      return fail("conflict", "other_binding");
    const inert = to.reach === "local" || to.reach === "project_inert";
    if (!inert || to.shipping || to.triggersExecutor !== "no" || to.effectClass !== "owner_notice")
      return fail("unsupported", "destination_not_inert");

    const { body, plain, noticeKey, entryId, entryRevision } = notice;
    if (![noticeKey, entryId, entryRevision, body.provenanceRef].every((id) => validateId(id)))
      return fail("unsupported", "invalid_notice");
    if (plain === "" || !plain.isWellFormed()) return fail("unsupported", "invalid_plain_text");
    if (Buffer.byteLength(plain) > MAX_PLAIN_BYTES) return fail("too_large", "plain_text_too_large");
    if (!validateLabels(labels) || !validateLabels(body.labels)) return fail("unsupported", "invalid_labels");
    if (!closedEnvelope(body) || body.value.variant !== "inline" || !validateDeskBody(body.value.data))
      return fail("unsupported", "invalid_body");
    // One pass over validated values only: the rules bind labels to sources, the envelope to what it
    // holds, and every reference to this project.
    if (checkRules({ labels, body }, { projectId: target.projectId }).length > 0)
      return fail("unsupported", "content_rule_violation");
    const { data } = body.value;
    if (data.variant === "approval" && (data.view.entryId !== entryId || data.view.revision !== entryRevision))
      return fail("conflict", "approval_of_another_entry");

    const carried = { labels: joined(labels, body.labels), provenanceRefs: provenance(body, data) };
    return { ok: true, value: marker(target, notice, carried) };
  }

  async function send(
    given: CommsOperation,
    rendered: RenderedNotice,
  ): Promise<CommsResult<{ readonly deliveryRef: string }>> {
    const operation = operationOf(given);
    if (!validateId(operation.stepKey) || !validateDigest(operation.inputDigest))
      return fail("unsupported", "invalid_operation");
    // Rebuilding the marker from the operation compares every field at once, the labels included.
    const expected = marker(target, operation, rendered);
    const received = { ...rendered, bytes: new Uint8Array(rendered.bytes) };
    if (!isDeepStrictEqual(received, expected) || operation.renderDigest !== expected.digest)
      return fail("conflict", "not_the_pinned_render");
    // The entry is already where the person reads it, so there is nothing to dispatch and no reply to lose.
    return (await refusal(operation.target)) ?? { ok: true, value: { deliveryRef: deliveryRef(operation) } };
  }

  async function probe(given: CommsOperation, seen: CommsObservation): Promise<CommsProbeOutcome> {
    const operation = operationOf(given);
    const observation = observationOf(seen);
    const refused = await refusal(operation.target);
    if (refused) return { code: refused.error.reason, retryable: refused.error.kind === "unavailable" };
    const outcome = observation && compare(operation, observation);
    const valid = validateProbeResult(outcome) || validateProbeFailure(outcome);
    return outcome && valid ? outcome : { code: "invalid_observation", retryable: false };
  }

  return {
    capabilities: () => structuredClone(CAPABILITIES),
    health: async () => {
      const refused = await refusal(target);
      return refused ? { status: "unavailable", reason: refused.error.reason } : { status: "ok" };
    },
    liveFacts,
    render,
    send,
    probe,
  };
}

function compare(operation: Pinned, observation: NonNullable<ReturnType<typeof observationOf>>): CommsProbeOutcome {
  if (observation.status === "unreadable") return observation.failure;
  const { evidenceRef } = observation;
  // The connector reads nothing itself, so it can never vouch that a delivery is absent for good.
  if (observation.status === "missing")
    return { variant: "absent", authoritative: false, observedAt: observation.observedAt, evidenceRef };
  const targetRef = deliveryRef(operation);
  return isDeepStrictEqual(observation.operation, operation)
    ? { variant: "present_matching", targetRef, evidenceRef }
    : { variant: "present_conflicting", targetRef, differenceRef: evidenceRef };
}
