/** Split a plain repo-relative path into segments, or undefined if not plain (empty, ill-formed, `\`, NUL, `.`, `..`, empty segment). */
function plainSegments(path: string): readonly string[] | undefined {
  if (path === "" || !path.isWellFormed() || path.includes("\\") || path.includes("\u0000")) return undefined;
  const segments = path.split("/");
  return segments.every((s) => s !== "" && s !== "." && s !== "..") ? segments : undefined;
}

/** Glob syntax beyond `*`, `**` and `?` (including extglobs), or edge whitespace: a rule using it cannot be matched as written. */
export function unsupportedGlobSyntax(path: string): boolean {
  return /[[\]{}!]|[@+*?]\(|^\s|\s$/.test(path);
}

/**
 * One spelling for every equivalent one: compatibility normalization (fullwidth and other compatibility forms,
 * composed and decomposed accents) and Unicode full case folding (including sharp s / capital sharp S and Greek
 * final sigma). Locale-independent and idempotent; only makes more paths match, so it can only widen protection.
 */
export function foldPath(s: string): string {
  return s.normalize("NFKC").toLowerCase().toUpperCase().toLowerCase().replaceAll("\u03c2", "\u03c3").normalize("NFKC");
}

/**
 * Fold a plain relative path or rule, failing closed (returning undefined) if either the raw or folded form is
 * not plain or if normalization changes segment boundaries (e.g. fullwidth solidus `／` or `℀` introducing `/`).
 */
export function foldPlainPath(raw: string): string | undefined {
  const rawSegments = plainSegments(raw);
  if (rawSegments === undefined) return undefined;
  const folded = foldPath(raw);
  const foldedSegments = plainSegments(folded);
  if (foldedSegments === undefined || foldedSegments.length !== rawSegments.length) return undefined;
  return folded;
}

/** Return the comparison key for a literal repository root or subtree, never a general glob. */
export function foldLiteralRoot(path: string): string | undefined {
  const plain = path.endsWith("/**") ? path.slice(0, -3) : path;
  const folded = foldPlainPath(plain);
  const invalid = (s: string) => unsupportedGlobSyntax(s) || /^[a-z]:|[*?\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/iu.test(s);
  return folded === undefined || invalid(plain) || invalid(folded) ? undefined : folded;
}
