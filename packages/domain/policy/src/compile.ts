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

/** Split a plain repo-relative path into segments, or undefined if not plain (empty, ill-formed, `\`, NUL, `.`, `..`, empty segment). */
function plainSegments(path: string): readonly string[] | undefined {
  if (path === "" || !path.isWellFormed() || path.includes("\\") || path.includes("\u0000")) return undefined;
  const segments = path.split("/");
  return segments.every((s) => s !== "" && s !== "." && s !== "..") ? segments : undefined;
}

/** Glob syntax beyond `*`, `**` and `?` (including extglobs), or edge whitespace: a rule using it cannot be matched as written. */
const UNSUPPORTED = /[[\]{}!]|[@+*?]\(|^\s|\s$/;

/**
 * One spelling for every equivalent one: compatibility normalization (fullwidth and other compatibility forms,
 * composed and decomposed accents) and Unicode full case folding (including sharp s / capital sharp S and Greek
 * final sigma). Locale-independent and idempotent; only makes more paths match, so it can only widen protection.
 */
function fold(s: string): string {
  return s.normalize("NFKC").toLowerCase().toUpperCase().toLowerCase().replaceAll("\u03c2", "\u03c3").normalize("NFKC");
}

/**
 * Fold a plain relative path or rule, failing closed (returning undefined) if either the raw or folded form is
 * not plain or if normalization changes segment boundaries (e.g. fullwidth solidus `／` or `℀` introducing `/`).
 */
function foldPlain(raw: string): string | undefined {
  const rawSegments = plainSegments(raw);
  if (rawSegments === undefined) return undefined;
  const folded = fold(raw);
  const foldedSegments = plainSegments(folded);
  if (foldedSegments === undefined || foldedSegments.length !== rawSegments.length) return undefined;
  return folded;
}

/** An operator may add a literal path or a subtree. Check the spelling the matcher will see too. */
export function newProtectedPath(path: string, effective: readonly string[]): boolean {
  if (typeof path !== "string") return false;
  const plain = path.endsWith("/**") ? path.slice(0, -3) : path;
  const folded = foldPlain(plain);
  const invalid = (s: string) => UNSUPPORTED.test(s) || /^[a-z]:|[*?\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/iu.test(s);
  if (folded === undefined || invalid(plain) || invalid(folded)) return false;
  const rule = fold(path);
  return !effective.some((held) => fold(held) === rule);
}

type Token =
  | { readonly kind: "any_dirs" }
  | { readonly kind: "trailing_any" }
  | { readonly kind: "any" }
  | { readonly kind: "star" }
  | { readonly kind: "qmark" }
  | { readonly kind: "lit"; readonly text: string; readonly chars: readonly string[] };

interface CompiledRule {
  readonly tokens: readonly Token[];
  readonly hasQmark: boolean;
}

/**
 * `**` spans segments (any character, including control characters and line terminators), `*` and `?` stay within
 * one; the rule is folded to one spelling first. Undefined for a rule that, as written or folded, is not a plain
 * relative glob, changes segment boundaries under normalization, or uses unsupported syntax.
 */
function compileRule(written: string): CompiledRule | undefined {
  const folded = foldPlain(written);
  if (folded === undefined || UNSUPPORTED.test(written) || UNSUPPORTED.test(folded)) return undefined;
  return tokenize(folded);
}

function tokenize(glob: string): CompiledRule {
  const chars = [...glob];
  const tokens: Token[] = [];
  let literal: string[] = [];
  const push = (token: Token): void => {
    if (literal.length > 0) tokens.push({ kind: "lit", text: literal.join(""), chars: literal });
    literal = [];
    tokens.push(token);
  };
  let hasQmark = false;
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    if (ch === undefined) continue;
    if (ch === "*" && chars[i + 1] === "*" && chars[i + 2] === "/") {
      push({ kind: "any_dirs" });
      i += 2;
    } else if (ch === "/" && chars[i + 1] === "*" && chars[i + 2] === "*" && i + 3 === chars.length) {
      push({ kind: "trailing_any" });
      i += 2;
    } else if (ch === "*" && chars[i + 1] === "*") {
      push({ kind: "any" });
      i += 1;
    } else if (ch === "*") {
      push({ kind: "star" });
    } else if (ch === "?") {
      push({ kind: "qmark" });
      hasQmark = true;
    } else {
      literal.push(ch);
    }
  }
  if (literal.length > 0) tokens.push({ kind: "lit", text: literal.join(""), chars: literal });
  return { tokens, hasQmark };
}

interface PreparedPath {
  readonly text: string;
  readonly chars: readonly string[];
  /** At index `j`, the folded code-point width of the single NFC code point starting at `j` (so `?` covers expansions like `ß` -> `ss`). */
  readonly spans: readonly number[];
  readonly alignmentLost: boolean;
}

function preparePath(raw: string): PreparedPath | undefined {
  const folded = foldPlain(raw);
  if (folded === undefined) return undefined;
  const chars = [...folded];
  const spans: number[] = [];
  let idx = 0;
  let aligned = true;
  for (const cp of [...raw.normalize("NFC")]) {
    const piece = [...fold(cp)];
    if (idx + piece.length > chars.length || piece.some((c, k) => chars[idx + k] !== c)) {
      aligned = false;
      break;
    }
    spans.push(piece.length);
    for (let k = 1; k < piece.length; k++) spans.push(1);
    idx += piece.length;
  }
  if (idx !== chars.length) aligned = false;
  return { text: folded, chars, spans: aligned ? spans : [], alignmentLost: !aligned };
}

/** Linear-per-token DP glob matcher over Unicode code points (no exponential backtracking). */
function matchTokens(
  tokens: readonly Token[],
  text: string,
  chars: readonly string[],
  spans: readonly number[] = [],
): boolean {
  // Most rules end here. Without this, thousands of rules on a large change hold up the process for half a minute.
  if (tokens.some((token) => token.kind === "lit" && !text.includes(token.text))) return false;
  const n = chars.length;
  let reach = new Uint8Array(n + 1);
  reach[0] = 1;
  for (const tok of tokens) {
    const next = new Uint8Array(n + 1);
    switch (tok.kind) {
      case "any_dirs": {
        let seen = false;
        for (let j = 0; j <= n; j++) {
          if (reach[j] === 1) {
            next[j] = 1;
            seen = true;
          }
          if (seen && j > 0 && chars[j - 1] === "/") next[j] = 1;
        }
        break;
      }
      case "trailing_any":
        for (let j = 0; j <= n; j++) {
          if (reach[j] !== 1) continue;
          next[j] = 1;
          if (chars[j] === "/") next[n] = 1;
        }
        break;
      case "any":
        for (let j = 0; j <= n; j++) {
          if (reach[j] !== 1) continue;
          next.fill(1, j);
          break;
        }
        break;
      case "star": {
        let active = false;
        for (let j = 0; j <= n; j++) {
          if (reach[j] === 1) active = true;
          if (active) next[j] = 1;
          if (j < n && chars[j] === "/") active = false;
        }
        break;
      }
      case "qmark":
        for (let j = 0; j < n; j++) {
          if (reach[j] !== 1 || chars[j] === "/") continue;
          next[j + 1] = 1;
          const span = spans[j] ?? 1;
          if (span > 1 && j + span <= n) next[j + span] = 1;
        }
        break;
      case "lit":
        for (let j = 0; j + tok.chars.length <= n; j++)
          if (reach[j] === 1 && tok.chars.every((ch, k) => chars[j + k] === ch)) next[j + tok.chars.length] = 1;
        break;
    }
    if (!next.includes(1)) return false;
    reach = next;
  }
  return reach[n] === 1;
}

/**
 * The protected paths among `paths`, with every rule each one hits, in path then rule order. Fails closed: a path
 * that is not plain (or whose normalization changes segments) is reported as a hit, and a rule that is not a plain
 * glob, changes segments under normalization, or uses unsupported syntax covers every path.
 */
export function matchProtected(paths: readonly string[], rules: readonly string[]): ProtectedHit[] {
  const compiled = rules.map((rule) => ({ rule, compiled: compileRule(rule) }));
  const hits: ProtectedHit[] = [];
  for (const path of paths) {
    const prepared = preparePath(path);
    if (prepared === undefined) {
      hits.push({ path, unnormalized: true });
      continue;
    }
    for (const { rule, compiled: c } of compiled) {
      if (
        c === undefined ||
        (c.hasQmark && prepared.alignmentLost) ||
        matchTokens(c.tokens, prepared.text, prepared.chars, prepared.spans)
      )
        hits.push({ path, rule });
    }
  }
  return hits;
}

/**
 * The tokens of a scope glob, or undefined if it grants nothing. A scope permits, so it is read narrowly: `**` must be
 * a whole segment, and a trailing one covers what is below its folder, not the folder's own path. Folding only decides
 * whether the spelling is plain; matching stays exact.
 */
function scopeTokens(glob: string): readonly Token[] | undefined {
  if (foldPlain(glob) === undefined || UNSUPPORTED.test(glob)) return undefined;
  if (glob.split("/").some((s) => s !== "**" && s.includes("**"))) return undefined;
  return tokenize(glob.endsWith("/**") ? `${glob}/*` : glob).tokens;
}

/** Returns paths that lack a matching scope glob, in input order. Unreadable paths and invalid globs grant no scope. */
export function outsideScope(paths: readonly string[], scope: readonly string[]): string[] {
  const globs = scope.flatMap((glob) => {
    const tokens = scopeTokens(glob);
    return tokens === undefined ? [] : [tokens];
  });
  return paths.filter((path) => {
    if (foldPlain(path) === undefined) return true;
    const chars = [...path];
    return !globs.some((tokens) => matchTokens(tokens, path, chars));
  });
}
