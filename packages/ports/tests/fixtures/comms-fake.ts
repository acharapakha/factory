// A minimal correct comms connector over an in-memory channel. It posts to the channel, so it covers what
// a pull-only connector cannot: a lost reply and a repeated dispatch.

import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type {
  Comms,
  CommsDigest,
  CommsError,
  CommsLabels,
  CommsLiveFacts,
  CommsOperation,
  CommsResult,
  CommsTarget,
  RenderedNotice,
} from "@acharapakha/factory-ports/comms";
import { type BindingView, type CommsFixture, SAFE_FACTS } from "@acharapakha/factory-ports/comms/conformance";

export interface FakeBody {
  readonly text: string;
  readonly labels: CommsLabels;
  readonly provenanceRef: string;
}

const MAX_BYTES = 256;

function fail(kind: CommsError["kind"], reason: string): { readonly ok: false; readonly error: CommsError } {
  return { ok: false, error: { kind, reason } };
}

function hash(value: unknown): CommsDigest {
  return `sha256:${createHash("sha256").update(JSON.stringify(value)).digest("hex")}`;
}

/** The digest of a rendered notice, over its fields in one fixed order. */
export function fakeDigest(r: Omit<RenderedNotice, "digest">): CommsDigest {
  const t = r.target;
  return hash([
    [t.projectId, t.bindingId, t.bindingRevision, t.targetRef, t.recipient],
    [r.noticeKey, r.entryId, r.entryRevision, r.contentType, r.rendererRevision, [...r.bytes]],
    [r.labels.untrusted, r.labels.sensitive, r.labels.uSources, r.labels.sSources, r.provenanceRefs],
  ]);
}

/** One reference per operation, over its fields in one fixed order. */
function reference(o: CommsOperation): string {
  const t = o.target;
  return hash([
    [t.projectId, t.bindingId, t.bindingRevision, t.targetRef, t.recipient],
    [o.noticeKey, o.stepKey, o.entryId, o.entryRevision, o.inputDigest, o.renderDigest],
  ]);
}

const coherent = (l: CommsLabels) => l.untrusted === l.uSources.length > 0 && l.sensitive === l.sSources.length > 0;

export function openFakeComms(target: CommsTarget): CommsFixture<FakeBody> {
  let view: BindingView = {};
  let lost: (() => void) | undefined;
  const posted = new Map<string, Uint8Array>();

  /** The channel keeps one notice per reference and answers whether its reply arrived. */
  function post(ref: string, bytes: Uint8Array): boolean {
    if (!posted.has(ref)) posted.set(ref, bytes);
    lost?.();
    return lost === undefined;
  }

  function observe(): CommsResult<CommsLiveFacts> {
    if (view === "unreadable") return fail("unavailable", "binding_unreadable");
    if (view.enabled === false) return fail("unavailable", "connector_disabled");
    if (!isDeepStrictEqual({ ...target, ...view.target }, target)) return fail("conflict", "binding_changed");
    return { ok: true, value: { ...SAFE_FACTS, ...view.facts } };
  }

  function ready(): CommsResult<CommsLiveFacts> {
    const facts = observe();
    return !facts.ok || isDeepStrictEqual(facts.value, SAFE_FACTS) ? facts : fail("audience_changed", "facts_not_safe");
  }

  const comms: Comms<FakeBody> = {
    capabilities: () => ({
      port: "comms",
      connectorId: "connector-comms-fake",
      buttons: false,
      threads: false,
      richContent: false,
      push: false,
      maxBytes: MAX_BYTES,
      effect: {
        effectClass: "owner_notice",
        tier: "T1",
        reach_floor: "project_inert",
        shipping: false,
        caller_controlled: [],
        live_facts: ["audience", "triggers_executor", "recipient_egress"],
        triggers_executor: { probe: "fake_executor", on_unknown: "outside" },
        probe: "fake_availability",
        absenceAuthoritativeAfter: "never",
      },
    }),
    health: async () => {
      const facts = ready();
      return facts.ok ? { status: "ok" } : { status: "unavailable", reason: facts.error.reason };
    },
    liveFacts: async (asked) => (isDeepStrictEqual(asked, target) ? observe() : fail("conflict", "other_binding")),
    render: (to, notice, labels) => {
      const bound =
        to.connectorInstanceId === target.bindingId &&
        to.targetRef === target.targetRef &&
        to.audience === target.recipient &&
        notice.recipient === target.recipient;
      const inert = to.reach === "local" || to.reach === "project_inert";
      if (!bound || !inert || to.shipping || to.triggersExecutor !== "no" || to.effectClass !== "owner_notice")
        return fail("unsupported", "destination_refused");
      if (Buffer.byteLength(notice.plain) > MAX_BYTES) return fail("too_large", "plain_too_large");
      const inner = notice.body.labels;
      if (!coherent(labels) || !coherent(inner)) return fail("unsupported", "labels_invalid");
      const { noticeKey, entryId, entryRevision } = notice;
      const rendered = {
        target,
        noticeKey,
        entryId,
        entryRevision,
        contentType: "text/plain",
        rendererRevision: "fake-1",
        bytes: new Uint8Array(Buffer.from(`${entryId} ${entryRevision}`)),
        labels: {
          untrusted: labels.untrusted || inner.untrusted,
          sensitive: labels.sensitive || inner.sensitive,
          uSources: [...new Set([...labels.uSources, ...inner.uSources])],
          sSources: [...new Set([...labels.sSources, ...inner.sSources])],
        },
        provenanceRefs: [notice.body.provenanceRef],
      };
      return { ok: true, value: { ...rendered, digest: fakeDigest(rendered) } };
    },
    send: async (operation, rendered) => {
      const { noticeKey, entryId, entryRevision, renderDigest } = operation;
      const pinned = { target, noticeKey, entryId, entryRevision, digest: fakeDigest(rendered) };
      if (
        !isDeepStrictEqual(operation.target, target) ||
        !isDeepStrictEqual({ ...rendered, ...pinned }, rendered) ||
        renderDigest !== rendered.digest
      )
        return fail("conflict", "not_the_pinned_operation");
      const facts = ready();
      if (!facts.ok) return facts;
      const deliveryRef = reference(operation);
      return post(deliveryRef, rendered.bytes) ? { ok: true, value: { deliveryRef } } : fail("uncertain", "reply_lost");
    },
    probe: async (operation, observation) => {
      const facts = ready();
      if (!facts.ok) return { code: facts.error.reason, retryable: true };
      if (!isDeepStrictEqual(operation.target, target)) return { code: "other_binding", retryable: false };
      if (observation.status === "unreadable") {
        const { status: _, ...failure } = observation;
        return failure;
      }
      const { evidenceRef } = observation;
      if (observation.status === "missing")
        return { variant: "absent", authoritative: false, observedAt: observation.observedAt, evidenceRef };
      const targetRef = reference(operation);
      return isDeepStrictEqual(observation.operation, operation)
        ? { variant: "present_matching", targetRef, evidenceRef }
        : { variant: "present_conflicting", targetRef, differenceRef: evidenceRef };
    },
  };

  return {
    credential: "login_canary_5519",
    comms,
    reopen: () => comms,
    view: (next) => {
      view = next;
    },
    body: (text, labels, provenanceRef) => ({ text, labels, provenanceRef }),
    channel: {
      deliveries: () => [...posted.values()],
      loseReplies: (meanwhile = () => {}) => {
        lost = meanwhile;
      },
    },
  };
}
