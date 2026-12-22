// Cross-field rules that JSON Schema cannot state (spec §16.3). Pure functions over a value that has
// already passed its schema check; the contracts gate runs them on every fixture, and features run
// them wherever they accept such a value.

/** The rules, by the names findings and the catalogue use. */
export const RULES = ["sensitive-sources", "untrusted-sources", "ref-in-project"] as const;
export type RuleName = (typeof RULES)[number];

/** One broken rule, at a JSON pointer into the checked value. */
export interface RuleViolation {
  readonly rule: RuleName;
  /** JSON pointer to the object that breaks the rule; "" is the root. */
  readonly path: string;
  /** What is wrong, with no closing period. */
  readonly what: string;
}

/** What a value is checked against. */
export interface RuleContext {
  /**
   * The project the value is stored or read under; every project ID inside it must equal this one.
   * Without it, the value's own outermost project ID encloses everything below it.
   */
  readonly projectId?: string;
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A set label names at least one source: a label with no source could never be explained or audited. */
function labelRules(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  const out: RuleViolation[] = [];
  const pairs = [
    ["sensitive", "sSources", "sensitive-sources"],
    ["untrusted", "uSources", "untrusted-sources"],
  ] as const;
  for (const [flag, sources, rule] of pairs) {
    const list = node[sources];
    if (node[flag] === true && Array.isArray(list) && list.length === 0) {
      out.push({ rule, path, what: `${flag} is true but ${sources} is empty` });
    }
  }
  return out;
}

/**
 * Runs every rule over `value` and everything inside it. Labels are recognised by their fields
 * (`sensitive` with `sSources`, `untrusted` with `uSources`). A project ID is any `projectId` field: each
 * must equal the enclosing project, which is `context.projectId` or else the outermost `projectId` above it.
 */
export function checkRules(value: unknown, context: RuleContext = {}): RuleViolation[] {
  const out: RuleViolation[] = [];
  const visit = (node: unknown, path: string, enclosing: string | undefined): void => {
    if (Array.isArray(node)) {
      node.forEach((child, i) => {
        visit(child, `${path}/${i}`, enclosing);
      });
      return;
    }
    if (!isRecord(node)) return;
    out.push(...labelRules(node, path));
    const { projectId } = node;
    if (enclosing !== undefined && typeof projectId === "string" && projectId !== enclosing) {
      out.push({
        rule: "ref-in-project",
        path,
        what: `projectId ${projectId} is not the enclosing project ${enclosing}`,
      });
    }
    const inner = enclosing ?? (typeof projectId === "string" ? projectId : undefined);
    for (const [key, child] of Object.entries(node)) {
      visit(child, `${path}/${key.replaceAll("~", "~0").replaceAll("/", "~1")}`, inner);
    }
  };
  visit(value, "", context.projectId);
  return out;
}
