// The wire profile's format and annotation lists. The generator builds every validator with them, so
// the frozen check pins this file by digest (scripts/frozen.ts); the rest of the profile lint may change
// without re-pinning. Dev-only.

/** The closed format list. */
export const FORMATS = ["date-time", "uri", "uuid"] as const;

/** The x-factory annotations; Ajv registers each as annotation-only. */
export const ANNOTATIONS = [
  "x-factory-brand",
  "x-factory-generic",
  "x-factory-set",
  "x-factory-open",
  "x-factory-map",
  "x-factory-digest",
  "x-factory-param",
] as const;
