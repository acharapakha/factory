// Cross-field rules of the releases, intake, work and publication families. Pure functions over a value that has
// already passed its schema check; `checkRules` in rules.ts runs them on every object inside a value. The work-*
// rules are the pack validator for a WorkDefinition.

import type { RuleViolation } from "./rules.ts";

/** The rules this file adds, by the names findings and the catalogue use. */
export const WORK_RULES = [
  "ids-distinct",
  "components-distinct",
  "runtime-closure",
  "assembly-closure",
  "version-set-changes",
  "compatibility-evidence",
  "intake-source-bound",
  "intake-disposition",
  "work-refs-resolve",
  "work-edges",
  "work-graph",
  "work-predicates-cover",
  "work-path-guarded",
  "link-not-self",
  "linked-outcome",
  "quorum-consistent",
  "plan-graph",
  "lineage-grant-bound",
  "publication-mapping-bound",
  "publication-readiness",
] as const;
type WorkRule = (typeof WORK_RULES)[number];
type Node = Readonly<Record<string, unknown>>;
type Violation = RuleViolation & { readonly rule: WorkRule };

function isRecord(value: unknown): value is Node {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The objects of an array field; anything else gives none. */
function records(value: unknown): Node[] {
  return Array.isArray(value) ? value.filter(isRecord) : [];
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
}

function str(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

/**
 * JSON with sorted keys: two values are the same exactly when these strings are equal. A comparison key only, so
 * unlike canonicalJson it never throws on a value it cannot canonicalize (rules return findings, never throw).
 */
function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (isRecord(value)) {
    const keys = Object.keys(value).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${stable(value[k])}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

/** The values that occur more than once, in first-repeat order. */
function repeats(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const out = new Set<string>();
  for (const v of values) {
    if (seen.has(v)) out.add(v);
    seen.add(v);
  }
  return [...out];
}

/** Array fields whose objects are identified by one field: no identity may appear twice in one list. */
const IDENTIFIED: readonly (readonly [string, string])[] = [
  ["profiles", "profileId"],
  ["stages", "stageId"],
  ["edges", "edgeId"],
  ["requiredOutputs", "outputId"],
  ["humanCheckpoints", "checkpointId"],
  ["terminationOutcomes", "outcomeId"],
  ["nodes", "nodeId"],
  ["waitingItems", "itemId"],
  ["nodeMappings", "nodeId"],
  ["edgeMappings", "edgeId"],
  ["readinessByNode", "nodeId"],
];

function idsDistinct(node: Node, path: string): Violation[] {
  const out: Violation[] = [];
  for (const [list, id] of IDENTIFIED) {
    const ids = records(node[list])
      .map((item) => str(item[id]))
      .filter((v) => v !== undefined);
    for (const dup of repeats(ids)) {
      out.push({ rule: "ids-distinct", path: `${path}/${list}`, what: `${id} ${dup} appears more than once` });
    }
  }
  return out;
}

function isComponent(value: unknown): value is Node {
  return (
    isRecord(value) &&
    typeof value.kind === "string" &&
    typeof value.family === "string" &&
    typeof value.version === "string" &&
    typeof value.digest === "string" &&
    Array.isArray(value.contractRefs)
  );
}

/**
 * A list of components (any array field of ComponentRefs) names each component once: no two entries share a
 * digest or a (kind, family, version), so a closure never holds two artifacts under one identity.
 */
function componentsDistinct(node: Node, path: string): Violation[] {
  const out: Violation[] = [];
  for (const [field, list] of Object.entries(node)) {
    if (!Array.isArray(list) || list.length === 0 || !list.every(isComponent)) continue;
    const digests = list.map((c) => String(c.digest));
    const names = list.map((c) => `${String(c.kind)}/${String(c.family)}@${String(c.version)}`);
    for (const dup of [...repeats(digests), ...repeats(names)]) {
      out.push({ rule: "components-distinct", path: `${path}/${field}`, what: `${dup} appears more than once` });
    }
  }
  return out;
}

/**
 * A runtime manifest (`components` beside `sandboxImage` and `profiles`): every role-specific component is in the
 * canonical closure exactly as recorded there, and every provider alternative names one of its profiles.
 */
function runtimeClosure(node: Node, path: string): Violation[] {
  if (!Array.isArray(node.components) || !isRecord(node.sandboxImage) || !Array.isArray(node.profiles)) return [];
  const closure = new Set(records(node.components).map(stable));
  const out: Violation[] = [];
  const need = (component: unknown, where: string): void => {
    if (isComponent(component) && !closure.has(stable(component))) {
      out.push({
        rule: "runtime-closure",
        path: `${path}/${where}`,
        what: `${String(component.family)}@${String(component.version)} is not in components as recorded`,
      });
    }
  };
  records(node.skills).forEach((c, i) => {
    need(c, `skills/${i}`);
  });
  records(node.tools).forEach((c, i) => {
    need(c, `tools/${i}`);
  });
  need(node.sandboxImage, "sandboxImage");
  records(node.profiles).forEach((p, i) => {
    need(p.adapter, `profiles/${i}/adapter`);
    need(p.cli, `profiles/${i}/cli`);
  });
  const profiles = new Set(records(node.profiles).map((p) => p.profileId));
  for (const alt of strings(node.providerAlternatives)) {
    if (!profiles.has(alt)) {
      out.push({ rule: "runtime-closure", path: `${path}/providerAlternatives`, what: `${alt} is not a profile` });
    }
  }
  return out;
}

/** A session assembly (`resolvedComponents` beside `sandboxImageDigest`): each digest names a resolved component. */
function assemblyClosure(node: Node, path: string): Violation[] {
  if (!Array.isArray(node.resolvedComponents) || typeof node.sandboxImageDigest !== "string") return [];
  const resolved = new Set(records(node.resolvedComponents).map((c) => c.digest));
  const out: Violation[] = [];
  const fields: [string, string[]][] = [
    ["skillDigests", strings(node.skillDigests)],
    ["toolDigests", strings(node.toolDigests)],
    ["sandboxImageDigest", strings([node.sandboxImageDigest])],
    ["cliDigest", strings([node.cliDigest])],
    ["adapterDigest", strings([node.adapterDigest])],
  ];
  for (const [field, digests] of fields) {
    for (const d of digests) {
      if (!resolved.has(d)) {
        out.push({ rule: "assembly-closure", path: `${path}/${field}`, what: `${d} is not a resolved component` });
      }
    }
  }
  return out;
}

/** A version-set fact (`oldDigests` beside `newDigests`) records a change: the two sets differ. */
function versionSetChanges(node: Node, path: string): Violation[] {
  if (!Array.isArray(node.oldDigests) || !Array.isArray(node.newDigests)) return [];
  const before = new Set(strings(node.oldDigests));
  const after = new Set(strings(node.newDigests));
  if (before.size !== after.size || [...after].some((d) => !before.has(d))) return [];
  return [{ rule: "version-set-changes", path, what: "newDigests equals oldDigests, so nothing advanced" }];
}

const EXCHANGE_CHECKS = ["schemaPass", "semanticPass", "gateMeaningPreserved"] as const;

/** Compatibility evidence (`exchanges` beside `outcome`): pass needs every exchange to pass; none is listed twice. */
function compatibilityEvidence(node: Node, path: string): Violation[] {
  if (!Array.isArray(node.exchanges) || typeof node.outcome !== "string") return [];
  const out: Violation[] = [];
  const exchanges = records(node.exchanges);
  const keys = exchanges.map((x) =>
    stable([x.producerAssemblyRef, x.consumerAssemblyRef, x.artifactContractRef, x.direction]),
  );
  if (repeats(keys).length > 0) {
    out.push({ rule: "compatibility-evidence", path: `${path}/exchanges`, what: "an exchange is listed twice" });
  }
  if (node.outcome === "pass") {
    exchanges.forEach((x, i) => {
      const failed = EXCHANGE_CHECKS.filter((check) => x[check] !== true);
      if (failed.length > 0) {
        out.push({
          rule: "compatibility-evidence",
          path: `${path}/exchanges/${i}`,
          what: `outcome is pass but this exchange failed ${failed.join(", ")}`,
        });
      }
    });
  }
  return out;
}

/** An intake record (`sourceObject` beside `sourceEvent`): the event is from the object's own connector instance. */
function intakeSourceBound(node: Node, path: string): Violation[] {
  const { sourceObject, sourceEvent } = node;
  if (!isRecord(sourceObject) || !isRecord(sourceEvent)) return [];
  if (sourceObject.connectorInstanceId === sourceEvent.connectorInstanceId) return [];
  return [
    {
      rule: "intake-source-bound",
      path,
      what: `the event's connector ${String(sourceEvent.connectorInstanceId)} is not the object's connector ${String(sourceObject.connectorInstanceId)}`,
    },
  ];
}

/** Dispositions that record why the record did not (yet) admit, and the ones that need that reason. */
const REASONED: ReadonlySet<string> = new Set(["held", "refused_depth", "dismissed"]);
const NEEDS_REASON: ReadonlySet<string> = new Set(["held", "refused_depth"]);

/**
 * An intake record (`intakeId` beside `disposition`): admittedItemId exactly when admitted; rejectionRef only when
 * held, refused for depth or dismissed, and always when held or refused for depth.
 */
function intakeDisposition(node: Node, path: string): Violation[] {
  const { disposition } = node;
  if (typeof node.intakeId !== "string" || typeof disposition !== "string") return [];
  const violation = (what: string): Violation[] => [{ rule: "intake-disposition", path, what }];
  const admitted = disposition === "admitted";
  if (admitted !== (node.admittedItemId !== undefined)) {
    return violation(
      admitted ? "an admitted record names no admittedItemId" : `a record in ${disposition} names an item`,
    );
  }
  if (node.rejectionRef !== undefined && !REASONED.has(disposition)) {
    return violation(`a record in ${disposition} has a rejectionRef`);
  }
  if (node.rejectionRef === undefined && NEEDS_REASON.has(disposition)) {
    return violation(`a record in ${disposition} does not record its reason in rejectionRef`);
  }
  return [];
}

/** A work definition's parts, read once. */
interface Pack {
  readonly node: Node;
  readonly path: string;
  readonly initial: string | undefined;
  readonly stages: ReadonlySet<string>;
  readonly edges: readonly Node[];
  readonly edgeIds: ReadonlyMap<string, Node>;
  /** Each stage's next stages along stage edges. */
  readonly next: ReadonlyMap<string, readonly string[]>;
  readonly outcomes: ReadonlyMap<string, boolean>;
  readonly outputs: readonly Node[];
  readonly checkpoints: readonly Node[];
}

function target(edge: Node): Node {
  return isRecord(edge.to) ? edge.to : {};
}

/** A work definition (`initialStage` beside `stages`, `edges` and `terminationOutcomes`), or undefined. */
function readPack(node: Node, path: string): Pack | undefined {
  if (
    typeof node.initialStage !== "string" ||
    !Array.isArray(node.stages) ||
    !Array.isArray(node.edges) ||
    !Array.isArray(node.terminationOutcomes)
  ) {
    return undefined;
  }
  const outcomes = new Map<string, boolean>();
  for (const o of records(node.terminationOutcomes)) {
    if (typeof o.outcomeId === "string") outcomes.set(o.outcomeId, o.successful === true);
  }
  const edges = records(node.edges);
  const next = new Map<string, string[]>();
  for (const e of edges) {
    const to = target(e);
    if (to.variant === "stage" && typeof to.stageId === "string") {
      const from = String(e.from);
      next.set(from, [...(next.get(from) ?? []), to.stageId]);
    }
  }
  return {
    node,
    path,
    initial: node.initialStage,
    stages: new Set(records(node.stages).map((s) => String(s.stageId))),
    edges,
    edgeIds: new Map(edges.map((e) => [String(e.edgeId), e])),
    next,
    outcomes,
    outputs: records(node.requiredOutputs),
    checkpoints: records(node.humanCheckpoints),
  };
}

/** Every reference inside a work definition names something it declares. */
function workRefs(pack: Pack): Violation[] {
  const { node, path } = pack;
  const out: Violation[] = [];
  const missing = (where: string, what: string): void => {
    out.push({ rule: "work-refs-resolve", path: `${path}/${where}`, what });
  };
  if (pack.initial === undefined || !pack.stages.has(pack.initial)) {
    missing("initialStage", `initialStage ${String(pack.initial)} is not a stage`);
  }
  pack.edges.forEach((e, i) => {
    const to = target(e);
    const edge = `edge ${String(e.edgeId)}`;
    if (!pack.stages.has(String(e.from))) missing(`edges/${i}`, `${edge} leaves unknown stage ${String(e.from)}`);
    if (to.variant === "stage" && !pack.stages.has(String(to.stageId))) {
      missing(`edges/${i}`, `${edge} enters unknown stage ${String(to.stageId)}`);
    }
    if (to.variant === "terminate" && !pack.outcomes.has(String(to.outcomeId))) {
      missing(`edges/${i}`, `${edge} ends in unknown outcome ${String(to.outcomeId)}`);
    }
    if (e.onCap !== undefined && !pack.edgeIds.has(String(e.onCap))) {
      missing(`edges/${i}`, `${edge} takes unknown edge ${String(e.onCap)} on cap`);
    }
  });
  const inStages = (list: string, items: readonly Node[], id: string): Set<string> => {
    items.forEach((item, i) => {
      if (!pack.stages.has(String(item.stageId))) {
        missing(`${list}/${i}`, `${String(item[id])} is in unknown stage ${String(item.stageId)}`);
      }
    });
    return new Set(items.map((item) => String(item[id])));
  };
  const outputs = inStages("requiredOutputs", pack.outputs, "outputId");
  const checkpoints = inStages("humanCheckpoints", pack.checkpoints, "checkpointId");
  records(node.completionPredicates).forEach((p, i) => {
    if (p.variant === "output_committed" && !outputs.has(String(p.outputId))) {
      missing(`completionPredicates/${i}`, `predicate names unknown output ${String(p.outputId)}`);
    }
    if (p.variant === "checkpoint_passed" && !checkpoints.has(String(p.checkpointId))) {
      missing(`completionPredicates/${i}`, `predicate names unknown checkpoint ${String(p.checkpointId)}`);
    }
  });
  records(node.linkedAdmissionRules).forEach((r, i) => {
    if (r.variant !== "route_spawn") return;
    const to = target(pack.edgeIds.get(String(r.edgeId)) ?? {});
    if (to.variant !== "spawn" || to.typeId !== r.typeId) {
      missing(`linkedAdmissionRules/${i}`, `edge ${String(r.edgeId)} is not a spawn edge to ${String(r.typeId)}`);
    }
  });
  return out;
}

/** What is wrong with an edge's cap: an onCap edge exactly when capped, out of the same stage, ending uncapped. */
function capProblem(e: Node, edges: ReadonlyMap<string, Node>): string | undefined {
  if (e.cap !== undefined && e.onCap === undefined) return "has a cap but no onCap edge";
  if (e.cap === undefined && e.onCap !== undefined) return "has an onCap edge but no cap";
  if (e.onCap === undefined) return undefined;
  if (e.onCap === e.edgeId) return "takes itself above its cap";
  const other = edges.get(String(e.onCap));
  if (other !== undefined && other.from !== e.from) return `takes ${String(e.onCap)}, which leaves another stage`;
  // Above every cap there must be a route that is not capped, or the chain could only skip silently.
  const chain = new Set([String(e.edgeId)]);
  for (let at = other; at?.onCap !== undefined; at = edges.get(String(at.onCap))) {
    chain.add(String(at.edgeId));
    if (chain.has(String(at.onCap))) return `has an onCap chain that returns to ${String(at.onCap)}`;
  }
  return undefined;
}

/**
 * A capped edge names the edge taken above its cap (never a silent skip): another edge out of the same stage, whose
 * onCap chain ends at an uncapped edge. A spawn edge is admitted by a route_spawn rule bound to it.
 */
function workEdges(pack: Pack): Violation[] {
  const spawnRules = new Set(
    records(pack.node.linkedAdmissionRules)
      .filter((r) => r.variant === "route_spawn")
      .map((r) => stable([r.edgeId, r.typeId])),
  );
  const out: Violation[] = [];
  pack.edges.forEach((e, i) => {
    const to = target(e);
    let what = capProblem(e, pack.edgeIds);
    if (what === undefined && to.variant === "spawn" && !spawnRules.has(stable([e.edgeId, to.typeId]))) {
      what = `spawns ${String(to.typeId)} with no route_spawn rule`;
    }
    if (what !== undefined) {
      out.push({ rule: "work-edges", path: `${pack.path}/edges/${i}`, what: `edge ${String(e.edgeId)} ${what}` });
    }
  });
  return out;
}

/** The stages reachable from the initial stage along stage edges, never entering `avoid`. Linear in the pack. */
function reachable(pack: Pack, avoid?: string): Set<string> {
  const seen = new Set<string>();
  if (pack.initial === undefined || !pack.stages.has(pack.initial) || pack.initial === avoid) return seen;
  const queue = [pack.initial];
  seen.add(pack.initial);
  for (let i = 0; i < queue.length; i += 1) {
    for (const next of pack.next.get(queue[i] ?? "") ?? []) {
      if (next === avoid || seen.has(next) || !pack.stages.has(next)) continue;
      seen.add(next);
      queue.push(next);
    }
  }
  return seen;
}

/** The successful terminations reachable from `stages`, as "edge → outcome". */
function successes(pack: Pack, stages: ReadonlySet<string>): string[] {
  return pack.edges
    .filter((e) => {
      const to = target(e);
      return (
        stages.has(String(e.from)) && to.variant === "terminate" && pack.outcomes.get(String(to.outcomeId)) === true
      );
    })
    .map((e) => `${String(e.edgeId)} → ${String(target(e).outcomeId)}`);
}

/** Every stage is reachable from the initial stage, and some successful termination is. */
function workGraph(pack: Pack, seen: ReadonlySet<string>): Violation[] {
  if (pack.initial === undefined || !pack.stages.has(pack.initial)) return [];
  const out: Violation[] = [];
  for (const stage of pack.stages) {
    if (!seen.has(stage)) {
      out.push({ rule: "work-graph", path: `${pack.path}/stages`, what: `stage ${stage} is unreachable` });
    }
  }
  if (successes(pack, seen).length === 0) {
    out.push({ rule: "work-graph", path: `${pack.path}/edges`, what: "no successful termination is reachable" });
  }
  return out;
}

/** Every required output and every human checkpoint is checked by a completion predicate. */
function workPredicatesCover(pack: Pack): Violation[] {
  const checked = new Set(
    records(pack.node.completionPredicates).map((p) => stable([p.variant, p.outputId ?? p.checkpointId])),
  );
  const out: Violation[] = [];
  const need = (variant: string, id: unknown, what: string): void => {
    if (checked.has(stable([variant, id]))) return;
    out.push({
      rule: "work-predicates-cover",
      path: `${pack.path}/completionPredicates`,
      what: `no predicate checks ${what} ${String(id)}`,
    });
  };
  for (const o of pack.outputs) need("output_committed", o.outputId, "output");
  for (const c of pack.checkpoints) need("checkpoint_passed", c.checkpointId, "checkpoint");
  return out;
}

/**
 * No path from the initial stage to a successful termination bypasses the stage that produces a required output
 * or holds a human checkpoint: with that stage removed, no successful termination is reachable. A stage that is
 * not reachable at all is work-graph's finding, not this rule's.
 */
function workPathGuarded(pack: Pack, seen: ReadonlySet<string>): Violation[] {
  const mandatory = new Map<string, string[]>();
  for (const [items, id, kind] of [
    [pack.outputs, "outputId", "output"],
    [pack.checkpoints, "checkpointId", "checkpoint"],
  ] as const) {
    for (const item of items) {
      const stage = String(item.stageId);
      mandatory.set(stage, [...(mandatory.get(stage) ?? []), `${kind} ${String(item[id])}`]);
    }
  }
  const out: Violation[] = [];
  for (const [stage, held] of mandatory) {
    if (!seen.has(stage) || stage === pack.initial) continue;
    const bypass = successes(pack, reachable(pack, stage));
    if (bypass.length > 0) {
      out.push({
        rule: "work-path-guarded",
        path: `${pack.path}/edges`,
        what: `${bypass.join(", ")} is reachable without stage ${stage}, which holds ${held.join(", ")}`,
      });
    }
  }
  return out;
}

/** The pack validator: the work-* rules on a work definition. */
function workDefinition(node: Node, path: string): Violation[] {
  const pack = readPack(node, path);
  if (pack === undefined) return [];
  const seen = reachable(pack);
  return [
    ...workRefs(pack),
    ...workEdges(pack),
    ...workGraph(pack, seen),
    ...workPredicatesCover(pack),
    ...workPathGuarded(pack, seen),
  ];
}

/** An item link (`sourceItemId` beside `targetItemId`) joins two different items. */
function linkNotSelf(node: Node, path: string): Violation[] {
  if (typeof node.sourceItemId !== "string" || node.sourceItemId !== node.targetItemId) return [];
  return [{ rule: "link-not-self", path, what: `item ${node.sourceItemId} links to itself` }];
}

/** A linked outcome (`sourceItemId` beside `waitingItems`): no waiter is the source or superseded by itself. */
function linkedOutcome(node: Node, path: string): Violation[] {
  if (typeof node.sourceItemId !== "string" || !Array.isArray(node.waitingItems)) return [];
  const out: Violation[] = [];
  records(node.waitingItems).forEach((w, i) => {
    const at = `${path}/waitingItems/${i}`;
    if (w.itemId === node.sourceItemId) {
      out.push({ rule: "linked-outcome", path: at, what: `the source item ${String(w.itemId)} waits on itself` });
    }
    const d = isRecord(w.disposition) ? w.disposition : {};
    if (d.variant === "superseded_by" && strings(d.itemIds).includes(String(w.itemId))) {
      out.push({ rule: "linked-outcome", path: at, what: `item ${String(w.itemId)} is superseded by itself` });
    }
  });
  return out;
}

/**
 * An architecture outcome (`quorum` beside `candidateRefs`): a quorum with dissent is not unanimous and a result
 * that is not unanimous records its dissent, so a split is never serialized as unanimity; each dissent is
 * by a member about a listed candidate, once per (member, candidate); mixedProvider is whether the provider set
 * has more than one provider.
 */
function quorumConsistent(node: Node, path: string): Violation[] {
  const { quorum } = node;
  if (!isRecord(quorum) || !Array.isArray(node.candidateRefs)) return [];
  const out: Violation[] = [];
  const at = `${path}/quorum`;
  const violation = (what: string, where = at): void => {
    out.push({ rule: "quorum-consistent", path: where, what });
  };
  const dissent = records(quorum.dissent);
  if (quorum.aggregateResult === "unanimous" && dissent.length > 0) violation("a quorum with dissent is unanimous");
  if (typeof quorum.aggregateResult === "string" && quorum.aggregateResult !== "unanimous" && dissent.length === 0) {
    violation(`a ${quorum.aggregateResult} result records no dissent`);
  }
  const mixed = new Set(strings(quorum.providerSet)).size > 1;
  if (typeof quorum.mixedProvider === "boolean" && quorum.mixedProvider !== mixed) {
    violation(
      `mixedProvider is ${String(quorum.mixedProvider)} but the provider set has ${mixed ? "several providers" : "one provider"}`,
    );
  }
  const members = new Set(strings(quorum.memberRefs));
  const candidates = new Set(strings(node.candidateRefs));
  dissent.forEach((d, i) => {
    const where = `${at}/dissent/${i}`;
    if (!members.has(String(d.memberRef))) violation(`dissent by ${String(d.memberRef)}, who is not a member`, where);
    if (d.candidateRef !== undefined && !candidates.has(String(d.candidateRef))) {
      violation(`dissent about ${String(d.candidateRef)}, which is not a candidate`, where);
    }
  });
  for (const dup of repeats(dissent.map((d) => stable([d.memberRef, d.candidateRef ?? null])))) {
    violation(`dissent ${dup} is recorded twice`);
  }
  return out;
}

/** A reviewed plan (`nodes` beside `edges` of `fromNodeId`): edges join two distinct nodes, once, without a cycle. */
function planGraph(node: Node, path: string): Violation[] {
  const edges = records(node.edges);
  if (!Array.isArray(node.nodes) || !edges.some((e) => "fromNodeId" in e)) return [];
  const nodes = new Set(records(node.nodes).map((n) => String(n.nodeId)));
  const out: Violation[] = [];
  const next = new Map<string, string[]>();
  edges.forEach((e, i) => {
    const [from, to] = [String(e.fromNodeId), String(e.toNodeId)];
    let what: string | undefined;
    if (!nodes.has(from) || !nodes.has(to)) what = `joins ${from} and ${to}, which are not both nodes`;
    else if (from === to) what = `joins node ${from} to itself`;
    else next.set(from, [...(next.get(from) ?? []), to]);
    if (what !== undefined) {
      out.push({ rule: "plan-graph", path: `${path}/edges/${i}`, what: `edge ${String(e.edgeId)} ${what}` });
    }
  });
  for (const dup of repeats(edges.map((e) => stable([e.fromNodeId, e.toNodeId, e.kind])))) {
    out.push({ rule: "plan-graph", path: `${path}/edges`, what: `relationship ${dup} appears more than once` });
  }
  // Kahn's algorithm, iterative so a long plan cannot exhaust the stack: nodes left with an incoming edge lie on
  // a cycle.
  const incoming = new Map([...nodes].map((n): [string, number] => [n, 0]));
  for (const targets of next.values()) for (const to of targets) incoming.set(to, (incoming.get(to) ?? 0) + 1);
  const ready = [...nodes].filter((n) => incoming.get(n) === 0);
  for (let i = 0; i < ready.length; i += 1) {
    for (const to of next.get(ready[i] ?? "") ?? []) {
      const left = (incoming.get(to) ?? 0) - 1;
      incoming.set(to, left);
      if (left === 0) ready.push(to);
    }
  }
  if (ready.length < nodes.size) {
    out.push({ rule: "plan-graph", path: `${path}/edges`, what: "the plan graph has a cycle" });
  }
  return out;
}

/** A plan's lineage grant (`lineageGrant` beside `revision` and `nodes`) is for this revision and its nodes only. */
function lineageGrantBound(node: Node, path: string): Violation[] {
  const grant = node.lineageGrant;
  if (!isRecord(grant) || typeof node.revision !== "string" || !Array.isArray(node.nodes)) return [];
  const out: Violation[] = [];
  const at = `${path}/lineageGrant`;
  if (grant.planRevision !== node.revision) {
    out.push({
      rule: "lineage-grant-bound",
      path: at,
      what: `the grant is for revision ${String(grant.planRevision)}, not ${node.revision}`,
    });
  }
  const nodes = new Set(records(node.nodes).map((n) => n.nodeId));
  for (const child of strings(grant.permittedChildren)) {
    if (!nodes.has(child))
      out.push({ rule: "lineage-grant-bound", path: at, what: `permitted child ${child} is not a plan node` });
  }
  return out;
}

/**
 * A publication (`nodeMappings` beside `edgeMappings`): each mapping's identity is under the publication's target
 * and plan, and no two logical IDs map to one external object.
 */
function publicationMapping(node: Node, path: string): Violation[] {
  if (!Array.isArray(node.nodeMappings) || !Array.isArray(node.edgeMappings)) return [];
  const out: Violation[] = [];
  for (const list of ["nodeMappings", "edgeMappings"] as const) {
    const mappings = records(node[list]);
    mappings.forEach((m, i) => {
      for (const key of ["targetRef", "planId"] as const) {
        if (m[key] !== node[key]) {
          out.push({
            rule: "publication-mapping-bound",
            path: `${path}/${list}/${i}`,
            what: `${key} ${String(m[key])} is not the publication's ${String(node[key])}`,
          });
        }
      }
    });
    for (const dup of repeats(mappings.map((m) => String(m.externalId)))) {
      out.push({
        rule: "publication-mapping-bound",
        path: `${path}/${list}`,
        what: `external object ${dup} is mapped twice`,
      });
    }
  }
  return out;
}

/** A node is verified only once it is mapped and its mapping records the digest verified. */
function publicationReadiness(node: Node, path: string): Violation[] {
  if (!Array.isArray(node.readinessByNode) || !Array.isArray(node.nodeMappings)) return [];
  const verified = new Set(
    records(node.nodeMappings)
      .filter((m) => m.verifiedDigest !== undefined)
      .map((m) => m.nodeId),
  );
  const out: Violation[] = [];
  records(node.readinessByNode).forEach((r, i) => {
    if (r.readiness === "verified" && !verified.has(r.nodeId)) {
      out.push({
        rule: "publication-readiness",
        path: `${path}/readinessByNode/${i}`,
        what: `node ${String(r.nodeId)} is verified but has no mapping with a verified digest`,
      });
    }
  });
  return out;
}

/** Every rule of this file, on one object. */
export function workRules(node: Node, path: string): RuleViolation[] {
  return [
    ...idsDistinct(node, path),
    ...componentsDistinct(node, path),
    ...runtimeClosure(node, path),
    ...assemblyClosure(node, path),
    ...versionSetChanges(node, path),
    ...compatibilityEvidence(node, path),
    ...intakeSourceBound(node, path),
    ...intakeDisposition(node, path),
    ...workDefinition(node, path),
    ...linkNotSelf(node, path),
    ...linkedOutcome(node, path),
    ...quorumConsistent(node, path),
    ...planGraph(node, path),
    ...lineageGrantBound(node, path),
    ...publicationMapping(node, path),
    ...publicationReadiness(node, path),
  ];
}
