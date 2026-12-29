import { describe, expect, it } from "bun:test";
import type { Delivery, Fence, LogicalTurn, StagedRequest } from "@acharapakha/factory-contracts";
import { validateAttemptId, validateStagedRequest } from "@acharapakha/factory-contracts";
import * as channel from "../src/index.ts";
import { assignmentId, projectId, runId, turnSeq } from "./ids.ts";

const turn: LogicalTurn = {
  projectId: projectId("project"),
  assignmentId: assignmentId("sender"),
  logicalTurnSeq: turnSeq(1),
};
const pipelineId = "pipeline";
const recipient = assignmentId("recipient");
const run = runId("run");
const attempt = "attempt";
if (!validateAttemptId(attempt)) throw new Error("invalid fixture attempt");
const fence: Fence = { runId: run, attemptId: attempt, generation: 1 };
const successor = runId("successor");
const scope = { projectId: turn.projectId, pipelineId };
const roster = [
  { ...scope, assignmentId: recipient, runId: run, role: "researcher", eligible: true },
  {
    ...scope,
    projectId: projectId("foreign"),
    assignmentId: recipient,
    runId: run,
    role: "researcher",
    eligible: true,
  },
];
const held: Delivery = {
  projectId: scope.projectId,
  deliveryId: "delivery",
  messageId: "question",
  recipientAssignmentId: recipient,
  resolvedRunId: run,
  state: "held",
  redirectDisposition: "hold",
  successorChain: [],
  possibly_seen: true,
};
const staged = {
  requestIdentity: { logicalTurn: turn, publicationSlot: 1 },
  inputDigest: `sha256:${"a".repeat(64)}`,
  proposalRef: "proposal",
  state: "staged",
  originatingFence: fence,
  adoptedFences: [],
};
if (!validateStagedRequest(staged)) throw new Error("invalid staged fixture");
const request: StagedRequest = staged;
const nextAttempt = "next";
if (!validateAttemptId(nextAttempt)) throw new Error("invalid successor attempt");
const nextFence: Fence = { runId: successor, attemptId: nextAttempt, generation: 1 };

const review = { baseRevision: "initial", reviewedThrough: 1 };
const history = {
  initialRevision: "initial",
  pipelineSequence: 4,
  steers: [{ revision: "later", sequence: 3 }],
  knownSequences: [1, 3, 4],
};

const identity = request.requestIdentity;
const message = {
  ...scope,
  identity: { variant: "turn", requestIdentity: identity },
  messageId: "message",
  from: { instanceId: "instance", actorId: run, kind: "run" },
  address: "role",
  targetRef: "researcher",
  kind: "status",
  body: {
    schemaId: "urn:factory:messaging:TypedMessageBody:1",
    value: { variant: "inline", data: { variant: "status", text: "Working" } },
    labels: { untrusted: false, sensitive: false, uSources: [], sSources: [] },
    provenanceRef: "provenance",
    disclosureScopeRef: "scope",
  },
  artifactRefs: [],
  createdAt: "2026-01-01T00:00:00.000Z",
} satisfies channel.PublicationInput["message"];
const proposal = {
  message,
  address: { variant: "role", role: message.targetRef },
  admittedAssignments: [recipient],
  recipients: [{ assignmentId: recipient, deliveryId: "delivery" }],
} satisfies channel.PublicationInput;

const options = ["yes", "no"];
const ask_deadline = "2026-01-01T00:30:00.000Z";
const deadline = Date.parse(ask_deadline);
const target = { variant: "agent", assignmentId: recipient } as const;
const question = {
  ...proposal,
  message: {
    ...message,
    kind: "question",
    ask_deadline,
    body: {
      ...message.body,
      value: { variant: "inline", data: { variant: "question", text: "Continue?", options } },
    },
  },
  wait: { target },
} satisfies channel.PublicationInput;
const { targetRef, ...untargeted } = message;
const human = {
  ...question,
  address: { variant: "human" },
  humanAuthorized: true,
  message: { ...untargeted, address: "human", kind: "question", body: question.message.body },
  admittedAssignments: [],
  recipients: [],
  wait: { target: { variant: "human", respondentId: "owner" } },
} satisfies channel.PublicationInput;
const hold = { type: "addressee_dead_or_stopped", lifecycleRef: "stop", now: Date.parse(message.createdAt) } as const;
const missing = {
  ...question,
  admittedAssignments: [],
  recipients: [],
  wait: { target: { variant: "agent" } },
} satisfies channel.PublicationInput;
const spawn = { stageId: "stage", ladderStep: 0 } as const;
const spawning = { ...missing, wait: { ...missing.wait, spawn } };
const answer = (text: string) =>
  ({
    ...proposal,
    message: {
      ...message,
      kind: "answer",
      body: { ...message.body, value: { variant: "inline", data: { variant: "answer", text } } },
    },
    reply: {
      ...scope,
      visible: true,
      messageId: "parent",
      correlationId: "thread",
      kind: "question",
      senderAssignmentId: recipient,
      eligibleRespondents: [turn.assignmentId],
      options,
    },
  }) satisfies channel.PublicationInput;

const posted = { ...question.message, sequence: 5, correlationId: "message", resolvedAssignmentIds: [] };
const open = {
  ...scope,
  askId: "message",
  correlationId: "message",
  tag: "open",
  target: { ...target, deadline },
} as const;
const pending = {
  projectId: scope.projectId,
  messageId: "message",
  deliveryId: "delivery",
  recipientAssignmentId: recipient,
  resolvedRunId: run,
  successorChain: [],
  possibly_seen: false,
  state: "pending",
} satisfies Delivery;
const empty = { message: posted, deliveries: [], wakeAssignments: [] };
const routed = { deliveries: [pending], wakeAssignments: [recipient] };
const delivered = { ...routed, message: { ...posted, resolvedAssignmentIds: [recipient] }, ask: open };
const invalid = { ok: false, error: "invalid_request" } as const;
const success = (mutation: channel.PublicationMutation) => ({ ok: true, value: [mutation] }) as const;
const inactive = roster.map((entry) => ({ ...entry, eligible: false }));
const foreign = roster.filter((entry) => entry.projectId !== scope.projectId);
const staleTarget = { ...target, deadline: 1 };
const heldQuestion = { ...question, wait: { target, lostRecipient: hold } };
const bounce = { type: "addressee_dead", noticeMessageId: "notice" } as const;
const bounced = { ...question, wait: { target, lostRecipient: bounce } };
const yes = answer("yes");
const humanResult = success({
  ...empty,
  message: { ...human.message, sequence: 5, correlationId: "message", resolvedAssignmentIds: [] },
  ask: { ...open, target: human.wait.target },
});
const heldResult = success({ ...empty, ask: { ...open, tag: "held", resolutionRef: "stop" } });
const bouncedResult = success({
  ...empty,
  ask: { ...open, tag: "bounced", resolutionRef: "notice" },
  refusal: "no_eligible_recipient",
  wakeAssignments: [turn.assignmentId],
});
const spawnedResult = success({
  ...empty,
  ask: { ...open, target: { variant: "agent", deadline } },
  spawn: { ...spawn, targetRole: targetRef, key: '["project","sender",1,1,0]' },
});
const answerResult = success({
  ...routed,
  message: {
    ...yes.message,
    sequence: 5,
    resolvedAssignmentIds: [recipient],
    correlationId: "thread",
    replyTo: "parent",
  },
});

describe("channel", () => {
  it("a role resolves only inside its pipeline and an ask cannot fan out", () => {
    const input = {
      ...scope,
      senderAssignmentId: turn.assignmentId,
      address: { variant: "role", role: "researcher" } as const,
      kind: "question" as const,
      roster,
    };
    expect(channel.resolveAddress(input)).toStrictEqual({ ok: true, value: [recipient] });
    if (
      channel.resolveAddress({
        ...input,
        roster: [
          ...roster,
          {
            ...roster[0],
            ...scope,
            assignmentId: assignmentId("peer"),
            runId: successor,
            role: "researcher",
            eligible: true,
          },
        ],
      }).ok !== false
    )
      expect.unreachable();
  });

  it("agent submissions cannot forge an owner steer or use duplicate options", () => {
    if (
      channel.validateMessage({
        operation: "send",
        kind: "steer",
        body: { variant: "steer", text: "Change course", baseRevision: "initial", confirmed: true },
      }).ok !== false
    )
      expect.unreachable();
    if (
      channel.validateMessage({
        operation: "ask",
        kind: "question",
        body: { variant: "question", text: "Continue?", options: ["yes", "yes"] },
      }).ok !== false
    )
      expect.unreachable();
    if (
      channel.validateMessage({ operation: "send", kind: "status", body: { variant: "status", text: "Working" } })
        .ok !== true
    )
      expect.unreachable();
  });

  it("adoption keeps the request identity and bars an earlier fence from promotion", () => {
    const adopted = channel.stagedMessageTransition(
      { tag: "staged", request },
      { type: "adopt", fence: nextFence, transferRef: "resume" },
    );
    if (!adopted.ok) expect.unreachable();
    if (adopted.value.state.tag !== "staged") expect.unreachable();
    expect(adopted.value.state.request.requestIdentity).toStrictEqual(request.requestIdentity);
    expect(adopted.value.state.request.adoptedFences).toStrictEqual([nextFence]);
    if (
      channel.stagedMessageTransition(adopted.value.state, { type: "commit_promote", fence, checkpointId: "commit" })
        .ok !== false
    )
      expect.unreachable();
  });

  it("cancelling a held question refuses its delivery and preserves prior exposure", () => {
    const ask = {
      ...scope,
      tag: "held",
      askId: held.messageId,
      correlationId: held.messageId,
      target: { variant: "agent", assignmentId: recipient, deadline: 100 },
    } as const;
    const event = { type: "ask_cancelled", reason: "withdrawn_authority", proofRef: "withdrawal" } as const;
    if (channel.resolveAsk(ask, [], event, { ...held, projectId: projectId("foreign") }).ok !== false)
      expect.unreachable();
    const cancelled = channel.resolveAsk(ask, [], event, held);
    if (!cancelled.ok) expect.unreachable();
    if (cancelled.value.state.tag !== "cancelled") expect.unreachable();
    if (!cancelled.value.delivery) expect.unreachable();
    if (cancelled.value.delivery.possibly_seen !== true) expect.unreachable();
    if (cancelled.value.delivery.state !== "refused") expect.unreachable();
    if (
      channel.deliveryTransition(
        { tag: "refused", delivery: cancelled.value.delivery },
        {
          type: "recipient_available",
          runId: run,
          assignmentId: recipient,
          askLive: true,
          resolutionRef: "resumed",
        },
      ).ok !== false
    )
      expect.unreachable();
  });

  it("deadline equality closes an agent wait and human reminders never expire it", () => {
    const question = {
      ...scope,
      tag: "open",
      askId: "q",
      correlationId: "q",
      target: { variant: "agent", assignmentId: recipient, deadline: 100 },
    } as const;
    expect(channel.askDeadlineDue(question, 99)).toBe(false);
    expect(channel.askDeadlineDue(question, 100)).toBe(true);
    const event = {
      ...scope,
      type: "answer_committed",
      answerMessageId: "answer",
      assignmentId: recipient,
      replyTo: "q",
      correlationId: "q",
      publishedAt: 100,
      eligible: true,
    } as const;
    if (channel.askTransition(question, event).ok !== false) expect.unreachable();
    if (channel.askTransition(question, { ...event, publishedAt: 99 }).ok !== true) expect.unreachable();
    expect(channel.askDeadlineDue({ ...question, target: { variant: "human", respondentId: "owner" } }, 100)).toBe(
      false,
    );
  });

  it("redirects cannot cross assignments or bypass an owner stop", () => {
    const pending = { ...held, state: "pending" } as const;
    const input = {
      delivery: pending,
      reason: "dead" as const,
      deadRunId: run,
      policy: "role" as const,
      successor: { assignmentId: turn.assignmentId, previousRunId: run, runId: successor, eligible: true },
      successorDeliveryId: "child",
      resolutionRef: "lifecycle",
    };
    if (channel.redirect(input).ok !== false) expect.unreachable();
    if (channel.redirect({ ...input, policy: "hold", deadRunId: successor }).ok !== false) expect.unreachable();
    const stopped = channel.redirect({
      ...input,
      reason: "owner_stopped",
      successor: { ...input.successor, assignmentId: recipient },
    });
    if (!stopped.ok) expect.unreachable();
    if (stopped.value.state.tag !== "held") expect.unreachable();
  });

  it("steer review must be known and cover the latest confirmed steer on either path", () => {
    expect(channel.evaluateSteerConflict("direct", review, history)).toStrictEqual({
      ok: false,
      error: "stale_revision",
    });
    expect(channel.evaluateSteerConflict("relay", review, history)).toStrictEqual({ ok: true, value: "held_stale" });
    if (channel.evaluateSteerConflict("relay", { ...review, reviewedThrough: 2 }, history).ok !== false)
      expect.unreachable();
    if (channel.evaluateSteerConflict("direct", { baseRevision: "later", reviewedThrough: 4 }, history).ok !== true)
      expect.unreachable();
    if (channel.evaluateSteerConflict("relay", undefined, history).ok !== false) expect.unreachable();
  });

  it("owner confirmation requires fresh review and compliance needs independent evidence", () => {
    const draft = { tag: "held_stale", text: "Keep checking", targetRef: "target", citationRef: "original" } as const;
    const event = {
      type: "owner_confirm",
      route: "relay",
      ownerAuthorized: true,
      revision: "confirmed",
      text: draft.text,
      targetRef: draft.targetRef,
      citationRef: "confirmation",
      review,
      history,
      conflictsResolved: true,
    } as const;
    if (channel.steerPublicationTransition(draft, event).ok !== false) expect.unreachable();
    const confirmed = channel.steerPublicationTransition(draft, {
      ...event,
      review: { baseRevision: "later", reviewedThrough: 4 },
    });
    if (!confirmed.ok) expect.unreachable();
    if (confirmed.value.state.tag !== "confirmed") expect.unreachable();
    if (
      channel.steerComplianceTransition(
        { tag: "open", steerId: "steer" },
        { type: "verified_compliant", evidenceRefs: [] },
      ).ok !== false
    )
      expect.unreachable();
  });

  it("checkpoint rejects foreign consumption and releases omitted deliveries without acknowledging them", () => {
    const bound: Delivery = {
      ...held,
      state: "presented",
      batchId: "batch",
      recipientAssignmentId: turn.assignmentId,
      presentedFence: fence,
    };
    const input = {
      command: {
        logicalTurn: turn,
        fence,
        checkpointId: "commit",
        batchId: "batch",
        consumedDeliveryIds: [],
        stagedRequestIds: [request.requestIdentity],
        journalRef: "journal",
        evidenceIds: [],
        outcomeRef: "outcome",
      },
      currentFence: fence,
      lineage: [fence],
      staged: [request],
      bound: [bound],
    };
    if (
      channel.checkpointMutations({ ...input, command: { ...input.command, consumedDeliveryIds: ["foreign"] } }).ok !==
      false
    )
      expect.unreachable();
    const result = channel.checkpointMutations(input);
    if (!result.ok) expect.unreachable();
    if (result.value.deliveries[0]?.state !== "pending") expect.unreachable();
    if (result.value.deliveries[0]?.possibly_seen !== true) expect.unreachable();
    if (result.value.staged[0]?.state !== "posted") expect.unreachable();
  });

  it("spawn keys distinguish project and ladder step without using a run ID", () => {
    const identity = request.requestIdentity;
    expect(channel.spawnKey(identity, 1)).not.toStrictEqual(channel.spawnKey(identity, 3));
    expect(channel.spawnKey(identity, 1)).not.toStrictEqual(
      channel.spawnKey({ ...identity, logicalTurn: { ...turn, projectId: projectId("foreign") } }, 1),
    );
  });

  it("publication preserves slot order and never adds newly eligible recipients", () => {
    const second = { ...identity, publicationSlot: 2 };
    const result = channel.publicationMutations({
      ...scope,
      senderAssignmentId: turn.assignmentId,
      latestSequence: 4,
      roster: [
        ...roster,
        { ...scope, assignmentId: assignmentId("new-member"), runId: successor, role: "researcher", eligible: true },
      ],
      publications: [
        {
          ...proposal,
          message: { ...message, messageId: "second", identity: { variant: "turn", requestIdentity: second } },
          recipients: [{ assignmentId: recipient, deliveryId: "second-delivery" }],
        },
        proposal,
      ],
      promoted: [identity, second],
    });
    if (!result.ok) expect.unreachable();
    if (result.value[0]?.deliveries[0]?.resolvedRunId !== run) expect.unreachable();
    expect(
      result.value.map(({ message }) => [message.messageId, message.sequence, message.resolvedAssignmentIds]),
    ).toStrictEqual([
      ["message", 5, [recipient]],
      ["second", 6, [recipient]],
    ]);
  });

  for (const [name, publication, members, expected] of [
    ["agent question", question, roster, success(delivered)],
    [
      "agent deadline comes from the message",
      { ...question, wait: { target: staleTarget } },
      roster,
      success(delivered),
    ],
    ["human question", human, roster, humanResult],
    ["held question", heldQuestion, inactive, heldResult],
    ["hold without assignment", { ...question, wait: { ...missing.wait, lostRecipient: hold } }, inactive, invalid],
    ["hold outside admission", { ...heldQuestion, admittedAssignments: [assignmentId("other")] }, inactive, invalid],
    ["bounced question", bounced, inactive, bouncedResult],
    ["missing role without spawn", missing, foreign, { ok: false, error: "unroutable" }],
    ["missing role with spawn", spawning, foreign, spawnedResult],
    ["spawn for existing role", spawning, roster, invalid],
    ["spawn for ineligible role", spawning, inactive, invalid],
    ["spawn after admission", { ...spawning, admittedAssignments: [recipient] }, foreign, invalid],
    ["answer from offered options", yes, roster, answerResult],
    ["answer outside offered options", { ...answer("invalid"), replyText: "yes" }, roster, invalid],
  ] as const) {
    it(`publication: ${name}`, () => {
      const input = {
        ...scope,
        senderAssignmentId: turn.assignmentId,
        latestSequence: 4,
        promoted: [identity],
        roster: members,
        publications: [publication],
      };
      expect(channel.publicationMutations(input)).toStrictEqual(expected);
      expect(channel.publicationMutations(input), "retry").toStrictEqual(expected);
    });
  }
});
