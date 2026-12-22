import * as req0__ns from "../../src/formats.ts";

const req0 = req0__ns.default ?? req0__ns;

import * as req1__ns from "ajv/dist/runtime/equal.js";

const req1 = req1__ns.default ?? req1__ns;

import * as req2__ns from "ajv/dist/runtime/ucs2length.js";

const req2 = req2__ns.default ?? req2__ns;
("use strict");
export const validateMeasurementQuality = validate20;
const schema31 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:usage:MeasurementQuality:1",
  title: "MeasurementQuality",
  description:
    "The one shared measurement-quality enum. measured is a verified direct measurement; reported is a provider or harness assertion with no independent measurement; estimated is an inferred quantity. Quality, availability and freshness are independent.",
  type: "string",
  enum: ["measured", "reported", "estimated"],
};
function validate20(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:usage:MeasurementQuality:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate20.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (typeof data !== "string") {
    const err0 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "string" },
      message: "must be string",
    };
    if (vErrors === null) {
      vErrors = [err0];
    } else {
      vErrors.push(err0);
    }
    errors++;
  }
  if (!(data === "measured" || data === "reported" || data === "estimated")) {
    const err1 = {
      instancePath,
      schemaPath: "#/enum",
      keyword: "enum",
      params: { allowedValues: schema31.enum },
      message: "must be equal to one of the allowed values",
    };
    if (vErrors === null) {
      vErrors = [err1];
    } else {
      vErrors.push(err1);
    }
    errors++;
  }
  validate20.errors = vErrors;
  return errors === 0;
}
validate20.evaluated = { dynamicProps: false, dynamicItems: false };
export const validateObservationDisposition = validate21;
const schema32 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:usage:ObservationDisposition:1",
  title: "ObservationDisposition",
  $comment:
    "lifecycle: draft. The design names this shape without fields; the owning feature sets the final fields before it moves to published.",
  description:
    "The result of usage.observe.v1: the observation was accepted at a revision, or it is older than, or the same as, the current one, which stays. Two observations are never added together.",
  type: "object",
  discriminator: { propertyName: "variant" },
  oneOf: [
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "revision"],
      properties: {
        variant: { const: "accepted" },
        revision: { type: "integer", minimum: 0, maximum: 9007199254740991 },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "currentRevision"],
      properties: {
        variant: { const: "superseded" },
        currentRevision: { type: "integer", minimum: 0, maximum: 9007199254740991 },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "currentRevision"],
      properties: {
        variant: { const: "duplicate" },
        currentRevision: { type: "integer", minimum: 0, maximum: 9007199254740991 },
      },
    },
  ],
};
function validate21(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:usage:ObservationDisposition:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate21.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (data && typeof data == "object" && !Array.isArray(data)) {
    const tag0 = data.variant;
    if (typeof tag0 == "string") {
      if (tag0 === "accepted") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.variant === undefined) {
            const err0 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "variant" },
              message: "must have required property '" + "variant" + "'",
            };
            if (vErrors === null) {
              vErrors = [err0];
            } else {
              vErrors.push(err0);
            }
            errors++;
          }
          if (data.revision === undefined) {
            const err1 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "revision" },
              message: "must have required property '" + "revision" + "'",
            };
            if (vErrors === null) {
              vErrors = [err1];
            } else {
              vErrors.push(err1);
            }
            errors++;
          }
          for (const key0 in data) {
            if (!(key0 === "variant" || key0 === "revision")) {
              const err2 = {
                instancePath,
                schemaPath: "#/oneOf/0/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key0 },
                message: "must NOT have additional properties",
              };
              if (vErrors === null) {
                vErrors = [err2];
              } else {
                vErrors.push(err2);
              }
              errors++;
            }
          }
          if (data.variant !== undefined) {
            if ("accepted" !== data.variant) {
              const err3 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/0/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "accepted" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err3];
              } else {
                vErrors.push(err3);
              }
              errors++;
            }
          }
          if (data.revision !== undefined) {
            let data1 = data.revision;
            if (!(typeof data1 == "number" && !(data1 % 1) && !isNaN(data1) && isFinite(data1))) {
              const err4 = {
                instancePath: instancePath + "/revision",
                schemaPath: "#/oneOf/0/properties/revision/type",
                keyword: "type",
                params: { type: "integer" },
                message: "must be integer",
              };
              if (vErrors === null) {
                vErrors = [err4];
              } else {
                vErrors.push(err4);
              }
              errors++;
            }
            if (typeof data1 == "number" && isFinite(data1)) {
              if (data1 > 9007199254740991 || isNaN(data1)) {
                const err5 = {
                  instancePath: instancePath + "/revision",
                  schemaPath: "#/oneOf/0/properties/revision/maximum",
                  keyword: "maximum",
                  params: { comparison: "<=", limit: 9007199254740991 },
                  message: "must be <= 9007199254740991",
                };
                if (vErrors === null) {
                  vErrors = [err5];
                } else {
                  vErrors.push(err5);
                }
                errors++;
              }
              if (data1 < 0 || isNaN(data1)) {
                const err6 = {
                  instancePath: instancePath + "/revision",
                  schemaPath: "#/oneOf/0/properties/revision/minimum",
                  keyword: "minimum",
                  params: { comparison: ">=", limit: 0 },
                  message: "must be >= 0",
                };
                if (vErrors === null) {
                  vErrors = [err6];
                } else {
                  vErrors.push(err6);
                }
                errors++;
              }
            }
          }
        } else {
          const err7 = {
            instancePath,
            schemaPath: "#/oneOf/0/type",
            keyword: "type",
            params: { type: "object" },
            message: "must be object",
          };
          if (vErrors === null) {
            vErrors = [err7];
          } else {
            vErrors.push(err7);
          }
          errors++;
        }
        var props0 = true;
      } else if (tag0 === "superseded") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.variant === undefined) {
            const err8 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "variant" },
              message: "must have required property '" + "variant" + "'",
            };
            if (vErrors === null) {
              vErrors = [err8];
            } else {
              vErrors.push(err8);
            }
            errors++;
          }
          if (data.currentRevision === undefined) {
            const err9 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "currentRevision" },
              message: "must have required property '" + "currentRevision" + "'",
            };
            if (vErrors === null) {
              vErrors = [err9];
            } else {
              vErrors.push(err9);
            }
            errors++;
          }
          for (const key1 in data) {
            if (!(key1 === "variant" || key1 === "currentRevision")) {
              const err10 = {
                instancePath,
                schemaPath: "#/oneOf/1/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key1 },
                message: "must NOT have additional properties",
              };
              if (vErrors === null) {
                vErrors = [err10];
              } else {
                vErrors.push(err10);
              }
              errors++;
            }
          }
          if (data.variant !== undefined) {
            if ("superseded" !== data.variant) {
              const err11 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/1/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "superseded" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err11];
              } else {
                vErrors.push(err11);
              }
              errors++;
            }
          }
          if (data.currentRevision !== undefined) {
            let data3 = data.currentRevision;
            if (!(typeof data3 == "number" && !(data3 % 1) && !isNaN(data3) && isFinite(data3))) {
              const err12 = {
                instancePath: instancePath + "/currentRevision",
                schemaPath: "#/oneOf/1/properties/currentRevision/type",
                keyword: "type",
                params: { type: "integer" },
                message: "must be integer",
              };
              if (vErrors === null) {
                vErrors = [err12];
              } else {
                vErrors.push(err12);
              }
              errors++;
            }
            if (typeof data3 == "number" && isFinite(data3)) {
              if (data3 > 9007199254740991 || isNaN(data3)) {
                const err13 = {
                  instancePath: instancePath + "/currentRevision",
                  schemaPath: "#/oneOf/1/properties/currentRevision/maximum",
                  keyword: "maximum",
                  params: { comparison: "<=", limit: 9007199254740991 },
                  message: "must be <= 9007199254740991",
                };
                if (vErrors === null) {
                  vErrors = [err13];
                } else {
                  vErrors.push(err13);
                }
                errors++;
              }
              if (data3 < 0 || isNaN(data3)) {
                const err14 = {
                  instancePath: instancePath + "/currentRevision",
                  schemaPath: "#/oneOf/1/properties/currentRevision/minimum",
                  keyword: "minimum",
                  params: { comparison: ">=", limit: 0 },
                  message: "must be >= 0",
                };
                if (vErrors === null) {
                  vErrors = [err14];
                } else {
                  vErrors.push(err14);
                }
                errors++;
              }
            }
          }
        } else {
          const err15 = {
            instancePath,
            schemaPath: "#/oneOf/1/type",
            keyword: "type",
            params: { type: "object" },
            message: "must be object",
          };
          if (vErrors === null) {
            vErrors = [err15];
          } else {
            vErrors.push(err15);
          }
          errors++;
        }
        if (props0 !== true) {
          props0 = true;
        }
      } else if (tag0 === "duplicate") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.variant === undefined) {
            const err16 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "variant" },
              message: "must have required property '" + "variant" + "'",
            };
            if (vErrors === null) {
              vErrors = [err16];
            } else {
              vErrors.push(err16);
            }
            errors++;
          }
          if (data.currentRevision === undefined) {
            const err17 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "currentRevision" },
              message: "must have required property '" + "currentRevision" + "'",
            };
            if (vErrors === null) {
              vErrors = [err17];
            } else {
              vErrors.push(err17);
            }
            errors++;
          }
          for (const key2 in data) {
            if (!(key2 === "variant" || key2 === "currentRevision")) {
              const err18 = {
                instancePath,
                schemaPath: "#/oneOf/2/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key2 },
                message: "must NOT have additional properties",
              };
              if (vErrors === null) {
                vErrors = [err18];
              } else {
                vErrors.push(err18);
              }
              errors++;
            }
          }
          if (data.variant !== undefined) {
            if ("duplicate" !== data.variant) {
              const err19 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/2/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "duplicate" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err19];
              } else {
                vErrors.push(err19);
              }
              errors++;
            }
          }
          if (data.currentRevision !== undefined) {
            let data5 = data.currentRevision;
            if (!(typeof data5 == "number" && !(data5 % 1) && !isNaN(data5) && isFinite(data5))) {
              const err20 = {
                instancePath: instancePath + "/currentRevision",
                schemaPath: "#/oneOf/2/properties/currentRevision/type",
                keyword: "type",
                params: { type: "integer" },
                message: "must be integer",
              };
              if (vErrors === null) {
                vErrors = [err20];
              } else {
                vErrors.push(err20);
              }
              errors++;
            }
            if (typeof data5 == "number" && isFinite(data5)) {
              if (data5 > 9007199254740991 || isNaN(data5)) {
                const err21 = {
                  instancePath: instancePath + "/currentRevision",
                  schemaPath: "#/oneOf/2/properties/currentRevision/maximum",
                  keyword: "maximum",
                  params: { comparison: "<=", limit: 9007199254740991 },
                  message: "must be <= 9007199254740991",
                };
                if (vErrors === null) {
                  vErrors = [err21];
                } else {
                  vErrors.push(err21);
                }
                errors++;
              }
              if (data5 < 0 || isNaN(data5)) {
                const err22 = {
                  instancePath: instancePath + "/currentRevision",
                  schemaPath: "#/oneOf/2/properties/currentRevision/minimum",
                  keyword: "minimum",
                  params: { comparison: ">=", limit: 0 },
                  message: "must be >= 0",
                };
                if (vErrors === null) {
                  vErrors = [err22];
                } else {
                  vErrors.push(err22);
                }
                errors++;
              }
            }
          }
        } else {
          const err23 = {
            instancePath,
            schemaPath: "#/oneOf/2/type",
            keyword: "type",
            params: { type: "object" },
            message: "must be object",
          };
          if (vErrors === null) {
            vErrors = [err23];
          } else {
            vErrors.push(err23);
          }
          errors++;
        }
        if (props0 !== true) {
          props0 = true;
        }
      } else {
        const err24 = {
          instancePath,
          schemaPath: "#/discriminator",
          keyword: "discriminator",
          params: { error: "mapping", tag: "variant", tagValue: tag0 },
          message: 'value of tag "variant" must be in oneOf',
        };
        if (vErrors === null) {
          vErrors = [err24];
        } else {
          vErrors.push(err24);
        }
        errors++;
      }
    } else {
      const err25 = {
        instancePath,
        schemaPath: "#/discriminator",
        keyword: "discriminator",
        params: { error: "tag", tag: "variant", tagValue: tag0 },
        message: 'tag "variant" must be string',
      };
      if (vErrors === null) {
        vErrors = [err25];
      } else {
        vErrors.push(err25);
      }
      errors++;
    }
  } else {
    const err26 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "object" },
      message: "must be object",
    };
    if (vErrors === null) {
      vErrors = [err26];
    } else {
      vErrors.push(err26);
    }
    errors++;
  }
  validate21.errors = vErrors;
  evaluated0.props = props0;
  return errors === 0;
}
validate21.evaluated = { dynamicProps: true, dynamicItems: false };
export const validateQuotaObservation = validate22;
const schema33 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:usage:QuotaObservation:1",
  title: "QuotaObservation",
  $comment:
    "lifecycle: draft. The design names this shape without fields; the owning feature sets the final fields before it moves to published.",
  description:
    "The result of session.pollQuota.v1 and the input of usage.observe.v1: what one poll saw of a provider account, with its origin and measurement quality, or that the provider gave no quota reading. Accounting assigns the revision when it accepts it.",
  type: "object",
  discriminator: { propertyName: "variant" },
  oneOf: [
    {
      type: "object",
      additionalProperties: false,
      required: [
        "variant",
        "provider",
        "providerAccountRef",
        "observedAt",
        "origin",
        "windows",
        "measurementQuality",
        "evidenceRef",
      ],
      properties: {
        variant: { const: "observed" },
        provider: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
        providerAccountRef: { $ref: "urn:factory:common:Id:1" },
        observedAt: { $ref: "urn:factory:common:Instant:1" },
        origin: { type: "string", enum: ["rpc", "cli_command", "stream"] },
        windows: {
          type: "array",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["kind", "unit", "limitReached"],
            properties: {
              kind: { type: "string", pattern: "^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$" },
              remaining: { type: "number", minimum: 0 },
              unit: { type: "string", enum: ["percent", "tokens", "requests", "unknown"] },
              resetsAt: { $ref: "urn:factory:common:Instant:1" },
              limitReached: { type: "boolean" },
            },
          },
        },
        measurementQuality: { $ref: "urn:factory:usage:MeasurementQuality:1" },
        evidenceRef: { $ref: "urn:factory:common:Id:1" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "provider", "providerAccountRef", "observedAt"],
      properties: {
        variant: { const: "unavailable" },
        provider: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
        providerAccountRef: { $ref: "urn:factory:common:Id:1" },
        observedAt: { $ref: "urn:factory:common:Instant:1" },
      },
    },
  ],
};
const schema34 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:Id:1",
  title: "Id",
  description:
    "An opaque identifier with no kernel brand. ASCII only, so a digest never depends on Unicode normalization.",
  type: "string",
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
};
const schema35 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:Instant:1",
  title: "Instant",
  description:
    "A UTC instant in its one spelling, exactly what Date.prototype.toISOString produces. The wire form is this string, not the kernel Instant (epoch milliseconds).",
  type: "string",
  format: "date-time",
  pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$",
};
const pattern4 = new RegExp("^[a-z][a-z0-9_-]{0,63}$", "u");
const pattern5 = new RegExp("^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$", "u");
const pattern6 = new RegExp("^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$", "u");
const pattern7 = new RegExp("^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$", "u");
const formats0 = req0["date-time"];
function validate22(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:usage:QuotaObservation:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate22.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (data && typeof data == "object" && !Array.isArray(data)) {
    const tag0 = data.variant;
    if (typeof tag0 == "string") {
      if (tag0 === "observed") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.variant === undefined) {
            const err0 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "variant" },
              message: "must have required property '" + "variant" + "'",
            };
            if (vErrors === null) {
              vErrors = [err0];
            } else {
              vErrors.push(err0);
            }
            errors++;
          }
          if (data.provider === undefined) {
            const err1 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "provider" },
              message: "must have required property '" + "provider" + "'",
            };
            if (vErrors === null) {
              vErrors = [err1];
            } else {
              vErrors.push(err1);
            }
            errors++;
          }
          if (data.providerAccountRef === undefined) {
            const err2 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "providerAccountRef" },
              message: "must have required property '" + "providerAccountRef" + "'",
            };
            if (vErrors === null) {
              vErrors = [err2];
            } else {
              vErrors.push(err2);
            }
            errors++;
          }
          if (data.observedAt === undefined) {
            const err3 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "observedAt" },
              message: "must have required property '" + "observedAt" + "'",
            };
            if (vErrors === null) {
              vErrors = [err3];
            } else {
              vErrors.push(err3);
            }
            errors++;
          }
          if (data.origin === undefined) {
            const err4 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "origin" },
              message: "must have required property '" + "origin" + "'",
            };
            if (vErrors === null) {
              vErrors = [err4];
            } else {
              vErrors.push(err4);
            }
            errors++;
          }
          if (data.windows === undefined) {
            const err5 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "windows" },
              message: "must have required property '" + "windows" + "'",
            };
            if (vErrors === null) {
              vErrors = [err5];
            } else {
              vErrors.push(err5);
            }
            errors++;
          }
          if (data.measurementQuality === undefined) {
            const err6 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "measurementQuality" },
              message: "must have required property '" + "measurementQuality" + "'",
            };
            if (vErrors === null) {
              vErrors = [err6];
            } else {
              vErrors.push(err6);
            }
            errors++;
          }
          if (data.evidenceRef === undefined) {
            const err7 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "evidenceRef" },
              message: "must have required property '" + "evidenceRef" + "'",
            };
            if (vErrors === null) {
              vErrors = [err7];
            } else {
              vErrors.push(err7);
            }
            errors++;
          }
          for (const key0 in data) {
            if (
              !(
                key0 === "variant" ||
                key0 === "provider" ||
                key0 === "providerAccountRef" ||
                key0 === "observedAt" ||
                key0 === "origin" ||
                key0 === "windows" ||
                key0 === "measurementQuality" ||
                key0 === "evidenceRef"
              )
            ) {
              const err8 = {
                instancePath,
                schemaPath: "#/oneOf/0/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key0 },
                message: "must NOT have additional properties",
              };
              if (vErrors === null) {
                vErrors = [err8];
              } else {
                vErrors.push(err8);
              }
              errors++;
            }
          }
          if (data.variant !== undefined) {
            if ("observed" !== data.variant) {
              const err9 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/0/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "observed" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err9];
              } else {
                vErrors.push(err9);
              }
              errors++;
            }
          }
          if (data.provider !== undefined) {
            let data1 = data.provider;
            if (typeof data1 === "string") {
              if (!pattern4.test(data1)) {
                const err10 = {
                  instancePath: instancePath + "/provider",
                  schemaPath: "#/oneOf/0/properties/provider/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                  message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err10];
                } else {
                  vErrors.push(err10);
                }
                errors++;
              }
            } else {
              const err11 = {
                instancePath: instancePath + "/provider",
                schemaPath: "#/oneOf/0/properties/provider/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err11];
              } else {
                vErrors.push(err11);
              }
              errors++;
            }
          }
          if (data.providerAccountRef !== undefined) {
            let data2 = data.providerAccountRef;
            if (typeof data2 === "string") {
              if (!pattern5.test(data2)) {
                const err12 = {
                  instancePath: instancePath + "/providerAccountRef",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err12];
                } else {
                  vErrors.push(err12);
                }
                errors++;
              }
            } else {
              const err13 = {
                instancePath: instancePath + "/providerAccountRef",
                schemaPath: "urn:factory:common:Id:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err13];
              } else {
                vErrors.push(err13);
              }
              errors++;
            }
          }
          if (data.observedAt !== undefined) {
            let data3 = data.observedAt;
            if (typeof data3 === "string") {
              if (!pattern6.test(data3)) {
                const err14 = {
                  instancePath: instancePath + "/observedAt",
                  schemaPath: "urn:factory:common:Instant:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
                  message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err14];
                } else {
                  vErrors.push(err14);
                }
                errors++;
              }
              if (!formats0(data3)) {
                const err15 = {
                  instancePath: instancePath + "/observedAt",
                  schemaPath: "urn:factory:common:Instant:1/format",
                  keyword: "format",
                  params: { format: "date-time" },
                  message: 'must match format "' + "date-time" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err15];
                } else {
                  vErrors.push(err15);
                }
                errors++;
              }
            } else {
              const err16 = {
                instancePath: instancePath + "/observedAt",
                schemaPath: "urn:factory:common:Instant:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err16];
              } else {
                vErrors.push(err16);
              }
              errors++;
            }
          }
          if (data.origin !== undefined) {
            let data4 = data.origin;
            if (typeof data4 !== "string") {
              const err17 = {
                instancePath: instancePath + "/origin",
                schemaPath: "#/oneOf/0/properties/origin/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err17];
              } else {
                vErrors.push(err17);
              }
              errors++;
            }
            if (!(data4 === "rpc" || data4 === "cli_command" || data4 === "stream")) {
              const err18 = {
                instancePath: instancePath + "/origin",
                schemaPath: "#/oneOf/0/properties/origin/enum",
                keyword: "enum",
                params: { allowedValues: schema33.oneOf[0].properties.origin.enum },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err18];
              } else {
                vErrors.push(err18);
              }
              errors++;
            }
          }
          if (data.windows !== undefined) {
            let data5 = data.windows;
            if (Array.isArray(data5)) {
              const len0 = data5.length;
              for (let i0 = 0; i0 < len0; i0++) {
                let data6 = data5[i0];
                if (data6 && typeof data6 == "object" && !Array.isArray(data6)) {
                  if (data6.kind === undefined) {
                    const err19 = {
                      instancePath: instancePath + "/windows/" + i0,
                      schemaPath: "#/oneOf/0/properties/windows/items/required",
                      keyword: "required",
                      params: { missingProperty: "kind" },
                      message: "must have required property '" + "kind" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err19];
                    } else {
                      vErrors.push(err19);
                    }
                    errors++;
                  }
                  if (data6.unit === undefined) {
                    const err20 = {
                      instancePath: instancePath + "/windows/" + i0,
                      schemaPath: "#/oneOf/0/properties/windows/items/required",
                      keyword: "required",
                      params: { missingProperty: "unit" },
                      message: "must have required property '" + "unit" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err20];
                    } else {
                      vErrors.push(err20);
                    }
                    errors++;
                  }
                  if (data6.limitReached === undefined) {
                    const err21 = {
                      instancePath: instancePath + "/windows/" + i0,
                      schemaPath: "#/oneOf/0/properties/windows/items/required",
                      keyword: "required",
                      params: { missingProperty: "limitReached" },
                      message: "must have required property '" + "limitReached" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err21];
                    } else {
                      vErrors.push(err21);
                    }
                    errors++;
                  }
                  for (const key1 in data6) {
                    if (
                      !(
                        key1 === "kind" ||
                        key1 === "remaining" ||
                        key1 === "unit" ||
                        key1 === "resetsAt" ||
                        key1 === "limitReached"
                      )
                    ) {
                      const err22 = {
                        instancePath: instancePath + "/windows/" + i0,
                        schemaPath: "#/oneOf/0/properties/windows/items/additionalProperties",
                        keyword: "additionalProperties",
                        params: { additionalProperty: key1 },
                        message: "must NOT have additional properties",
                      };
                      if (vErrors === null) {
                        vErrors = [err22];
                      } else {
                        vErrors.push(err22);
                      }
                      errors++;
                    }
                  }
                  if (data6.kind !== undefined) {
                    let data7 = data6.kind;
                    if (typeof data7 === "string") {
                      if (!pattern7.test(data7)) {
                        const err23 = {
                          instancePath: instancePath + "/windows/" + i0 + "/kind",
                          schemaPath: "#/oneOf/0/properties/windows/items/properties/kind/pattern",
                          keyword: "pattern",
                          params: { pattern: "^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$" },
                          message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$" + '"',
                        };
                        if (vErrors === null) {
                          vErrors = [err23];
                        } else {
                          vErrors.push(err23);
                        }
                        errors++;
                      }
                    } else {
                      const err24 = {
                        instancePath: instancePath + "/windows/" + i0 + "/kind",
                        schemaPath: "#/oneOf/0/properties/windows/items/properties/kind/type",
                        keyword: "type",
                        params: { type: "string" },
                        message: "must be string",
                      };
                      if (vErrors === null) {
                        vErrors = [err24];
                      } else {
                        vErrors.push(err24);
                      }
                      errors++;
                    }
                  }
                  if (data6.remaining !== undefined) {
                    let data8 = data6.remaining;
                    if (typeof data8 == "number" && isFinite(data8)) {
                      if (data8 < 0 || isNaN(data8)) {
                        const err25 = {
                          instancePath: instancePath + "/windows/" + i0 + "/remaining",
                          schemaPath: "#/oneOf/0/properties/windows/items/properties/remaining/minimum",
                          keyword: "minimum",
                          params: { comparison: ">=", limit: 0 },
                          message: "must be >= 0",
                        };
                        if (vErrors === null) {
                          vErrors = [err25];
                        } else {
                          vErrors.push(err25);
                        }
                        errors++;
                      }
                    } else {
                      const err26 = {
                        instancePath: instancePath + "/windows/" + i0 + "/remaining",
                        schemaPath: "#/oneOf/0/properties/windows/items/properties/remaining/type",
                        keyword: "type",
                        params: { type: "number" },
                        message: "must be number",
                      };
                      if (vErrors === null) {
                        vErrors = [err26];
                      } else {
                        vErrors.push(err26);
                      }
                      errors++;
                    }
                  }
                  if (data6.unit !== undefined) {
                    let data9 = data6.unit;
                    if (typeof data9 !== "string") {
                      const err27 = {
                        instancePath: instancePath + "/windows/" + i0 + "/unit",
                        schemaPath: "#/oneOf/0/properties/windows/items/properties/unit/type",
                        keyword: "type",
                        params: { type: "string" },
                        message: "must be string",
                      };
                      if (vErrors === null) {
                        vErrors = [err27];
                      } else {
                        vErrors.push(err27);
                      }
                      errors++;
                    }
                    if (!(data9 === "percent" || data9 === "tokens" || data9 === "requests" || data9 === "unknown")) {
                      const err28 = {
                        instancePath: instancePath + "/windows/" + i0 + "/unit",
                        schemaPath: "#/oneOf/0/properties/windows/items/properties/unit/enum",
                        keyword: "enum",
                        params: { allowedValues: schema33.oneOf[0].properties.windows.items.properties.unit.enum },
                        message: "must be equal to one of the allowed values",
                      };
                      if (vErrors === null) {
                        vErrors = [err28];
                      } else {
                        vErrors.push(err28);
                      }
                      errors++;
                    }
                  }
                  if (data6.resetsAt !== undefined) {
                    let data10 = data6.resetsAt;
                    if (typeof data10 === "string") {
                      if (!pattern6.test(data10)) {
                        const err29 = {
                          instancePath: instancePath + "/windows/" + i0 + "/resetsAt",
                          schemaPath: "urn:factory:common:Instant:1/pattern",
                          keyword: "pattern",
                          params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
                          message:
                            'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
                        };
                        if (vErrors === null) {
                          vErrors = [err29];
                        } else {
                          vErrors.push(err29);
                        }
                        errors++;
                      }
                      if (!formats0(data10)) {
                        const err30 = {
                          instancePath: instancePath + "/windows/" + i0 + "/resetsAt",
                          schemaPath: "urn:factory:common:Instant:1/format",
                          keyword: "format",
                          params: { format: "date-time" },
                          message: 'must match format "' + "date-time" + '"',
                        };
                        if (vErrors === null) {
                          vErrors = [err30];
                        } else {
                          vErrors.push(err30);
                        }
                        errors++;
                      }
                    } else {
                      const err31 = {
                        instancePath: instancePath + "/windows/" + i0 + "/resetsAt",
                        schemaPath: "urn:factory:common:Instant:1/type",
                        keyword: "type",
                        params: { type: "string" },
                        message: "must be string",
                      };
                      if (vErrors === null) {
                        vErrors = [err31];
                      } else {
                        vErrors.push(err31);
                      }
                      errors++;
                    }
                  }
                  if (data6.limitReached !== undefined) {
                    if (typeof data6.limitReached !== "boolean") {
                      const err32 = {
                        instancePath: instancePath + "/windows/" + i0 + "/limitReached",
                        schemaPath: "#/oneOf/0/properties/windows/items/properties/limitReached/type",
                        keyword: "type",
                        params: { type: "boolean" },
                        message: "must be boolean",
                      };
                      if (vErrors === null) {
                        vErrors = [err32];
                      } else {
                        vErrors.push(err32);
                      }
                      errors++;
                    }
                  }
                } else {
                  const err33 = {
                    instancePath: instancePath + "/windows/" + i0,
                    schemaPath: "#/oneOf/0/properties/windows/items/type",
                    keyword: "type",
                    params: { type: "object" },
                    message: "must be object",
                  };
                  if (vErrors === null) {
                    vErrors = [err33];
                  } else {
                    vErrors.push(err33);
                  }
                  errors++;
                }
              }
            } else {
              const err34 = {
                instancePath: instancePath + "/windows",
                schemaPath: "#/oneOf/0/properties/windows/type",
                keyword: "type",
                params: { type: "array" },
                message: "must be array",
              };
              if (vErrors === null) {
                vErrors = [err34];
              } else {
                vErrors.push(err34);
              }
              errors++;
            }
          }
          if (data.measurementQuality !== undefined) {
            let data12 = data.measurementQuality;
            if (typeof data12 !== "string") {
              const err35 = {
                instancePath: instancePath + "/measurementQuality",
                schemaPath: "urn:factory:usage:MeasurementQuality:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err35];
              } else {
                vErrors.push(err35);
              }
              errors++;
            }
            if (!(data12 === "measured" || data12 === "reported" || data12 === "estimated")) {
              const err36 = {
                instancePath: instancePath + "/measurementQuality",
                schemaPath: "urn:factory:usage:MeasurementQuality:1/enum",
                keyword: "enum",
                params: { allowedValues: schema31.enum },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err36];
              } else {
                vErrors.push(err36);
              }
              errors++;
            }
          }
          if (data.evidenceRef !== undefined) {
            let data13 = data.evidenceRef;
            if (typeof data13 === "string") {
              if (!pattern5.test(data13)) {
                const err37 = {
                  instancePath: instancePath + "/evidenceRef",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err37];
                } else {
                  vErrors.push(err37);
                }
                errors++;
              }
            } else {
              const err38 = {
                instancePath: instancePath + "/evidenceRef",
                schemaPath: "urn:factory:common:Id:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err38];
              } else {
                vErrors.push(err38);
              }
              errors++;
            }
          }
        } else {
          const err39 = {
            instancePath,
            schemaPath: "#/oneOf/0/type",
            keyword: "type",
            params: { type: "object" },
            message: "must be object",
          };
          if (vErrors === null) {
            vErrors = [err39];
          } else {
            vErrors.push(err39);
          }
          errors++;
        }
        var props0 = true;
      } else if (tag0 === "unavailable") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.variant === undefined) {
            const err40 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "variant" },
              message: "must have required property '" + "variant" + "'",
            };
            if (vErrors === null) {
              vErrors = [err40];
            } else {
              vErrors.push(err40);
            }
            errors++;
          }
          if (data.provider === undefined) {
            const err41 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "provider" },
              message: "must have required property '" + "provider" + "'",
            };
            if (vErrors === null) {
              vErrors = [err41];
            } else {
              vErrors.push(err41);
            }
            errors++;
          }
          if (data.providerAccountRef === undefined) {
            const err42 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "providerAccountRef" },
              message: "must have required property '" + "providerAccountRef" + "'",
            };
            if (vErrors === null) {
              vErrors = [err42];
            } else {
              vErrors.push(err42);
            }
            errors++;
          }
          if (data.observedAt === undefined) {
            const err43 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "observedAt" },
              message: "must have required property '" + "observedAt" + "'",
            };
            if (vErrors === null) {
              vErrors = [err43];
            } else {
              vErrors.push(err43);
            }
            errors++;
          }
          for (const key2 in data) {
            if (
              !(key2 === "variant" || key2 === "provider" || key2 === "providerAccountRef" || key2 === "observedAt")
            ) {
              const err44 = {
                instancePath,
                schemaPath: "#/oneOf/1/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key2 },
                message: "must NOT have additional properties",
              };
              if (vErrors === null) {
                vErrors = [err44];
              } else {
                vErrors.push(err44);
              }
              errors++;
            }
          }
          if (data.variant !== undefined) {
            if ("unavailable" !== data.variant) {
              const err45 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/1/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "unavailable" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err45];
              } else {
                vErrors.push(err45);
              }
              errors++;
            }
          }
          if (data.provider !== undefined) {
            let data15 = data.provider;
            if (typeof data15 === "string") {
              if (!pattern4.test(data15)) {
                const err46 = {
                  instancePath: instancePath + "/provider",
                  schemaPath: "#/oneOf/1/properties/provider/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                  message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err46];
                } else {
                  vErrors.push(err46);
                }
                errors++;
              }
            } else {
              const err47 = {
                instancePath: instancePath + "/provider",
                schemaPath: "#/oneOf/1/properties/provider/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err47];
              } else {
                vErrors.push(err47);
              }
              errors++;
            }
          }
          if (data.providerAccountRef !== undefined) {
            let data16 = data.providerAccountRef;
            if (typeof data16 === "string") {
              if (!pattern5.test(data16)) {
                const err48 = {
                  instancePath: instancePath + "/providerAccountRef",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err48];
                } else {
                  vErrors.push(err48);
                }
                errors++;
              }
            } else {
              const err49 = {
                instancePath: instancePath + "/providerAccountRef",
                schemaPath: "urn:factory:common:Id:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err49];
              } else {
                vErrors.push(err49);
              }
              errors++;
            }
          }
          if (data.observedAt !== undefined) {
            let data17 = data.observedAt;
            if (typeof data17 === "string") {
              if (!pattern6.test(data17)) {
                const err50 = {
                  instancePath: instancePath + "/observedAt",
                  schemaPath: "urn:factory:common:Instant:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
                  message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err50];
                } else {
                  vErrors.push(err50);
                }
                errors++;
              }
              if (!formats0(data17)) {
                const err51 = {
                  instancePath: instancePath + "/observedAt",
                  schemaPath: "urn:factory:common:Instant:1/format",
                  keyword: "format",
                  params: { format: "date-time" },
                  message: 'must match format "' + "date-time" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err51];
                } else {
                  vErrors.push(err51);
                }
                errors++;
              }
            } else {
              const err52 = {
                instancePath: instancePath + "/observedAt",
                schemaPath: "urn:factory:common:Instant:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err52];
              } else {
                vErrors.push(err52);
              }
              errors++;
            }
          }
        } else {
          const err53 = {
            instancePath,
            schemaPath: "#/oneOf/1/type",
            keyword: "type",
            params: { type: "object" },
            message: "must be object",
          };
          if (vErrors === null) {
            vErrors = [err53];
          } else {
            vErrors.push(err53);
          }
          errors++;
        }
        if (props0 !== true) {
          props0 = true;
        }
      } else {
        const err54 = {
          instancePath,
          schemaPath: "#/discriminator",
          keyword: "discriminator",
          params: { error: "mapping", tag: "variant", tagValue: tag0 },
          message: 'value of tag "variant" must be in oneOf',
        };
        if (vErrors === null) {
          vErrors = [err54];
        } else {
          vErrors.push(err54);
        }
        errors++;
      }
    } else {
      const err55 = {
        instancePath,
        schemaPath: "#/discriminator",
        keyword: "discriminator",
        params: { error: "tag", tag: "variant", tagValue: tag0 },
        message: 'tag "variant" must be string',
      };
      if (vErrors === null) {
        vErrors = [err55];
      } else {
        vErrors.push(err55);
      }
      errors++;
    }
  } else {
    const err56 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "object" },
      message: "must be object",
    };
    if (vErrors === null) {
      vErrors = [err56];
    } else {
      vErrors.push(err56);
    }
    errors++;
  }
  validate22.errors = vErrors;
  evaluated0.props = props0;
  return errors === 0;
}
validate22.evaluated = { dynamicProps: true, dynamicItems: false };
export const validateQuotaQuery = validate23;
const schema41 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:usage:QuotaQuery:1",
  title: "QuotaQuery",
  $comment:
    "lifecycle: draft. The design names this shape without fields; the owning feature sets the final fields before it moves to published.",
  description:
    "The input of usage.quotaState.v1: the current quota state of one provider account. The activity reads the clock itself.",
  type: "object",
  additionalProperties: false,
  required: ["provider", "providerAccountRef"],
  properties: {
    provider: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
    providerAccountRef: { $ref: "urn:factory:common:Id:1" },
  },
};
function validate23(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:usage:QuotaQuery:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate23.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (data && typeof data == "object" && !Array.isArray(data)) {
    if (data.provider === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "provider" },
        message: "must have required property '" + "provider" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.providerAccountRef === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "providerAccountRef" },
        message: "must have required property '" + "providerAccountRef" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "provider" || key0 === "providerAccountRef")) {
        const err2 = {
          instancePath,
          schemaPath: "#/additionalProperties",
          keyword: "additionalProperties",
          params: { additionalProperty: key0 },
          message: "must NOT have additional properties",
        };
        if (vErrors === null) {
          vErrors = [err2];
        } else {
          vErrors.push(err2);
        }
        errors++;
      }
    }
    if (data.provider !== undefined) {
      let data0 = data.provider;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
          const err3 = {
            instancePath: instancePath + "/provider",
            schemaPath: "#/properties/provider/pattern",
            keyword: "pattern",
            params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
            message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err3];
          } else {
            vErrors.push(err3);
          }
          errors++;
        }
      } else {
        const err4 = {
          instancePath: instancePath + "/provider",
          schemaPath: "#/properties/provider/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err4];
        } else {
          vErrors.push(err4);
        }
        errors++;
      }
    }
    if (data.providerAccountRef !== undefined) {
      let data1 = data.providerAccountRef;
      if (typeof data1 === "string") {
        if (!pattern5.test(data1)) {
          const err5 = {
            instancePath: instancePath + "/providerAccountRef",
            schemaPath: "urn:factory:common:Id:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
            message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err5];
          } else {
            vErrors.push(err5);
          }
          errors++;
        }
      } else {
        const err6 = {
          instancePath: instancePath + "/providerAccountRef",
          schemaPath: "urn:factory:common:Id:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err6];
        } else {
          vErrors.push(err6);
        }
        errors++;
      }
    }
  } else {
    const err7 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "object" },
      message: "must be object",
    };
    if (vErrors === null) {
      vErrors = [err7];
    } else {
      vErrors.push(err7);
    }
    errors++;
  }
  validate23.errors = vErrors;
  return errors === 0;
}
validate23.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateQuotaState = validate24;
const schema43 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:usage:QuotaState:1",
  title: "QuotaState",
  description:
    "The observed availability of one provider account, shared by every machine that uses it; accounting is its only writer and scheduling reads it. revision orders accepted observations, so an older or duplicate one never replaces a newer one. A window's remaining can be unknown (absent); limitReached is required on every window, so an observed limit survives a missing remaining. Each window kind appears once (rule keys-distinct), and remaining is stated only in a known unit, at most 100 when a percent (rule quota-window).",
  type: "object",
  additionalProperties: false,
  required: [
    "schemaVersion",
    "provider",
    "providerAccountRef",
    "revision",
    "windows",
    "observedAt",
    "freshness",
    "measurementQuality",
    "availability",
    "reservation",
    "evidenceRef",
  ],
  properties: {
    schemaVersion: { type: "integer", minimum: 1, maximum: 9007199254740991 },
    provider: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
    providerAccountRef: { $ref: "urn:factory:common:Id:1" },
    revision: { type: "integer", minimum: 0, maximum: 9007199254740991 },
    windows: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["kind", "unit", "limitReached"],
        properties: {
          kind: {
            description: "The provider-defined interval, such as 5h or 7d.",
            type: "string",
            pattern: "^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$",
          },
          remaining: { type: "number", minimum: 0 },
          unit: { type: "string", enum: ["percent", "tokens", "requests", "unknown"] },
          resetsAt: { $ref: "urn:factory:common:Instant:1" },
          limitReached: { type: "boolean" },
        },
      },
    },
    observedAt: { $ref: "urn:factory:common:Instant:1" },
    freshness: { type: "string", enum: ["fresh", "stale", "unknown"] },
    measurementQuality: { $ref: "urn:factory:usage:MeasurementQuality:1" },
    availability: { type: "string", enum: ["available", "limited", "unavailable", "unknown"] },
    reservation: {
      description:
        "The reservation capability the provider has demonstrated; demand estimates are a separate contract.",
      type: "string",
      enum: ["exact", "concurrency_only", "none"],
    },
    evidenceRef: { $ref: "urn:factory:common:Id:1" },
  },
};
const func1 = Object.prototype.hasOwnProperty;
function validate24(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:usage:QuotaState:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate24.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (data && typeof data == "object" && !Array.isArray(data)) {
    if (data.schemaVersion === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "schemaVersion" },
        message: "must have required property '" + "schemaVersion" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.provider === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "provider" },
        message: "must have required property '" + "provider" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.providerAccountRef === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "providerAccountRef" },
        message: "must have required property '" + "providerAccountRef" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.revision === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "revision" },
        message: "must have required property '" + "revision" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.windows === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "windows" },
        message: "must have required property '" + "windows" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.observedAt === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "observedAt" },
        message: "must have required property '" + "observedAt" + "'",
      };
      if (vErrors === null) {
        vErrors = [err5];
      } else {
        vErrors.push(err5);
      }
      errors++;
    }
    if (data.freshness === undefined) {
      const err6 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "freshness" },
        message: "must have required property '" + "freshness" + "'",
      };
      if (vErrors === null) {
        vErrors = [err6];
      } else {
        vErrors.push(err6);
      }
      errors++;
    }
    if (data.measurementQuality === undefined) {
      const err7 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "measurementQuality" },
        message: "must have required property '" + "measurementQuality" + "'",
      };
      if (vErrors === null) {
        vErrors = [err7];
      } else {
        vErrors.push(err7);
      }
      errors++;
    }
    if (data.availability === undefined) {
      const err8 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "availability" },
        message: "must have required property '" + "availability" + "'",
      };
      if (vErrors === null) {
        vErrors = [err8];
      } else {
        vErrors.push(err8);
      }
      errors++;
    }
    if (data.reservation === undefined) {
      const err9 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "reservation" },
        message: "must have required property '" + "reservation" + "'",
      };
      if (vErrors === null) {
        vErrors = [err9];
      } else {
        vErrors.push(err9);
      }
      errors++;
    }
    if (data.evidenceRef === undefined) {
      const err10 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "evidenceRef" },
        message: "must have required property '" + "evidenceRef" + "'",
      };
      if (vErrors === null) {
        vErrors = [err10];
      } else {
        vErrors.push(err10);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!func1.call(schema43.properties, key0)) {
        const err11 = {
          instancePath,
          schemaPath: "#/additionalProperties",
          keyword: "additionalProperties",
          params: { additionalProperty: key0 },
          message: "must NOT have additional properties",
        };
        if (vErrors === null) {
          vErrors = [err11];
        } else {
          vErrors.push(err11);
        }
        errors++;
      }
    }
    if (data.schemaVersion !== undefined) {
      let data0 = data.schemaVersion;
      if (!(typeof data0 == "number" && !(data0 % 1) && !isNaN(data0) && isFinite(data0))) {
        const err12 = {
          instancePath: instancePath + "/schemaVersion",
          schemaPath: "#/properties/schemaVersion/type",
          keyword: "type",
          params: { type: "integer" },
          message: "must be integer",
        };
        if (vErrors === null) {
          vErrors = [err12];
        } else {
          vErrors.push(err12);
        }
        errors++;
      }
      if (typeof data0 == "number" && isFinite(data0)) {
        if (data0 > 9007199254740991 || isNaN(data0)) {
          const err13 = {
            instancePath: instancePath + "/schemaVersion",
            schemaPath: "#/properties/schemaVersion/maximum",
            keyword: "maximum",
            params: { comparison: "<=", limit: 9007199254740991 },
            message: "must be <= 9007199254740991",
          };
          if (vErrors === null) {
            vErrors = [err13];
          } else {
            vErrors.push(err13);
          }
          errors++;
        }
        if (data0 < 1 || isNaN(data0)) {
          const err14 = {
            instancePath: instancePath + "/schemaVersion",
            schemaPath: "#/properties/schemaVersion/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 1 },
            message: "must be >= 1",
          };
          if (vErrors === null) {
            vErrors = [err14];
          } else {
            vErrors.push(err14);
          }
          errors++;
        }
      }
    }
    if (data.provider !== undefined) {
      let data1 = data.provider;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
          const err15 = {
            instancePath: instancePath + "/provider",
            schemaPath: "#/properties/provider/pattern",
            keyword: "pattern",
            params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
            message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err15];
          } else {
            vErrors.push(err15);
          }
          errors++;
        }
      } else {
        const err16 = {
          instancePath: instancePath + "/provider",
          schemaPath: "#/properties/provider/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err16];
        } else {
          vErrors.push(err16);
        }
        errors++;
      }
    }
    if (data.providerAccountRef !== undefined) {
      let data2 = data.providerAccountRef;
      if (typeof data2 === "string") {
        if (!pattern5.test(data2)) {
          const err17 = {
            instancePath: instancePath + "/providerAccountRef",
            schemaPath: "urn:factory:common:Id:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
            message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err17];
          } else {
            vErrors.push(err17);
          }
          errors++;
        }
      } else {
        const err18 = {
          instancePath: instancePath + "/providerAccountRef",
          schemaPath: "urn:factory:common:Id:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err18];
        } else {
          vErrors.push(err18);
        }
        errors++;
      }
    }
    if (data.revision !== undefined) {
      let data3 = data.revision;
      if (!(typeof data3 == "number" && !(data3 % 1) && !isNaN(data3) && isFinite(data3))) {
        const err19 = {
          instancePath: instancePath + "/revision",
          schemaPath: "#/properties/revision/type",
          keyword: "type",
          params: { type: "integer" },
          message: "must be integer",
        };
        if (vErrors === null) {
          vErrors = [err19];
        } else {
          vErrors.push(err19);
        }
        errors++;
      }
      if (typeof data3 == "number" && isFinite(data3)) {
        if (data3 > 9007199254740991 || isNaN(data3)) {
          const err20 = {
            instancePath: instancePath + "/revision",
            schemaPath: "#/properties/revision/maximum",
            keyword: "maximum",
            params: { comparison: "<=", limit: 9007199254740991 },
            message: "must be <= 9007199254740991",
          };
          if (vErrors === null) {
            vErrors = [err20];
          } else {
            vErrors.push(err20);
          }
          errors++;
        }
        if (data3 < 0 || isNaN(data3)) {
          const err21 = {
            instancePath: instancePath + "/revision",
            schemaPath: "#/properties/revision/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 0 },
            message: "must be >= 0",
          };
          if (vErrors === null) {
            vErrors = [err21];
          } else {
            vErrors.push(err21);
          }
          errors++;
        }
      }
    }
    if (data.windows !== undefined) {
      let data4 = data.windows;
      if (Array.isArray(data4)) {
        const len0 = data4.length;
        for (let i0 = 0; i0 < len0; i0++) {
          let data5 = data4[i0];
          if (data5 && typeof data5 == "object" && !Array.isArray(data5)) {
            if (data5.kind === undefined) {
              const err22 = {
                instancePath: instancePath + "/windows/" + i0,
                schemaPath: "#/properties/windows/items/required",
                keyword: "required",
                params: { missingProperty: "kind" },
                message: "must have required property '" + "kind" + "'",
              };
              if (vErrors === null) {
                vErrors = [err22];
              } else {
                vErrors.push(err22);
              }
              errors++;
            }
            if (data5.unit === undefined) {
              const err23 = {
                instancePath: instancePath + "/windows/" + i0,
                schemaPath: "#/properties/windows/items/required",
                keyword: "required",
                params: { missingProperty: "unit" },
                message: "must have required property '" + "unit" + "'",
              };
              if (vErrors === null) {
                vErrors = [err23];
              } else {
                vErrors.push(err23);
              }
              errors++;
            }
            if (data5.limitReached === undefined) {
              const err24 = {
                instancePath: instancePath + "/windows/" + i0,
                schemaPath: "#/properties/windows/items/required",
                keyword: "required",
                params: { missingProperty: "limitReached" },
                message: "must have required property '" + "limitReached" + "'",
              };
              if (vErrors === null) {
                vErrors = [err24];
              } else {
                vErrors.push(err24);
              }
              errors++;
            }
            for (const key1 in data5) {
              if (
                !(
                  key1 === "kind" ||
                  key1 === "remaining" ||
                  key1 === "unit" ||
                  key1 === "resetsAt" ||
                  key1 === "limitReached"
                )
              ) {
                const err25 = {
                  instancePath: instancePath + "/windows/" + i0,
                  schemaPath: "#/properties/windows/items/additionalProperties",
                  keyword: "additionalProperties",
                  params: { additionalProperty: key1 },
                  message: "must NOT have additional properties",
                };
                if (vErrors === null) {
                  vErrors = [err25];
                } else {
                  vErrors.push(err25);
                }
                errors++;
              }
            }
            if (data5.kind !== undefined) {
              let data6 = data5.kind;
              if (typeof data6 === "string") {
                if (!pattern7.test(data6)) {
                  const err26 = {
                    instancePath: instancePath + "/windows/" + i0 + "/kind",
                    schemaPath: "#/properties/windows/items/properties/kind/pattern",
                    keyword: "pattern",
                    params: { pattern: "^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$" },
                    message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$" + '"',
                  };
                  if (vErrors === null) {
                    vErrors = [err26];
                  } else {
                    vErrors.push(err26);
                  }
                  errors++;
                }
              } else {
                const err27 = {
                  instancePath: instancePath + "/windows/" + i0 + "/kind",
                  schemaPath: "#/properties/windows/items/properties/kind/type",
                  keyword: "type",
                  params: { type: "string" },
                  message: "must be string",
                };
                if (vErrors === null) {
                  vErrors = [err27];
                } else {
                  vErrors.push(err27);
                }
                errors++;
              }
            }
            if (data5.remaining !== undefined) {
              let data7 = data5.remaining;
              if (typeof data7 == "number" && isFinite(data7)) {
                if (data7 < 0 || isNaN(data7)) {
                  const err28 = {
                    instancePath: instancePath + "/windows/" + i0 + "/remaining",
                    schemaPath: "#/properties/windows/items/properties/remaining/minimum",
                    keyword: "minimum",
                    params: { comparison: ">=", limit: 0 },
                    message: "must be >= 0",
                  };
                  if (vErrors === null) {
                    vErrors = [err28];
                  } else {
                    vErrors.push(err28);
                  }
                  errors++;
                }
              } else {
                const err29 = {
                  instancePath: instancePath + "/windows/" + i0 + "/remaining",
                  schemaPath: "#/properties/windows/items/properties/remaining/type",
                  keyword: "type",
                  params: { type: "number" },
                  message: "must be number",
                };
                if (vErrors === null) {
                  vErrors = [err29];
                } else {
                  vErrors.push(err29);
                }
                errors++;
              }
            }
            if (data5.unit !== undefined) {
              let data8 = data5.unit;
              if (typeof data8 !== "string") {
                const err30 = {
                  instancePath: instancePath + "/windows/" + i0 + "/unit",
                  schemaPath: "#/properties/windows/items/properties/unit/type",
                  keyword: "type",
                  params: { type: "string" },
                  message: "must be string",
                };
                if (vErrors === null) {
                  vErrors = [err30];
                } else {
                  vErrors.push(err30);
                }
                errors++;
              }
              if (!(data8 === "percent" || data8 === "tokens" || data8 === "requests" || data8 === "unknown")) {
                const err31 = {
                  instancePath: instancePath + "/windows/" + i0 + "/unit",
                  schemaPath: "#/properties/windows/items/properties/unit/enum",
                  keyword: "enum",
                  params: { allowedValues: schema43.properties.windows.items.properties.unit.enum },
                  message: "must be equal to one of the allowed values",
                };
                if (vErrors === null) {
                  vErrors = [err31];
                } else {
                  vErrors.push(err31);
                }
                errors++;
              }
            }
            if (data5.resetsAt !== undefined) {
              let data9 = data5.resetsAt;
              if (typeof data9 === "string") {
                if (!pattern6.test(data9)) {
                  const err32 = {
                    instancePath: instancePath + "/windows/" + i0 + "/resetsAt",
                    schemaPath: "urn:factory:common:Instant:1/pattern",
                    keyword: "pattern",
                    params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
                    message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
                  };
                  if (vErrors === null) {
                    vErrors = [err32];
                  } else {
                    vErrors.push(err32);
                  }
                  errors++;
                }
                if (!formats0(data9)) {
                  const err33 = {
                    instancePath: instancePath + "/windows/" + i0 + "/resetsAt",
                    schemaPath: "urn:factory:common:Instant:1/format",
                    keyword: "format",
                    params: { format: "date-time" },
                    message: 'must match format "' + "date-time" + '"',
                  };
                  if (vErrors === null) {
                    vErrors = [err33];
                  } else {
                    vErrors.push(err33);
                  }
                  errors++;
                }
              } else {
                const err34 = {
                  instancePath: instancePath + "/windows/" + i0 + "/resetsAt",
                  schemaPath: "urn:factory:common:Instant:1/type",
                  keyword: "type",
                  params: { type: "string" },
                  message: "must be string",
                };
                if (vErrors === null) {
                  vErrors = [err34];
                } else {
                  vErrors.push(err34);
                }
                errors++;
              }
            }
            if (data5.limitReached !== undefined) {
              if (typeof data5.limitReached !== "boolean") {
                const err35 = {
                  instancePath: instancePath + "/windows/" + i0 + "/limitReached",
                  schemaPath: "#/properties/windows/items/properties/limitReached/type",
                  keyword: "type",
                  params: { type: "boolean" },
                  message: "must be boolean",
                };
                if (vErrors === null) {
                  vErrors = [err35];
                } else {
                  vErrors.push(err35);
                }
                errors++;
              }
            }
          } else {
            const err36 = {
              instancePath: instancePath + "/windows/" + i0,
              schemaPath: "#/properties/windows/items/type",
              keyword: "type",
              params: { type: "object" },
              message: "must be object",
            };
            if (vErrors === null) {
              vErrors = [err36];
            } else {
              vErrors.push(err36);
            }
            errors++;
          }
        }
      } else {
        const err37 = {
          instancePath: instancePath + "/windows",
          schemaPath: "#/properties/windows/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err37];
        } else {
          vErrors.push(err37);
        }
        errors++;
      }
    }
    if (data.observedAt !== undefined) {
      let data11 = data.observedAt;
      if (typeof data11 === "string") {
        if (!pattern6.test(data11)) {
          const err38 = {
            instancePath: instancePath + "/observedAt",
            schemaPath: "urn:factory:common:Instant:1/pattern",
            keyword: "pattern",
            params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
            message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err38];
          } else {
            vErrors.push(err38);
          }
          errors++;
        }
        if (!formats0(data11)) {
          const err39 = {
            instancePath: instancePath + "/observedAt",
            schemaPath: "urn:factory:common:Instant:1/format",
            keyword: "format",
            params: { format: "date-time" },
            message: 'must match format "' + "date-time" + '"',
          };
          if (vErrors === null) {
            vErrors = [err39];
          } else {
            vErrors.push(err39);
          }
          errors++;
        }
      } else {
        const err40 = {
          instancePath: instancePath + "/observedAt",
          schemaPath: "urn:factory:common:Instant:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err40];
        } else {
          vErrors.push(err40);
        }
        errors++;
      }
    }
    if (data.freshness !== undefined) {
      let data12 = data.freshness;
      if (typeof data12 !== "string") {
        const err41 = {
          instancePath: instancePath + "/freshness",
          schemaPath: "#/properties/freshness/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err41];
        } else {
          vErrors.push(err41);
        }
        errors++;
      }
      if (!(data12 === "fresh" || data12 === "stale" || data12 === "unknown")) {
        const err42 = {
          instancePath: instancePath + "/freshness",
          schemaPath: "#/properties/freshness/enum",
          keyword: "enum",
          params: { allowedValues: schema43.properties.freshness.enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err42];
        } else {
          vErrors.push(err42);
        }
        errors++;
      }
    }
    if (data.measurementQuality !== undefined) {
      let data13 = data.measurementQuality;
      if (typeof data13 !== "string") {
        const err43 = {
          instancePath: instancePath + "/measurementQuality",
          schemaPath: "urn:factory:usage:MeasurementQuality:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err43];
        } else {
          vErrors.push(err43);
        }
        errors++;
      }
      if (!(data13 === "measured" || data13 === "reported" || data13 === "estimated")) {
        const err44 = {
          instancePath: instancePath + "/measurementQuality",
          schemaPath: "urn:factory:usage:MeasurementQuality:1/enum",
          keyword: "enum",
          params: { allowedValues: schema31.enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err44];
        } else {
          vErrors.push(err44);
        }
        errors++;
      }
    }
    if (data.availability !== undefined) {
      let data14 = data.availability;
      if (typeof data14 !== "string") {
        const err45 = {
          instancePath: instancePath + "/availability",
          schemaPath: "#/properties/availability/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err45];
        } else {
          vErrors.push(err45);
        }
        errors++;
      }
      if (!(data14 === "available" || data14 === "limited" || data14 === "unavailable" || data14 === "unknown")) {
        const err46 = {
          instancePath: instancePath + "/availability",
          schemaPath: "#/properties/availability/enum",
          keyword: "enum",
          params: { allowedValues: schema43.properties.availability.enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err46];
        } else {
          vErrors.push(err46);
        }
        errors++;
      }
    }
    if (data.reservation !== undefined) {
      let data15 = data.reservation;
      if (typeof data15 !== "string") {
        const err47 = {
          instancePath: instancePath + "/reservation",
          schemaPath: "#/properties/reservation/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err47];
        } else {
          vErrors.push(err47);
        }
        errors++;
      }
      if (!(data15 === "exact" || data15 === "concurrency_only" || data15 === "none")) {
        const err48 = {
          instancePath: instancePath + "/reservation",
          schemaPath: "#/properties/reservation/enum",
          keyword: "enum",
          params: { allowedValues: schema43.properties.reservation.enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err48];
        } else {
          vErrors.push(err48);
        }
        errors++;
      }
    }
    if (data.evidenceRef !== undefined) {
      let data16 = data.evidenceRef;
      if (typeof data16 === "string") {
        if (!pattern5.test(data16)) {
          const err49 = {
            instancePath: instancePath + "/evidenceRef",
            schemaPath: "urn:factory:common:Id:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
            message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err49];
          } else {
            vErrors.push(err49);
          }
          errors++;
        }
      } else {
        const err50 = {
          instancePath: instancePath + "/evidenceRef",
          schemaPath: "urn:factory:common:Id:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err50];
        } else {
          vErrors.push(err50);
        }
        errors++;
      }
    }
  } else {
    const err51 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "object" },
      message: "must be object",
    };
    if (vErrors === null) {
      vErrors = [err51];
    } else {
      vErrors.push(err51);
    }
    errors++;
  }
  validate24.errors = vErrors;
  return errors === 0;
}
validate24.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateSpendRollup = validate25;
const schema49 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:usage:SpendRollup:1",
  title: "SpendRollup",
  description:
    "The spend of an item (own) or of its spawn lineage from that root (chain), at one consistent snapshot (asOfCursor). Members are deduplicated and include the root; an own rollup has the root alone, and every per-item entry and component names a member (rule spend-members). Currencies, units and qualities stay separate (rule keys-distinct). An unavailable cost is listed as an unavailable component, never counted as zero, and a rollup with an unavailable cost, a hidden member or a corrupt cycle is incomplete and says why, so a partial view never passes as a complete total (rule spend-completeness).",
  type: "object",
  additionalProperties: false,
  required: [
    "projectId",
    "rootItemId",
    "asOfCursor",
    "scope",
    "includedItemIds",
    "byItem",
    "totalsByCurrency",
    "quantitiesByUnit",
    "estimatedComponents",
    "unavailableComponents",
    "completeness",
    "gaps",
    "evidenceRefs",
  ],
  properties: {
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    rootItemId: { $ref: "urn:factory:common:ItemId:1" },
    asOfCursor: { $ref: "urn:factory:common:Id:1" },
    scope: { type: "string", enum: ["own", "chain"] },
    includedItemIds: {
      type: "array",
      minItems: 1,
      uniqueItems: true,
      "x-factory-set": true,
      items: { $ref: "urn:factory:common:ItemId:1" },
    },
    byItem: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["itemId", "totalsByCurrency", "quantitiesByUnit"],
        properties: {
          itemId: { $ref: "urn:factory:common:ItemId:1" },
          totalsByCurrency: { type: "array", items: { $ref: "urn:factory:usage:SpendTotal:1" } },
          quantitiesByUnit: { type: "array", items: { $ref: "urn:factory:usage:UsageQuantity:1" } },
        },
      },
    },
    totalsByCurrency: { type: "array", items: { $ref: "urn:factory:usage:SpendTotal:1" } },
    quantitiesByUnit: { type: "array", items: { $ref: "urn:factory:usage:UsageQuantity:1" } },
    estimatedComponents: {
      description: "The usage entries whose quantity or cost is estimated.",
      type: "array",
      uniqueItems: true,
      "x-factory-set": true,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["itemId", "usageId"],
        properties: { itemId: { $ref: "urn:factory:common:ItemId:1" }, usageId: { $ref: "urn:factory:common:Id:1" } },
      },
    },
    unavailableComponents: {
      description: "The usage entries whose cost is unknown; none of them is counted in a total.",
      type: "array",
      uniqueItems: true,
      "x-factory-set": true,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["itemId", "usageId"],
        properties: { itemId: { $ref: "urn:factory:common:ItemId:1" }, usageId: { $ref: "urn:factory:common:Id:1" } },
      },
    },
    completeness: { type: "string", enum: ["complete", "incomplete"] },
    gaps: {
      description: "Why the rollup is incomplete; empty exactly when it is complete.",
      type: "array",
      uniqueItems: true,
      "x-factory-set": true,
      items: { type: "string", enum: ["unavailable_cost", "hidden_members", "corrupt_cycle"] },
    },
    evidenceRefs: {
      type: "array",
      uniqueItems: true,
      "x-factory-set": true,
      items: { $ref: "urn:factory:common:Id:1" },
    },
  },
};
const schema50 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:ProjectId:1",
  title: "ProjectId",
  description:
    "The project an object belongs to (kernel ProjectId). Every project record and every nested reference carries it.",
  type: "string",
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
  "x-factory-brand": "ProjectId",
};
const schema51 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:ItemId:1",
  title: "ItemId",
  description: "A work item (kernel ItemId).",
  type: "string",
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
  "x-factory-brand": "ItemId",
};
const func0 = req1.default;
const schema55 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:usage:SpendTotal:1",
  title: "SpendTotal",
  description:
    "A total in one currency at one measurement quality. Totals of different currencies or qualities are never added together, so a list of them is keyed by (currency, measurementQuality) (rule keys-distinct).",
  type: "object",
  additionalProperties: false,
  required: ["total", "measurementQuality"],
  properties: {
    total: { $ref: "urn:factory:common:Money:1" },
    measurementQuality: { $ref: "urn:factory:usage:MeasurementQuality:1" },
  },
};
const schema56 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:Money:1",
  title: "Money",
  description: "An exact decimal amount with its currency or unit; never a binary floating-point number.",
  type: "object",
  additionalProperties: false,
  required: ["amount", "currency"],
  properties: { amount: { type: "string", pattern: "^-?\\d+(\\.\\d+)?$" }, currency: { type: "string", minLength: 1 } },
};
const pattern26 = new RegExp("^-?\\d+(\\.\\d+)?$", "u");
const func4 = req2.default;
function validate26(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:usage:SpendTotal:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate26.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (data && typeof data == "object" && !Array.isArray(data)) {
    if (data.total === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "total" },
        message: "must have required property '" + "total" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.measurementQuality === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "measurementQuality" },
        message: "must have required property '" + "measurementQuality" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "total" || key0 === "measurementQuality")) {
        const err2 = {
          instancePath,
          schemaPath: "#/additionalProperties",
          keyword: "additionalProperties",
          params: { additionalProperty: key0 },
          message: "must NOT have additional properties",
        };
        if (vErrors === null) {
          vErrors = [err2];
        } else {
          vErrors.push(err2);
        }
        errors++;
      }
    }
    if (data.total !== undefined) {
      let data0 = data.total;
      if (data0 && typeof data0 == "object" && !Array.isArray(data0)) {
        if (data0.amount === undefined) {
          const err3 = {
            instancePath: instancePath + "/total",
            schemaPath: "urn:factory:common:Money:1/required",
            keyword: "required",
            params: { missingProperty: "amount" },
            message: "must have required property '" + "amount" + "'",
          };
          if (vErrors === null) {
            vErrors = [err3];
          } else {
            vErrors.push(err3);
          }
          errors++;
        }
        if (data0.currency === undefined) {
          const err4 = {
            instancePath: instancePath + "/total",
            schemaPath: "urn:factory:common:Money:1/required",
            keyword: "required",
            params: { missingProperty: "currency" },
            message: "must have required property '" + "currency" + "'",
          };
          if (vErrors === null) {
            vErrors = [err4];
          } else {
            vErrors.push(err4);
          }
          errors++;
        }
        for (const key1 in data0) {
          if (!(key1 === "amount" || key1 === "currency")) {
            const err5 = {
              instancePath: instancePath + "/total",
              schemaPath: "urn:factory:common:Money:1/additionalProperties",
              keyword: "additionalProperties",
              params: { additionalProperty: key1 },
              message: "must NOT have additional properties",
            };
            if (vErrors === null) {
              vErrors = [err5];
            } else {
              vErrors.push(err5);
            }
            errors++;
          }
        }
        if (data0.amount !== undefined) {
          let data1 = data0.amount;
          if (typeof data1 === "string") {
            if (!pattern26.test(data1)) {
              const err6 = {
                instancePath: instancePath + "/total/amount",
                schemaPath: "urn:factory:common:Money:1/properties/amount/pattern",
                keyword: "pattern",
                params: { pattern: "^-?\\d+(\\.\\d+)?$" },
                message: 'must match pattern "' + "^-?\\d+(\\.\\d+)?$" + '"',
              };
              if (vErrors === null) {
                vErrors = [err6];
              } else {
                vErrors.push(err6);
              }
              errors++;
            }
          } else {
            const err7 = {
              instancePath: instancePath + "/total/amount",
              schemaPath: "urn:factory:common:Money:1/properties/amount/type",
              keyword: "type",
              params: { type: "string" },
              message: "must be string",
            };
            if (vErrors === null) {
              vErrors = [err7];
            } else {
              vErrors.push(err7);
            }
            errors++;
          }
        }
        if (data0.currency !== undefined) {
          let data2 = data0.currency;
          if (typeof data2 === "string") {
            if (func4(data2) < 1) {
              const err8 = {
                instancePath: instancePath + "/total/currency",
                schemaPath: "urn:factory:common:Money:1/properties/currency/minLength",
                keyword: "minLength",
                params: { limit: 1 },
                message: "must NOT have fewer than 1 characters",
              };
              if (vErrors === null) {
                vErrors = [err8];
              } else {
                vErrors.push(err8);
              }
              errors++;
            }
          } else {
            const err9 = {
              instancePath: instancePath + "/total/currency",
              schemaPath: "urn:factory:common:Money:1/properties/currency/type",
              keyword: "type",
              params: { type: "string" },
              message: "must be string",
            };
            if (vErrors === null) {
              vErrors = [err9];
            } else {
              vErrors.push(err9);
            }
            errors++;
          }
        }
      } else {
        const err10 = {
          instancePath: instancePath + "/total",
          schemaPath: "urn:factory:common:Money:1/type",
          keyword: "type",
          params: { type: "object" },
          message: "must be object",
        };
        if (vErrors === null) {
          vErrors = [err10];
        } else {
          vErrors.push(err10);
        }
        errors++;
      }
    }
    if (data.measurementQuality !== undefined) {
      let data3 = data.measurementQuality;
      if (typeof data3 !== "string") {
        const err11 = {
          instancePath: instancePath + "/measurementQuality",
          schemaPath: "urn:factory:usage:MeasurementQuality:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err11];
        } else {
          vErrors.push(err11);
        }
        errors++;
      }
      if (!(data3 === "measured" || data3 === "reported" || data3 === "estimated")) {
        const err12 = {
          instancePath: instancePath + "/measurementQuality",
          schemaPath: "urn:factory:usage:MeasurementQuality:1/enum",
          keyword: "enum",
          params: { allowedValues: schema31.enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err12];
        } else {
          vErrors.push(err12);
        }
        errors++;
      }
    }
  } else {
    const err13 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "object" },
      message: "must be object",
    };
    if (vErrors === null) {
      vErrors = [err13];
    } else {
      vErrors.push(err13);
    }
    errors++;
  }
  validate26.errors = vErrors;
  return errors === 0;
}
validate26.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
const schema58 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:usage:UsageQuantity:1",
  title: "UsageQuantity",
  description:
    "A quantity in one unit at one measurement quality. A list of them is keyed by (unit, measurementQuality) (rule keys-distinct).",
  type: "object",
  additionalProperties: false,
  required: ["unit", "quantity", "measurementQuality"],
  properties: {
    unit: { type: "string", pattern: "^[a-z][a-z0-9_]{0,63}$" },
    quantity: { type: "integer", minimum: 0, maximum: 9007199254740991 },
    measurementQuality: { $ref: "urn:factory:usage:MeasurementQuality:1" },
  },
};
const pattern27 = new RegExp("^[a-z][a-z0-9_]{0,63}$", "u");
function validate28(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:usage:UsageQuantity:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate28.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (data && typeof data == "object" && !Array.isArray(data)) {
    if (data.unit === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "unit" },
        message: "must have required property '" + "unit" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.quantity === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "quantity" },
        message: "must have required property '" + "quantity" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.measurementQuality === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "measurementQuality" },
        message: "must have required property '" + "measurementQuality" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "unit" || key0 === "quantity" || key0 === "measurementQuality")) {
        const err3 = {
          instancePath,
          schemaPath: "#/additionalProperties",
          keyword: "additionalProperties",
          params: { additionalProperty: key0 },
          message: "must NOT have additional properties",
        };
        if (vErrors === null) {
          vErrors = [err3];
        } else {
          vErrors.push(err3);
        }
        errors++;
      }
    }
    if (data.unit !== undefined) {
      let data0 = data.unit;
      if (typeof data0 === "string") {
        if (!pattern27.test(data0)) {
          const err4 = {
            instancePath: instancePath + "/unit",
            schemaPath: "#/properties/unit/pattern",
            keyword: "pattern",
            params: { pattern: "^[a-z][a-z0-9_]{0,63}$" },
            message: 'must match pattern "' + "^[a-z][a-z0-9_]{0,63}$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err4];
          } else {
            vErrors.push(err4);
          }
          errors++;
        }
      } else {
        const err5 = {
          instancePath: instancePath + "/unit",
          schemaPath: "#/properties/unit/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err5];
        } else {
          vErrors.push(err5);
        }
        errors++;
      }
    }
    if (data.quantity !== undefined) {
      let data1 = data.quantity;
      if (!(typeof data1 == "number" && !(data1 % 1) && !isNaN(data1) && isFinite(data1))) {
        const err6 = {
          instancePath: instancePath + "/quantity",
          schemaPath: "#/properties/quantity/type",
          keyword: "type",
          params: { type: "integer" },
          message: "must be integer",
        };
        if (vErrors === null) {
          vErrors = [err6];
        } else {
          vErrors.push(err6);
        }
        errors++;
      }
      if (typeof data1 == "number" && isFinite(data1)) {
        if (data1 > 9007199254740991 || isNaN(data1)) {
          const err7 = {
            instancePath: instancePath + "/quantity",
            schemaPath: "#/properties/quantity/maximum",
            keyword: "maximum",
            params: { comparison: "<=", limit: 9007199254740991 },
            message: "must be <= 9007199254740991",
          };
          if (vErrors === null) {
            vErrors = [err7];
          } else {
            vErrors.push(err7);
          }
          errors++;
        }
        if (data1 < 0 || isNaN(data1)) {
          const err8 = {
            instancePath: instancePath + "/quantity",
            schemaPath: "#/properties/quantity/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 0 },
            message: "must be >= 0",
          };
          if (vErrors === null) {
            vErrors = [err8];
          } else {
            vErrors.push(err8);
          }
          errors++;
        }
      }
    }
    if (data.measurementQuality !== undefined) {
      let data2 = data.measurementQuality;
      if (typeof data2 !== "string") {
        const err9 = {
          instancePath: instancePath + "/measurementQuality",
          schemaPath: "urn:factory:usage:MeasurementQuality:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err9];
        } else {
          vErrors.push(err9);
        }
        errors++;
      }
      if (!(data2 === "measured" || data2 === "reported" || data2 === "estimated")) {
        const err10 = {
          instancePath: instancePath + "/measurementQuality",
          schemaPath: "urn:factory:usage:MeasurementQuality:1/enum",
          keyword: "enum",
          params: { allowedValues: schema31.enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err10];
        } else {
          vErrors.push(err10);
        }
        errors++;
      }
    }
  } else {
    const err11 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "object" },
      message: "must be object",
    };
    if (vErrors === null) {
      vErrors = [err11];
    } else {
      vErrors.push(err11);
    }
    errors++;
  }
  validate28.errors = vErrors;
  return errors === 0;
}
validate28.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
function validate25(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:usage:SpendRollup:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate25.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (data && typeof data == "object" && !Array.isArray(data)) {
    if (data.projectId === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "projectId" },
        message: "must have required property '" + "projectId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.rootItemId === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "rootItemId" },
        message: "must have required property '" + "rootItemId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.asOfCursor === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "asOfCursor" },
        message: "must have required property '" + "asOfCursor" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.scope === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "scope" },
        message: "must have required property '" + "scope" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.includedItemIds === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "includedItemIds" },
        message: "must have required property '" + "includedItemIds" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.byItem === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "byItem" },
        message: "must have required property '" + "byItem" + "'",
      };
      if (vErrors === null) {
        vErrors = [err5];
      } else {
        vErrors.push(err5);
      }
      errors++;
    }
    if (data.totalsByCurrency === undefined) {
      const err6 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "totalsByCurrency" },
        message: "must have required property '" + "totalsByCurrency" + "'",
      };
      if (vErrors === null) {
        vErrors = [err6];
      } else {
        vErrors.push(err6);
      }
      errors++;
    }
    if (data.quantitiesByUnit === undefined) {
      const err7 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "quantitiesByUnit" },
        message: "must have required property '" + "quantitiesByUnit" + "'",
      };
      if (vErrors === null) {
        vErrors = [err7];
      } else {
        vErrors.push(err7);
      }
      errors++;
    }
    if (data.estimatedComponents === undefined) {
      const err8 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "estimatedComponents" },
        message: "must have required property '" + "estimatedComponents" + "'",
      };
      if (vErrors === null) {
        vErrors = [err8];
      } else {
        vErrors.push(err8);
      }
      errors++;
    }
    if (data.unavailableComponents === undefined) {
      const err9 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "unavailableComponents" },
        message: "must have required property '" + "unavailableComponents" + "'",
      };
      if (vErrors === null) {
        vErrors = [err9];
      } else {
        vErrors.push(err9);
      }
      errors++;
    }
    if (data.completeness === undefined) {
      const err10 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "completeness" },
        message: "must have required property '" + "completeness" + "'",
      };
      if (vErrors === null) {
        vErrors = [err10];
      } else {
        vErrors.push(err10);
      }
      errors++;
    }
    if (data.gaps === undefined) {
      const err11 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "gaps" },
        message: "must have required property '" + "gaps" + "'",
      };
      if (vErrors === null) {
        vErrors = [err11];
      } else {
        vErrors.push(err11);
      }
      errors++;
    }
    if (data.evidenceRefs === undefined) {
      const err12 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "evidenceRefs" },
        message: "must have required property '" + "evidenceRefs" + "'",
      };
      if (vErrors === null) {
        vErrors = [err12];
      } else {
        vErrors.push(err12);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!func1.call(schema49.properties, key0)) {
        const err13 = {
          instancePath,
          schemaPath: "#/additionalProperties",
          keyword: "additionalProperties",
          params: { additionalProperty: key0 },
          message: "must NOT have additional properties",
        };
        if (vErrors === null) {
          vErrors = [err13];
        } else {
          vErrors.push(err13);
        }
        errors++;
      }
    }
    if (data.projectId !== undefined) {
      let data0 = data.projectId;
      if (typeof data0 === "string") {
        if (!pattern5.test(data0)) {
          const err14 = {
            instancePath: instancePath + "/projectId",
            schemaPath: "urn:factory:common:ProjectId:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
            message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err14];
          } else {
            vErrors.push(err14);
          }
          errors++;
        }
      } else {
        const err15 = {
          instancePath: instancePath + "/projectId",
          schemaPath: "urn:factory:common:ProjectId:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err15];
        } else {
          vErrors.push(err15);
        }
        errors++;
      }
    }
    if (data.rootItemId !== undefined) {
      let data1 = data.rootItemId;
      if (typeof data1 === "string") {
        if (!pattern5.test(data1)) {
          const err16 = {
            instancePath: instancePath + "/rootItemId",
            schemaPath: "urn:factory:common:ItemId:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
            message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err16];
          } else {
            vErrors.push(err16);
          }
          errors++;
        }
      } else {
        const err17 = {
          instancePath: instancePath + "/rootItemId",
          schemaPath: "urn:factory:common:ItemId:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err17];
        } else {
          vErrors.push(err17);
        }
        errors++;
      }
    }
    if (data.asOfCursor !== undefined) {
      let data2 = data.asOfCursor;
      if (typeof data2 === "string") {
        if (!pattern5.test(data2)) {
          const err18 = {
            instancePath: instancePath + "/asOfCursor",
            schemaPath: "urn:factory:common:Id:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
            message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err18];
          } else {
            vErrors.push(err18);
          }
          errors++;
        }
      } else {
        const err19 = {
          instancePath: instancePath + "/asOfCursor",
          schemaPath: "urn:factory:common:Id:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err19];
        } else {
          vErrors.push(err19);
        }
        errors++;
      }
    }
    if (data.scope !== undefined) {
      let data3 = data.scope;
      if (typeof data3 !== "string") {
        const err20 = {
          instancePath: instancePath + "/scope",
          schemaPath: "#/properties/scope/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err20];
        } else {
          vErrors.push(err20);
        }
        errors++;
      }
      if (!(data3 === "own" || data3 === "chain")) {
        const err21 = {
          instancePath: instancePath + "/scope",
          schemaPath: "#/properties/scope/enum",
          keyword: "enum",
          params: { allowedValues: schema49.properties.scope.enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err21];
        } else {
          vErrors.push(err21);
        }
        errors++;
      }
    }
    if (data.includedItemIds !== undefined) {
      let data4 = data.includedItemIds;
      if (Array.isArray(data4)) {
        if (data4.length < 1) {
          const err22 = {
            instancePath: instancePath + "/includedItemIds",
            schemaPath: "#/properties/includedItemIds/minItems",
            keyword: "minItems",
            params: { limit: 1 },
            message: "must NOT have fewer than 1 items",
          };
          if (vErrors === null) {
            vErrors = [err22];
          } else {
            vErrors.push(err22);
          }
          errors++;
        }
        const len0 = data4.length;
        for (let i0 = 0; i0 < len0; i0++) {
          let data5 = data4[i0];
          if (typeof data5 === "string") {
            if (!pattern5.test(data5)) {
              const err23 = {
                instancePath: instancePath + "/includedItemIds/" + i0,
                schemaPath: "urn:factory:common:ItemId:1/pattern",
                keyword: "pattern",
                params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
              };
              if (vErrors === null) {
                vErrors = [err23];
              } else {
                vErrors.push(err23);
              }
              errors++;
            }
          } else {
            const err24 = {
              instancePath: instancePath + "/includedItemIds/" + i0,
              schemaPath: "urn:factory:common:ItemId:1/type",
              keyword: "type",
              params: { type: "string" },
              message: "must be string",
            };
            if (vErrors === null) {
              vErrors = [err24];
            } else {
              vErrors.push(err24);
            }
            errors++;
          }
        }
        let i1 = data4.length;
        let j0;
        if (i1 > 1) {
          outer0: for (; i1--; ) {
            for (j0 = i1; j0--; ) {
              if (func0(data4[i1], data4[j0])) {
                const err25 = {
                  instancePath: instancePath + "/includedItemIds",
                  schemaPath: "#/properties/includedItemIds/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i1, j: j0 },
                  message: "must NOT have duplicate items (items ## " + j0 + " and " + i1 + " are identical)",
                };
                if (vErrors === null) {
                  vErrors = [err25];
                } else {
                  vErrors.push(err25);
                }
                errors++;
                break outer0;
              }
            }
          }
        }
      } else {
        const err26 = {
          instancePath: instancePath + "/includedItemIds",
          schemaPath: "#/properties/includedItemIds/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err26];
        } else {
          vErrors.push(err26);
        }
        errors++;
      }
    }
    if (data.byItem !== undefined) {
      let data6 = data.byItem;
      if (Array.isArray(data6)) {
        const len1 = data6.length;
        for (let i2 = 0; i2 < len1; i2++) {
          let data7 = data6[i2];
          if (data7 && typeof data7 == "object" && !Array.isArray(data7)) {
            if (data7.itemId === undefined) {
              const err27 = {
                instancePath: instancePath + "/byItem/" + i2,
                schemaPath: "#/properties/byItem/items/required",
                keyword: "required",
                params: { missingProperty: "itemId" },
                message: "must have required property '" + "itemId" + "'",
              };
              if (vErrors === null) {
                vErrors = [err27];
              } else {
                vErrors.push(err27);
              }
              errors++;
            }
            if (data7.totalsByCurrency === undefined) {
              const err28 = {
                instancePath: instancePath + "/byItem/" + i2,
                schemaPath: "#/properties/byItem/items/required",
                keyword: "required",
                params: { missingProperty: "totalsByCurrency" },
                message: "must have required property '" + "totalsByCurrency" + "'",
              };
              if (vErrors === null) {
                vErrors = [err28];
              } else {
                vErrors.push(err28);
              }
              errors++;
            }
            if (data7.quantitiesByUnit === undefined) {
              const err29 = {
                instancePath: instancePath + "/byItem/" + i2,
                schemaPath: "#/properties/byItem/items/required",
                keyword: "required",
                params: { missingProperty: "quantitiesByUnit" },
                message: "must have required property '" + "quantitiesByUnit" + "'",
              };
              if (vErrors === null) {
                vErrors = [err29];
              } else {
                vErrors.push(err29);
              }
              errors++;
            }
            for (const key1 in data7) {
              if (!(key1 === "itemId" || key1 === "totalsByCurrency" || key1 === "quantitiesByUnit")) {
                const err30 = {
                  instancePath: instancePath + "/byItem/" + i2,
                  schemaPath: "#/properties/byItem/items/additionalProperties",
                  keyword: "additionalProperties",
                  params: { additionalProperty: key1 },
                  message: "must NOT have additional properties",
                };
                if (vErrors === null) {
                  vErrors = [err30];
                } else {
                  vErrors.push(err30);
                }
                errors++;
              }
            }
            if (data7.itemId !== undefined) {
              let data8 = data7.itemId;
              if (typeof data8 === "string") {
                if (!pattern5.test(data8)) {
                  const err31 = {
                    instancePath: instancePath + "/byItem/" + i2 + "/itemId",
                    schemaPath: "urn:factory:common:ItemId:1/pattern",
                    keyword: "pattern",
                    params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                    message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                  };
                  if (vErrors === null) {
                    vErrors = [err31];
                  } else {
                    vErrors.push(err31);
                  }
                  errors++;
                }
              } else {
                const err32 = {
                  instancePath: instancePath + "/byItem/" + i2 + "/itemId",
                  schemaPath: "urn:factory:common:ItemId:1/type",
                  keyword: "type",
                  params: { type: "string" },
                  message: "must be string",
                };
                if (vErrors === null) {
                  vErrors = [err32];
                } else {
                  vErrors.push(err32);
                }
                errors++;
              }
            }
            if (data7.totalsByCurrency !== undefined) {
              let data9 = data7.totalsByCurrency;
              if (Array.isArray(data9)) {
                const len2 = data9.length;
                for (let i3 = 0; i3 < len2; i3++) {
                  if (
                    !validate26(data9[i3], {
                      instancePath: instancePath + "/byItem/" + i2 + "/totalsByCurrency/" + i3,
                      parentData: data9,
                      parentDataProperty: i3,
                      rootData,
                      dynamicAnchors,
                    })
                  ) {
                    vErrors = vErrors === null ? validate26.errors : vErrors.concat(validate26.errors);
                    errors = vErrors.length;
                  }
                }
              } else {
                const err33 = {
                  instancePath: instancePath + "/byItem/" + i2 + "/totalsByCurrency",
                  schemaPath: "#/properties/byItem/items/properties/totalsByCurrency/type",
                  keyword: "type",
                  params: { type: "array" },
                  message: "must be array",
                };
                if (vErrors === null) {
                  vErrors = [err33];
                } else {
                  vErrors.push(err33);
                }
                errors++;
              }
            }
            if (data7.quantitiesByUnit !== undefined) {
              let data11 = data7.quantitiesByUnit;
              if (Array.isArray(data11)) {
                const len3 = data11.length;
                for (let i4 = 0; i4 < len3; i4++) {
                  if (
                    !validate28(data11[i4], {
                      instancePath: instancePath + "/byItem/" + i2 + "/quantitiesByUnit/" + i4,
                      parentData: data11,
                      parentDataProperty: i4,
                      rootData,
                      dynamicAnchors,
                    })
                  ) {
                    vErrors = vErrors === null ? validate28.errors : vErrors.concat(validate28.errors);
                    errors = vErrors.length;
                  }
                }
              } else {
                const err34 = {
                  instancePath: instancePath + "/byItem/" + i2 + "/quantitiesByUnit",
                  schemaPath: "#/properties/byItem/items/properties/quantitiesByUnit/type",
                  keyword: "type",
                  params: { type: "array" },
                  message: "must be array",
                };
                if (vErrors === null) {
                  vErrors = [err34];
                } else {
                  vErrors.push(err34);
                }
                errors++;
              }
            }
          } else {
            const err35 = {
              instancePath: instancePath + "/byItem/" + i2,
              schemaPath: "#/properties/byItem/items/type",
              keyword: "type",
              params: { type: "object" },
              message: "must be object",
            };
            if (vErrors === null) {
              vErrors = [err35];
            } else {
              vErrors.push(err35);
            }
            errors++;
          }
        }
      } else {
        const err36 = {
          instancePath: instancePath + "/byItem",
          schemaPath: "#/properties/byItem/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err36];
        } else {
          vErrors.push(err36);
        }
        errors++;
      }
    }
    if (data.totalsByCurrency !== undefined) {
      let data13 = data.totalsByCurrency;
      if (Array.isArray(data13)) {
        const len4 = data13.length;
        for (let i5 = 0; i5 < len4; i5++) {
          if (
            !validate26(data13[i5], {
              instancePath: instancePath + "/totalsByCurrency/" + i5,
              parentData: data13,
              parentDataProperty: i5,
              rootData,
              dynamicAnchors,
            })
          ) {
            vErrors = vErrors === null ? validate26.errors : vErrors.concat(validate26.errors);
            errors = vErrors.length;
          }
        }
      } else {
        const err37 = {
          instancePath: instancePath + "/totalsByCurrency",
          schemaPath: "#/properties/totalsByCurrency/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err37];
        } else {
          vErrors.push(err37);
        }
        errors++;
      }
    }
    if (data.quantitiesByUnit !== undefined) {
      let data15 = data.quantitiesByUnit;
      if (Array.isArray(data15)) {
        const len5 = data15.length;
        for (let i6 = 0; i6 < len5; i6++) {
          if (
            !validate28(data15[i6], {
              instancePath: instancePath + "/quantitiesByUnit/" + i6,
              parentData: data15,
              parentDataProperty: i6,
              rootData,
              dynamicAnchors,
            })
          ) {
            vErrors = vErrors === null ? validate28.errors : vErrors.concat(validate28.errors);
            errors = vErrors.length;
          }
        }
      } else {
        const err38 = {
          instancePath: instancePath + "/quantitiesByUnit",
          schemaPath: "#/properties/quantitiesByUnit/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err38];
        } else {
          vErrors.push(err38);
        }
        errors++;
      }
    }
    if (data.estimatedComponents !== undefined) {
      let data17 = data.estimatedComponents;
      if (Array.isArray(data17)) {
        const len6 = data17.length;
        for (let i7 = 0; i7 < len6; i7++) {
          let data18 = data17[i7];
          if (data18 && typeof data18 == "object" && !Array.isArray(data18)) {
            if (data18.itemId === undefined) {
              const err39 = {
                instancePath: instancePath + "/estimatedComponents/" + i7,
                schemaPath: "#/properties/estimatedComponents/items/required",
                keyword: "required",
                params: { missingProperty: "itemId" },
                message: "must have required property '" + "itemId" + "'",
              };
              if (vErrors === null) {
                vErrors = [err39];
              } else {
                vErrors.push(err39);
              }
              errors++;
            }
            if (data18.usageId === undefined) {
              const err40 = {
                instancePath: instancePath + "/estimatedComponents/" + i7,
                schemaPath: "#/properties/estimatedComponents/items/required",
                keyword: "required",
                params: { missingProperty: "usageId" },
                message: "must have required property '" + "usageId" + "'",
              };
              if (vErrors === null) {
                vErrors = [err40];
              } else {
                vErrors.push(err40);
              }
              errors++;
            }
            for (const key2 in data18) {
              if (!(key2 === "itemId" || key2 === "usageId")) {
                const err41 = {
                  instancePath: instancePath + "/estimatedComponents/" + i7,
                  schemaPath: "#/properties/estimatedComponents/items/additionalProperties",
                  keyword: "additionalProperties",
                  params: { additionalProperty: key2 },
                  message: "must NOT have additional properties",
                };
                if (vErrors === null) {
                  vErrors = [err41];
                } else {
                  vErrors.push(err41);
                }
                errors++;
              }
            }
            if (data18.itemId !== undefined) {
              let data19 = data18.itemId;
              if (typeof data19 === "string") {
                if (!pattern5.test(data19)) {
                  const err42 = {
                    instancePath: instancePath + "/estimatedComponents/" + i7 + "/itemId",
                    schemaPath: "urn:factory:common:ItemId:1/pattern",
                    keyword: "pattern",
                    params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                    message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                  };
                  if (vErrors === null) {
                    vErrors = [err42];
                  } else {
                    vErrors.push(err42);
                  }
                  errors++;
                }
              } else {
                const err43 = {
                  instancePath: instancePath + "/estimatedComponents/" + i7 + "/itemId",
                  schemaPath: "urn:factory:common:ItemId:1/type",
                  keyword: "type",
                  params: { type: "string" },
                  message: "must be string",
                };
                if (vErrors === null) {
                  vErrors = [err43];
                } else {
                  vErrors.push(err43);
                }
                errors++;
              }
            }
            if (data18.usageId !== undefined) {
              let data20 = data18.usageId;
              if (typeof data20 === "string") {
                if (!pattern5.test(data20)) {
                  const err44 = {
                    instancePath: instancePath + "/estimatedComponents/" + i7 + "/usageId",
                    schemaPath: "urn:factory:common:Id:1/pattern",
                    keyword: "pattern",
                    params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                    message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                  };
                  if (vErrors === null) {
                    vErrors = [err44];
                  } else {
                    vErrors.push(err44);
                  }
                  errors++;
                }
              } else {
                const err45 = {
                  instancePath: instancePath + "/estimatedComponents/" + i7 + "/usageId",
                  schemaPath: "urn:factory:common:Id:1/type",
                  keyword: "type",
                  params: { type: "string" },
                  message: "must be string",
                };
                if (vErrors === null) {
                  vErrors = [err45];
                } else {
                  vErrors.push(err45);
                }
                errors++;
              }
            }
          } else {
            const err46 = {
              instancePath: instancePath + "/estimatedComponents/" + i7,
              schemaPath: "#/properties/estimatedComponents/items/type",
              keyword: "type",
              params: { type: "object" },
              message: "must be object",
            };
            if (vErrors === null) {
              vErrors = [err46];
            } else {
              vErrors.push(err46);
            }
            errors++;
          }
        }
        let i8 = data17.length;
        let j1;
        if (i8 > 1) {
          outer1: for (; i8--; ) {
            for (j1 = i8; j1--; ) {
              if (func0(data17[i8], data17[j1])) {
                const err47 = {
                  instancePath: instancePath + "/estimatedComponents",
                  schemaPath: "#/properties/estimatedComponents/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i8, j: j1 },
                  message: "must NOT have duplicate items (items ## " + j1 + " and " + i8 + " are identical)",
                };
                if (vErrors === null) {
                  vErrors = [err47];
                } else {
                  vErrors.push(err47);
                }
                errors++;
                break outer1;
              }
            }
          }
        }
      } else {
        const err48 = {
          instancePath: instancePath + "/estimatedComponents",
          schemaPath: "#/properties/estimatedComponents/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err48];
        } else {
          vErrors.push(err48);
        }
        errors++;
      }
    }
    if (data.unavailableComponents !== undefined) {
      let data21 = data.unavailableComponents;
      if (Array.isArray(data21)) {
        const len7 = data21.length;
        for (let i9 = 0; i9 < len7; i9++) {
          let data22 = data21[i9];
          if (data22 && typeof data22 == "object" && !Array.isArray(data22)) {
            if (data22.itemId === undefined) {
              const err49 = {
                instancePath: instancePath + "/unavailableComponents/" + i9,
                schemaPath: "#/properties/unavailableComponents/items/required",
                keyword: "required",
                params: { missingProperty: "itemId" },
                message: "must have required property '" + "itemId" + "'",
              };
              if (vErrors === null) {
                vErrors = [err49];
              } else {
                vErrors.push(err49);
              }
              errors++;
            }
            if (data22.usageId === undefined) {
              const err50 = {
                instancePath: instancePath + "/unavailableComponents/" + i9,
                schemaPath: "#/properties/unavailableComponents/items/required",
                keyword: "required",
                params: { missingProperty: "usageId" },
                message: "must have required property '" + "usageId" + "'",
              };
              if (vErrors === null) {
                vErrors = [err50];
              } else {
                vErrors.push(err50);
              }
              errors++;
            }
            for (const key3 in data22) {
              if (!(key3 === "itemId" || key3 === "usageId")) {
                const err51 = {
                  instancePath: instancePath + "/unavailableComponents/" + i9,
                  schemaPath: "#/properties/unavailableComponents/items/additionalProperties",
                  keyword: "additionalProperties",
                  params: { additionalProperty: key3 },
                  message: "must NOT have additional properties",
                };
                if (vErrors === null) {
                  vErrors = [err51];
                } else {
                  vErrors.push(err51);
                }
                errors++;
              }
            }
            if (data22.itemId !== undefined) {
              let data23 = data22.itemId;
              if (typeof data23 === "string") {
                if (!pattern5.test(data23)) {
                  const err52 = {
                    instancePath: instancePath + "/unavailableComponents/" + i9 + "/itemId",
                    schemaPath: "urn:factory:common:ItemId:1/pattern",
                    keyword: "pattern",
                    params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                    message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                  };
                  if (vErrors === null) {
                    vErrors = [err52];
                  } else {
                    vErrors.push(err52);
                  }
                  errors++;
                }
              } else {
                const err53 = {
                  instancePath: instancePath + "/unavailableComponents/" + i9 + "/itemId",
                  schemaPath: "urn:factory:common:ItemId:1/type",
                  keyword: "type",
                  params: { type: "string" },
                  message: "must be string",
                };
                if (vErrors === null) {
                  vErrors = [err53];
                } else {
                  vErrors.push(err53);
                }
                errors++;
              }
            }
            if (data22.usageId !== undefined) {
              let data24 = data22.usageId;
              if (typeof data24 === "string") {
                if (!pattern5.test(data24)) {
                  const err54 = {
                    instancePath: instancePath + "/unavailableComponents/" + i9 + "/usageId",
                    schemaPath: "urn:factory:common:Id:1/pattern",
                    keyword: "pattern",
                    params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                    message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                  };
                  if (vErrors === null) {
                    vErrors = [err54];
                  } else {
                    vErrors.push(err54);
                  }
                  errors++;
                }
              } else {
                const err55 = {
                  instancePath: instancePath + "/unavailableComponents/" + i9 + "/usageId",
                  schemaPath: "urn:factory:common:Id:1/type",
                  keyword: "type",
                  params: { type: "string" },
                  message: "must be string",
                };
                if (vErrors === null) {
                  vErrors = [err55];
                } else {
                  vErrors.push(err55);
                }
                errors++;
              }
            }
          } else {
            const err56 = {
              instancePath: instancePath + "/unavailableComponents/" + i9,
              schemaPath: "#/properties/unavailableComponents/items/type",
              keyword: "type",
              params: { type: "object" },
              message: "must be object",
            };
            if (vErrors === null) {
              vErrors = [err56];
            } else {
              vErrors.push(err56);
            }
            errors++;
          }
        }
        let i10 = data21.length;
        let j2;
        if (i10 > 1) {
          outer2: for (; i10--; ) {
            for (j2 = i10; j2--; ) {
              if (func0(data21[i10], data21[j2])) {
                const err57 = {
                  instancePath: instancePath + "/unavailableComponents",
                  schemaPath: "#/properties/unavailableComponents/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i10, j: j2 },
                  message: "must NOT have duplicate items (items ## " + j2 + " and " + i10 + " are identical)",
                };
                if (vErrors === null) {
                  vErrors = [err57];
                } else {
                  vErrors.push(err57);
                }
                errors++;
                break outer2;
              }
            }
          }
        }
      } else {
        const err58 = {
          instancePath: instancePath + "/unavailableComponents",
          schemaPath: "#/properties/unavailableComponents/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err58];
        } else {
          vErrors.push(err58);
        }
        errors++;
      }
    }
    if (data.completeness !== undefined) {
      let data25 = data.completeness;
      if (typeof data25 !== "string") {
        const err59 = {
          instancePath: instancePath + "/completeness",
          schemaPath: "#/properties/completeness/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err59];
        } else {
          vErrors.push(err59);
        }
        errors++;
      }
      if (!(data25 === "complete" || data25 === "incomplete")) {
        const err60 = {
          instancePath: instancePath + "/completeness",
          schemaPath: "#/properties/completeness/enum",
          keyword: "enum",
          params: { allowedValues: schema49.properties.completeness.enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err60];
        } else {
          vErrors.push(err60);
        }
        errors++;
      }
    }
    if (data.gaps !== undefined) {
      let data26 = data.gaps;
      if (Array.isArray(data26)) {
        const len8 = data26.length;
        for (let i11 = 0; i11 < len8; i11++) {
          let data27 = data26[i11];
          if (typeof data27 !== "string") {
            const err61 = {
              instancePath: instancePath + "/gaps/" + i11,
              schemaPath: "#/properties/gaps/items/type",
              keyword: "type",
              params: { type: "string" },
              message: "must be string",
            };
            if (vErrors === null) {
              vErrors = [err61];
            } else {
              vErrors.push(err61);
            }
            errors++;
          }
          if (!(data27 === "unavailable_cost" || data27 === "hidden_members" || data27 === "corrupt_cycle")) {
            const err62 = {
              instancePath: instancePath + "/gaps/" + i11,
              schemaPath: "#/properties/gaps/items/enum",
              keyword: "enum",
              params: { allowedValues: schema49.properties.gaps.items.enum },
              message: "must be equal to one of the allowed values",
            };
            if (vErrors === null) {
              vErrors = [err62];
            } else {
              vErrors.push(err62);
            }
            errors++;
          }
        }
        let i12 = data26.length;
        let j3;
        if (i12 > 1) {
          const indices0 = {};
          for (; i12--; ) {
            let item0 = data26[i12];
            if (typeof item0 !== "string") {
              continue;
            }
            if (typeof indices0[item0] == "number") {
              j3 = indices0[item0];
              const err63 = {
                instancePath: instancePath + "/gaps",
                schemaPath: "#/properties/gaps/uniqueItems",
                keyword: "uniqueItems",
                params: { i: i12, j: j3 },
                message: "must NOT have duplicate items (items ## " + j3 + " and " + i12 + " are identical)",
              };
              if (vErrors === null) {
                vErrors = [err63];
              } else {
                vErrors.push(err63);
              }
              errors++;
              break;
            }
            indices0[item0] = i12;
          }
        }
      } else {
        const err64 = {
          instancePath: instancePath + "/gaps",
          schemaPath: "#/properties/gaps/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err64];
        } else {
          vErrors.push(err64);
        }
        errors++;
      }
    }
    if (data.evidenceRefs !== undefined) {
      let data28 = data.evidenceRefs;
      if (Array.isArray(data28)) {
        const len9 = data28.length;
        for (let i13 = 0; i13 < len9; i13++) {
          let data29 = data28[i13];
          if (typeof data29 === "string") {
            if (!pattern5.test(data29)) {
              const err65 = {
                instancePath: instancePath + "/evidenceRefs/" + i13,
                schemaPath: "urn:factory:common:Id:1/pattern",
                keyword: "pattern",
                params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
              };
              if (vErrors === null) {
                vErrors = [err65];
              } else {
                vErrors.push(err65);
              }
              errors++;
            }
          } else {
            const err66 = {
              instancePath: instancePath + "/evidenceRefs/" + i13,
              schemaPath: "urn:factory:common:Id:1/type",
              keyword: "type",
              params: { type: "string" },
              message: "must be string",
            };
            if (vErrors === null) {
              vErrors = [err66];
            } else {
              vErrors.push(err66);
            }
            errors++;
          }
        }
        let i14 = data28.length;
        let j4;
        if (i14 > 1) {
          outer3: for (; i14--; ) {
            for (j4 = i14; j4--; ) {
              if (func0(data28[i14], data28[j4])) {
                const err67 = {
                  instancePath: instancePath + "/evidenceRefs",
                  schemaPath: "#/properties/evidenceRefs/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i14, j: j4 },
                  message: "must NOT have duplicate items (items ## " + j4 + " and " + i14 + " are identical)",
                };
                if (vErrors === null) {
                  vErrors = [err67];
                } else {
                  vErrors.push(err67);
                }
                errors++;
                break outer3;
              }
            }
          }
        }
      } else {
        const err68 = {
          instancePath: instancePath + "/evidenceRefs",
          schemaPath: "#/properties/evidenceRefs/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err68];
        } else {
          vErrors.push(err68);
        }
        errors++;
      }
    }
  } else {
    const err69 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "object" },
      message: "must be object",
    };
    if (vErrors === null) {
      vErrors = [err69];
    } else {
      vErrors.push(err69);
    }
    errors++;
  }
  validate25.errors = vErrors;
  return errors === 0;
}
validate25.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateSpendTotal = validate26;
export const validateUsageEntry = validate32;
const schema65 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:usage:UsageEntry:1",
  title: "UsageEntry",
  description:
    "One measured, reported or estimated use of a provider account by a run. An unknown cost is absent, never zero and never null. A correction is a new entry naming the entry it corrects in correctionOf, never itself (rule usage-correction); readers apply it once. A history of entries is checked as a whole by checkUsageCorrections (rule correction-chain). observationRef names the observation it was measured from, which keeps its RPC, CLI or stream origin.",
  type: "object",
  additionalProperties: false,
  required: [
    "usageId",
    "projectId",
    "itemId",
    "runId",
    "providerAccountRef",
    "observationRef",
    "quantity",
    "unit",
    "measurementQuality",
  ],
  properties: {
    usageId: { $ref: "urn:factory:common:Id:1" },
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    itemId: { $ref: "urn:factory:common:ItemId:1" },
    runId: { $ref: "urn:factory:common:RunId:1" },
    attemptId: { $ref: "urn:factory:common:AttemptId:1" },
    providerAccountRef: { $ref: "urn:factory:common:Id:1" },
    observationRef: { $ref: "urn:factory:common:Id:1" },
    quantity: { type: "integer", minimum: 0, maximum: 9007199254740991 },
    unit: { type: "string", pattern: "^[a-z][a-z0-9_]{0,63}$" },
    cost: { $ref: "urn:factory:common:Money:1" },
    measurementQuality: { $ref: "urn:factory:usage:MeasurementQuality:1" },
    correctionOf: { $ref: "urn:factory:common:Id:1" },
  },
};
const schema69 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:RunId:1",
  title: "RunId",
  description: "One run of an assignment (kernel RunId).",
  type: "string",
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
  "x-factory-brand": "RunId",
};
const schema70 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:AttemptId:1",
  title: "AttemptId",
  description: "One attempt of a run (kernel AttemptId); a recovered run gets a new one.",
  type: "string",
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
  "x-factory-brand": "AttemptId",
};
function validate32(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:usage:UsageEntry:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate32.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (data && typeof data == "object" && !Array.isArray(data)) {
    if (data.usageId === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "usageId" },
        message: "must have required property '" + "usageId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.projectId === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "projectId" },
        message: "must have required property '" + "projectId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.itemId === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "itemId" },
        message: "must have required property '" + "itemId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.runId === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "runId" },
        message: "must have required property '" + "runId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.providerAccountRef === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "providerAccountRef" },
        message: "must have required property '" + "providerAccountRef" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.observationRef === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "observationRef" },
        message: "must have required property '" + "observationRef" + "'",
      };
      if (vErrors === null) {
        vErrors = [err5];
      } else {
        vErrors.push(err5);
      }
      errors++;
    }
    if (data.quantity === undefined) {
      const err6 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "quantity" },
        message: "must have required property '" + "quantity" + "'",
      };
      if (vErrors === null) {
        vErrors = [err6];
      } else {
        vErrors.push(err6);
      }
      errors++;
    }
    if (data.unit === undefined) {
      const err7 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "unit" },
        message: "must have required property '" + "unit" + "'",
      };
      if (vErrors === null) {
        vErrors = [err7];
      } else {
        vErrors.push(err7);
      }
      errors++;
    }
    if (data.measurementQuality === undefined) {
      const err8 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "measurementQuality" },
        message: "must have required property '" + "measurementQuality" + "'",
      };
      if (vErrors === null) {
        vErrors = [err8];
      } else {
        vErrors.push(err8);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!func1.call(schema65.properties, key0)) {
        const err9 = {
          instancePath,
          schemaPath: "#/additionalProperties",
          keyword: "additionalProperties",
          params: { additionalProperty: key0 },
          message: "must NOT have additional properties",
        };
        if (vErrors === null) {
          vErrors = [err9];
        } else {
          vErrors.push(err9);
        }
        errors++;
      }
    }
    if (data.usageId !== undefined) {
      let data0 = data.usageId;
      if (typeof data0 === "string") {
        if (!pattern5.test(data0)) {
          const err10 = {
            instancePath: instancePath + "/usageId",
            schemaPath: "urn:factory:common:Id:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
            message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err10];
          } else {
            vErrors.push(err10);
          }
          errors++;
        }
      } else {
        const err11 = {
          instancePath: instancePath + "/usageId",
          schemaPath: "urn:factory:common:Id:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err11];
        } else {
          vErrors.push(err11);
        }
        errors++;
      }
    }
    if (data.projectId !== undefined) {
      let data1 = data.projectId;
      if (typeof data1 === "string") {
        if (!pattern5.test(data1)) {
          const err12 = {
            instancePath: instancePath + "/projectId",
            schemaPath: "urn:factory:common:ProjectId:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
            message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err12];
          } else {
            vErrors.push(err12);
          }
          errors++;
        }
      } else {
        const err13 = {
          instancePath: instancePath + "/projectId",
          schemaPath: "urn:factory:common:ProjectId:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err13];
        } else {
          vErrors.push(err13);
        }
        errors++;
      }
    }
    if (data.itemId !== undefined) {
      let data2 = data.itemId;
      if (typeof data2 === "string") {
        if (!pattern5.test(data2)) {
          const err14 = {
            instancePath: instancePath + "/itemId",
            schemaPath: "urn:factory:common:ItemId:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
            message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err14];
          } else {
            vErrors.push(err14);
          }
          errors++;
        }
      } else {
        const err15 = {
          instancePath: instancePath + "/itemId",
          schemaPath: "urn:factory:common:ItemId:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err15];
        } else {
          vErrors.push(err15);
        }
        errors++;
      }
    }
    if (data.runId !== undefined) {
      let data3 = data.runId;
      if (typeof data3 === "string") {
        if (!pattern5.test(data3)) {
          const err16 = {
            instancePath: instancePath + "/runId",
            schemaPath: "urn:factory:common:RunId:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
            message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err16];
          } else {
            vErrors.push(err16);
          }
          errors++;
        }
      } else {
        const err17 = {
          instancePath: instancePath + "/runId",
          schemaPath: "urn:factory:common:RunId:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err17];
        } else {
          vErrors.push(err17);
        }
        errors++;
      }
    }
    if (data.attemptId !== undefined) {
      let data4 = data.attemptId;
      if (typeof data4 === "string") {
        if (!pattern5.test(data4)) {
          const err18 = {
            instancePath: instancePath + "/attemptId",
            schemaPath: "urn:factory:common:AttemptId:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
            message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err18];
          } else {
            vErrors.push(err18);
          }
          errors++;
        }
      } else {
        const err19 = {
          instancePath: instancePath + "/attemptId",
          schemaPath: "urn:factory:common:AttemptId:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err19];
        } else {
          vErrors.push(err19);
        }
        errors++;
      }
    }
    if (data.providerAccountRef !== undefined) {
      let data5 = data.providerAccountRef;
      if (typeof data5 === "string") {
        if (!pattern5.test(data5)) {
          const err20 = {
            instancePath: instancePath + "/providerAccountRef",
            schemaPath: "urn:factory:common:Id:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
            message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err20];
          } else {
            vErrors.push(err20);
          }
          errors++;
        }
      } else {
        const err21 = {
          instancePath: instancePath + "/providerAccountRef",
          schemaPath: "urn:factory:common:Id:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err21];
        } else {
          vErrors.push(err21);
        }
        errors++;
      }
    }
    if (data.observationRef !== undefined) {
      let data6 = data.observationRef;
      if (typeof data6 === "string") {
        if (!pattern5.test(data6)) {
          const err22 = {
            instancePath: instancePath + "/observationRef",
            schemaPath: "urn:factory:common:Id:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
            message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err22];
          } else {
            vErrors.push(err22);
          }
          errors++;
        }
      } else {
        const err23 = {
          instancePath: instancePath + "/observationRef",
          schemaPath: "urn:factory:common:Id:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err23];
        } else {
          vErrors.push(err23);
        }
        errors++;
      }
    }
    if (data.quantity !== undefined) {
      let data7 = data.quantity;
      if (!(typeof data7 == "number" && !(data7 % 1) && !isNaN(data7) && isFinite(data7))) {
        const err24 = {
          instancePath: instancePath + "/quantity",
          schemaPath: "#/properties/quantity/type",
          keyword: "type",
          params: { type: "integer" },
          message: "must be integer",
        };
        if (vErrors === null) {
          vErrors = [err24];
        } else {
          vErrors.push(err24);
        }
        errors++;
      }
      if (typeof data7 == "number" && isFinite(data7)) {
        if (data7 > 9007199254740991 || isNaN(data7)) {
          const err25 = {
            instancePath: instancePath + "/quantity",
            schemaPath: "#/properties/quantity/maximum",
            keyword: "maximum",
            params: { comparison: "<=", limit: 9007199254740991 },
            message: "must be <= 9007199254740991",
          };
          if (vErrors === null) {
            vErrors = [err25];
          } else {
            vErrors.push(err25);
          }
          errors++;
        }
        if (data7 < 0 || isNaN(data7)) {
          const err26 = {
            instancePath: instancePath + "/quantity",
            schemaPath: "#/properties/quantity/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 0 },
            message: "must be >= 0",
          };
          if (vErrors === null) {
            vErrors = [err26];
          } else {
            vErrors.push(err26);
          }
          errors++;
        }
      }
    }
    if (data.unit !== undefined) {
      let data8 = data.unit;
      if (typeof data8 === "string") {
        if (!pattern27.test(data8)) {
          const err27 = {
            instancePath: instancePath + "/unit",
            schemaPath: "#/properties/unit/pattern",
            keyword: "pattern",
            params: { pattern: "^[a-z][a-z0-9_]{0,63}$" },
            message: 'must match pattern "' + "^[a-z][a-z0-9_]{0,63}$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err27];
          } else {
            vErrors.push(err27);
          }
          errors++;
        }
      } else {
        const err28 = {
          instancePath: instancePath + "/unit",
          schemaPath: "#/properties/unit/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err28];
        } else {
          vErrors.push(err28);
        }
        errors++;
      }
    }
    if (data.cost !== undefined) {
      let data9 = data.cost;
      if (data9 && typeof data9 == "object" && !Array.isArray(data9)) {
        if (data9.amount === undefined) {
          const err29 = {
            instancePath: instancePath + "/cost",
            schemaPath: "urn:factory:common:Money:1/required",
            keyword: "required",
            params: { missingProperty: "amount" },
            message: "must have required property '" + "amount" + "'",
          };
          if (vErrors === null) {
            vErrors = [err29];
          } else {
            vErrors.push(err29);
          }
          errors++;
        }
        if (data9.currency === undefined) {
          const err30 = {
            instancePath: instancePath + "/cost",
            schemaPath: "urn:factory:common:Money:1/required",
            keyword: "required",
            params: { missingProperty: "currency" },
            message: "must have required property '" + "currency" + "'",
          };
          if (vErrors === null) {
            vErrors = [err30];
          } else {
            vErrors.push(err30);
          }
          errors++;
        }
        for (const key1 in data9) {
          if (!(key1 === "amount" || key1 === "currency")) {
            const err31 = {
              instancePath: instancePath + "/cost",
              schemaPath: "urn:factory:common:Money:1/additionalProperties",
              keyword: "additionalProperties",
              params: { additionalProperty: key1 },
              message: "must NOT have additional properties",
            };
            if (vErrors === null) {
              vErrors = [err31];
            } else {
              vErrors.push(err31);
            }
            errors++;
          }
        }
        if (data9.amount !== undefined) {
          let data10 = data9.amount;
          if (typeof data10 === "string") {
            if (!pattern26.test(data10)) {
              const err32 = {
                instancePath: instancePath + "/cost/amount",
                schemaPath: "urn:factory:common:Money:1/properties/amount/pattern",
                keyword: "pattern",
                params: { pattern: "^-?\\d+(\\.\\d+)?$" },
                message: 'must match pattern "' + "^-?\\d+(\\.\\d+)?$" + '"',
              };
              if (vErrors === null) {
                vErrors = [err32];
              } else {
                vErrors.push(err32);
              }
              errors++;
            }
          } else {
            const err33 = {
              instancePath: instancePath + "/cost/amount",
              schemaPath: "urn:factory:common:Money:1/properties/amount/type",
              keyword: "type",
              params: { type: "string" },
              message: "must be string",
            };
            if (vErrors === null) {
              vErrors = [err33];
            } else {
              vErrors.push(err33);
            }
            errors++;
          }
        }
        if (data9.currency !== undefined) {
          let data11 = data9.currency;
          if (typeof data11 === "string") {
            if (func4(data11) < 1) {
              const err34 = {
                instancePath: instancePath + "/cost/currency",
                schemaPath: "urn:factory:common:Money:1/properties/currency/minLength",
                keyword: "minLength",
                params: { limit: 1 },
                message: "must NOT have fewer than 1 characters",
              };
              if (vErrors === null) {
                vErrors = [err34];
              } else {
                vErrors.push(err34);
              }
              errors++;
            }
          } else {
            const err35 = {
              instancePath: instancePath + "/cost/currency",
              schemaPath: "urn:factory:common:Money:1/properties/currency/type",
              keyword: "type",
              params: { type: "string" },
              message: "must be string",
            };
            if (vErrors === null) {
              vErrors = [err35];
            } else {
              vErrors.push(err35);
            }
            errors++;
          }
        }
      } else {
        const err36 = {
          instancePath: instancePath + "/cost",
          schemaPath: "urn:factory:common:Money:1/type",
          keyword: "type",
          params: { type: "object" },
          message: "must be object",
        };
        if (vErrors === null) {
          vErrors = [err36];
        } else {
          vErrors.push(err36);
        }
        errors++;
      }
    }
    if (data.measurementQuality !== undefined) {
      let data12 = data.measurementQuality;
      if (typeof data12 !== "string") {
        const err37 = {
          instancePath: instancePath + "/measurementQuality",
          schemaPath: "urn:factory:usage:MeasurementQuality:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err37];
        } else {
          vErrors.push(err37);
        }
        errors++;
      }
      if (!(data12 === "measured" || data12 === "reported" || data12 === "estimated")) {
        const err38 = {
          instancePath: instancePath + "/measurementQuality",
          schemaPath: "urn:factory:usage:MeasurementQuality:1/enum",
          keyword: "enum",
          params: { allowedValues: schema31.enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err38];
        } else {
          vErrors.push(err38);
        }
        errors++;
      }
    }
    if (data.correctionOf !== undefined) {
      let data13 = data.correctionOf;
      if (typeof data13 === "string") {
        if (!pattern5.test(data13)) {
          const err39 = {
            instancePath: instancePath + "/correctionOf",
            schemaPath: "urn:factory:common:Id:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
            message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err39];
          } else {
            vErrors.push(err39);
          }
          errors++;
        }
      } else {
        const err40 = {
          instancePath: instancePath + "/correctionOf",
          schemaPath: "urn:factory:common:Id:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err40];
        } else {
          vErrors.push(err40);
        }
        errors++;
      }
    }
  } else {
    const err41 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "object" },
      message: "must be object",
    };
    if (vErrors === null) {
      vErrors = [err41];
    } else {
      vErrors.push(err41);
    }
    errors++;
  }
  validate32.errors = vErrors;
  return errors === 0;
}
validate32.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateUsageQuantity = validate28;
