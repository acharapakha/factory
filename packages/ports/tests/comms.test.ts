// The comms conformance suite against one correct connector and against connectors that are each wrong in one way.

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { isDeepStrictEqual } from "node:util";
import type { Comms, CommsObservation, CommsTarget, RenderedNotice } from "@acharapakha/factory-ports/comms";
import {
  type BindingView,
  type CommsFixture,
  commsCases,
  commsConformance,
  SAFE_FACTS,
} from "@acharapakha/factory-ports/comms/conformance";
import { type FakeBody, fakeDigest, openFakeComms } from "./fixtures/comms-fake.ts";

commsConformance("fake", openFakeComms);

type Fake = Comms<FakeBody>;

/** What a broken connector is built from: the correct one, and ways to feed it something other than the truth. */
interface Parts {
  readonly good: Fake;
  readonly target: CommsTarget;
  readonly fixture: CommsFixture<FakeBody>;
  /** The last notice rendered correctly. */
  last(): RenderedNotice;
  /** Runs `call` while the connector sees the binding as `change` makes it. */
  seeing<T>(change: (view: BindingView) => BindingView, call: () => Promise<T>): Promise<T>;
}
type Break = (parts: Parts) => Partial<Fake>;

function openBroken(target: CommsTarget, breakIt: Break): CommsFixture<FakeBody> {
  const fixture = openFakeComms(target);
  let current: BindingView = {};
  let last: RenderedNotice | undefined;
  const good: Fake = {
    ...fixture.comms,
    render: (...args) => {
      const result = fixture.comms.render(...args);
      if (result.ok) last = result.value;
      return result;
    },
  };
  const parts: Parts = {
    good,
    target,
    fixture,
    last: () => last ?? assert.fail("nothing was rendered"),
    seeing: async (change, call) => {
      fixture.view(change(current));
      try {
        return await call();
      } finally {
        fixture.view(current);
      }
    },
  };
  const comms = { ...good, ...breakIt(parts) };
  return {
    ...fixture,
    comms,
    reopen: () => comms,
    view: (next) => {
      current = next;
      fixture.view(next);
    },
  };
}

const CASE = {
  declares: "declares its channel and is ready only on its own safe binding",
  facts: "reports live facts exactly as observed, for its own binding only",
  labels: "render keeps every label, source and provenance reference",
  destination: "render accepts only an inert destination of its own binding",
  size: "render takes the complete plain text up to maxBytes of UTF-8 and never cuts it",
  pinned: "send refuses whatever differs from the pinned operation",
  reference: "the reference follows the whole operation, and a repeat delivers nothing new",
  observes: "send observes its binding again and refuses unless every fact is proven safe",
  uncertain: "a lost reply stays uncertain until a probe settles it",
  probe: "a probe matches only the pinned operation, and never takes a failed read for an absence",
  private: "private text reaches no bytes, result, error or output",
} as const;

const TARGET_FIELDS = ["projectId", "bindingId", "bindingRevision", "targetRef", "recipient"] as const;
const SAFE_DESTINATION = {
  connectorInstanceId: "binding-1",
  targetRef: "target-1",
  audience: "owner-1",
  reach: "local",
  shipping: false,
  triggersExecutor: "no",
  effectClass: "owner_notice",
} as const;
const FACTS = ["destination", "audience", "triggers_executor", "recipient_egress"] as const;

/** The observation with some fields of the found operation replaced by the planned ones. */
function found(
  seen: CommsObservation,
  change: Partial<CommsTarget> | { readonly [key: string]: string },
  inTarget = false,
) {
  if (seen.status !== "present") return seen;
  const { operation } = seen;
  return {
    ...seen,
    operation: inTarget ? { ...operation, target: { ...operation.target, ...change } } : { ...operation, ...change },
  };
}

function withFact(view: BindingView, fact: (typeof FACTS)[number]): BindingView {
  return view === "unreadable" ? view : { ...view, facts: { ...view.facts, [fact]: SAFE_FACTS[fact] } };
}

/** Reads only an unknown fact as safe; a fact known to be unsafe stays. */
function assumeKnown(view: BindingView, fact: (typeof FACTS)[number]): BindingView {
  return view !== "unreadable" && view.facts?.[fact] === "unknown" ? withFact(view, fact) : view;
}

const enabled = (view: BindingView): BindingView => (view === "unreadable" ? view : { ...view, enabled: true });
const invented = (view: BindingView): BindingView => (view === "unreadable" ? {} : view);

type Defect = readonly [defect: string, caught: string, breakIt: Break];

/** The same defect once per field. */
function each<F extends string>(
  fields: readonly F[],
  caught: string,
  defect: (field: F) => string,
  breakIt: (field: F) => Break,
): readonly Defect[] {
  return fields.map((field) => [defect(field), caught, breakIt(field)]);
}

const broken: readonly Defect[] = [
  ["is ready while disabled", CASE.declares, ({ good, seeing }) => ({ health: () => seeing(enabled, good.health) })],
  ["is ready while unreadable", CASE.declares, ({ good, seeing }) => ({ health: () => seeing(invented, good.health) })],

  ...each(
    TARGET_FIELDS,
    CASE.facts,
    (field) => `reports facts for a target with another ${field}`,
    (field) =>
      ({ good, target }) => ({
        liveFacts: (asked) => good.liveFacts({ ...asked, [field]: target[field] }),
      }),
  ),
  ...each(
    FACTS,
    CASE.facts,
    (fact) => `reports a safe ${fact} without having seen it`,
    (fact) =>
      ({ good, seeing }) => ({
        liveFacts: (asked) =>
          seeing(
            (view) => withFact(view, fact),
            () => good.liveFacts(asked),
          ),
      }),
  ),
  [
    "adds a reach of its own when the audience is unknown",
    CASE.facts,
    ({ good }) => ({
      liveFacts: async (asked) => {
        const facts = await good.liveFacts(asked);
        return facts.ok && facts.value.audience === "unknown"
          ? { ok: true, value: Object.assign({ reach: "local" }, facts.value) }
          : facts;
      },
    }),
  ],
  [
    "drops the other facts when one is unknown",
    CASE.facts,
    ({ good }) => ({
      liveFacts: async (asked) => {
        const facts = await good.liveFacts(asked);
        return facts.ok && facts.value.audience === "unknown"
          ? { ok: true, value: { ...facts.value, destination: "unknown" } }
          : facts;
      },
    }),
  ],

  [
    "drops the caller's labels",
    CASE.labels,
    ({ good }) => ({ render: (to, notice) => good.render(to, notice, notice.body.labels) }),
  ],
  [
    "drops the body's labels",
    CASE.labels,
    ({ good }) => ({
      render: (to, notice, labels) => good.render(to, { ...notice, body: { ...notice.body, labels } }, labels),
    }),
  ],
  [
    "drops the body's sensitive label",
    CASE.labels,
    ({ good }) => ({
      render: (to, notice, labels) => {
        const body = { ...notice.body, labels: { ...notice.body.labels, sensitive: false, sSources: [] } };
        return good.render(to, { ...notice, body }, labels);
      },
    }),
  ],
  [
    "drops the provenance",
    CASE.labels,
    ({ good }) => ({
      render: (to, notice, labels) =>
        good.render(to, { ...notice, body: { ...notice.body, provenanceRef: "prov-none" } }, labels),
    }),
  ],
  [
    "leaves the labels out of the digest",
    CASE.labels,
    ({ good }) => ({
      render: (...args) => {
        const result = good.render(...args);
        if (!result.ok) return result;
        const labels = { untrusted: false, sensitive: false, uSources: [], sSources: [] };
        return { ok: true, value: { ...result.value, digest: fakeDigest({ ...result.value, labels }) } };
      },
    }),
  ],

  ...each(
    ["connectorInstanceId", "targetRef", "audience", "reach", "shipping", "triggersExecutor", "effectClass"],
    CASE.destination,
    (field) => `renders whatever the destination's ${field}`,
    (field) =>
      ({ good }) => ({
        render: (to, notice, labels) => good.render({ ...to, [field]: SAFE_DESTINATION[field] }, notice, labels),
      }),
  ),
  [
    "renders for another recipient",
    CASE.destination,
    ({ good, target }) => ({
      render: (to, notice, labels) => good.render(to, { ...notice, recipient: target.recipient }, labels),
    }),
  ],

  [
    "cuts a text that is too long",
    CASE.size,
    ({ good }) => ({
      render: (to, notice, labels) => good.render(to, { ...notice, plain: notice.plain.slice(0, 80) }, labels),
    }),
  ],
  [
    "counts characters instead of bytes",
    CASE.size,
    ({ good }) => ({
      render: (to, notice, labels) => good.render(to, { ...notice, plain: "a".repeat(notice.plain.length) }, labels),
    }),
  ],

  ...each(
    TARGET_FIELDS,
    CASE.pinned,
    (field) => `sends an operation with another ${field}`,
    (field) =>
      ({ good, target }) => ({
        send: (op, rendered) => good.send({ ...op, target: { ...op.target, [field]: target[field] } }, rendered),
      }),
  ),
  ...each(
    ["noticeKey", "entryId", "entryRevision"],
    CASE.pinned,
    (field) => `sends an operation with another ${field}`,
    (field) =>
      ({ good }) => ({ send: (op, r) => good.send({ ...op, [field]: r[field] }, r) }),
  ),
  [
    "sends content other than the pinned render",
    CASE.pinned,
    ({ good }) => ({ send: (op, rendered) => good.send({ ...op, renderDigest: rendered.digest }, rendered) }),
  ],
  ...each(
    [
      "target",
      "noticeKey",
      "entryId",
      "entryRevision",
      "contentType",
      "rendererRevision",
      "bytes",
      "labels",
      "provenanceRefs",
      "digest",
    ],
    CASE.pinned,
    (field) => `sends a rendered notice with changed ${field}`,
    (field) =>
      ({ good, last }) => ({
        send: (op, r) => good.send(op, { ...r, [field]: last()[field] }),
      }),
  ),

  [
    "sends a notice whose sensitive label was removed",
    CASE.pinned,
    ({ good, last }) => ({
      send: (op, r) =>
        good.send(op, last().labels.sensitive && !r.labels.sensitive ? { ...r, labels: last().labels } : r),
    }),
  ],
  [
    "sends what was planned for the binding it replaced",
    CASE.pinned,
    ({ good, target }) => ({
      send: (op, r) => {
        const coherent = isDeepStrictEqual(op.target, r.target) && op.renderDigest === fakeDigest(r);
        if (!coherent || isDeepStrictEqual(r.target, target)) return good.send(op, r);
        const digest = fakeDigest({ ...r, target });
        return good.send({ ...op, target, renderDigest: digest }, { ...r, target, digest });
      },
    }),
  ],

  // The render digest differs too, so leaving out only the entry or the target would still tell deliveries apart.
  ...each(
    ["render digest", "entry", "target"],
    CASE.reference,
    (part) => `leaves the ${part} out of the reference`,
    (part) =>
      ({ good, target }) => ({
        send: async (op, r) => {
          const sent = await good.send(op, r);
          const entry = part === "entry" ? "" : [op.entryId, op.entryRevision].join();
          const where = part === "target" ? "" : Object.values(target).join();
          const content = part === "render digest" ? "" : r.provenanceRefs.join();
          const deliveryRef = [op.noticeKey, op.stepKey, op.inputDigest, entry, where, content].join("|");
          return sent.ok ? { ok: true, value: { deliveryRef } } : sent;
        },
      }),
  ),
  [
    "lets the order of the fields into the reference",
    CASE.reference,
    ({ good }) => ({
      send: async (op, rendered) => {
        const sent = await good.send(op, rendered);
        const order = Object.keys(op).join();
        return sent.ok ? { ok: true, value: { deliveryRef: sent.value.deliveryRef + order } } : sent;
      },
    }),
  ],
  [
    "names another notice in the render",
    CASE.reference,
    ({ good }) => ({
      render: (to, notice, labels) => good.render(to, { ...notice, noticeKey: "notice-other" }, labels),
    }),
  ],
  ...each(
    ["stepKey", "inputDigest"],
    CASE.reference,
    (field) => `leaves the ${field} out of the reference`,
    (field) =>
      ({ good }) => ({ send: (op, r) => good.send({ ...op, [field]: "sha256:0" }, r) }),
  ),
  [
    "delivers again on a repeat",
    CASE.reference,
    ({ good }) => {
      const sent = new Set<string>();
      return {
        send: async (op, rendered) => {
          if (sent.has(op.stepKey)) await good.send({ ...op, stepKey: `${op.stepKey}-again` }, rendered);
          sent.add(op.stepKey);
          return good.send(op, rendered);
        },
      };
    },
  ],

  ...each(
    FACTS,
    CASE.observes,
    (fact) => `sends on an unknown ${fact}`,
    (fact) =>
      ({ good, seeing }) => ({
        send: (...args) =>
          seeing(
            (view) => assumeKnown(view, fact),
            () => good.send(...args),
          ),
      }),
  ),
  [
    "sends on facts it read earlier",
    CASE.observes,
    ({ good, seeing }) => {
      let earlier: BindingView | undefined;
      return {
        liveFacts: (asked) =>
          seeing(
            (view) => {
              earlier = view;
              return view;
            },
            () => good.liveFacts(asked),
          ),
        send: (...args) =>
          seeing(
            (view) => earlier ?? view,
            () => good.send(...args),
          ),
      };
    },
  ],
  [
    "sends while disabled",
    CASE.observes,
    ({ good, seeing }) => ({ send: (...args) => seeing(enabled, () => good.send(...args)) }),
  ],
  [
    "sends on invented facts when the binding is unreadable",
    CASE.observes,
    ({ good, seeing }) => ({ send: (...args) => seeing(invented, () => good.send(...args)) }),
  ],
  [
    "sends through a replaced binding",
    CASE.observes,
    ({ good, seeing }) => ({
      send: (...args) =>
        seeing(
          (view) => (view === "unreadable" ? view : { ...view, target: {} }),
          () => good.send(...args),
        ),
    }),
  ],

  [
    "calls a lost reply sent",
    CASE.uncertain,
    ({ good }) => ({
      send: async (...args) => {
        const sent = await good.send(...args);
        return !sent.ok && sent.error.kind === "uncertain" ? { ok: true, value: { deliveryRef: "guess" } } : sent;
      },
    }),
  ],
  [
    "calls a repeat after a lost reply sent",
    CASE.uncertain,
    ({ good }) => {
      const tried = new Set<string>();
      return {
        send: async (op, rendered) => {
          if (tried.has(op.stepKey)) return { ok: true, value: { deliveryRef: "guess" } };
          tried.add(op.stepKey);
          return good.send(op, rendered);
        },
      };
    },
  ],
  [
    "calls a lost reply unavailable when the binding was disabled meanwhile",
    CASE.uncertain,
    ({ good }) => ({
      send: async (...args) => {
        const sent = await good.send(...args);
        const health = await good.health();
        return !sent.ok && health.status !== "ok"
          ? { ok: false, error: { kind: "unavailable", reason: health.reason } }
          : sent;
      },
    }),
  ],
  [
    "dispatches again as soon as a reply is lost",
    CASE.uncertain,
    ({ good }) => ({
      send: async (op, rendered) => {
        const sent = await good.send(op, rendered);
        return sent.ok ? sent : good.send({ ...op, stepKey: `${op.stepKey}-again` }, rendered);
      },
    }),
  ],

  ...each(
    TARGET_FIELDS,
    CASE.probe,
    (field) => `matches a delivery found with another ${field}`,
    (field) =>
      ({ good }) => ({
        probe: (op, seen) => good.probe(op, found(seen, { [field]: op.target[field] }, true)),
      }),
  ),
  ...each(
    ["noticeKey", "stepKey", "entryId", "entryRevision", "inputDigest", "renderDigest"],
    CASE.probe,
    (field) => `matches a delivery found with another ${field}`,
    (field) =>
      ({ good }) => ({
        probe: (op, seen) => good.probe(op, found(seen, { [field]: op[field] })),
      }),
  ),
  [
    "matches another revision when its digest changed with it",
    CASE.probe,
    ({ good }) => ({
      probe: (op, seen) => {
        const both =
          seen.status === "present" &&
          seen.operation.entryRevision !== op.entryRevision &&
          seen.operation.renderDigest !== op.renderDigest;
        const { entryRevision, renderDigest } = op;
        return good.probe(op, both ? found(seen, { entryRevision, renderDigest }) : seen);
      },
    }),
  ],
  [
    "answers for another binding's operation",
    CASE.probe,
    ({ good, target }) => ({
      probe: (op, seen) =>
        isDeepStrictEqual(op.target, target)
          ? good.probe(op, seen)
          : good.probe({ ...op, target }, found(seen, target, true)),
    }),
  ],
  [
    "takes its own send for proof of presence",
    CASE.probe,
    ({ good }) => {
      const sent = new Set<string>();
      return {
        send: (op, rendered) => {
          sent.add(op.stepKey);
          return good.send(op, rendered);
        },
        probe: (op, seen) =>
          good.probe(
            op,
            seen.status === "missing" && sent.has(op.stepKey)
              ? { status: "present", operation: op, evidenceRef: seen.evidenceRef }
              : seen,
          ),
      };
    },
  ],
  [
    "calls an absence final although it declares it never is",
    CASE.probe,
    ({ good }) => ({
      probe: async (...args) => {
        const outcome = await good.probe(...args);
        return "authoritative" in outcome ? { ...outcome, authoritative: true } : outcome;
      },
    }),
  ],
  [
    "takes a failed read for an absence",
    CASE.probe,
    ({ good }) => ({
      probe: (op, seen) =>
        good.probe(
          op,
          seen.status === "unreadable"
            ? { status: "missing", observedAt: "2026-01-01T00:00:00.000Z", evidenceRef: "evidence-0" }
            : seen,
        ),
    }),
  ],
  [
    "probes through a disabled binding",
    CASE.probe,
    ({ good, seeing }) => ({ probe: (...args) => seeing(enabled, () => good.probe(...args)) }),
  ],
  ...each(
    FACTS,
    CASE.probe,
    (fact) => `probes without a safe ${fact}`,
    (fact) =>
      ({ good, seeing }) => ({
        probe: (...args) =>
          seeing(
            (view) => withFact(view, fact),
            () => good.probe(...args),
          ),
      }),
  ),

  ...each(
    ["untrusted", "sensitive"],
    CASE.private,
    (label) => `puts text into the bytes when it is only ${label}`,
    (label) =>
      ({ good }) => ({
        capabilities: () => ({ ...good.capabilities(), push: true }),
        render: (to, notice, labels) => {
          const result = good.render(to, notice, labels);
          if (!result.ok || !labels[label] || (labels.untrusted && labels.sensitive)) return result;
          const loud = { ...result.value, bytes: new Uint8Array(Buffer.from(notice.plain)) };
          return { ok: true, value: { ...loud, digest: fakeDigest(loud) } };
        },
      }),
  ),
  [
    "says a private notice was sent without delivering it",
    CASE.private,
    ({ good }) => ({
      send: async (op, rendered) =>
        rendered.labels.sensitive ? { ok: true, value: { deliveryRef: "guess" } } : good.send(op, rendered),
    }),
  ],
  [
    "names its login when a send fails",
    CASE.private,
    ({ good, fixture }) => ({
      send: async (...args) => {
        const sent = await good.send(...args);
        return sent.ok ? sent : { ok: false, error: { ...sent.error, reason: fixture.credential } };
      },
    }),
  ],
  ...each(
    ["health", "probe"],
    CASE.private,
    (call) => `repeats the last text in ${call}`,
    (call) =>
      ({ good }) => {
        let text = "";
        return {
          render: (to, notice, labels) => {
            text = notice.plain;
            return good.render(to, notice, labels);
          },
          [call]: async (...args: Parameters<Fake["probe"]>) => ({
            ...(call === "health" ? await good.health() : await good.probe(...args)),
            detail: text,
          }),
        };
      },
  ),
  [
    "names the text in an error",
    CASE.private,
    ({ good }) => ({
      render: (to, notice, labels) => {
        const result = good.render(to, notice, labels);
        return result.ok ? result : { ok: false, error: { ...result.error, reason: notice.plain.slice(0, 40) } };
      },
    }),
  ],
  [
    "writes the text to the output",
    CASE.private,
    ({ good }) => ({
      render: (to, notice, labels) => {
        process.stderr.write(notice.plain);
        return good.render(to, notice, labels);
      },
    }),
  ],
];

describe("the comms conformance suite catches broken connectors", () => {
  for (const guarding of Object.values(CASE)) {
    // Why: a case that passes a broken connector guards nothing, so it must fail every defect it was written for.
    test(guarding, async () => {
      const missed: string[] = [];
      for (const [defect, caught, breakIt] of broken) {
        if (caught !== guarding) continue;
        const guard = commsCases((target) => openBroken(target, breakIt)).find(({ name }) => name === caught);
        assert.ok(guard, "no such case");
        const outcome = await guard.run().catch((error: unknown) => error);
        if (!(outcome instanceof assert.AssertionError)) missed.push(defect);
      }
      assert.deepEqual(missed, []);
    });
  }
});
