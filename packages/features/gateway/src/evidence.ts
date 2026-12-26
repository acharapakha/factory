import type {
  Citation,
  EvidenceBody,
  EvidenceReadInput,
  EvidenceView,
  GetWorkContextInput,
  Labels,
  ProjectId,
  RecordEvidenceInput,
  Ref,
  WorkContext,
} from "@acharapakha/factory-contracts";
import {
  assembleBriefing,
  type BriefingEntryInput,
  entry,
  evidenceItemIds,
  type ResolvedCheck,
  type ResolvedTarget,
  type StandingEntryInput,
  type StandingFollowUpInput,
  selectBriefing,
  standing,
} from "@acharapakha/factory-domain/ledger";
import { joinLabels, presentationCheck } from "@acharapakha/factory-domain/policy";
import type { Derivation, RunEvidence } from "@acharapakha/factory-platform-db";

type Code = "invalid_request" | "access_denied" | "stale_revision";

/** A tool call the stored evidence does not allow. It leaves the storage transaction without an effect. */
export class Refused extends Error {
  readonly code: Code;
  constructor(code: Code) {
    super(code);
    this.name = "Refused";
    this.code = code;
  }
}

const artifactSchema = "urn:factory:work:Artifact:1";
const entrySchema = "urn:factory:evidence:EvidenceBody:1";
const maxPageBytes = 256 * 1024;
type Entry = RunEvidence["entries"][number] & { ref: Ref; evidence: EvidenceBody };
type InputRef = Extract<RecordEvidenceInput["evidence"][number], { variant: "object" }>["ref"];
type Input = Derivation["inputs"][number];

/** What the ledger rules need, resolved from one item. Nothing outside that item can be named. */
function resolved(evidence: RunEvidence, projectId: ProjectId) {
  const objects = new Map<string, Ref>();
  for (const [kind, schemaId, rows] of [
    ["artifact", artifactSchema, evidence.artifacts],
    ["ledger", entrySchema, evidence.entries],
  ] as const)
    for (const { id, digest, labels, provenanceRef } of rows)
      objects.set(`${kind}/${id}`, { projectId, kind, id, digest, schemaId, labels, provenanceRef });

  function refOf({ kind, id, digest, revision }: InputRef): Ref {
    const ref = objects.get(`${kind}/${id}`);
    // Stored content never changes, so its only revision is the first.
    if (!ref || (digest !== undefined && digest !== ref.digest) || (revision !== undefined && revision !== "1"))
      throw new Refused("access_denied");
    return ref;
  }
  function bodyOf({ clientCallId: _, evidence: items, ...rest }: RecordEvidenceInput): EvidenceBody {
    return {
      ...rest,
      evidence: items.map((item) => {
        if (item.variant === "object") return { ...item, ref: refOf(item.ref) };
        if (item.variant === "command") {
          const { output, ...command } = item;
          return output ? { ...command, output: refOf(output) } : command;
        }
        if (item.variant === "test") {
          const { report, ...test } = item;
          return report ? { ...test, report: refOf(report) } : test;
        }
        return item;
      }),
    };
  }

  const entries: Entry[] = evidence.entries.map((stored) => ({
    ...stored,
    ref: refOf({ kind: "ledger", id: stored.id }),
    evidence: stored.agent ? bodyOf(stored.body) : stored.body,
  }));
  // A value with actors of two instances is refused by its contract. The owner's login has an instance of its own, so an
  // entry that cited their note would make everything about the item unreadable. The objective tells the note instead.
  const own = evidence.citations.filter(({ actor }) => actor.instanceId === evidence.producer.instanceId);
  const citations = new Map(own.map((c) => [c.citationId, c]));
  const checks = new Map<string, ResolvedCheck>();
  for (const { id: entryId, producer, evidence: body } of entries)
    if (body.variant === "fact" && body.outcome)
      checks.set(entryId, { entryId, projectId, producer, subjectId: body.subjectId, outcome: body.outcome, body });

  function proof(body: EvidenceBody): { citation?: Citation; check?: ResolvedCheck } {
    const basis = "basis" in body ? body.basis : undefined;
    const citation = basis?.variant === "owner" ? citations.get(basis.citationId) : undefined;
    const check = basis?.variant === "verified" ? checks.get(basis.checkId) : undefined;
    return { ...(citation && { citation }), ...(check && { check }) };
  }
  function target(e: Entry): ResolvedTarget {
    const { id: entryId, position, producer, evidence: body } = e;
    const birth: StandingEntryInput = { entryId, projectId, position, producer, body, ...proof(body) };
    const followUps = entries.flatMap((f): StandingFollowUpInput[] => {
      if (f.evidence.variant === "fact" || f.evidence.follows?.entryId !== entryId) return [];
      return [
        {
          entryId: f.id,
          position: f.position,
          observedAt: f.observedAt,
          relation: f.evidence.follows.relation,
          kind: f.evidence.variant,
          producer: f.producer,
          basis: f.evidence.variant === "suggestion" ? "suggestion" : f.evidence.basis,
          evidenceItemIds: [...evidenceItemIds(f.evidence.evidence)],
          ...proof(f.evidence),
        },
      ];
    });
    return { entry: birth, followUps };
  }
  return { entries, citations, checks, bodyOf, target };
}

const join = (first: Labels, others: readonly Labels[]) => others.reduce(joinLabels, first);
const none: Labels = { untrusted: false, sensitive: false, uSources: [], sSources: [] };

/** The gateway cannot verify that the run has no open tunnel. Refuse before committing a presentation. */
function received(context: Labels, content: Labels): Labels {
  if (content.sensitive) throw new Refused("access_denied");
  return presentationCheck({ labels: context, discretionaryEgress: [] }, content, undefined, { sensitive: [] }).after
    .labels;
}

/** Validates an agent's record against the item it names and derives the labels and inputs it rests on. */
export function deriveRecord(evidence: RunEvidence, projectId: ProjectId, input: RecordEvidenceInput): Derivation {
  const ledger = resolved(evidence, projectId);
  const body = ledger.bodyOf(input);
  const inputs = new Map<string, Input>();
  const labels: Labels[] = [];
  const parents: string[] = [];
  const use = (source: Input, from: { labels: Labels; provenanceRef: string }) => {
    inputs.set(`${source.kind}/${source.id}`, source);
    labels.push(from.labels);
    parents.push(from.provenanceRef);
  };
  const useEntry = (id: string) => {
    const found = ledger.entries.find((e) => e.id === id);
    if (!found) throw new Refused("access_denied");
    use({ kind: "ledger", id, digest: found.digest }, found);
    return found;
  };
  const useCitation = (id: string) => {
    const found = ledger.citations.get(id);
    if (!found) throw new Refused("access_denied");
    use({ kind: "citation", id, digest: found.textDigest }, found);
  };
  const useRef = (ref: Ref) => {
    const stored = evidence.artifacts.find((a) => ref.kind === "artifact" && a.id === ref.id);
    if (stored) use({ kind: "artifact", id: ref.id, digest: stored.digest }, stored);
    else useEntry(ref.id);
  };
  const followed = "follows" in body && body.follows ? useEntry(body.follows.entryId) : undefined;
  if (body.variant === "interpretation") useCitation(body.citationId);
  for (const item of body.evidence) {
    if (item.variant === "citation") useCitation(item.citationId);
    if (item.variant === "object") useRef(item.ref);
    if (item.variant === "command" && item.output) useRef(item.output);
    if (item.variant === "test" && item.report) useRef(item.report);
  }
  const { producer } = evidence;
  const accepted = entry(
    { projectId, producer, body, labels: join(evidence.labels, labels) },
    {
      citations: [...ledger.citations.values()],
      checks: [...ledger.checks.values()],
      ...(followed && { target: ledger.target(followed) }),
    },
  );
  if (!accepted.ok) throw new Refused(accepted.error.rule === "stale_revision" ? "stale_revision" : "invalid_request");
  return { labels: accepted.value.labels, inputs: [...inputs.values()], parentRefs: parents };
}

/** The briefing of the run's item. A part that is read here for the first time leaves `notProvided`. */
export function selectContext(evidence: RunEvidence, projectId: ProjectId, input: GetWorkContextInput) {
  if (input.itemId !== evidence.run.itemId) throw new Refused("access_denied");
  const { entries, citations } = resolved(evidence, projectId);
  const selected = selectBriefing({
    projectId,
    itemRef: input.itemId,
    asOfRevision: String(evidence.item.revision),
    depth: input.depth,
    status: evidence.item.status,
    entries: entries.map(
      ({ ref, position, observedAt, producer, evidence: body }): BriefingEntryInput => ({
        ref,
        position,
        observedAt,
        producer,
        body,
      }),
    ),
    citations: [...citations.values()],
    artifactRefs: evidence.artifacts.map(({ id, digest, labels, provenanceRef }) => ({
      projectId,
      kind: "artifact",
      id,
      digest,
      schemaId: artifactSchema,
      labels,
      provenanceRef,
    })),
    linkedItems: evidence.item.links.map(({ sourceItemId, kind }) => ({ itemId: sourceItemId, kind })),
  });
  if (!selected.ok) throw new Error(`Briefing failed: ${selected.error.rule}`);
  // A briefing can show the standing of an entry without including the follow-up that changed it.
  const shown = new Set(selected.value.context.entries.map(({ ref }) => ref.id));
  const followUps = entries.filter(
    ({ evidence: body }) => body.variant !== "fact" && body.follows && shown.has(body.follows.entryId),
  );
  const content = join(none, [...selected.value.selectedLabels, ...followUps.map((e) => e.labels)]);
  const context = assembleBriefing(selected.value, content);
  if (!context.ok) throw new Error(`Briefing failed: ${context.error.rule}`);
  const value: WorkContext = context.value;
  return { value, labels: received(evidence.labels, content) };
}

/** One page of the item's entries in ledger order, each with the standing derived from all its follow-ups. */
export function selectEntries(evidence: RunEvidence, projectId: ProjectId, input: EvidenceReadInput) {
  const { ref, text, itemId, kinds, standing: wanted, limit = 20, cursor } = input;
  if (itemId !== undefined && itemId !== evidence.run.itemId) throw new Refused("access_denied");
  const after = cursor === undefined ? 0 : Number(/^p\.([1-9][0-9]{0,15})$/.exec(cursor)?.[1]);
  if (!Number.isSafeInteger(after)) throw new Refused("invalid_request");
  const ledger = resolved(evidence, projectId);
  const direct = ref && ledger.entries.find((e) => ref.kind === "ledger" && e.id === ref.id);
  if (
    ref &&
    (!direct ||
      (ref.digest !== undefined && ref.digest !== direct.digest) ||
      (ref.revision !== undefined && ref.revision !== "1"))
  )
    throw new Refused("access_denied");

  const page: EvidenceView["entries"] = [];
  const cited = new Map<string, Citation>();
  const labels: Labels[] = [];
  let bytes = 0;
  let last = after;
  let nextCursor: string | undefined;
  const cite = (id: string | undefined) => {
    const found = id === undefined ? undefined : ledger.citations.get(id);
    if (!found || cited.has(found.citationId)) return;
    cited.set(found.citationId, found);
    labels.push(found.labels);
    bytes += Buffer.byteLength(found.text);
  };
  for (const e of direct ? [direct] : ledger.entries) {
    const { evidence: body, producer, observedAt, committedAt } = e;
    if (e.position <= after && !direct) continue;
    if (kinds && !kinds.includes(body.variant)) continue;
    if (text !== undefined && !body.statement.toLowerCase().includes(text.toLowerCase())) continue;
    const { entry: birth, followUps } = ledger.target(e);
    const folded = standing(birth, followUps);
    if (!folded.ok) throw new Error(`Standing failed: ${folded.error.rule}`);
    if (wanted !== undefined && folded.value.standing !== wanted) continue;
    if (page.length === limit || (page.length > 0 && bytes >= maxPageBytes)) {
      nextCursor = `p.${last}`;
      break;
    }
    const view: EvidenceView["entries"][number] = {
      ref: e.ref,
      body,
      producer,
      observedAt,
      committedAt,
      disputed: folded.value.disputed,
      followUps: [...folded.value.followUps],
      labels: e.labels,
      ...(folded.value.standing && { standing: folded.value.standing }),
    };
    page.push(view);
    bytes += Buffer.byteLength(JSON.stringify(view));
    last = e.position;
    labels.push(e.labels);
    for (const f of ledger.entries) if (followUps.some((u) => u.entryId === f.id)) labels.push(f.labels);
    if (body.variant === "interpretation") cite(body.citationId);
    if ("basis" in body && body.basis.variant === "owner") cite(body.basis.citationId);
    for (const item of body.evidence) if (item.variant === "citation") cite(item.citationId);
    for (const f of folded.value.followUps) cite(f.citationId);
  }
  const value: EvidenceView = {
    entries: page,
    citations: [...cited.values()],
    ...(nextCursor !== undefined && { nextCursor }),
  };
  return { value, labels: received(evidence.labels, join(none, labels)) };
}
