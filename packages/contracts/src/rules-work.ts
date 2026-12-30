// Cross-field rules of the releases, intake, work, publication and packs families. Pure functions over a value that has
// already passed its schema check; `checkRules` in rules.ts runs them on every object inside a value. The work-*
// rules are the pack validator for a WorkDefinition.

import type { RuleMeter, RuleViolation } from "./rules.ts";

/** The rules this file adds, by the names findings and the catalogue use. */
export const WORK_RULES = [
  "ids-distinct",
  "components-distinct",
  "runtime-closure",
  "assembly-closure",
  "component-kind",
  "version-set-changes",
  "compatibility-evidence",
  "release-workflow-bound",
  "item-workflow-bound",
  "item-transition-source",
  "migration-check-order",
  "stage-evidence-bound",
  "ship-acceptance",
  "intake-source-bound",
  "intake-disposition",
  "work-result-bound",
  "work-status",
  "work-list",
  "activity-row",
  "run-activity",
  "work-timing",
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
  "pack-manifest-kind",
  "pack-preset-widening",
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

/** The list under `key`, created empty on first use, so lists grow in place. */
function bucket<K, V>(map: Map<K, V[]>, key: K): V[] {
  let list = map.get(key);
  if (list === undefined) {
    list = [];
    map.set(key, list);
  }
  return list;
}

/** Array fields whose objects are identified by one field: no identity may appear twice in one list. */
const IDENTIFIED: readonly (readonly [string, string])[] = [
  ["profiles", "profileId"],
  ["stages", "stageId"],
  ["edges", "edgeId"],
  ["requiredOutputs", "outputId"],
  ["outputs", "outputId"],
  ["checkpoints", "checkpointId"],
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

/** The component kind each role must hold. */
const ROLE_KIND = {
  workflowBuild: "workflow_build",
  pack: "work_type_pack",
  skills: "skill",
  tools: "tool",
  sandboxImage: "sandbox_image",
  adapter: "adapter",
  cli: "cli",
  skillDigests: "skill",
  toolDigests: "tool",
  sandboxImageDigest: "sandbox_image",
  cliDigest: "cli",
  adapterDigest: "adapter",
} as const;
type Role = keyof typeof ROLE_KIND;

/**
 * Each role holds a component of its kind: an item manifest's workflowBuild and pack (`workflowBuild` beside
 * `pack`), a runtime manifest's skills, tools, sandbox image and profile adapters and CLIs, and the components a
 * session assembly's digests resolve to. So one artifact cannot stand in for another role, such as a skill
 * recorded as the sandbox image or the adapter's digest as the CLI's.
 */
function componentKind(node: Node, path: string): Violation[] {
  const out: Violation[] = [];
  const check = (role: Role, component: unknown, where: string): void => {
    if (isComponent(component) && component.kind !== ROLE_KIND[role]) {
      out.push({
        rule: "component-kind",
        path: `${path}/${where}`,
        what: `${role} holds a ${String(component.kind)}, not a ${ROLE_KIND[role]}`,
      });
    }
  };
  if (isRecord(node.workflowBuild) && isRecord(node.pack)) {
    check("workflowBuild", node.workflowBuild, "workflowBuild");
    check("pack", node.pack, "pack");
  }
  if (Array.isArray(node.components) && isRecord(node.sandboxImage) && Array.isArray(node.profiles)) {
    for (const role of ["skills", "tools"] as const) {
      records(node[role]).forEach((c, i) => {
        check(role, c, `${role}/${i}`);
      });
    }
    check("sandboxImage", node.sandboxImage, "sandboxImage");
    records(node.profiles).forEach((p, i) => {
      check("adapter", p.adapter, `profiles/${i}/adapter`);
      check("cli", p.cli, `profiles/${i}/cli`);
    });
  }
  if (Array.isArray(node.resolvedComponents) && typeof node.sandboxImageDigest === "string") {
    const byDigest = new Map(records(node.resolvedComponents).map((c) => [c.digest, c]));
    for (const role of ["skillDigests", "toolDigests", "sandboxImageDigest", "cliDigest", "adapterDigest"] as const) {
      for (const d of strings(Array.isArray(node[role]) ? node[role] : [node[role]])) {
        check(role, byDigest.get(d), role);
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

/**
 * Compatibility evidence (`exchanges` beside `outcome`): pass is never vacuous. It needs at least one golden task,
 * a result for each, at least one exchange in session mode, and every exchange passing. No exchange is listed
 * twice. Whether the exchanges cover every permitted one is the resolver's to decide.
 */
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
    const golden = strings(node.goldenTaskRefs).length;
    const results = strings(node.goldenResults).length;
    const vacuous = (what: string): void => {
      out.push({ rule: "compatibility-evidence", path, what: `outcome is pass but ${what}` });
    };
    if (golden === 0) vacuous("no golden task was declared");
    if (results < golden) vacuous(`${golden} golden tasks have ${results} results`);
    if (node.mode === "session" && exchanges.length === 0) vacuous("a session comparison tested no exchange");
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
  /** Counts graph steps; see RuleContext.meter. */
  readonly meter: RuleMeter;
  readonly path: string;
  readonly initial: string | undefined;
  readonly stages: ReadonlySet<string>;
  readonly edges: readonly Node[];
  readonly edgeIds: ReadonlyMap<string, Node>;
  /** Each stage's next stages along stage edges. */
  readonly next: ReadonlyMap<string, readonly string[]>;
  /** The stages with an edge to a successful termination. */
  readonly succeeds: ReadonlySet<string>;
  readonly outcomes: ReadonlyMap<string, boolean>;
  readonly outputs: readonly Node[];
  readonly checkpoints: readonly Node[];
}

function target(edge: Node): Node {
  return isRecord(edge.to) ? edge.to : {};
}

/** A work definition (`initialStage` beside `stages`, `edges` and `terminationOutcomes`), or undefined. */
function readPack(node: Node, path: string, meter: RuleMeter): Pack | undefined {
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
  const succeeds = new Set<string>();
  for (const e of edges) {
    const to = target(e);
    if (to.variant === "stage" && typeof to.stageId === "string") bucket(next, String(e.from)).push(to.stageId);
    if (to.variant === "terminate" && outcomes.get(String(to.outcomeId)) === true) succeeds.add(String(e.from));
  }
  return {
    node,
    meter,
    path,
    initial: node.initialStage,
    stages: new Set(records(node.stages).map((s) => String(s.stageId))),
    edges,
    edgeIds: new Map(edges.map((e) => [String(e.edgeId), e])),
    next,
    succeeds,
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

/** What is wrong with each capped edge's onCap chain, by edgeId: each chain is followed once. */
function capChains(pack: Pack): Map<string, string> {
  const problems = new Map<string, string>();
  const state = new Map<string, "open" | "ends" | "loops">();
  for (const start of pack.edges) {
    const walked: string[] = [];
    let at: Node | undefined = start;
    while (at?.onCap !== undefined && state.get(String(at.edgeId)) === undefined) {
      state.set(String(at.edgeId), "open");
      walked.push(String(at.edgeId));
      pack.meter.steps += 1;
      at = pack.edgeIds.get(String(at.onCap));
    }
    // The walk stopped at an uncapped or unknown edge (the chain ends), an edge already resolved, or one still
    // open in this walk (a loop).
    const reached = at === undefined || at.onCap === undefined ? "ends" : state.get(String(at.edgeId));
    const verdict = reached === "ends" ? "ends" : "loops";
    for (const id of walked) state.set(id, verdict);
  }
  for (const e of pack.edges) {
    const id = String(e.edgeId);
    if (e.cap !== undefined && e.onCap === undefined) problems.set(id, "has a cap but no onCap edge");
    else if (e.cap === undefined && e.onCap !== undefined) problems.set(id, "has an onCap edge but no cap");
    else if (e.onCap === undefined) continue;
    else if (e.onCap === e.edgeId) problems.set(id, "takes itself above its cap");
    else if ((pack.edgeIds.get(String(e.onCap)) ?? e).from !== e.from) {
      problems.set(id, `takes ${String(e.onCap)}, which leaves another stage`);
    } else if (state.get(id) === "loops") problems.set(id, "has an onCap chain that never reaches an uncapped edge");
  }
  return problems;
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
  const caps = capChains(pack);
  const out: Violation[] = [];
  pack.edges.forEach((e, i) => {
    const to = target(e);
    let what = caps.get(String(e.edgeId));
    if (what === undefined && to.variant === "spawn" && !spawnRules.has(stable([e.edgeId, to.typeId]))) {
      what = `spawns ${String(to.typeId)} with no route_spawn rule`;
    }
    if (what !== undefined) {
      out.push({ rule: "work-edges", path: `${pack.path}/edges/${i}`, what: `edge ${String(e.edgeId)} ${what}` });
    }
  });
  return out;
}

/** The stages reachable from the initial stage along stage edges, each with its fewest transitions from it. */
function distances(pack: Pack): Map<string, number> {
  const dist = new Map<string, number>();
  if (pack.initial === undefined || !pack.stages.has(pack.initial)) return dist;
  const queue = [pack.initial];
  dist.set(pack.initial, 0);
  for (let i = 0; i < queue.length; i += 1) {
    const stage = queue[i] ?? "";
    for (const next of pack.next.get(stage) ?? []) {
      pack.meter.steps += 1;
      if (dist.has(next) || !pack.stages.has(next)) continue;
      dist.set(next, (dist.get(stage) ?? 0) + 1);
      queue.push(next);
    }
  }
  return dist;
}

/**
 * Every stage is reachable from the initial stage, and some successful termination is, within the pack's
 * transition limit (counted in stage transitions).
 */
function workGraph(pack: Pack, dist: ReadonlyMap<string, number>): Violation[] {
  if (pack.initial === undefined || !pack.stages.has(pack.initial)) return [];
  const out: Violation[] = [];
  for (const stage of pack.stages) {
    if (!dist.has(stage)) {
      out.push({ rule: "work-graph", path: `${pack.path}/stages`, what: `stage ${stage} is unreachable` });
    }
  }
  let shortest = Number.POSITIVE_INFINITY;
  for (const stage of pack.succeeds) shortest = Math.min(shortest, dist.get(stage) ?? shortest);
  const limits = isRecord(pack.node.limits) ? pack.node.limits : {};
  const limit = typeof limits.maxTransitions === "number" ? limits.maxTransitions : Number.POSITIVE_INFINITY;
  if (shortest === Number.POSITIVE_INFINITY) {
    out.push({ rule: "work-graph", path: `${pack.path}/edges`, what: "no successful termination is reachable" });
  } else if (shortest > limit) {
    out.push({
      rule: "work-graph",
      path: `${pack.path}/limits`,
      what: `the shortest successful path takes ${shortest} transitions, over maxTransitions ${limit}`,
    });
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

/** Stands for "the item completed successfully": every stage with a successful termination edge leads to it. */
const SUCCESS: unique symbol = Symbol("success");
type Vertex = string | typeof SUCCESS;

/**
 * The stages every path from the initial stage to a successful termination passes through: the dominators of a
 * success sink. Linear in the pack: take one path P to success; a stage on P dominates success unless a search
 * that starts on P before it, and leaves P only to rejoin it, rejoins P beyond it. Each edge is followed once.
 * Empty when no successful termination is reachable.
 */
function successDominators(pack: Pack, dist: ReadonlyMap<string, number>): Set<Vertex> {
  const root = pack.initial;
  if (root === undefined || !dist.has(root)) return new Set();
  const children = (v: Vertex): Vertex[] => {
    if (v === SUCCESS) return [];
    const next: Vertex[] = (pack.next.get(v) ?? []).filter((s) => dist.has(s));
    if (pack.succeeds.has(v)) next.push(SUCCESS);
    pack.meter.steps += next.length;
    return next;
  };
  // One path to success, by breadth-first search with parent links.
  const parent = new Map<Vertex, Vertex>([[root, root]]);
  const queue: Vertex[] = [root];
  for (let i = 0; i < queue.length && !parent.has(SUCCESS); i += 1) {
    const v = queue[i] ?? root;
    for (const c of children(v)) {
      if (parent.has(c)) continue;
      parent.set(c, v);
      queue.push(c);
    }
  }
  if (!parent.has(SUCCESS)) return new Set();
  const path: Vertex[] = [SUCCESS];
  for (let v: Vertex = SUCCESS; v !== root; ) {
    v = parent.get(v) ?? root;
    path.push(v);
  }
  path.reverse();
  const onPath = new Map(path.map((v, i) => [v, i]));
  // Sweep P in order: `frontier` is the furthest point of P reached so far without passing the current vertex.
  const dominators = new Set<Vertex>();
  const explored = new Set<Vertex>();
  let frontier = 0;
  path.forEach((v, i) => {
    if (frontier <= i) dominators.add(v);
    const stack: Vertex[] = [v];
    for (let x = stack.pop(); x !== undefined; x = stack.pop()) {
      for (const c of children(x)) {
        const at = onPath.get(c);
        if (at !== undefined) frontier = Math.max(frontier, at);
        else if (!explored.has(c)) {
          explored.add(c);
          stack.push(c);
        }
      }
    }
  });
  return dominators;
}

/**
 * No path from the initial stage to a successful termination bypasses the stage that produces a required output
 * or holds a human checkpoint: each such stage dominates success. A stage that is not reachable at all is
 * work-graph's finding, not this rule's.
 */
function workPathGuarded(pack: Pack, dist: ReadonlyMap<string, number>): Violation[] {
  const dominators = successDominators(pack, dist);
  if (dominators.size === 0) return [];
  const mandatory = new Map<string, string[]>();
  for (const [items, id, kind] of [
    [pack.outputs, "outputId", "output"],
    [pack.checkpoints, "checkpointId", "checkpoint"],
  ] as const) {
    for (const item of items) bucket(mandatory, String(item.stageId)).push(`${kind} ${String(item[id])}`);
  }
  const out: Violation[] = [];
  for (const [stage, held] of mandatory) {
    if (!dist.has(stage) || dominators.has(stage)) continue;
    out.push({
      rule: "work-path-guarded",
      path: `${pack.path}/edges`,
      what: `a successful termination is reachable without stage ${stage}, which holds ${held.join(", ")}`,
    });
  }
  return out;
}

/** The pack validator: the work-* rules on a work definition. */
function workDefinition(node: Node, path: string, meter: RuleMeter): Violation[] {
  const pack = readPack(node, path, meter);
  if (pack === undefined) return [];
  const dist = distances(pack);
  return [
    ...workRefs(pack),
    ...workEdges(pack),
    ...workGraph(pack, dist),
    ...workPredicatesCover(pack),
    ...workPathGuarded(pack, dist),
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
  const scenarios = new Set(strings(node.scenarioRefs));
  dissent.forEach((d, i) => {
    const where = `${at}/dissent/${i}`;
    if (!members.has(String(d.memberRef))) violation(`dissent by ${String(d.memberRef)}, who is not a member`, where);
    if (d.candidateRef !== undefined && !candidates.has(String(d.candidateRef))) {
      violation(`dissent about ${String(d.candidateRef)}, which is not a candidate`, where);
    }
    for (const scenario of strings(d.scenarioRefs)) {
      if (!scenarios.has(scenario)) violation(`dissent cites ${scenario}, which is not a scenario`, where);
    }
  });
  for (const dup of repeats(dissent.map((d) => stable([d.memberRef, d.candidateRef ?? null])))) {
    violation(`dissent ${dup} is recorded twice`);
  }
  return out;
}

/** A reviewed plan (`nodes` beside `edges` of `fromNodeId`): edges join two distinct nodes, once, without a cycle. */
function planGraph(node: Node, path: string, meter: RuleMeter): Violation[] {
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
    else bucket(next, from).push(to);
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
      meter.steps += 1;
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

/** A manifest's compatibility range and common defaults path belong to opposite pack kinds. */
function packManifestKind(node: Node, path: string): Violation[] {
  const { kind, contents } = node;
  if (typeof node.packId !== "string" || !isRecord(contents) || (kind !== "core" && kind !== "work_type")) return [];
  const out: Violation[] = [];
  if ((node.requiresCorePack !== undefined) !== (kind === "work_type")) {
    out.push({
      rule: "pack-manifest-kind",
      path: `${path}/requiresCorePack`,
      what: "requiresCorePack must be present on work_type packs only",
    });
  }
  if ((contents.commonDefaults !== undefined) !== (kind === "core")) {
    out.push({
      rule: "pack-manifest-kind",
      path: `${path}/contents/commonDefaults`,
      what: "commonDefaults must be present on core packs only",
    });
  }
  return out;
}

/** Only the standard preset widens relative to supervised. */
function packPresetWidening(node: Node, path: string): Violation[] {
  const { presetId, widenRelativeToSupervised } = node;
  if (typeof presetId !== "string" || typeof widenRelativeToSupervised !== "boolean") return [];
  if (widenRelativeToSupervised === (presetId === "standard")) return [];
  return [
    {
      rule: "pack-preset-widening",
      path: `${path}/widenRelativeToSupervised`,
      what: "widenRelativeToSupervised must be true for standard and false for every other preset",
    },
  ];
}

/** An item transition or migration application belongs to one workflow and its own history. */
function itemEffect(node: Node, path: string): Violation[] {
  const { itemId, workflowId, effectSeq, checkEffectSeq, fromState, toState, stageEvidence } = node;
  if (typeof itemId !== "string" || typeof workflowId !== "string" || typeof effectSeq !== "number") return [];
  if (typeof checkEffectSeq !== "number" && typeof fromState !== "string") return [];
  const out: Violation[] = [];
  if (workflowId !== `wi/${itemId}`) {
    out.push({ rule: "item-workflow-bound", path: `${path}/workflowId`, what: "workflowId must name this item" });
  }
  if (typeof checkEffectSeq === "number") {
    if (checkEffectSeq >= effectSeq)
      out.push({
        rule: "migration-check-order",
        path: `${path}/checkEffectSeq`,
        what: "the migration check must precede application",
      });
    return out;
  }
  const { commandKey, causation } = node;
  const requiresCommand =
    (fromState === "awaiting_type" && toState === "ready") ||
    (fromState === "paused" && toState === "running") ||
    // A stored refusal also cancels its item. Control checks the request against the owner's answer.
    ((toState === "stopping" || toState === "cancelled") && !(isRecord(causation) && causation.variant === "request"));
  if (
    (commandKey === undefined) === (causation === undefined) ||
    (isRecord(causation) && causation.variant === "command") ||
    (requiresCommand && commandKey === undefined)
  ) {
    out.push({
      rule: "item-transition-source",
      path,
      what: "use only commandKey for an owner command and only causation for other transitions",
    });
  }
  // A merge that a cancel came too late for still delivers.
  const exit =
    (fromState === "running" && (toState === "running" || toState === "delivered")) ||
    (fromState === "stopping" && toState === "delivered");
  if (
    (toState === "delivered" &&
      !isRecord(stageEvidence) &&
      !(exit && isRecord(causation) && causation.variant === "operation" && typeof node.reasonRef === "string")) ||
    (isRecord(stageEvidence) && (!exit || stageEvidence.itemId !== itemId))
  ) {
    out.push({
      rule: "stage-evidence-bound",
      path: `${path}/stageEvidence`,
      what: "this item's stage evidence is required for delivery and allowed only on running stage exits",
    });
  }
  return out;
}

/** A passing ship assessment must identify the revision accepted for its traversal. */
function shipAcceptance(node: Node, path: string): Violation[] {
  if (node.stageId !== "ship" || !Array.isArray(node.outputs) || !Array.isArray(node.checkpoints)) return [];
  if (node.acceptedRevisionRef !== undefined) return [];
  return [{ rule: "ship-acceptance", path, what: "ship evidence must name the accepted revision" }];
}

/** Release effects use the same item's workflow, except session provisioning uses a run workflow. */
function releaseWorkflowBound(node: Node, path: string): Violation[] {
  const { itemManifestRef, itemId, workflowId, trigger, checkKey } = node;
  if (typeof itemManifestRef !== "string" || typeof itemId !== "string" || typeof workflowId !== "string") return [];
  if (!isRecord(trigger) && !isRecord(checkKey)) return [];
  const forSession = isRecord(trigger) && trigger.variant === "provision_session";
  if (forSession ? workflowId.startsWith("run/") : workflowId === `wi/${itemId}`) return [];
  return [
    {
      rule: "release-workflow-bound",
      path: `${path}/workflowId`,
      what: forSession ? "workflowId must name a run for session provisioning" : "workflowId must name this item",
    },
  ];
}

function workResult({ itemId, result }: Node, path: string): Violation[] {
  if (!isRecord(result) || (result.variant !== "brief" && result.variant !== "report")) return [];
  if (isRecord(result.report) && result.report.itemId !== itemId)
    return [
      { rule: "work-result-bound", path: `${path}/result/report/itemId`, what: "report belongs to another item" },
    ];
  if (isRecord(result.brief) && result.brief.itemId !== itemId)
    return [{ rule: "work-result-bound", path: `${path}/result/brief/itemId`, what: "brief belongs to another item" }];
  if (isRecord(result.labels) && result.labels.untrusted !== true)
    return [{ rule: "work-result-bound", path: `${path}/result/labels`, what: "agent text must be untrusted" }];
  return [];
}

/** A status describes a single item, with one row per assignment and steer and only measured spend. */
function workStatus({ status, revision, tasks, openSteers, spend }: Node, path: string): Violation[] {
  const out: Violation[] = [];
  if (typeof status === "string" && (status === "unknown") === (revision !== undefined)) {
    out.push({
      rule: "work-status",
      path: `${path}/revision`,
      what: "revision is required exactly when status is known",
    });
  }
  for (const [section, list, key] of [
    ["tasks", tasks, "assignmentId"],
    ["openSteers", openSteers, "messageId"],
  ] as const) {
    if (!isRecord(list) || list.variant !== "known" || !Array.isArray(list.items)) continue;
    if (list.items.length !== 200 && list.omitted !== 0) {
      out.push({
        rule: "work-status",
        path: `${path}/${section}/omitted`,
        what: "only a full list can omit visible rows",
      });
    }
    if (repeats(records(list.items).flatMap((row) => str(row[key]) ?? [])).length) {
      out.push({ rule: "work-status", path: `${path}/${section}/items`, what: `duplicate ${key}` });
    }
  }
  if (isRecord(openSteers) && openSteers.variant === "known" && Array.isArray(openSteers.items)) {
    const { reviewedThrough } = openSteers;
    const sequences = new Set<number>();
    for (const [index, row] of openSteers.items.entries()) {
      if (!isRecord(row) || typeof row.sequence !== "number") continue;
      const { sequence } = row;
      const sequencePath = `${path}/openSteers/items/${index}/sequence`;
      if (typeof reviewedThrough === "number" && sequence > reviewedThrough) {
        out.push({ rule: "work-status", path: sequencePath, what: "sequence exceeds reviewedThrough" });
      }
      if (sequences.has(sequence)) {
        out.push({ rule: "work-status", path: sequencePath, what: "duplicate steer sequence" });
      }
      sequences.add(sequence);
    }
  }
  if (
    isRecord(spend) &&
    spend.variant === "known" &&
    records(spend.totalsByCurrency).some((row) => row.measurementQuality !== "measured")
  ) {
    out.push({ rule: "work-status", path: `${path}/spend`, what: "every cost must be measured" });
  }
  return out;
}

// A change cannot hold the turn and wait for it at the same time.
function deliveryOrder({ holder, next }: Node, path: string): Violation[] {
  if (
    isRecord(holder) &&
    isRecord(next) &&
    typeof holder.itemId === "string" &&
    strings(next.itemIds).includes(holder.itemId)
  )
    return [{ rule: "ids-distinct", path: `${path}/next/itemIds`, what: "the holder is also queued" }];
  return [];
}

/** Each row of a list tells of one item only, and its status keeps the rules of a status of its own. */
function workList({ items }: Node, path: string): Violation[] {
  return records(items).flatMap(({ status, reason, progress }, index) => {
    const at = `${path}/items/${index}`;
    if (!isRecord(status)) return [];
    const mixed = [reason, progress].some((part) => isRecord(part) && part.itemId !== status.itemId);
    return [
      ...(mixed ? [{ rule: "work-list", path: at, what: "a row tells of more than one item" } as const] : []),
      ...workStatus(status, `${at}/status`),
    ];
  });
}

function activityRow({ phase, tool, call, callCount }: Node, path: string): Violation[] {
  if (phase === "turn" && (call !== null || tool !== null)) {
    return [{ rule: "activity-row", path, what: "a turn row names neither a tool nor a call" }];
  }
  if (phase === "tool" && !(typeof call === "number" && typeof callCount === "number" && call <= callCount)) {
    return [{ rule: "activity-row", path: `${path}/call`, what: "a tool row needs a call within the turn's count" }];
  }
  return [];
}

function runActivity({ attemptId, generation, turn, rows }: Node, path: string): Violation[] {
  const out: Violation[] = [];
  if ((generation === 0) !== (attemptId === null)) {
    out.push({ rule: "run-activity", path: `${path}/attemptId`, what: "only generation zero lacks an attempt" });
  }
  const window = records(rows);
  if (turn === null && window.length) {
    out.push({ rule: "run-activity", path: `${path}/rows`, what: "rows require a current turn" });
  }
  let previous = 0;
  for (const [index, row] of window.entries()) {
    const at = `${path}/rows/${index}`;
    out.push(...activityRow(row, at));
    if (typeof row.sequence !== "number") continue;
    if (row.sequence <= previous) {
      out.push({ rule: "run-activity", path: `${at}/sequence`, what: "sequences must increase" });
    }
    previous = row.sequence;
  }
  return out;
}

function workTiming({ totalMs, buckets, toolCalls, coverage, gaps }: Node, path: string): Violation[] {
  const parts = records(buckets);
  const kinds = new Set(parts.map(({ kind }) => kind));
  if (kinds.size !== parts.length) {
    return [{ rule: "work-timing", path: `${path}/buckets`, what: "duplicate bucket kind" }];
  }
  if (coverage === "complete" && (totalMs === null || strings(gaps).length)) {
    return [{ rule: "work-timing", path: `${path}/coverage`, what: "complete timing needs a total and no gaps" }];
  }
  if (coverage === "none" && (toolCalls !== 0 || parts.some(({ kind, ms }) => kind !== "other" && ms !== 0))) {
    return [{ rule: "work-timing", path: `${path}/coverage`, what: "calls or attributed time require coverage" }];
  }
  const unmeasured = parts.filter(({ ms }) => ms === null);
  const sum = parts.reduce((total, { ms }) => total + (typeof ms === "number" ? ms : 0), 0);
  const consistent =
    totalMs === null
      ? unmeasured.length === 1 && unmeasured[0]?.kind === "other"
      : unmeasured.length === 0 && sum === totalMs;
  if (!consistent) {
    return [
      { rule: "work-timing", path: `${path}/buckets`, what: "buckets must divide the total or leave other unknown" },
    ];
  }
  return [];
}

/** Every rule of this file, on one object; `meter` counts the graph rules' steps. */
export function workRules(
  node: Node,
  path: string,
  meter: RuleMeter = { steps: 0 },
  schemaId?: string,
): RuleViolation[] {
  return [
    ...idsDistinct(node, path),
    ...componentsDistinct(node, path),
    ...componentKind(node, path),
    ...runtimeClosure(node, path),
    ...assemblyClosure(node, path),
    ...versionSetChanges(node, path),
    ...compatibilityEvidence(node, path),
    ...releaseWorkflowBound(node, path),
    ...itemEffect(node, path),
    ...shipAcceptance(node, path),
    ...intakeSourceBound(node, path),
    ...intakeDisposition(node, path),
    ...(schemaId === "urn:factory:work:WorkResult:1" || schemaId === "urn:factory:work:ResearchResult:1"
      ? workResult(node, path)
      : []),
    ...(schemaId === "urn:factory:work:WorkStatus:1" ? workStatus(node, path) : []),
    ...(schemaId === "urn:factory:work:DeliveryOrder:1" ? deliveryOrder(node, path) : []),
    ...(schemaId === "urn:factory:work:WorkList:1" || schemaId === "urn:factory:work:WorkListWithTicketUrls:1"
      ? workList(node, path)
      : []),
    ...(schemaId === "urn:factory:session:ActivityRow:1" ? activityRow(node, path) : []),
    ...(schemaId === "urn:factory:session:RunActivity:1" ? runActivity(node, path) : []),
    ...(schemaId === "urn:factory:work:WorkTiming:1" ? workTiming(node, path) : []),
    ...workDefinition(node, path, meter),
    ...linkNotSelf(node, path),
    ...linkedOutcome(node, path),
    ...quorumConsistent(node, path),
    ...planGraph(node, path, meter),
    ...lineageGrantBound(node, path),
    ...publicationMapping(node, path),
    ...publicationReadiness(node, path),
    ...packManifestKind(node, path),
    ...packPresetWidening(node, path),
  ];
}
