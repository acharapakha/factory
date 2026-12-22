import {
  type ActorRef,
  type Aggregate,
  type Causation,
  type Digest,
  type EvidenceBody,
  type InputRef,
  type Labels,
  type LogicalTurn,
  type Provenance,
  validateAggregate,
  validateCausation,
  validateContract,
  validateDigest,
  validateId,
  validateInputRef,
} from "@acharapakha/factory-contracts";
import { digest, evidenceKey, type JsonValue, type RecordEvidenceInput } from "@acharapakha/factory-contracts/digest";
import { appendContent, lockLabels, raiseLabels } from "../statements/evidence.ts";
import type { Tx } from "../transaction.ts";
import { conflict } from "./refusal.ts";

type Subject = Omit<Aggregate, "revision">;
interface Content {
  contexts: readonly [Subject, ...Subject[]];
  aggregate: Subject;
  labelCursor: number;
  labels: Labels;
  provenance: Provenance;
  inputs: readonly InputRef[];
}
export type LedgerEntry = Content & { causation: Causation; servingBuild: string } & (
    | { turn: LogicalTurn; input: RecordEvidenceInput }
    | { eventId: string; body: Extract<EvidenceBody, { variant: "fact" }> }
  );
export type Artifact = Content & {
  artifactId: string;
  digest: Digest;
  size: number;
  mediaKind: string;
  storageRef: string;
  retainedUntil?: string;
};

export async function raise(tx: Tx, aggregate: Subject, labels: Labels, source: string) {
  if (
    !validateAggregate({ ...aggregate, revision: 1 }) ||
    !validateId(source) ||
    !validateContract("urn:factory:common:Labels:1", labels).ok
  )
    throw new Error("Invalid label event");
  const [cursor] = await tx.query(raiseLabels, JSON.stringify({ ...aggregate, labels, source }));
  if (cursor === undefined) throw new Error("Label update failed");
  return cursor;
}

function checkInputs(content: Content, body?: RecordEvidenceInput | EvidenceBody) {
  const supplied = content.inputs;
  for (const ref of supplied) {
    if (
      !validateInputRef(ref) ||
      !["artifact", "ledger", "citation"].includes(ref.kind) ||
      (ref.revision !== undefined && ref.revision !== "1")
    )
      throw new Error("Unsupported input reference");
  }
  function requireInput(ref: InputRef) {
    if (
      !supplied.some(
        (item) => item.kind === ref.kind && item.id === ref.id && (!ref.digest || ref.digest === item.digest),
      ) ||
      (ref.revision !== undefined && ref.revision !== "1")
    )
      throw new Error("MISSING_INPUT");
  }
  // Only the database knows the provenance IDs of the resolved inputs.
  if (!body) return;
  if ("follows" in body && body.follows) requireInput({ kind: "ledger", id: body.follows.entryId });
  if (body.variant === "interpretation") requireInput({ kind: "citation", id: body.citationId });
  for (const item of body.evidence) {
    if (item.variant === "citation") requireInput({ kind: "citation", id: item.citationId });
    if (item.variant === "object") requireInput(item.ref);
    if (item.variant === "command" && item.output) requireInput(item.output);
    if (item.variant === "test" && item.report) requireInput(item.report);
  }
}

export async function labelCursor(tx: Tx) {
  const [cursor] = await tx.query(lockLabels);
  if (cursor === undefined) throw new Error("Label snapshot unavailable");
  return cursor;
}

export async function appendEntries(
  tx: Tx,
  projectId: string,
  actor: ActorRef,
  entries: readonly LedgerEntry[],
  artifacts: readonly Artifact[],
) {
  const emitted = [];
  if (!entries.length && !artifacts.length) return [];
  const cursor = await labelCursor(tx);
  for (const content of [...artifacts, ...entries]) {
    if (content.labelCursor !== cursor) throw new Error("STALE_LABEL_CURSOR");
    const { aggregate, labels, provenance } = content;
    if (
      !Array.isArray(content.contexts) ||
      !content.contexts.length ||
      !content.contexts.every((context) => validateAggregate({ ...context, revision: 1 })) ||
      !validateAggregate({ ...aggregate, revision: 1 }) ||
      !validateContract("urn:factory:common:Labels:1", labels).ok ||
      !validateContract("urn:factory:common:Provenance:1", provenance, { projectId }).ok
    )
      throw new Error("Invalid evidence metadata");
    const append = async (data: object) => {
      const [outcome] = await tx.query(appendContent, JSON.stringify({ ...content, ...data }));
      switch (outcome) {
        case "inserted":
          return true;
        case "replay":
          return false;
        case "conflict":
          return conflict();
        case "stale":
          throw new Error("STALE_LABEL_CURSOR");
        default:
          throw new Error("Append failed");
      }
    };
    if ("artifactId" in content) {
      if (
        !validateId(content.artifactId) ||
        !validateDigest(content.digest) ||
        !Number.isSafeInteger(content.size) ||
        content.size < 0
      )
        throw new Error("Invalid artifact");
      checkInputs(content);
      await append({ kind: "artifact", id: content.artifactId, digest: content.digest.slice(7) });
      continue;
    }
    if (!validateCausation(content.causation) || !validateId(content.servingBuild))
      throw new Error("Invalid event header");
    const header = {
      actor,
      producer: provenance.producer.actorId,
      instanceId: actor.instanceId,
      servingBuild: content.servingBuild,
      causation: content.causation,
      correlationId: content.causation.correlationId,
      observedAt: provenance.observedAt,
      labels,
      provenanceRef: provenance.provenanceId,
    };
    const schemaId =
      "turn" in content ? "urn:factory:tools:RecordEvidenceInput:1" : "urn:factory:evidence:EvidenceBody:1";
    const body = "turn" in content ? content.input : content.body;
    if (!validateContract(schemaId, body, { projectId }).ok) throw new Error("Invalid evidence body");
    checkInputs(content, body);
    if (
      body.variant === "fact" &&
      body.data &&
      !validateContract(body.data.schemaId, body.data.value, { projectId }).ok
    )
      throw new Error("Invalid fact data");
    let id: string;
    let hash: Digest;
    if ("turn" in content) {
      if (content.turn.projectId !== projectId) throw new Error("Foreign turn");
      const key = evidenceKey({ ...content.turn, input: content.input });
      id = key.evidenceId;
      hash = key.digest;
    } else {
      if (!validateId(content.eventId) || content.body.variant !== "fact") throw new Error("Invalid fact");
      id = content.eventId;
      hash = digest({ eventId: id, schemaId, body: content.body as JsonValue });
    }
    if (
      await append({
        kind: "ledger",
        id,
        evidenceId: "turn" in content ? id : null,
        body,
        header,
        digest: hash.slice(7),
      })
    )
      emitted.push({ id, aggregate, header, schemaId, type: `factory.ledger.${body.variant}.v1` });
  }
  return emitted;
}
