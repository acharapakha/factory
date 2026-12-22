import type { ActorRef, Citation, Digest, EvidenceBody, Labels, ProjectId, Ref } from "@acharapakha/factory-contracts";
import type { ResolvedCheck } from "@acharapakha/factory-domain-ledger";

const projectId = (s: string): ProjectId => JSON.parse(JSON.stringify(s));

export const PROJECT_ID: ProjectId = projectId("proj-alpha");
export const OTHER_PROJECT_ID: ProjectId = projectId("proj-beta");
export const INSTANCE_ID = "inst-1";
export const NOW = "2026-12-22T12:00:00.000Z";
export const LATER = "2026-12-22T12:05:00.000Z";
export const DIGEST_A: Digest = `sha256:${"a".repeat(64)}`;
export const DIGEST_B: Digest = `sha256:${"b".repeat(64)}`;

export const CLEAN_LABELS: Labels = {
  sensitive: false,
  untrusted: false,
  sSources: [],
  uSources: [],
};

export const UNTRUSTED_LABELS: Labels = {
  sensitive: false,
  untrusted: true,
  sSources: [],
  uSources: ["prov-third-party"],
};

export const OWNER_ACTOR: ActorRef = {
  instanceId: INSTANCE_ID,
  actorId: "human-owner-1",
  kind: "human",
};

export const OTHER_OWNER_ACTOR: ActorRef = {
  instanceId: INSTANCE_ID,
  actorId: "human-owner-2",
  kind: "human",
};

export const OTHER_INSTANCE_OWNER_ACTOR: ActorRef = {
  instanceId: "inst-2",
  actorId: "human-owner-1",
  kind: "human",
};

export const DELEGATED_HUMAN_ACTOR: ActorRef = {
  instanceId: INSTANCE_ID,
  actorId: "human-delegate-1",
  kind: "human",
  onBehalfOf: "human-owner-1",
};

export const SERVICE_ACTOR: ActorRef = {
  instanceId: INSTANCE_ID,
  actorId: "svc-verifier-1",
  kind: "service",
};

export const CONNECTOR_ACTOR: ActorRef = {
  instanceId: INSTANCE_ID,
  actorId: "conn-ci-1",
  kind: "connector",
};

export const INSTANCE_ACTOR: ActorRef = {
  instanceId: INSTANCE_ID,
  actorId: "inst-actor-1",
  kind: "instance",
};

export const RELAYED_SERVICE_ACTOR: ActorRef = {
  instanceId: INSTANCE_ID,
  actorId: "svc-relay-1",
  kind: "service",
  onBehalfOf: "run-1",
};

export const VIA_SERVICE_ACTOR: ActorRef = {
  instanceId: INSTANCE_ID,
  actorId: "svc-via-1",
  kind: "service",
  via: "gw-1",
};

export const RUN_ACTOR: ActorRef = {
  instanceId: INSTANCE_ID,
  actorId: "run-1",
  kind: "run",
};

export const CLIENT_ACTOR: ActorRef = {
  instanceId: INSTANCE_ID,
  actorId: "client-1",
  kind: "client",
};

export const OWNER_CITATION: Citation = {
  citationId: "cit-owner-1",
  projectId: PROJECT_ID,
  kind: "owner_verbatim",
  channel: "cli",
  text: "Ship only after tests pass.\r\nKeep the exact wording.",
  textDigest: DIGEST_A,
  receivedAt: NOW,
  actor: OWNER_ACTOR,
  labels: CLEAN_LABELS,
  provenanceRef: "prov-owner-1",
};

export const INSTANCE_OWNER_CITATION: Citation = {
  ...OWNER_CITATION,
  citationId: "cit-instance-1",
  projectId: "_instance",
};

export const FOREIGN_OWNER_CITATION: Citation = {
  ...OWNER_CITATION,
  citationId: "cit-foreign-1",
  projectId: OTHER_PROJECT_ID,
};

export const THIRD_PARTY_CITATION: Citation = {
  citationId: "cit-third-1",
  projectId: PROJECT_ID,
  kind: "quoted_third_party",
  channel: "tracker",
  text: "External issue comment text.",
  textDigest: DIGEST_B,
  receivedAt: NOW,
  actor: OWNER_ACTOR,
  labels: UNTRUSTED_LABELS,
  provenanceRef: "prov-third-party",
};

export const EVIDENCE_REF: Ref = {
  projectId: PROJECT_ID,
  kind: "artifact",
  id: "art-1",
  schemaId: "urn:factory:evidence:WorkSummary:1",
  labels: CLEAN_LABELS,
  provenanceRef: "prov-art-1",
};

export function makeCheck(overrides: Partial<ResolvedCheck> = {}): ResolvedCheck {
  return {
    entryId: "chk-1",
    projectId: PROJECT_ID,
    producer: SERVICE_ACTOR,
    subjectId: "ev-target",
    outcome: "passed",
    body: {
      variant: "fact",
      statement: "Check completed.",
      factType: "verification_check",
      subjectId: overrides.subjectId ?? "ev-target",
      outcome: overrides.outcome ?? "passed",
      evidence: [],
    },
    ...overrides,
  };
}

export function reportedClaim(statement = "Tests passed locally."): EvidenceBody {
  return {
    variant: "claim",
    statement,
    basis: { variant: "reported" },
    evidence: [{ variant: "object", ref: EVIDENCE_REF }],
  };
}
