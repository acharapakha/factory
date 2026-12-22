import { type EffectDeclaration, validateEffectDeclaration } from "@acharapakha/factory-contracts";
import { err, ok, type Result } from "@acharapakha/factory-contracts/kernel";

/** Where the bytes of an effect can end up, least first. */
export type Reach = EffectDeclaration["reach_floor"];

const ORDER: readonly Reach[] = ["local", "project_inert", "project_active", "outside"];

function knownOrOutside(r: Reach): Reach {
  return ORDER.includes(r) ? r : "outside";
}

/** The wider of two reaches. Unrecognized runtime values fail closed to `outside`. */
export function widerReach(a: Reach, b: Reach): Reach {
  const ra = knownOrOutside(a);
  const rb = knownOrOutside(b);
  return ORDER.indexOf(ra) >= ORDER.indexOf(rb) ? ra : rb;
}

/** A live fact as the broker read it: its value, or `unknown` when the read failed, timed out or was not made. */
export type Fact<T> = T | "unknown";

/**
 * One path a write triggers (a workflow job, a webhook, a forwarding integration). It is a verified contained
 * executor only when all three are proven true from live facts.
 */
export interface TriggeredPath {
  /** The executor is one listed in `project.ci.runners`. */
  readonly listedRunner: Fact<boolean>;
  /** That runner's containment probe record matches its current image and configuration. */
  readonly probeCurrent: Fact<boolean>;
  /** Its effective destinations and integrations stay inside `project.boundary`. */
  readonly destinationsInside: Fact<boolean>;
}

/**
 * The live facts read for one effect instance at dispatch. Every fact present is evaluated, named by the
 * declaration or not, so leaving a name out of a manifest never lowers reach. A fact the declaration names in
 * `live_facts` that is absent here is unknown, and so is any fact name this domain does not know.
 */
export interface LiveFacts {
  /** Whether the destination's identity is verified to be a system in `project.boundary`. */
  readonly destination: Fact<"inside" | "outside">;
  readonly repo_visibility?: Fact<"private" | "public">;
  /** Whether the live audience is within the project's principals. */
  readonly audience?: Fact<"project" | "wider">;
  /** Every path the write would trigger; empty when it triggers none. */
  readonly triggers_executor?: Fact<readonly TriggeredPath[]>;
  /** Every forwarding integration (webhook, notification) the write would fire; empty when none. */
  readonly integrations?: Fact<readonly TriggeredPath[]>;
  /** Whether the recipient context holds discretionary egress (a delivery into a context). */
  readonly recipient_egress?: Fact<boolean>;
}

const FACT_NAMES = ["repo_visibility", "audience", "triggers_executor", "integrations", "recipient_egress"] as const;

/** Proven true: `unknown` and `false` both fail. */
function proven(f: Fact<boolean>): boolean {
  return f === true;
}

function contained(paths: Fact<readonly TriggeredPath[]> | undefined): boolean {
  return (
    paths !== undefined &&
    paths !== "unknown" &&
    paths.every((p) => proven(p.listedRunner) && proven(p.probeCurrent) && proven(p.destinationsInside))
  );
}

/**
 * The reach one declared fact gives, or `undefined` when the fact is unknown (absent, unreadable, or a name this
 * domain does not know).
 */
function factReach(name: string, live: LiveFacts, onUnknown: Reach): Reach | undefined {
  switch (name) {
    case "repo_visibility":
      return live.repo_visibility === "private" ? "local" : live.repo_visibility === "public" ? "outside" : undefined;
    case "audience":
      return live.audience === "project" ? "local" : live.audience === "wider" ? "outside" : undefined;
    case "triggers_executor":
    case "integrations": {
      const paths = live[name];
      if (paths === undefined || paths === "unknown") return name === "triggers_executor" ? onUnknown : undefined;
      return contained(paths) ? "local" : "project_active";
    }
    case "recipient_egress":
      // A context that holds, or may hold, discretionary egress is outside: stricter than the general rule.
      return live.recipient_egress === false ? "local" : "outside";
    default:
      return undefined;
  }
}

/**
 * `reach(instance) = max(declared floor, live facts)`. Unknown is restrictive: an unknown fact gives
 * `project_active` when the destination is verified inside the boundary and `outside` otherwise; an unknown
 * executor trigger gives at least the declared `on_unknown`, which is never below `project_active`. The live
 * facts only raise the floor.
 */
export function reachOf(decl: EffectDeclaration, live: LiveFacts): Reach {
  if (live.destination !== "inside") return "outside";
  // A weaker `on_unknown` cannot reach here through `checkDeclaration`; clamp it anyway.
  const onUnknown = widerReach(decl.triggers_executor.on_unknown, "project_active");
  const present = FACT_NAMES.filter((name) => live[name] !== undefined);
  let reach: Reach = widerReach(decl.reach_floor, "local");
  for (const name of new Set([...decl.live_facts, ...present]))
    reach = widerReach(reach, factReach(name, live, onUnknown) ?? "project_active");
  return reach;
}

/**
 * Accepts a connector's effect declaration only when it is a well-formed `EffectDeclaration` (all three
 * attributes present) whose `on_unknown` is no weaker than `project_active`. Errors name what is wrong.
 */
export function checkDeclaration(input: unknown): Result<EffectDeclaration, readonly string[]> {
  if (!validateEffectDeclaration(input)) {
    const errors = validateEffectDeclaration.errors ?? [];
    const problems = errors.map((e) => `${e.instancePath || "/"} ${e.message ?? ""}`);
    const at = (keyword: string) => errors.some((e) => e.instancePath.endsWith("/on_unknown") && e.keyword === keyword);
    // A string outside the allowed values is a weaker value; a value of the wrong type is only malformed.
    const weak = at("enum") && !at("type");
    return err(weak ? ["on_unknown is weaker than project_active", ...problems] : problems);
  }
  return ok(input);
}
