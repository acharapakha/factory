import type { Id, PolicyKey, SettingsValues } from "@acharapakha/factory-contracts";

/** The resolved values of every policy key (the security and policy keys of the settings catalogue), as a settings snapshot holds them. */
export type PolicyValues = Pick<SettingsValues, Exclude<PolicyKey, "policy.widen.{ruleId}">>;

/** The core security floor the promoted pack carries: hard-deny rules and protected paths no layer removes. */
export interface HardDenyFloor {
  readonly hardDeny: readonly Id[];
  readonly protectedPaths: readonly string[];
}

/** What enforcers load for one policy version. */
export interface CompiledPolicy {
  /** Every other policy value, as resolved. */
  readonly values: Omit<PolicyValues, "policy.hard_deny" | "policy.protected_paths">;
  /** Every hard-deny rule of the floor and the resolved values, each once, in code-unit order. */
  readonly hardDeny: readonly Id[];
  /** Every protected-path rule of the catalogue default, the floor and the resolved values, each once, sorted. */
  readonly protectedPaths: readonly string[];
}

/** The catalogue default of `policy.protected_paths`. Its merge is `union_deny`, so no layer removes these. */
const DEFAULT_PROTECTED: readonly string[] = [".github/**", "**/CHARTER.md", "**/policy/**", "**/evals/**"];

function union(...lists: (readonly string[])[]): string[] {
  return [...new Set(lists.flat())].sort();
}

/**
 * Compiles a resolved policy against the floor. Resolution (layers, merges, widening gates) happens before;
 * compiling only adds: it never drops a hard-deny or protected entry, whatever the resolved values hold.
 */
export function compile(values: PolicyValues, floor: HardDenyFloor): CompiledPolicy {
  const { "policy.hard_deny": hardDeny, "policy.protected_paths": protectedPaths, ...rest } = values;
  return {
    values: rest,
    hardDeny: union(floor.hardDeny, hardDeny),
    protectedPaths: union(DEFAULT_PROTECTED, floor.protectedPaths, protectedPaths),
  };
}

/** A changed path a protected-path rule covers, or a path that cannot be matched safely and so counts as covered. */
export type ProtectedHit =
  { readonly path: string; readonly rule: string } | { readonly path: string; readonly unnormalized: true };

/** A plain repo-relative path: no leading or trailing slash, no empty, `.` or `..` segment, no backslash or NUL. */
function plain(path: string): boolean {
  if (path === "" || path.includes("\\") || path.includes("\u0000")) return false;
  return path.split("/").every((s) => s !== "" && s !== "." && s !== "..");
}

/** Glob syntax beyond `*`, `**` and `?`, or edge whitespace: a rule using it cannot be matched as written. */
const UNSUPPORTED = /[[\]{}!]|^\s|\s$/;

/**
 * One spelling for every equivalent one: compatibility normalization (fullwidth and other compatibility forms,
 * composed and decomposed accents) and case folding. Neither depends on the locale. It only makes more paths
 * match, so it can only widen protection.
 */
function fold(s: string): string {
  return s.normalize("NFKC").toUpperCase().toLowerCase().normalize("NFKC");
}

/**
 * `**` spans segments, `*` and `?` stay within one; the rule is folded to one spelling first (paths are too).
 * Undefined for a rule that, as written or folded, is not a plain relative glob (anchored, a directory form,
 * empty segments, `..`) or uses unsupported syntax.
 */
function toRegExp(written: string): RegExp | undefined {
  const rule = fold(written);
  if ([written, rule].some((r) => !plain(r) || UNSUPPORTED.test(r))) return undefined;
  let src = "";
  for (let i = 0; i < rule.length; i++) {
    const ch = rule.charAt(i);
    if (rule.startsWith("**/", i)) {
      src += "(?:[^]*/)?";
      i += 2;
    } else if (rule.startsWith("/**", i) && i + 3 === rule.length) {
      src += "(?:/[^]*)?";
      i += 2;
    } else if (rule.startsWith("**", i)) {
      src += "[^]*";
      i += 1;
    } else if (ch === "*") src += "[^/]*";
    else if (ch === "?") src += "[^/]";
    else src += ch.replace(/[.+^$()|\\]/g, "\\$&");
  }
  return new RegExp(`^${src}$`);
}

/**
 * The protected paths among `paths`, with every rule each one hits, in path then rule order. Fails closed: a path
 * that is not plain is reported as a hit, and a rule that is not a plain glob or uses unsupported syntax covers every path.
 */
export function matchProtected(paths: readonly string[], rules: readonly string[]): ProtectedHit[] {
  const compiled = rules.map((rule) => ({ rule, re: toRegExp(rule) }));
  const hits: ProtectedHit[] = [];
  for (const path of paths) {
    const folded = fold(path);
    if (!plain(path) || !plain(folded)) {
      hits.push({ path, unnormalized: true });
      continue;
    }
    for (const { rule, re } of compiled) if (re === undefined || re.test(folded)) hits.push({ path, rule });
  }
  return hits;
}
