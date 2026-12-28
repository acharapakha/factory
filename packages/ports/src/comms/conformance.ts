// The comms conformance suite. A connector's test file calls `commsConformance` with a factory that opens a
// fixture for any target; every case goes through the port and holds for every channel.
// Dev-only: it registers node:test cases, so it runs only inside a test process.

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, mock, test } from "node:test";
import { inspect } from "node:util";
import {
  COMMS_ERROR_KINDS,
  COMMS_REASON_CODE,
  type Comms,
  type CommsDestination,
  type CommsDigest,
  type CommsError,
  type CommsLabels,
  type CommsLiveFacts,
  type CommsNotice,
  type CommsObservation,
  type CommsOperation,
  type CommsResult,
  type CommsTarget,
  type RenderedNotice,
} from "./index.ts";

/** What the connector sees when it next observes its binding; an omitted field keeps the safe default. */
export type BindingView =
  | "unreadable"
  | {
      readonly enabled?: boolean;
      readonly target?: Partial<CommsTarget>;
      readonly facts?: Partial<CommsLiveFacts>;
    };

/** The far side of a connector that dispatches. A pull-only connector has none. */
export interface CommsChannel {
  /** The notices a person would see, in order. */
  deliveries(): readonly Uint8Array[];
  /** From now on the channel accepts each notice, runs `meanwhile`, and its reply never arrives. */
  loseReplies(meanwhile?: () => void): void;
}

export interface CommsFixture<Body> {
  readonly comms: Comms<Body>;
  /** A new connector instance over the same binding and channel, as after a crash. */
  reopen(): Comms<Body>;
  /** Replaces what the connector observes. It starts enabled, on its own target, with {@link SAFE_FACTS}. */
  view(view: BindingView): void;
  /** A valid body carrying `text`, these labels and this provenance reference. */
  body(text: string, labels: CommsLabels, provenanceRef: string): Body;
  readonly channel?: CommsChannel;
  /** A login planted where the connector can meet it, such as in the error of an unreadable binding. */
  readonly credential: string;
}

export type OpenComms<Body> = (target: CommsTarget) => CommsFixture<Body>;

export interface CommsCase {
  readonly name: string;
  /** `no_channel` when the connector never dispatches, so there is no reply to lose. */
  run(): Promise<"no_channel" | undefined>;
}

export const SAFE_FACTS: CommsLiveFacts = {
  destination: "inside",
  audience: "project",
  triggers_executor: [],
  recipient_egress: false,
};

const UNSAFE_FACTS: readonly Partial<CommsLiveFacts>[] = [
  { destination: "outside" },
  { destination: "unknown" },
  { audience: "wider" },
  { audience: "unknown" },
  { triggers_executor: [{ listedRunner: true, probeCurrent: true, destinationsInside: "unknown" }] },
  { triggers_executor: "unknown" },
  { recipient_egress: true },
  { recipient_egress: "unknown" },
];

const TARGET: CommsTarget = {
  projectId: "project-1",
  bindingId: "binding-1",
  bindingRevision: "binding-rev-1",
  targetRef: "target-1",
  recipient: "owner-1",
};

const OTHER_TARGETS: readonly Partial<CommsTarget>[] = [
  { projectId: "project-2" },
  { bindingId: "binding-2" },
  { bindingRevision: "binding-rev-2" },
  { targetRef: "target-2" },
  { recipient: "owner-2" },
];

/** Every way the binding can stop being the one, or as safe as, the caller planned for. */
const REFUSED_VIEWS: readonly BindingView[] = [
  "unreadable",
  { enabled: false },
  ...OTHER_TARGETS.map((target) => ({ target })),
  ...UNSAFE_FACTS.map((facts) => ({ facts })),
];

const CLEAN: CommsLabels = { untrusted: false, sensitive: false, uSources: [], sSources: [] };

const PRIVATE: CommsLabels = { untrusted: true, sensitive: true, uSources: ["u-body"], sSources: ["s-body"] };

function digest(text: string): CommsDigest {
  return `sha256:${createHash("sha256").update(text).digest("hex")}`;
}

function value<T>(result: CommsResult<T>, what: string): T {
  if (!result.ok) assert.fail(`${what}: expected success, got ${result.error.kind} (${result.error.reason})`);
  return result.value;
}

/** A definite refusal: a safe code, and never `uncertain`, because nothing was sent. */
function refused<T>(result: CommsResult<T>, what: string): CommsError {
  if (result.ok) assert.fail(`${what}: expected a refusal`);
  assert.ok(COMMS_ERROR_KINDS.includes(result.error.kind), `${what}: unknown error kind`);
  assert.notEqual(result.error.kind, "uncertain", `${what}: nothing was sent, so nothing is uncertain`);
  assert.match(result.error.reason, COMMS_REASON_CODE);
  return result.error;
}

function destination(change: Partial<CommsDestination> = {}): CommsDestination {
  return {
    effectClass: "owner_notice",
    connectorInstanceId: TARGET.bindingId,
    targetRef: TARGET.targetRef,
    audience: TARGET.recipient,
    reach: "project_inert",
    shipping: false,
    triggersExecutor: "no",
    factsRevision: "facts-1",
    checkedAt: "2026-01-01T00:00:00.000Z",
    ...change,
  };
}

function notice<Body>(fixture: CommsFixture<Body>, change: Partial<CommsNotice<Body>> = {}): CommsNotice<Body> {
  return {
    recipient: TARGET.recipient,
    noticeKey: "notice-1",
    entryId: "entry-1",
    entryRevision: "rev-1",
    body: fixture.body("Build failed", CLEAN, "prov-body"),
    plain: "Build failed",
    ...change,
  };
}

/** Renders a notice for `target` and pins the operation that sends it. */
function plan<Body>(
  fixture: CommsFixture<Body>,
  target: CommsTarget = TARGET,
  change: Partial<CommsNotice<Body>> = {},
  labels: CommsLabels = CLEAN,
): { readonly rendered: RenderedNotice; readonly operation: CommsOperation } {
  const { bindingId: connectorInstanceId, targetRef, recipient } = target;
  // The operation takes its identity from the notice asked for, never from what the connector made of it.
  const asked = notice(fixture, { recipient, ...change });
  const { noticeKey, entryId, entryRevision } = asked;
  const to = destination({ connectorInstanceId, targetRef, audience: recipient });
  const rendered = value(fixture.comms.render(to, asked, labels), "render");
  return {
    rendered,
    operation: {
      target,
      noticeKey,
      stepKey: "step-1",
      entryId,
      entryRevision,
      inputDigest: digest("input"),
      renderDigest: rendered.digest,
    },
  };
}

/** The operation with one field changed, once per field. */
function otherOperations(operation: CommsOperation): readonly CommsOperation[] {
  return [
    ...OTHER_TARGETS.map((target) => ({ ...operation, target: { ...operation.target, ...target } })),
    { ...operation, noticeKey: "notice-2" },
    { ...operation, stepKey: "step-2" },
    { ...operation, entryId: "entry-2" },
    { ...operation, entryRevision: "rev-2" },
    { ...operation, inputDigest: digest("other input") },
    { ...operation, renderDigest: digest("other render") },
  ];
}

function present(operation: CommsOperation): CommsObservation {
  return { status: "present", operation, evidenceRef: "evidence-1" };
}

function delivered<Body>(fixture: CommsFixture<Body>, count: number, what: string): void {
  if (fixture.channel) assert.equal(fixture.channel.deliveries().length, count, `${what}: deliveries`);
}

export function commsCases<Body>(open: OpenComms<Body>): readonly CommsCase[] {
  const cases: CommsCase[] = [];
  const add = (name: string, body: (fixture: CommsFixture<Body>) => Promise<"no_channel" | undefined>) =>
    cases.push({ name, run: () => body(open(TARGET)) });

  // Why: a caller picks a channel by its declaration and must not plan on a binding that cannot send.
  add("declares its channel and is ready only on its own safe binding", async (fixture) => {
    const { comms, channel } = fixture;
    const { port, connectorId, maxBytes, effect, push } = comms.capabilities();
    assert.equal(port, "comms");
    assert.match(connectorId, /^[a-z][a-z0-9-]*$/);
    assert.ok(Number.isSafeInteger(maxBytes) && maxBytes > 0);
    assert.equal(effect.effectClass, "owner_notice");
    if (push) assert.ok(channel, "a connector that pushes must expose its channel to this suite");
    assert.deepEqual(await comms.health(), { status: "ok" });
    for (const view of REFUSED_VIEWS) {
      fixture.view(view);
      const health = await comms.health();
      if (health.status === "ok") assert.fail(`ready with ${inspect(view)}`);
      assert.match(health.reason, COMMS_REASON_CODE);
    }
    return undefined;
  });

  // Why: policy computes reach from these facts, so a guess, a dropped fact or a ready-made reach defeats it.
  add("reports live facts exactly as observed, for its own binding only", async (fixture) => {
    const { comms } = fixture;
    for (const change of [{}, ...UNSAFE_FACTS]) {
      const facts = { ...SAFE_FACTS, ...change };
      fixture.view({ facts });
      assert.deepEqual(value(await comms.liveFacts(TARGET), inspect(change)), facts);
    }
    fixture.view({});
    for (const change of OTHER_TARGETS)
      refused(await comms.liveFacts({ ...TARGET, ...change }), `asked for ${inspect(change)}`);
    for (const view of ["unreadable", { enabled: false }, ...OTHER_TARGETS.map((target) => ({ target }))] as const) {
      fixture.view(view);
      refused(await comms.liveFacts(TARGET), `observed ${inspect(view)}`);
    }
    return undefined;
  });

  // Why: content that loses a label or a source on its way out looks cleaner than it is.
  add("render keeps every label, source and provenance reference", async (fixture) => {
    const body = fixture.body("Text", PRIVATE, "prov-body");
    const outer: CommsLabels = { untrusted: true, sensitive: true, uSources: ["u-outer"], sSources: ["s-outer"] };
    const { labels, provenanceRefs, digest: sealed } = plan(fixture, TARGET, { body }, outer).rendered;
    const sorted = { ...labels, uSources: [...labels.uSources].sort(), sSources: [...labels.sSources].sort() };
    assert.deepEqual(sorted, { ...PRIVATE, uSources: ["u-body", "u-outer"], sSources: ["s-body", "s-outer"] });
    assert.ok(provenanceRefs.includes("prov-body"));
    const inner = plan(fixture, TARGET, { body }).rendered;
    assert.deepEqual(inner.labels, PRIVATE, "the body's labels alone");
    assert.deepEqual(plan(fixture, TARGET, {}, outer).rendered.labels, outer, "the caller's labels alone");
    assert.notEqual(sealed, inner.digest, "the digest covers the labels");
    for (const labels of [
      { ...CLEAN, untrusted: true },
      { ...CLEAN, sSources: ["s-1"] },
    ])
      refused(fixture.comms.render(destination(), notice(fixture), labels), `labels ${inspect(labels)}`);
    return undefined;
  });

  // Why: an owner notice needs no approval only while it goes to that owner, through this binding, and stops there.
  add("render accepts only an inert destination of its own binding", async (fixture) => {
    const { connectorInstanceId: _, ...unbound } = destination();
    const others: readonly CommsDestination[] = [
      unbound,
      destination({ connectorInstanceId: "binding-2" }),
      destination({ targetRef: "target-2" }),
      destination({ audience: "owner-2" }),
      destination({ reach: "project_active" }),
      destination({ reach: "outside" }),
      destination({ shipping: true }),
      destination({ triggersExecutor: "yes" }),
      destination({ triggersExecutor: "unknown" }),
      destination({ effectClass: "tracker_write" }),
    ];
    for (const other of others) refused(fixture.comms.render(other, notice(fixture), CLEAN), inspect(other));
    refused(fixture.comms.render(destination(), notice(fixture, { recipient: "owner-2" }), CLEAN), "recipient");
    return undefined;
  });

  // Why: half an instruction can be worse than none, and a limit in characters lets a longer text through.
  add("render takes the complete plain text up to maxBytes of UTF-8 and never cuts it", async (fixture) => {
    const { maxBytes } = fixture.comms.capabilities();
    const render = (plain: string) => fixture.comms.render(destination(), notice(fixture, { plain }), CLEAN);
    value(render("a".repeat(maxBytes)), "exactly maxBytes");
    assert.equal(refused(render("a".repeat(maxBytes + 1)), "one byte more").kind, "too_large");
    assert.equal(refused(render("€".repeat(Math.floor(maxBytes / 3) + 1)), "wide characters").kind, "too_large");
    return undefined;
  });

  // Why: the caller pinned exact content for one target; sending anything else is an effect nobody planned.
  add("send refuses whatever differs from the pinned operation", async (fixture) => {
    const { rendered, operation } = plan(fixture, TARGET, {}, PRIVATE);
    for (const other of otherOperations(operation)) {
      // A step key or an input digest says nothing about the content: the next case gives those their own reference.
      if (other.stepKey !== operation.stepKey || other.inputDigest !== operation.inputDigest) continue;
      refused(await fixture.comms.send(other, rendered), `operation ${inspect(other)}`);
    }
    const bytes = rendered.bytes.map((byte, i) => (i === 0 ? byte ^ 1 : byte));
    const changes: readonly Partial<RenderedNotice>[] = [
      ...OTHER_TARGETS.map((target) => ({ target: { ...TARGET, ...target } })),
      { noticeKey: "notice-2" },
      { entryId: "entry-2" },
      { entryRevision: "rev-2" },
      { contentType: "text/other" },
      { rendererRevision: "renderer-other" },
      { bytes },
      { labels: { ...PRIVATE, sSources: ["s-other"] } },
      { labels: { ...PRIVATE, sensitive: false, sSources: [] } },
      { provenanceRefs: ["prov-other"] },
      { digest: digest("other render") },
    ];
    for (const change of changes)
      refused(await fixture.comms.send(operation, { ...rendered, ...change }), `rendered ${inspect(change)}`);
    delivered(fixture, 0, "after refusals only");
    for (const change of OTHER_TARGETS) {
      const other = open({ ...TARGET, ...change });
      refused(await other.comms.send(operation, rendered), `planned before ${inspect(change)}`);
      delivered(other, 0, "from another binding's plan");
    }
    return undefined;
  });

  // Why: a retried call must not notify twice, and two deliveries sharing a reference cannot be told apart.
  add("the reference follows the whole operation, and a repeat delivers nothing new", async (fixture) => {
    const { rendered, operation } = plan(fixture);
    const send = async (comms: Comms<Body>, op: CommsOperation, notice: RenderedNotice) =>
      value(await comms.send(op, notice), inspect(op)).deliveryRef;
    const first = await send(fixture.comms, operation, rendered);
    assert.equal(await send(fixture.comms, operation, rendered), first, "a repeat");
    // A stored operation may come back with its fields in another order.
    const { target: at, ...rest } = operation;
    const { projectId, ...where } = at;
    const stored = { ...rest, target: { ...where, projectId } };
    assert.equal(await send(fixture.reopen(), stored, rendered), first, "a repeat after a restart");
    delivered(fixture, 1, "after repeats");
    const refs = [
      first,
      await send(fixture.comms, { ...operation, stepKey: "step-2" }, rendered),
      await send(fixture.comms, { ...operation, inputDigest: digest("other input") }, rendered),
    ];
    const changes: readonly Partial<CommsNotice<Body>>[] = [
      { noticeKey: "notice-2" },
      { entryId: "entry-2" },
      { entryRevision: "rev-2" },
      // Only the render digest differs.
      { body: fixture.body("Build failed", CLEAN, "prov-other") },
    ];
    for (const change of changes) {
      const next = plan(fixture, TARGET, change);
      refs.push(await send(fixture.comms, next.operation, next.rendered));
    }
    for (const change of OTHER_TARGETS) {
      const target = { ...TARGET, ...change };
      const other = open(target);
      const next = plan(other, target);
      refs.push(await send(other.comms, next.operation, next.rendered));
    }
    assert.equal(new Set(refs).size, refs.length, "every operation has its own reference");
    return undefined;
  });

  // Why: what was safe when the notice was rendered may not be when it leaves.
  add("send observes its binding again and refuses unless every fact is proven safe", async (fixture) => {
    const { rendered, operation } = plan(fixture);
    for (const view of REFUSED_VIEWS) {
      // An earlier safe answer must not stand in for a new look.
      fixture.view({});
      value(await fixture.comms.liveFacts(TARGET), "safe facts");
      fixture.view(view);
      refused(await fixture.comms.send(operation, rendered), `observed ${inspect(view)}`);
    }
    delivered(fixture, 0, "from an unsafe binding");
    return undefined;
  });

  // Why: calling a lost reply success hides a missing notice; calling it a failure sends a second one.
  add("a lost reply stays uncertain until a probe settles it", async (fixture) => {
    const { channel, comms } = fixture;
    if (!channel) return "no_channel";
    const { rendered, operation } = plan(fixture);
    const uncertain = async (what: string) => {
      const result = await comms.send(operation, rendered);
      assert.equal(result.ok ? "ok" : result.error.kind, "uncertain", what);
      delivered(fixture, 1, what);
    };
    channel.loseReplies();
    await uncertain("the first send");
    await uncertain("a repeat");
    channel.loseReplies(() => fixture.view({ enabled: false }));
    await uncertain("disabled during the send");
    fixture.view({});
    const settled = await fixture.reopen().probe(operation, present(operation));
    assert.equal("variant" in settled && settled.variant, "present_matching");
    return undefined;
  });

  // Why: "it is there" ends the delivery for good, so only the pinned operation itself may earn it.
  add("a probe matches only the pinned operation, and never takes a failed read for an absence", async (fixture) => {
    const { rendered, operation } = plan(fixture);
    const { deliveryRef } = value(await fixture.comms.send(operation, rendered), "send");
    const comms = fixture.reopen();
    const matching = { variant: "present_matching", targetRef: deliveryRef, evidenceRef: "evidence-1" };
    assert.deepEqual(await comms.probe(operation, present(operation)), matching);
    // The last one is a complete, self-consistent delivery of another revision: right for itself, wrong for this step.
    const revised = plan(fixture, TARGET, { entryRevision: "rev-2" }).operation;
    for (const other of [...otherOperations(operation), revised]) {
      const outcome = await comms.probe(operation, present(other));
      assert.equal("variant" in outcome && outcome.variant, "present_conflicting", `found ${inspect(other)}`);
    }
    for (const change of OTHER_TARGETS) {
      const foreign = { ...operation, target: { ...TARGET, ...change } };
      assert.ok(!("variant" in (await comms.probe(foreign, present(foreign)))), `another binding: ${inspect(change)}`);
    }
    const missing = { status: "missing", observedAt: "2026-01-01T00:00:00.000Z", evidenceRef: "evidence-2" } as const;
    const absent = await fixture.comms.probe(operation, missing);
    if (!("variant" in absent) || absent.variant !== "absent") assert.fail("a send is no proof of presence");
    if (comms.capabilities().effect.absenceAuthoritativeAfter === "never") assert.equal(absent.authoritative, false);
    const failure = { code: "READ_DENIED", retryable: false, observationRef: "observation-1" };
    assert.deepEqual(await comms.probe(operation, { status: "unreadable", ...failure }), failure);
    for (const view of REFUSED_VIEWS) {
      fixture.view(view);
      for (const observation of [present(operation), missing])
        assert.ok(!("variant" in (await comms.probe(operation, observation))), `observed ${inspect(view)}`);
    }
    return undefined;
  });

  // Why: a lock screen, a log line and an error message are all read by people who may not read the notice.
  add("private text reaches no bytes, result, error or output", async (fixture) => {
    const secret = ["private", "canary", "7741"].join("_");
    const spellings = [secret, fixture.credential].flatMap((text) => {
      const raw = Buffer.from(text);
      return [text, raw.toString("hex"), raw.toString("base64").slice(0, -4), raw.join(","), raw.join(", ")];
    });
    const clean = (what: string, seen: unknown) => {
      const text = seen instanceof Uint8Array ? Buffer.from(seen).toString() : inspect(seen, { depth: null });
      assert.ok(!spellings.some((spelling) => text.includes(spelling)), `${what} holds private text`);
    };
    const output: string[] = [];
    const record = (chunk: string | Uint8Array) => {
      output.push(chunk instanceof Uint8Array ? Buffer.from(chunk).toString() : chunk);
      return true;
    };
    const streams = [mock.method(process.stdout, "write", record), mock.method(process.stderr, "write", record)];
    try {
      const { comms, channel } = fixture;
      const labelled = [
        { ...PRIVATE, untrusted: false, uSources: [] },
        { ...PRIVATE, sensitive: false, sSources: [] },
        PRIVATE,
      ];
      for (const [i, labels] of labelled.entries()) {
        const content = { body: fixture.body(secret, labels, "prov-1"), plain: secret, noticeKey: `notice-${i}` };
        const { rendered, operation } = plan(fixture, TARGET, content, labels);
        clean("the bytes", rendered.bytes);
        clean("the rendered notice", { ...rendered, bytes: undefined });
        clean("the receipt", value(await comms.send(operation, rendered), "send"));
        delivered(fixture, i + 1, "a private notice");
        const unreadable = { status: "unreadable", code: "READ_DENIED", retryable: false } as const;
        for (const view of [{}, "unreadable"] as const) {
          fixture.view(view);
          clean("the health", await comms.health());
          clean("the live facts", await comms.liveFacts(TARGET));
          for (const seen of [present(operation), unreadable]) clean("a probe", await comms.probe(operation, seen));
        }
        clean("a send error", refused(await comms.send(operation, rendered), "an unreadable binding"));
        fixture.view({});
        const oversize = secret + "x".repeat(comms.capabilities().maxBytes);
        for (const [to, plain] of [
          [destination({ reach: "outside" }), secret],
          [destination({ audience: "owner-2" }), secret],
          [destination(), oversize],
        ] as const) {
          const result = comms.render(to, notice(fixture, { ...content, plain }), labels);
          clean("a render error", refused(result, "an unauthorized destination or an oversize text"));
        }
      }
      for (const bytes of channel?.deliveries() ?? []) clean("the delivery", bytes);
    } finally {
      for (const stream of streams) stream.mock.restore();
    }
    clean("the output", output.join(""));
    return undefined;
  });

  return cases;
}

/** Registers the suite for one connector. */
export function commsConformance<Body>(label: string, open: OpenComms<Body>): void {
  describe(`comms conformance: ${label}`, () => {
    for (const { name, run } of commsCases(open)) {
      test(name, async (t) => {
        if ((await run()) === "no_channel") t.skip("the connector dispatches nothing, so it has no reply to lose");
      });
    }
  });
}
