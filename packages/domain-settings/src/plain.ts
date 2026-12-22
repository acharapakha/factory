// Plain-data helpers shared by the settings rules.

export function isPlainObject(v: unknown): v is Readonly<Record<string, unknown>> {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return false;
  const p: object | null = Object.getPrototypeOf(v);
  return p === null || Object.getPrototypeOf(p) === null;
}
export function collectUnique<K, V>(xs: unknown, okX: (v: unknown) => v is V, key: (v: V) => K): Map<K, V> | undefined {
  if (!Array.isArray(xs)) return undefined;
  const m = new Map<K, V>();
  for (const x of xs) {
    if (!okX(x) || m.has(key(x))) return undefined;
    m.set(key(x), x);
  }
  return m;
}
/** The own entry of a map; never one its prototype holds. */
export const own = <T>(m: Readonly<Record<string, T>>, k: string): T | undefined =>
  Object.hasOwn(m, k) ? m[k] : undefined;
export function deepFreeze<T>(v: T): T {
  if (typeof v === "object" && v !== null) {
    for (const c of Object.values(v)) deepFreeze(c);
    Object.freeze(v);
  }
  return v;
}
export function clonePlain<T>(v: T): T {
  if (Array.isArray(v)) return v.map((x: unknown) => clonePlain(x)) as T;
  if (!isPlainObject(v)) return v;
  return Object.fromEntries(
    Object.entries(v)
      .filter(([, x]) => x !== undefined)
      .map(([k, x]) => [k, clonePlain(x)]),
  ) as T;
}
export function deepSame(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => deepSame(x, b[i]));
  if (!isPlainObject(a) || !isPlainObject(b)) return false;
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every((k) => Object.hasOwn(b, k) && deepSame(a[k], b[k]));
}
