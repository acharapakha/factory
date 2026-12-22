// Black-box tests for `connector-comms-cli` through its entry point, exercising the full
// `ports/comms` conformance suite and CLI-specific contract, marker, label and crash invariants.

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  CLI_CONNECTOR_ID,
  CLI_MARKER_CONTENT_TYPE,
  CLI_MAX_PLAIN_BYTES,
  CLI_RENDERER_REVISION,
  type CliCommsBindingState,
  type CliCommsOptions,
  type CliSendInterceptOutcome,
  cliComms,
  cliDeliveryRef,
} from "@acharapakha/factory-connector-comms-cli";
import {
  type ApprovalView,
  checkRules,
  type DeskBody,
  type Destination,
  type Instructions,
  type Labels,
  type ProjectId,
  validateDestination,
  validateEffectDeclaration,
  validateLabels,
  validateProbeFailure,
  validateProbeResult,
  validateProjectId,
} from "@acharapakha/factory-contracts";
import {
  approvalScopeDigest,
  canonicalJson,
  digestBytes,
  stepScopeDigest,
} from "@acharapakha/factory-contracts/digest";
import type { CommsNotice, CommsTarget } from "@acharapakha/factory-ports/comms";
import {
  type CommsLiveFactFault,
  type CommsSendFault,
  type ConformanceBindingHandle,
  type ConformanceComms,
  commsConformance,
} from "@acharapakha/factory-ports/comms/conformance";

const SAMPLE_INSTRUCTIONS: Instructions = {
  goal: "Enroll local hardware step-up token",
  whyHuman: "Only the project owner holds the physical security key",
  removal: "Replaced when platform hardware attestation lands",
  environment: { kind: "host_terminal", workingDirectory: "/workspace" },
  actions: [{ variant: "command", text: "factory stepup enroll" }],
  success: ["Command prints enrollment verified"],
  failureModes: [{ symptom: "No device detected", meaning: "Key not inserted", next: "Insert key and rerun" }],
  reportBack: "Submit done or failed with the printed check code",
  missing: [],
  agentReason: "Physical security key touch cannot be performed by an agent",
};

function makeCliHandle(target: CommsTarget): ConformanceBindingHandle<DeskBody> {
  let enabled = true;
  let nextLiveFactFault: CommsLiveFactFault | undefined;
  let nextSendFault: CommsSendFault | undefined;

  const readBindingState = (): CliCommsBindingState => {
    const fault = nextLiveFactFault;
    nextLiveFactFault = undefined;

    let destination: CliCommsBindingState["destination"] = "inside";
    let audience: CliCommsBindingState["audience"] = "project";
    let triggersExecutor: CliCommsBindingState["triggersExecutor"] = [];

    if (fault === "destination_timeout") destination = "unknown";
    if (fault === "audience_timeout") audience = "unknown";
    if (fault === "executor_timeout") triggersExecutor = "unknown";
    if (fault === "outside_boundary") destination = "outside";
    if (fault === "wider_audience") audience = "wider";

    return {
      enabled,
      bindingRevision: target.bindingRevision,
      ownerId: target.recipient,
      destination,
      audience,
      triggersExecutor,
    };
  };

  const onSend = (): CliSendInterceptOutcome => {
    const fault = nextSendFault;
    nextSendFault = undefined;
    if (fault === "disable_during_send") {
      enabled = false;
      return "unavailable";
    }
    if (fault === "lost_ack") {
      return "uncertain";
    }
    return "ok";
  };

  const openInstance = () =>
    cliComms({
      projectId: target.projectId,
      bindingId: target.bindingId,
      bindingRevision: target.bindingRevision,
      targetRef: target.targetRef,
      ownerId: target.recipient,
      readBindingState,
      onSend,
    });

  return {
    comms: openInstance(),
    target,
    setEnabled: (next) => {
      enabled = next;
    },
    injectNextLiveFactFault: (fault) => {
      nextLiveFactFault = fault;
    },
    injectNextSendFault: (fault) => {
      nextSendFault = fault;
    },
    reopen: openInstance,
  };
}

async function openCliConformance(): Promise<ConformanceComms<DeskBody>> {
  const primary: CommsTarget = {
    projectId: "proj-cli-1",
    bindingId: "bind-cli-primary",
    bindingRevision: "brev-1",
    targetRef: "cli:proj-cli-1:bind-cli-primary",
    recipient: "owner-cli-1",
  };
  const secondary: CommsTarget = {
    projectId: "proj-cli-1",
    bindingId: "bind-cli-secondary",
    bindingRevision: "brev-1",
    targetRef: "cli:proj-cli-1:bind-cli-secondary",
    recipient: "owner-cli-1",
  };
  const replacement: CommsTarget = {
    projectId: "proj-cli-1",
    bindingId: "bind-cli-primary",
    bindingRevision: "brev-2",
    targetRef: "cli:proj-cli-1:bind-cli-primary",
    recipient: "owner-cli-1",
  };

  return {
    primary: makeCliHandle(primary),
    secondary: makeCliHandle(secondary),
    replacement: makeCliHandle(replacement),
    canarySecrets: ["CLI_SECRET_CANARY_TOKEN_8812", "CLI_HANDOVER_PRIVATE_NOTE_7741"],
    makeStructuredNotice: (title, text): DeskBody => ({
      variant: "notice",
      level: "notify",
      title,
      text,
      causeRef: "cause-cli-1",
    }),
    makeStructuredHandover: (stepId, noticeSeq, summaryPlain): DeskBody => ({
      variant: "human_step",
      stepId,
      noticeSeq,
      state: "with_human",
      instructions: SAMPLE_INSTRUCTIONS,
      plain: summaryPlain,
    }),
  };
}

commsConformance("connector-comms-cli", openCliConformance);

function defaultOptions(overrides: Partial<CliCommsOptions> = {}): CliCommsOptions {
  return {
    projectId: "proj-1",
    bindingId: "bind-1",
    bindingRevision: "brev-1",
    targetRef: "cli:proj-1:bind-1",
    ownerId: "owner-1",
    ...overrides,
  };
}

function validDestination(overrides: Partial<Destination> = {}): Destination {
  return {
    effectClass: "owner_notice",
    connectorInstanceId: "bind-1",
    targetRef: "cli:proj-1:bind-1",
    audience: "owner-1",
    reach: "project_inert",
    shipping: false,
    triggersExecutor: "no",
    factsRevision: "facts-1",
    checkedAt: "2026-12-22T12:00:00.000Z",
    ...overrides,
  };
}

function brandProjectId(value: string): ProjectId {
  if (!validateProjectId(value)) {
    assert.fail(`invalid ProjectId fixture: ${value}`);
  }
  return value;
}

function makeApprovalView(entryId: string, revision: string): ApprovalView {
  const projectId = brandProjectId("proj-1");
  const baseSha = "0".repeat(40);
  const headSha = "1".repeat(40);
  const stepWithoutDigest = {
    operationKey: "op-ship-1",
    stepId: "step-merge-1",
    action: "vcs.pull_request.merge",
    targetRef: { system: "vcs", object: "acme/widget#42", revision: baseSha },
    audience: `sha256:${"6".repeat(64)}` as const,
    finalRepresentationDigest: `sha256:${"7".repeat(64)}` as const,
    artifactRevision: headSha,
    evidenceDigest: `sha256:${"1".repeat(64)}` as const,
    conditions: [
      { variant: "base_precondition" as const, parameters: { base: baseSha } },
      { variant: "ci_green" as const, parameters: { head: headSha } },
      { variant: "approver_is_not_author" as const },
    ],
    maximumInvocations: 1 as const,
  };
  const computedStepDigest = stepScopeDigest(stepWithoutDigest);
  const scopeWithoutDigest = {
    approvalId: "ap-1",
    kind: "gate" as const,
    actorRef: { kind: "run" as const, actorId: "run-1", instanceId: "inst-1" },
    approverEligibilityRef: "elig-owner-1",
    policyRevision: "pol-1",
    riskTier: "T3" as const,
    evidenceDigest: `sha256:${"1".repeat(64)}` as const,
    evidenceRefs: ["ev-bundle-1"],
    steps: [{ ...stepWithoutDigest, stepScopeDigest: computedStepDigest }],
  };
  const scopeDigest = approvalScopeDigest(scopeWithoutDigest);
  const sharedLabels: Labels = {
    untrusted: true,
    sensitive: true,
    uSources: ["u-pr-diff"],
    sSources: ["s-private-repo"],
  };

  return {
    projectId,
    entryId,
    revision,
    scope: { ...scopeWithoutDigest, scopeDigest },
    state: "pending",
    bundle: {
      operationKey: "op-ship-1",
      labels: sharedLabels,
      items: [
        {
          variant: "diff",
          digest: `sha256:${"3".repeat(64)}`,
          ref: {
            projectId,
            kind: "diff",
            id: "art-diff-1",
            schemaId: "urn:factory:common:Ref:1",
            labels: sharedLabels,
            provenanceRef: "prov-diff-1",
          },
        },
      ],
    },
    title: "Approve ship gate for widget",
    consequences: {
      approve: "Merges pull request 42 to main",
      deny: "Closes the gate and halts shipping",
    },
    stepUpRequired: true,
    actions: [
      {
        operationId: "IssueApprovalChallenge",
        targetId: "ap-1",
        expectedDigest: scopeDigest,
        stepUpRequired: true,
      },
      {
        operationId: "SubmitApprovalDecision",
        targetId: "ap-1",
        expectedDigest: scopeDigest,
        stepUpRequired: true,
      },
    ],
    labels: sharedLabels,
    provenanceRef: "prov-ap-view",
    disclosureScopeRef: "scope-owner-1",
  };
}

describe("connector-comms-cli", () => {
  // Why: malformed project, binding or owner identifiers could collide across scopes or corrupt canonical marker inputs.
  test("cliComms and cliDeliveryRef refuse malformed identifiers with a value-free RangeError", () => {
    for (const field of ["projectId", "bindingId", "bindingRevision", "targetRef", "ownerId"] as const) {
      const secret = `bad value/${field}-secret`;
      assert.throws(
        () => cliComms(defaultOptions({ [field]: secret })),
        (err: unknown) => err instanceof RangeError && !err.message.includes(secret),
      );
    }
    assert.throws(
      () =>
        cliDeliveryRef({
          projectId: "proj-1",
          bindingId: "bind-1",
          bindingRevision: "brev-1",
          entryId: "bad/slash",
          revision: "rev-1",
        }),
      RangeError,
    );
  });

  // Why: the broker validates every connector's effect manifest against the security schema before admitting dispatches.
  test("capabilities declare all native flags false, 1 MiB plain limit and a schema-valid EffectDeclaration", () => {
    const comms = cliComms(defaultOptions());
    const caps = comms.capabilities();
    assert.equal(caps.port, "comms");
    assert.equal(caps.connectorId, CLI_CONNECTOR_ID);
    assert.equal(caps.buttons, false);
    assert.equal(caps.threads, false);
    assert.equal(caps.richContent, false);
    assert.equal(caps.push, false);
    assert.equal(caps.maxBytes, CLI_MAX_PLAIN_BYTES);
    assert.equal(caps.maxBytes, 1_048_576);
    assert.equal(
      validateEffectDeclaration(caps.effect),
      true,
      `invalid EffectDeclaration: ${JSON.stringify(validateEffectDeclaration.errors)}`,
    );
  });

  // Why: automatic CLI markers must stay strictly content-free canonical {entryId,revision} JSON, never carrying terminal escapes, links or user text.
  test("render outputs only canonical UTF-8 {entryId,revision} bytes and strips untrusted text, escapes and URLs", () => {
    const comms = cliComms(defaultOptions());
    const dest = validDestination();
    assert.equal(validateDestination(dest), true);

    const hostileText = "\u001b]52;c;cHdu\u0007 \u001b[31mRED\u001b[0m \u202eRTL https://evil.example/track.png";
    const questionBody: DeskBody = {
      variant: "question",
      askId: "ask-1",
      pipelineId: "pipe-1",
      messageId: "msg-1",
      text: `Choose rollout target ${hostileText}`,
      options: [
        { optionId: "o1", label: "Canary", recommended: true },
        { optionId: "o2", label: "Abort", recommended: false },
      ],
      allowText: true,
      searchedRefs: ["ev-1"],
    };

    const notice: CommsNotice<DeskBody> = {
      recipient: "owner-1",
      noticeKey: "ask-1:open",
      entryId: "entry-q-9",
      revision: "rev-q-3",
      body: {
        schemaId: "urn:factory:human-desk:DeskBody:1",
        value: {
          variant: "inline",
          data: {
            structured: questionBody,
            plain: `Plain fallback with ${hostileText}`,
          },
        },
        labels: {
          untrusted: true,
          sensitive: true,
          uSources: ["u-agent-ask"],
          sSources: ["s-project-env"],
        },
        provenanceRef: "prov-ask-1",
        disclosureScopeRef: "scope-owner-1",
      },
    };
    const callerLabels: Labels = {
      untrusted: false,
      sensitive: true,
      uSources: [],
      sSources: ["s-caller-extra"],
    };

    const rendered = comms.render(dest, notice, callerLabels);
    assert.equal(rendered.ok, true);
    if (!rendered.ok) return;

    const expectedJson = canonicalJson({ entryId: "entry-q-9", revision: "rev-q-3" });
    assert.equal(expectedJson, '{"entryId":"entry-q-9","revision":"rev-q-3"}');
    assert.equal(Buffer.from(rendered.value.bytes).toString("utf8"), expectedJson);
    assert.equal(rendered.value.contentType, CLI_MARKER_CONTENT_TYPE);
    assert.equal(rendered.value.rendererRevision, CLI_RENDERER_REVISION);
    assert.equal(rendered.value.digest, digestBytes(Buffer.from(expectedJson, "utf8")));
    assert.equal(validateLabels(rendered.value.labels), true);
    assert.deepEqual(checkRules(rendered.value.labels, { schemaId: "urn:factory:common:Labels:1" }), []);
    assert.deepEqual(rendered.value.labels, {
      untrusted: true,
      sensitive: true,
      uSources: ["u-agent-ask"],
      sSources: ["s-caller-extra", "s-project-env"],
    });
    assert.deepEqual(rendered.value.provenanceRefs, ["prov-ask-1"]);
  });

  // Why: nested approval evidence carries its own labels and provenance, and desk cross-field rules guard option ordering and approval bindings.
  test("render preserves nested approval labels and provenance, and refuses dropped envelope labels or invalid DeskBody rules", () => {
    const comms = cliComms(defaultOptions());
    const dest = validDestination();
    const approvalView = makeApprovalView("entry-ap-1", "rev-ap-1");
    const approvalBody: DeskBody = { variant: "approval", view: approvalView };

    const validNotice: CommsNotice<DeskBody> = {
      recipient: "owner-1",
      noticeKey: "ap-1:open",
      entryId: "entry-ap-1",
      revision: "rev-ap-1",
      body: {
        schemaId: "urn:factory:human-desk:DeskBody:1",
        value: {
          variant: "inline",
          data: {
            structured: approvalBody,
            plain: "Approve ship gate for widget in project inbox.",
          },
        },
        labels: {
          untrusted: true,
          sensitive: true,
          uSources: ["u-pr-diff"],
          sSources: ["s-private-repo"],
        },
        provenanceRef: "prov-ap-entry",
        disclosureScopeRef: "scope-owner-1",
      },
    };
    const cleanCallerLabels: Labels = { untrusted: false, sensitive: false, uSources: [], sSources: [] };
    const okRendered = comms.render(dest, validNotice, cleanCallerLabels);
    assert.equal(okRendered.ok, true);
    if (okRendered.ok) {
      assert.deepEqual(okRendered.value.labels, {
        untrusted: true,
        sensitive: true,
        uSources: ["u-pr-diff"],
        sSources: ["s-private-repo"],
      });
      assert.deepEqual(okRendered.value.provenanceRefs, ["prov-ap-entry", "prov-ap-view", "prov-diff-1"]);
    }

    // Envelope labels that drop nested bundle labels must fail closed as conflict.
    const droppedEnvelope: CommsNotice<DeskBody> = {
      ...validNotice,
      body: {
        ...validNotice.body,
        labels: { untrusted: false, sensitive: false, uSources: [], sSources: [] },
      },
    };
    const droppedResult = comms.render(dest, droppedEnvelope, cleanCallerLabels);
    assert.equal(droppedResult.ok, false);
    if (!droppedResult.ok) assert.equal(droppedResult.error.kind, "conflict");

    // DeskBody breaking desk-option-order (o2 at position 0) must fail closed as unsupported.
    const misorderedQuestion: DeskBody = {
      variant: "question",
      askId: "ask-bad",
      pipelineId: "pipe-1",
      messageId: "msg-bad",
      text: "Invalid option ordering",
      options: [{ optionId: "o2", label: "Wrong first ID", recommended: false }],
      allowText: false,
      searchedRefs: [],
    };
    const badBodyNotice: CommsNotice<DeskBody> = {
      ...validNotice,
      body: {
        ...validNotice.body,
        value: { variant: "inline", data: { structured: misorderedQuestion, plain: "Fallback" } },
      },
    };
    const badBodyResult = comms.render(dest, badBodyNotice, validNotice.body.labels);
    assert.equal(badBodyResult.ok, false);
    if (!badBodyResult.ok) assert.equal(badBodyResult.error.kind, "unsupported");

    // A cyclic reference inside an adversarial runtime value fails closed with a typed result instead of throwing.
    const cyclicNotice: CommsNotice<DeskBody> = {
      ...validNotice,
      body: {
        ...validNotice.body,
        value: {
          variant: "inline",
          data: {
            structured: {
              variant: "notice",
              level: "notify",
              title: "Notice",
              text: "Body",
              causeRef: "cause-1",
            },
            plain: "Notice: Body",
          },
        },
      },
    };
    Reflect.set(cyclicNotice.body.value, "cycle", cyclicNotice.body.value);
    const cyclicResult = comms.render(dest, cyclicNotice, validNotice.body.labels);
    assert.equal(cyclicResult.ok, false);
  });

  // Why: broker reconciliation consumes ProbeResult and ProbeFailure through the generated contracts validators, including after worker restarts.
  test("send and probe emit contract-valid ProbeResult and ProbeFailure values and reconcile deterministically across restarts", async () => {
    const opts = defaultOptions();
    const firstInstance = cliComms(opts);
    const dest = validDestination();
    const labels: Labels = { untrusted: false, sensitive: false, uSources: [], sSources: [] };
    const notice: CommsNotice<DeskBody> = {
      recipient: "owner-1",
      noticeKey: "notice-det-1",
      entryId: "entry-det-1",
      revision: "rev-det-1",
      body: {
        schemaId: "urn:factory:human-desk:DeskBody:1",
        value: {
          variant: "inline",
          data: {
            structured: {
              variant: "notice",
              level: "badge",
              title: "Check completed",
              text: "All verification steps succeeded.",
              causeRef: "cause-det-1",
            },
            plain: "Check completed: All verification steps succeeded.",
          },
        },
        labels,
        provenanceRef: "prov-det-1",
        disclosureScopeRef: "scope-owner-1",
      },
    };

    const rendered = firstInstance.render(dest, notice, labels);
    assert.equal(rendered.ok, true);
    if (!rendered.ok) return;

    const inputDigest = `sha256:${"a".repeat(64)}` as const;
    const sent = await firstInstance.send({
      recipient: "owner-1",
      noticeKey: "notice-det-1",
      stepKey: "step-det-1",
      rendered: rendered.value,
      inputDigest,
    });
    assert.equal(sent.ok, true);
    if (!sent.ok) return;

    const expectedDeliveryRef = cliDeliveryRef({
      projectId: "proj-1",
      bindingId: "bind-1",
      bindingRevision: "brev-1",
      entryId: "entry-det-1",
      revision: "rev-det-1",
    });
    assert.equal(sent.value.deliveryRef, expectedDeliveryRef);

    // Brand-new instance (cold memory after restart) reconciles every probe variant with schema-valid outputs.
    const restarted = cliComms(opts);

    const matchOutcome = await restarted.probe({
      recipient: "owner-1",
      noticeKey: "notice-det-1",
      stepKey: "step-det-1",
      inputDigest,
      observation: {
        status: "present",
        bindingId: "bind-1",
        bindingRevision: "brev-1",
        targetRef: "cli:proj-1:bind-1",
        recipient: "owner-1",
        noticeKey: "notice-det-1",
        stepKey: "step-det-1",
        entryId: "entry-det-1",
        revision: "rev-det-1",
        renderDigest: rendered.value.digest,
        inputDigest,
        observedAt: "2026-12-22T12:30:00.000Z",
        evidenceRef: "ev-det-1",
      },
    });
    assert.equal(validateProbeResult(matchOutcome), true);
    assert.deepEqual(matchOutcome, {
      variant: "present_matching",
      targetRef: expectedDeliveryRef,
      evidenceRef: "ev-det-1",
    });

    const conflictOutcome = await restarted.probe({
      recipient: "owner-1",
      noticeKey: "notice-det-1",
      stepKey: "step-det-1",
      inputDigest,
      observation: {
        status: "present",
        bindingId: "bind-1",
        bindingRevision: "brev-1",
        targetRef: "cli:proj-1:bind-1",
        recipient: "owner-1",
        noticeKey: "notice-det-1",
        stepKey: "step-det-1",
        entryId: "entry-det-1",
        revision: "rev-det-2",
        renderDigest: rendered.value.digest,
        inputDigest,
        observedAt: "2026-12-22T12:31:00.000Z",
        evidenceRef: "ev-det-2",
        differenceRef: "diff-det-2",
      },
    });
    assert.equal(validateProbeResult(conflictOutcome), true);
    assert.deepEqual(conflictOutcome, {
      variant: "present_conflicting",
      targetRef: cliDeliveryRef({
        projectId: "proj-1",
        bindingId: "bind-1",
        bindingRevision: "brev-1",
        entryId: "entry-det-1",
        revision: "rev-det-2",
      }),
      differenceRef: "diff-det-2",
    });

    const absentOutcome = await restarted.probe({
      recipient: "owner-1",
      noticeKey: "notice-det-1",
      stepKey: "step-det-1",
      inputDigest,
      observation: {
        status: "missing",
        observedAt: "2026-12-22T12:32:00.000Z",
        evidenceRef: "ev-det-missing",
      },
    });
    assert.equal(validateProbeResult(absentOutcome), true);
    assert.deepEqual(absentOutcome, {
      variant: "absent",
      authoritative: false,
      observedAt: "2026-12-22T12:32:00.000Z",
      evidenceRef: "ev-det-missing",
    });

    const failOutcome = await restarted.probe({
      recipient: "owner-1",
      noticeKey: "notice-det-1",
      stepKey: "step-det-1",
      inputDigest,
      observation: {
        status: "unreadable",
        code: "READ_DENIED",
        retryable: false,
      },
    });
    assert.equal(validateProbeFailure(failOutcome), true);
    assert.deepEqual(failOutcome, {
      code: "READ_DENIED",
      retryable: false,
    });
  });
});
