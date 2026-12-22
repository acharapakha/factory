// Cross-field rules that JSON Schema cannot state. Pure functions over a value that has
// already passed its schema check; the contracts gate runs them on every fixture, and features run
// them wherever they accept such a value.

/** The rules, by the names findings and the catalogue use. */
export const RULES = ["sensitive-sources", "untrusted-sources", "ref-in-project", "content-labels-retained"] as const;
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
   * Without it, every project ID in the value must equal the first one (in document order).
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

const LABEL_PAIRS = [
  ["sensitive", "sSources"],
  ["untrusted", "uSources"],
] as const;

/**
 * A Content envelope that holds a reference keeps the referenced labels: each label set on the
 * reference is set on the envelope, with every one of its sources. Otherwise a reader of the envelope
 * would see content cleaner than what it points to.
 */
function retainedLabels(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  const { labels, value } = node;
  const ref = isRecord(value) && value.variant === "ref" ? value.ref : undefined;
  const inner = isRecord(ref) ? ref.labels : undefined;
  if (!isRecord(labels) || !isRecord(inner)) return [];
  const lost: string[] = [];
  for (const [flag, sources] of LABEL_PAIRS) {
    if (inner[flag] === true && labels[flag] !== true) lost.push(flag);
    const have = new Set(Array.isArray(labels[sources]) ? labels[sources] : []);
    const want = Array.isArray(inner[sources]) ? inner[sources] : [];
    for (const source of want) if (!have.has(source)) lost.push(`${sources} ${String(source)}`);
  }
  if (lost.length === 0) return [];
  return [
    { rule: "content-labels-retained", path, what: `the envelope's labels drop the reference's ${lost.join(", ")}` },
  ];
}

/** Every `projectId` string in a value, in document order, with its pointer. */
function projectIds(value: unknown): [string, string][] {
  const out: [string, string][] = [];
  const visit = (node: unknown, path: string): void => {
    if (Array.isArray(node)) {
      node.forEach((child, i) => {
        visit(child, `${path}/${i}`);
      });
      return;
    }
    if (!isRecord(node)) return;
    if (typeof node.projectId === "string") out.push([path, node.projectId]);
    for (const [key, child] of Object.entries(node)) visit(child, `${path}/${pointer(key)}`);
  };
  visit(value, "");
  return out;
}

function pointer(key: string): string {
  return key.replaceAll("~", "~0").replaceAll("/", "~1");
}

/**
 * Runs every rule over `value` and everything inside it. Labels are recognised by their fields
 * (`sensitive` with `sSources`, `untrusted` with `uSources`), a Content envelope by `labels` beside a
 * `value` of variant `ref`, and a project ID by its `projectId` field: one value never spans two
 * projects, wherever in it (ancestor, sibling, array) the project IDs sit.
 */
export function checkRules(value: unknown, context: RuleContext = {}): RuleViolation[] {
  const out: RuleViolation[] = [];
  const visit = (node: unknown, path: string): void => {
    if (Array.isArray(node)) {
      node.forEach((child, i) => {
        visit(child, `${path}/${i}`);
      });
      return;
    }
    if (!isRecord(node)) return;
    out.push(...labelRules(node, path), ...retainedLabels(node, path));
    for (const [key, child] of Object.entries(node)) visit(child, `${path}/${pointer(key)}`);
  };
  visit(value, "");
  const ids = projectIds(value);
  const [first] = ids;
  const project = context.projectId ?? first?.[1];
  const source = context.projectId !== undefined ? "the context" : `${first?.[0] || "the root"}`;
  for (const [path, id] of ids) {
    if (id !== project) {
      out.push({
        rule: "ref-in-project",
        path,
        what: `projectId ${id} is not the project ${project} (from ${source})`,
      });
    }
  }
  return out;
}
