// Black-box tests for connector-comms-cli: the shared comms suite, then what only the CLI promises.

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { type CliBody, cliComms } from "@acharapakha/factory-connectors/comms-cli";
import {
  type ApprovalView,
  type DeskBody,
  type Labels,
  type ProjectId,
  validateDeskBody,
  validateEffectDeclaration,
  validateProbeFailure,
  validateProbeResult,
  validateProjectId,
} from "@acharapakha/factory-contracts";
import { approvalScopeDigest, stepScopeDigest } from "@acharapakha/factory-contracts/digest";
import type {
  CommsDestination,
  CommsLiveFacts,
  CommsNotice,
  CommsOperation,
  CommsTarget,
} from "@acharapakha/factory-ports/comms";
import {
  type BindingView,
  type CommsFixture,
  commsConformance,
  SAFE_FACTS,
} from "@acharapakha/factory-ports/comms/conformance";

const TARGET: CommsTarget = {
  projectId: "project-1",
  bindingId: "binding-1",
  bindingRevision: "binding-rev-1",
  targetRef: "target-1",
  recipient: "owner-1",
};
const CLEAN: Labels = { untrusted: false, sensitive: false, uSources: [], sSources: [] };
const PRIVATE: Labels = { untrusted: true, sensitive: true, uSources: ["u-diff"], sSources: ["s-repo"] };

const CREDENTIAL = "login_canary_5519";
const OBSERVED_AT = "2026-01-01T00:00:00.000Z";

function envelope(data: DeskBody, labels: Labels = CLEAN, provenanceRef = "prov-body"): CliBody {
  return {
    schemaId: "urn:factory:human-desk:DeskBody:1",
    value: { variant: "inline", data },
    labels,
    provenanceRef,
    disclosureScopeRef: "scope-1",
  };
}

function text(value: string): DeskBody {
  return { variant: "notice", level: "notify", title: value.slice(0, 80), text: value, causeRef: "cause-1" };
}

function open(target: CommsTarget): CommsFixture<CliBody> {
  let view: BindingView = {};
  const reopen = () =>
    cliComms({
      target,
      observe: async () => {
        if (view === "unreadable") throw new Error(`binding store refused ${CREDENTIAL}`);
        const { enabled = true, target: changed, facts } = view;
        return { enabled, target: { ...target, ...changed }, facts: { ...SAFE_FACTS, ...facts } };
      },
    });
  return {
    credential: CREDENTIAL,
    comms: reopen(),
    reopen,
    view: (next) => {
      view = next;
    },
    body: (value, labels, provenanceRef) => envelope(text(value), labels, provenanceRef),
  };
}

commsConformance("connector-comms-cli", open);

const PATH = { listedRunner: true, probeCurrent: true, destinationsInside: true };

function render(change: Partial<CommsNotice<CliBody>> = {}, labels: Labels = CLEAN, comms = open(TARGET).comms) {
  const destination: CommsDestination = {
    effectClass: "owner_notice",
    connectorInstanceId: TARGET.bindingId,
    targetRef: TARGET.targetRef,
    audience: TARGET.recipient,
    reach: "project_inert",
    shipping: false,
    triggersExecutor: "no",
    factsRevision: "facts-1",
    checkedAt: "2026-01-01T00:00:00.000Z",
  };
  const notice: CommsNotice<CliBody> = {
    recipient: TARGET.recipient,
    noticeKey: "notice-1",
    entryId: "entry-1",
    entryRevision: "rev-1",
    body: envelope(text("Build failed")),
    plain: "Build failed",
    ...change,
  };
  return comms.render(destination, notice, labels);
}

function rendered(...args: Parameters<typeof render>) {
  const result = render(...args);
  return result.ok ? result.value : assert.fail(`render refused: ${result.error.reason}`);
}

/** A rendered notice and the operation that sends it. */
function pinned() {
  const notice = rendered();
  const { noticeKey, entryId, entryRevision, digest: renderDigest } = notice;
  const identity = { target: TARGET, noticeKey, stepKey: "step-1", entryId, entryRevision };
  const operation: CommsOperation = { ...identity, inputDigest: hex("a"), renderDigest };
  return { notice, operation };
}

function reason(result: ReturnType<typeof render>): string {
  return result.ok ? assert.fail("expected a refusal") : result.error.reason;
}

function project(id: string): ProjectId {
  return validateProjectId(id) ? id : assert.fail(`invalid project ${id}`);
}

const hex = (digit: string) => `sha256:${digit.repeat(64)}` as const;

/** A pending approval of entry-1 at rev-1, with one piece of evidence. */
function approval(change: Partial<ApprovalView> = {}, evidenceProject = "project-1"): DeskBody {
  const step = {
    operationKey: "op-1",
    stepId: "step-1",
    action: "tracker.comment.create",
    targetRef: { system: "vcs", object: "acme/widget#42", revision: "0".repeat(40) },
    audience: hex("6"),
    finalRepresentationDigest: hex("7"),
    artifactRevision: "1".repeat(40),
    evidenceDigest: hex("1"),
    conditions: [{ variant: "approver_is_not_author" as const }],
    maximumInvocations: 1 as const,
  };
  const scope = {
    approvalId: "approval-1",
    kind: "gate" as const,
    actorRef: { kind: "run" as const, actorId: "run-1", instanceId: "instance-1" },
    approverEligibilityRef: "eligibility-1",
    policyRevision: "policy-1",
    riskTier: "T3" as const,
    evidenceDigest: hex("1"),
    evidenceRefs: ["evidence-1"],
    steps: [{ ...step, stepScopeDigest: stepScopeDigest(step) }],
  };
  const ref = {
    projectId: project(evidenceProject),
    kind: "diff",
    id: "diff-1",
    schemaId: "urn:factory:common:Ref:1",
    labels: PRIVATE,
    provenanceRef: "prov-diff",
  };
  const body: DeskBody = {
    variant: "approval",
    view: {
      projectId: project("project-1"),
      entryId: "entry-1",
      revision: "rev-1",
      scope: { ...scope, scopeDigest: approvalScopeDigest(scope) },
      state: "pending",
      bundle: { operationKey: "op-1", labels: PRIVATE, items: [{ variant: "diff", digest: hex("3"), ref }] },
      title: "Merge pull request 42",
      consequences: { approve: "Merges it", deny: "Closes it" },
      stepUpRequired: true,
      actions: [],
      labels: PRIVATE,
      provenanceRef: "prov-view",
      disclosureScopeRef: "scope-1",
      ...change,
    },
  };
  assert.ok(validateDeskBody(body), JSON.stringify(validateDeskBody.errors));
  return body;
}

describe("connector-comms-cli", () => {
  // Why: a malformed identifier would end up in every reference; the message must not repeat it, as it may be a paste.
  test("refuses a malformed target without repeating it", () => {
    for (const field of ["projectId", "bindingId", "bindingRevision", "targetRef", "recipient"] as const) {
      assert.throws(
        () => cliComms({ target: { ...TARGET, [field]: "bad value" }, observe: () => assert.fail("not called") }),
        (error) => error instanceof RangeError && error.message.includes(field) && !error.message.includes("bad value"),
      );
    }
  });

  // Why: policy refuses a connector whose declaration does not fit the contract, and callers fall back to plain text
  // only where a flag is false.
  test("declares a pull-only channel with a declaration the contract accepts", () => {
    const { effect, ...channel } = open(TARGET).comms.capabilities();
    assert.deepEqual(channel, {
      port: "comms",
      connectorId: "connector-comms-cli",
      buttons: false,
      threads: false,
      richContent: false,
      push: false,
      maxBytes: 1_048_576,
    });
    assert.ok(validateEffectDeclaration(effect), JSON.stringify(validateEffectDeclaration.errors));
    // Without recipient_egress here, policy would not notice that the fact is missing.
    assert.deepEqual(effect.live_facts, ["audience", "recipient_egress", "triggers_executor"]);
    assert.equal(effect.absenceAuthoritativeAfter, "never");
  });

  // Why: a terminal runs escape sequences and may open links, so the marker is built from identifiers alone.
  test("renders one fixed marker, whatever the text holds", () => {
    const hostile = "\u001b]52;c;cHdu\u0007 \u202e https://evil.example/track.png";
    const { bytes, contentType } = rendered({ body: envelope(text(hostile), PRIVATE), plain: hostile }, PRIVATE);
    assert.equal(Buffer.from(bytes).toString(), '{"entryId":"entry-1","revision":"rev-1"}');
    assert.equal(contentType, "application/json");
  });

  // Why: an approval shows evidence from elsewhere; who made it, and that it is private, must survive the notice.
  test("carries the labels and provenance of an approval and its evidence", () => {
    const { labels, provenanceRefs } = rendered({ body: envelope(approval(), PRIVATE) });
    assert.deepEqual(labels, PRIVATE);
    assert.deepEqual(provenanceRefs, ["prov-body", "prov-diff", "prov-view"]);
    assert.equal(reason(render({ body: envelope(approval(), CLEAN) })), "content_rule_violation");
  });

  // Why: approving what another project or another revision shows would grant something the owner never saw.
  test("refuses an approval of another project, entry or revision", () => {
    for (const foreign of [approval({ projectId: project("project-2") }), approval({}, "project-2")])
      assert.equal(reason(render({ body: envelope(foreign, PRIVATE) })), "content_rule_violation");
    for (const other of [approval({ entryId: "entry-2" }), approval({ revision: "rev-2" })])
      assert.equal(reason(render({ body: envelope(other, PRIVATE) })), "approval_of_another_entry");
  });

  // Why: each of these passes the types but not the contract, and rendering it would vouch for it.
  test("refuses content the contract does not accept", () => {
    const question: DeskBody = {
      variant: "question",
      askId: "ask-1",
      pipelineId: "pipeline-1",
      messageId: "message-1",
      text: "Which one?",
      options: [{ optionId: "o2", label: "Second", recommended: false }],
      allowText: false,
      searchedRefs: [],
    };
    const ref = {
      projectId: project("project-1"),
      kind: "desk_body",
      id: "body-1",
      schemaId: "urn:factory:human-desk:DeskBody:1",
      labels: CLEAN,
      provenanceRef: "prov-ref",
    };
    const extra = Object.assign({ note: "extra" }, CLEAN);
    const cyclic: CliBody = envelope(text("x"));
    Object.assign(cyclic.value, { extra: cyclic.value });
    const cases: readonly (readonly [string, ReturnType<typeof render>])[] = [
      ["content_rule_violation", render({ body: envelope(question) })],
      ["invalid_body", render({ body: envelope(text("")) })],
      ["invalid_body", render({ body: { ...envelope(text("x")), value: { variant: "ref", ref } } })],
      ["invalid_body", render({ body: Object.assign(envelope(text("x")), { schemaId: "urn:factory:common:Ref:1" }) })],
      ["invalid_body", render({ body: { ...envelope(text("x")), disclosureScopeRef: "bad value" } })],
      ["invalid_body", render({ body: { ...envelope(text("x")), released: "bad value" } })],
      ["invalid_body", render({ body: Object.assign(envelope(text("x")), { extra: true }) })],
      ["invalid_body", render({ body: cyclic })],
      ["invalid_labels", render({ body: envelope(text("x"), extra) })],
      ["invalid_labels", render({}, extra)],
      ["invalid_notice", render({ body: envelope(text("x"), CLEAN, "bad value") })],
      ["invalid_notice", render({ entryId: "bad value" })],
      ["invalid_plain_text", render({ plain: "" })],
      ["invalid_plain_text", render({ plain: "\ud800" })],
    ];
    for (const [expected, result] of cases) assert.equal(reason(result), expected);
  });

  // Why: the broker stores these answers as contract values; one that does not fit would be lost, or worse, trusted.
  test("answers a probe with contract values, and never repeats a malformed observation", async () => {
    const { comms } = open(TARGET);
    const { operation } = pinned();
    const seen = { status: "present", operation, evidenceRef: "evidence-1" } as const;
    const results = [
      seen,
      { ...seen, operation: { ...operation, stepKey: "step-2" } },
      { status: "missing", observedAt: OBSERVED_AT, evidenceRef: "evidence-1" },
    ] as const;
    for (const observation of results) assert.ok(validateProbeResult(await comms.probe(operation, observation)));
    const malformed = [
      { ...seen, evidenceRef: "bad value" },
      { status: "missing", observedAt: "yesterday", evidenceRef: "evidence-1" },
      { status: "unreadable", code: "bad value", retryable: true },
      Object.assign({ ...seen }, { status: "guessed" }),
    ] as const;
    for (const observation of malformed) {
      const outcome = await comms.probe(operation, observation);
      assert.ok(validateProbeFailure(outcome));
      assert.deepEqual(outcome, { code: "invalid_observation", retryable: false });
    }
  });

  // Why: a failed read that also carries fields of a success must stay a failure, or it ends the delivery for good.
  test("never turns an unreadable observation into a match", async () => {
    const { operation } = pinned();
    const failure = { code: "READ_DENIED", retryable: true };
    const stale = { variant: "present_matching", targetRef: "stale", evidenceRef: "evidence-1" };
    const observation = Object.assign({ status: "unreadable" as const, ...failure }, stale);
    assert.deepEqual(await open(TARGET).comms.probe(operation, observation), failure);
  });

  // Why: the caller stores the render before it sends, and a database returns bytes as a Buffer. The step key exists
  // only in the operation, so nothing rendered earlier has checked it.
  test("sends a render that was stored and read back, but not under a malformed step key", async () => {
    const { notice, operation } = pinned();
    const stored = { ...structuredClone(notice), bytes: Buffer.from(notice.bytes) };
    const { comms } = open(TARGET);
    assert.ok((await comms.send(operation, stored)).ok);
    const refused = await comms.send({ ...operation, stepKey: "bad value" }, stored);
    assert.equal(refused.ok ? "ok" : refused.error.reason, "invalid_operation");
  });

  // Why: a record may keep a field behind a getter or carry one the port does not declare. Neither may hide a
  // difference or make one.
  test("compares and names an operation by its declared fields alone", async () => {
    const { notice, operation } = pinned();
    const { comms } = open(TARGET);
    const hiding = (change: Partial<CommsOperation>): CommsOperation => {
      const { stepKey, entryRevision, ...rest } = { ...operation, ...change };
      class Stored {
        get stepKey() {
          return stepKey;
        }
        get entryRevision() {
          return entryRevision;
        }
      }
      return Object.assign(new Stored(), rest);
    };
    const reference = async (op: CommsOperation) => {
      const sent = await comms.send(op, notice);
      return sent.ok ? sent.value.deliveryRef : assert.fail(sent.error.reason);
    };
    const first = await reference(operation);
    assert.equal(await reference(Object.assign({ attempt: 1 }, operation)), first);
    assert.equal(await reference(hiding({})), first);
    assert.notEqual(await reference(hiding({ stepKey: "step-2" })), first);
    const other = {
      status: "present",
      operation: hiding({ entryRevision: "rev-2" }),
      evidenceRef: "evidence-1",
    } as const;
    const outcome = await comms.probe(hiding({}), other);
    assert.equal("variant" in outcome && outcome.variant, "present_conflicting");
  });

  // Why: the caller owns its records and may reuse them while the binding is being read; what was checked must be
  // what is answered for.
  test("answers for the operation as it was when the call began", async () => {
    const { notice, operation } = pinned();
    const { comms } = open(TARGET);
    const reused = { ...operation, target: { ...TARGET } };
    const sending = comms.send(reused, notice);
    reused.stepKey = "step-2";
    assert.deepEqual(await sending, await comms.send(operation, notice));
    const found = { ...operation, stepKey: "step-2" };
    const probing = comms.probe(operation, { status: "present", operation: found, evidenceRef: "evidence-1" });
    found.stepKey = operation.stepKey;
    const outcome = await probing;
    assert.equal("variant" in outcome && outcome.variant, "present_conflicting");
  });

  // Why: the connector is bound to one project for life. A caller holding its target could move it to another,
  // and a login stored beside a binding would leave with every notice.
  test("hands out neither its own target nor anything stored beside it", async () => {
    const login = { login: CREDENTIAL };
    const facts = { ...SAFE_FACTS, triggers_executor: [{ ...PATH, ...login }] };
    const comms = cliComms({
      target: { ...TARGET, ...login },
      observe: async () => ({ enabled: true, target: { ...TARGET, ...login }, facts }),
    });
    const { target } = rendered({}, CLEAN, comms);
    assert.deepEqual(target, TARGET);
    Object.assign(target, { projectId: "project-2" });
    assert.deepEqual(rendered({}, CLEAN, comms).target, TARGET);
    assert.deepEqual(await comms.liveFacts(TARGET), {
      ok: true,
      value: { ...SAFE_FACTS, triggers_executor: [PATH] },
    });
  });

  // Why: only a complete, well-formed answer proves a binding safe; an unexpected fact may be the one that is not.
  test("refuses facts that are missing, malformed or unexpected", async () => {
    const { notice, operation } = pinned();
    const changes = [
      ...[{}, false, "", undefined, null, [null], { length: 0 }].map((paths) => ({ triggers_executor: paths })),
      ...["destination", "audience", "recipient_egress"].map((fact) => ({ [fact]: undefined })),
      { integrations: "unknown" },
      { reach: "outside" },
      { login: CREDENTIAL },
    ];
    for (const change of changes) {
      const facts: CommsLiveFacts = Object.assign({ ...SAFE_FACTS }, change);
      const comms = cliComms({ target: TARGET, observe: async () => ({ enabled: true, target: TARGET, facts }) });
      for (const result of [await comms.liveFacts(TARGET), await comms.send(operation, notice)])
        assert.equal(result.ok ? "ok" : result.error.reason, "facts_malformed", JSON.stringify(change));
    }
  });
});
