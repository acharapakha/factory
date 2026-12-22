// The string formats the wire profile allows, as pure functions. Generated standalone validators
// import this module through Ajv's `code.formats`, so they need no `ajv-formats` at runtime.
// Ajv calls a format function only on strings.

/** One spelling per instant: exactly what `Date.prototype.toISOString` produces for years 0000–9999. */
export const INSTANT_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

/**
 * `date-time`: a UTC instant in its one canonical spelling, and a real calendar time (no
 * 30 February, no hour 24, no leap second, no offset other than `Z`).
 */
export function dateTime(value: string): boolean {
  if (!INSTANT_PATTERN.test(value)) return false;
  const ms = Date.parse(value);
  return !Number.isNaN(ms) && new Date(ms).toISOString() === value;
}

/**
 * `uri`: an absolute RFC 3986 URI: a scheme, then only the characters RFC 3986 allows, with every
 * `%` starting a two-hex-digit escape.
 */
export function uri(value: string): boolean {
  return (
    /^[A-Za-z][A-Za-z0-9+.-]*:(?:[A-Za-z0-9\-._~:/?#[\]@!$&'()*+,;=]|%[0-9A-Fa-f]{2})*$/.test(value) &&
    URL.canParse(value)
  );
}

/** `uuid`: the RFC 9562 hyphenated form, lowercase only, so one UUID has one spelling. */
export function uuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value);
}

/** The table Ajv's generated code indexes by format name. */
const formats: { readonly "date-time": typeof dateTime; readonly uri: typeof uri; readonly uuid: typeof uuid } = {
  "date-time": dateTime,
  uri,
  uuid,
};
export default formats;
