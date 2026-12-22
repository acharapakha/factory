// A small wire-profile family: a closed object, a tagged union with discriminator,
// a date-time format + pattern, a string with maxLength (pulls in ucs2length), uniqueItems (pulls in equal).
export const instant = {
  $id: "urn:factory:common:Instant:1",
  type: "string",
  format: "date-time",
  pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$",
};
export const probeResult = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:effects:ProbeResult:1",
  type: "object",
  discriminator: { propertyName: "variant" },
  oneOf: [
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "authoritative", "at"],
      properties: {
        variant: { const: "absent" },
        authoritative: { type: "boolean" },
        at: { $ref: "urn:factory:common:Instant:1" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "ref", "tags"],
      properties: {
        variant: { const: "present_matching" },
        ref: { type: "string", maxLength: 128 },
        tags: {
          type: "array",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["k"],
            properties: { k: { type: "string" } },
          },
          uniqueItems: true,
        },
        journalRef: { type: "string" },
      },
    },
  ],
};
