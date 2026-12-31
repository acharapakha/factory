// How the client reads an answer of a factory that can be newer than the client itself.

interface SchemaError {
  keyword: string;
  instancePath: string;
  schemaPath: string;
  params: Record<string, unknown>;
}

/** A generated validator, which leaves its errors on the function. */
export type Validator<T> = ((value: unknown) => value is T) & { readonly errors?: readonly SchemaError[] | null };

/** Maps in answers. Their keys are data and not fields, but a wrong one is reported in the same way. */
const MAP = /\/(?:memberOrigins|parameters|oneOf\/0\/properties\/value)\/additionalProperties$/;

/**
 * The part of an answer that this version knows, checked as strictly as a request. Fields that a newer factory added
 * are left out of it, so that no rule reads a meaning into them. Undefined if anything else is wrong.
 */
export function knownAnswer<T>(validate: Validator<T>, value: unknown): T | undefined {
  if (validate(value)) return value;
  const errors = validate.errors ?? [];
  // A setting is one member or, without `member`, the map of all. Its validator tries both forms and reports for both.
  const whole = errors.some(({ keyword }) => keyword === "oneOf") && !Object.hasOwn(Object(value), "member");
  const known: unknown = structuredClone(value);
  for (const { keyword, instancePath, schemaPath, params } of errors) {
    if (keyword !== "additionalProperties" || MAP.test(schemaPath) || (whole && instancePath === "/value")) continue;
    let node = known as Record<string, unknown>;
    for (const key of instancePath.split("/").slice(1))
      node = node[key.replaceAll("~1", "/").replaceAll("~0", "~")] as Record<string, unknown>;
    delete node[String(params.additionalProperty)];
  }
  return validate(known) ? known : undefined;
}
