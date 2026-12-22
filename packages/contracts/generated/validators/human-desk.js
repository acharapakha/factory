import * as req0__ns from "../../src/formats.ts";

const req0 = req0__ns.default ?? req0__ns;

import * as req1__ns from "ajv/dist/runtime/ucs2length.js";

const req1 = req1__ns.default ?? req1__ns;

import * as req2__ns from "ajv/dist/runtime/equal.js";

const req2 = req2__ns.default ?? req2__ns;
("use strict");
export const validateApprovalRef = validate20;
const schema31 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:human-desk:ApprovalRef:1",
  title: "ApprovalRef",
  $comment:
    "lifecycle: draft. The design names this shape without fields; the owning feature sets the final fields before it moves to published.",
  description:
    "The result of approval.request.v1: the approval, the digest of the scope its response binds, and its state.",
  type: "object",
  additionalProperties: false,
  required: ["approvalId", "scopeDigest", "state"],
  properties: {
    approvalId: { $ref: "urn:factory:common:Id:1" },
    scopeDigest: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "canonical" },
    state: { type: "string", enum: ["pending", "approved", "denied", "expired", "voided", "consumed"] },
  },
};
const schema32 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:Id:1",
  title: "Id",
  description:
    "An opaque identifier with no kernel brand. ASCII only, so a digest never depends on Unicode normalization.",
  type: "string",
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
};
const schema33 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:Digest:1",
  title: "Digest",
  description:
    'A SHA-256 digest: "sha256:" and 64 lowercase hex digits, over the RFC 8785 canonical JSON of a value or over raw bytes. A field that holds one says which with x-factory-digest.',
  type: "string",
  pattern: "^sha256:[0-9a-f]{64}$",
};
const pattern4 = new RegExp("^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$", "u");
const pattern5 = new RegExp("^sha256:[0-9a-f]{64}$", "u");
function validate20(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:human-desk:ApprovalRef:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate20.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (data && typeof data == "object" && !Array.isArray(data)) {
    if (data.approvalId === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "approvalId" },
        message: "must have required property '" + "approvalId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.scopeDigest === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "scopeDigest" },
        message: "must have required property '" + "scopeDigest" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.state === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "state" },
        message: "must have required property '" + "state" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "approvalId" || key0 === "scopeDigest" || key0 === "state")) {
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
    if (data.approvalId !== undefined) {
      let data0 = data.approvalId;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
          const err4 = {
            instancePath: instancePath + "/approvalId",
            schemaPath: "urn:factory:common:Id:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
            message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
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
          instancePath: instancePath + "/approvalId",
          schemaPath: "urn:factory:common:Id:1/type",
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
    if (data.scopeDigest !== undefined) {
      let data1 = data.scopeDigest;
      if (typeof data1 === "string") {
        if (!pattern5.test(data1)) {
          const err6 = {
            instancePath: instancePath + "/scopeDigest",
            schemaPath: "urn:factory:common:Digest:1/pattern",
            keyword: "pattern",
            params: { pattern: "^sha256:[0-9a-f]{64}$" },
            message: 'must match pattern "' + "^sha256:[0-9a-f]{64}$" + '"',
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
          instancePath: instancePath + "/scopeDigest",
          schemaPath: "urn:factory:common:Digest:1/type",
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
    if (data.state !== undefined) {
      let data2 = data.state;
      if (typeof data2 !== "string") {
        const err8 = {
          instancePath: instancePath + "/state",
          schemaPath: "#/properties/state/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err8];
        } else {
          vErrors.push(err8);
        }
        errors++;
      }
      if (
        !(
          data2 === "pending" ||
          data2 === "approved" ||
          data2 === "denied" ||
          data2 === "expired" ||
          data2 === "voided" ||
          data2 === "consumed"
        )
      ) {
        const err9 = {
          instancePath: instancePath + "/state",
          schemaPath: "#/properties/state/enum",
          keyword: "enum",
          params: { allowedValues: schema31.properties.state.enum },
          message: "must be equal to one of the allowed values",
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
      instancePath,
      schemaPath: "#/type",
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
  validate20.errors = vErrors;
  return errors === 0;
}
validate20.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateExternalObservation = validate21;
const schema34 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:human-desk:ExternalObservation:1",
  title: "ExternalObservation",
  $comment:
    "lifecycle: draft. The design names this shape without fields; the owning feature sets the final fields before it moves to published.",
  description:
    "The result of humanDesk.observeStep.v1, the only emitter of external.observed: the target was seen in the expected state, with the recorded observation, or it was not, which emits nothing.",
  type: "object",
  discriminator: { propertyName: "variant" },
  oneOf: [
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "stepId", "evidenceRef", "observedAt"],
      properties: {
        variant: { const: "observed" },
        stepId: { $ref: "urn:factory:common:Id:1" },
        evidenceRef: { $ref: "urn:factory:common:Id:1" },
        observedAt: { $ref: "urn:factory:common:Instant:1" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "stepId", "observedAt"],
      properties: {
        variant: { const: "not_observed" },
        stepId: { $ref: "urn:factory:common:Id:1" },
        observedAt: { $ref: "urn:factory:common:Instant:1" },
      },
    },
  ],
};
const schema37 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:Instant:1",
  title: "Instant",
  description:
    "A UTC instant in its one spelling, exactly what Date.prototype.toISOString produces. The wire form is this string, not the kernel Instant (epoch milliseconds).",
  type: "string",
  format: "date-time",
  pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$",
};
const pattern8 = new RegExp("^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$", "u");
const formats0 = req0["date-time"];
function validate21(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:human-desk:ExternalObservation:1" */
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
          if (data.stepId === undefined) {
            const err1 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "stepId" },
              message: "must have required property '" + "stepId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err1];
            } else {
              vErrors.push(err1);
            }
            errors++;
          }
          if (data.evidenceRef === undefined) {
            const err2 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "evidenceRef" },
              message: "must have required property '" + "evidenceRef" + "'",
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
          for (const key0 in data) {
            if (!(key0 === "variant" || key0 === "stepId" || key0 === "evidenceRef" || key0 === "observedAt")) {
              const err4 = {
                instancePath,
                schemaPath: "#/oneOf/0/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key0 },
                message: "must NOT have additional properties",
              };
              if (vErrors === null) {
                vErrors = [err4];
              } else {
                vErrors.push(err4);
              }
              errors++;
            }
          }
          if (data.variant !== undefined) {
            if ("observed" !== data.variant) {
              const err5 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/0/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "observed" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err5];
              } else {
                vErrors.push(err5);
              }
              errors++;
            }
          }
          if (data.stepId !== undefined) {
            let data1 = data.stepId;
            if (typeof data1 === "string") {
              if (!pattern4.test(data1)) {
                const err6 = {
                  instancePath: instancePath + "/stepId",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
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
                instancePath: instancePath + "/stepId",
                schemaPath: "urn:factory:common:Id:1/type",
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
          if (data.evidenceRef !== undefined) {
            let data2 = data.evidenceRef;
            if (typeof data2 === "string") {
              if (!pattern4.test(data2)) {
                const err8 = {
                  instancePath: instancePath + "/evidenceRef",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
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
                instancePath: instancePath + "/evidenceRef",
                schemaPath: "urn:factory:common:Id:1/type",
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
          if (data.observedAt !== undefined) {
            let data3 = data.observedAt;
            if (typeof data3 === "string") {
              if (!pattern8.test(data3)) {
                const err10 = {
                  instancePath: instancePath + "/observedAt",
                  schemaPath: "urn:factory:common:Instant:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
                  message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err10];
                } else {
                  vErrors.push(err10);
                }
                errors++;
              }
              if (!formats0(data3)) {
                const err11 = {
                  instancePath: instancePath + "/observedAt",
                  schemaPath: "urn:factory:common:Instant:1/format",
                  keyword: "format",
                  params: { format: "date-time" },
                  message: 'must match format "' + "date-time" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err11];
                } else {
                  vErrors.push(err11);
                }
                errors++;
              }
            } else {
              const err12 = {
                instancePath: instancePath + "/observedAt",
                schemaPath: "urn:factory:common:Instant:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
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
            schemaPath: "#/oneOf/0/type",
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
        var props0 = true;
      } else if (tag0 === "not_observed") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.variant === undefined) {
            const err14 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "variant" },
              message: "must have required property '" + "variant" + "'",
            };
            if (vErrors === null) {
              vErrors = [err14];
            } else {
              vErrors.push(err14);
            }
            errors++;
          }
          if (data.stepId === undefined) {
            const err15 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "stepId" },
              message: "must have required property '" + "stepId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err15];
            } else {
              vErrors.push(err15);
            }
            errors++;
          }
          if (data.observedAt === undefined) {
            const err16 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "observedAt" },
              message: "must have required property '" + "observedAt" + "'",
            };
            if (vErrors === null) {
              vErrors = [err16];
            } else {
              vErrors.push(err16);
            }
            errors++;
          }
          for (const key1 in data) {
            if (!(key1 === "variant" || key1 === "stepId" || key1 === "observedAt")) {
              const err17 = {
                instancePath,
                schemaPath: "#/oneOf/1/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key1 },
                message: "must NOT have additional properties",
              };
              if (vErrors === null) {
                vErrors = [err17];
              } else {
                vErrors.push(err17);
              }
              errors++;
            }
          }
          if (data.variant !== undefined) {
            if ("not_observed" !== data.variant) {
              const err18 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/1/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "not_observed" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err18];
              } else {
                vErrors.push(err18);
              }
              errors++;
            }
          }
          if (data.stepId !== undefined) {
            let data5 = data.stepId;
            if (typeof data5 === "string") {
              if (!pattern4.test(data5)) {
                const err19 = {
                  instancePath: instancePath + "/stepId",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err19];
                } else {
                  vErrors.push(err19);
                }
                errors++;
              }
            } else {
              const err20 = {
                instancePath: instancePath + "/stepId",
                schemaPath: "urn:factory:common:Id:1/type",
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
          }
          if (data.observedAt !== undefined) {
            let data6 = data.observedAt;
            if (typeof data6 === "string") {
              if (!pattern8.test(data6)) {
                const err21 = {
                  instancePath: instancePath + "/observedAt",
                  schemaPath: "urn:factory:common:Instant:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
                  message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err21];
                } else {
                  vErrors.push(err21);
                }
                errors++;
              }
              if (!formats0(data6)) {
                const err22 = {
                  instancePath: instancePath + "/observedAt",
                  schemaPath: "urn:factory:common:Instant:1/format",
                  keyword: "format",
                  params: { format: "date-time" },
                  message: 'must match format "' + "date-time" + '"',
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
                instancePath: instancePath + "/observedAt",
                schemaPath: "urn:factory:common:Instant:1/type",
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
        } else {
          const err24 = {
            instancePath,
            schemaPath: "#/oneOf/1/type",
            keyword: "type",
            params: { type: "object" },
            message: "must be object",
          };
          if (vErrors === null) {
            vErrors = [err24];
          } else {
            vErrors.push(err24);
          }
          errors++;
        }
        if (props0 !== true) {
          props0 = true;
        }
      } else {
        const err25 = {
          instancePath,
          schemaPath: "#/discriminator",
          keyword: "discriminator",
          params: { error: "mapping", tag: "variant", tagValue: tag0 },
          message: 'value of tag "variant" must be in oneOf',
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
        schemaPath: "#/discriminator",
        keyword: "discriminator",
        params: { error: "tag", tag: "variant", tagValue: tag0 },
        message: 'tag "variant" must be string',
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
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "object" },
      message: "must be object",
    };
    if (vErrors === null) {
      vErrors = [err27];
    } else {
      vErrors.push(err27);
    }
    errors++;
  }
  validate21.errors = vErrors;
  evaluated0.props = props0;
  return errors === 0;
}
validate21.evaluated = { dynamicProps: true, dynamicItems: false };
export const validateHumanReportRef = validate22;
const schema40 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:human-desk:HumanReportRef:1",
  title: "HumanReportRef",
  $comment:
    "lifecycle: draft. The design names this shape without fields; the owning feature sets the final fields before it moves to published.",
  description:
    "The signal humanDesk.reportReceived.v1: a person's report on a human step, by reference, with the outcome they reported. A report is an assertion; only verification ends the step.",
  type: "object",
  additionalProperties: false,
  required: ["stepId", "reportId", "outcome"],
  properties: {
    stepId: { $ref: "urn:factory:common:Id:1" },
    reportId: { $ref: "urn:factory:common:Id:1" },
    outcome: { type: "string", enum: ["done", "failed", "unsure"] },
  },
};
function validate22(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:human-desk:HumanReportRef:1" */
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
    if (data.stepId === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "stepId" },
        message: "must have required property '" + "stepId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.reportId === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "reportId" },
        message: "must have required property '" + "reportId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.outcome === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "outcome" },
        message: "must have required property '" + "outcome" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "stepId" || key0 === "reportId" || key0 === "outcome")) {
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
    if (data.stepId !== undefined) {
      let data0 = data.stepId;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
          const err4 = {
            instancePath: instancePath + "/stepId",
            schemaPath: "urn:factory:common:Id:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
            message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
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
          instancePath: instancePath + "/stepId",
          schemaPath: "urn:factory:common:Id:1/type",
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
    if (data.reportId !== undefined) {
      let data1 = data.reportId;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
          const err6 = {
            instancePath: instancePath + "/reportId",
            schemaPath: "urn:factory:common:Id:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
            message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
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
          instancePath: instancePath + "/reportId",
          schemaPath: "urn:factory:common:Id:1/type",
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
    if (data.outcome !== undefined) {
      let data2 = data.outcome;
      if (typeof data2 !== "string") {
        const err8 = {
          instancePath: instancePath + "/outcome",
          schemaPath: "#/properties/outcome/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err8];
        } else {
          vErrors.push(err8);
        }
        errors++;
      }
      if (!(data2 === "done" || data2 === "failed" || data2 === "unsure")) {
        const err9 = {
          instancePath: instancePath + "/outcome",
          schemaPath: "#/properties/outcome/enum",
          keyword: "enum",
          params: { allowedValues: schema40.properties.outcome.enum },
          message: "must be equal to one of the allowed values",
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
      instancePath,
      schemaPath: "#/type",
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
  validate22.errors = vErrors;
  return errors === 0;
}
validate22.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateHumanStepObservationRequest = validate23;
const schema43 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:human-desk:HumanStepObservationRequest:1",
  title: "HumanStepObservationRequest",
  $comment:
    "lifecycle: draft. The design names this shape without fields; the owning feature sets the final fields before it moves to published.",
  description:
    "The input of humanDesk.observeStep.v1: look at a human step's external target, on a scheduled poll or on a connector webhook, which names its source event.",
  type: "object",
  discriminator: { propertyName: "variant" },
  oneOf: [
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "stepId", "scope", "target", "criteriaRef"],
      properties: {
        variant: { const: "poll" },
        stepId: { $ref: "urn:factory:common:Id:1" },
        scope: { $ref: "urn:factory:common:Scope:1" },
        target: { $ref: "urn:factory:security:StepTarget:1" },
        criteriaRef: { $ref: "urn:factory:common:Id:1" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "stepId", "scope", "target", "criteriaRef", "sourceEventRef"],
      properties: {
        variant: { const: "webhook" },
        stepId: { $ref: "urn:factory:common:Id:1" },
        scope: { $ref: "urn:factory:common:Scope:1" },
        target: { $ref: "urn:factory:security:StepTarget:1" },
        criteriaRef: { $ref: "urn:factory:common:Id:1" },
        sourceEventRef: { $ref: "urn:factory:common:Id:1" },
      },
    },
  ],
};
const schema45 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:Scope:1",
  title: "Scope",
  description: "The project scope of a record; the project is mandatory, the narrower levels are optional.",
  type: "object",
  additionalProperties: false,
  required: ["projectId"],
  properties: {
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    itemId: { $ref: "urn:factory:common:ItemId:1" },
    traversalId: { $ref: "urn:factory:common:Id:1" },
    assignmentId: { $ref: "urn:factory:common:AssignmentId:1" },
    runId: { $ref: "urn:factory:common:RunId:1" },
    sessionId: { $ref: "urn:factory:common:Id:1" },
  },
};
const schema46 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:ProjectId:1",
  title: "ProjectId",
  description:
    "The project an object belongs to (kernel ProjectId). Every project record and every nested reference carries it.",
  type: "string",
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
  "x-factory-brand": "ProjectId",
};
const schema47 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:ItemId:1",
  title: "ItemId",
  description: "A work item (kernel ItemId).",
  type: "string",
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
  "x-factory-brand": "ItemId",
};
const schema49 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:AssignmentId:1",
  title: "AssignmentId",
  description: "An assignment of a work item to an agent (kernel AssignmentId).",
  type: "string",
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
  "x-factory-brand": "AssignmentId",
};
const schema50 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:RunId:1",
  title: "RunId",
  description: "One run of an assignment (kernel RunId).",
  type: "string",
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
  "x-factory-brand": "RunId",
};
function validate24(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:common:Scope:1" */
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
    for (const key0 in data) {
      if (
        !(
          key0 === "projectId" ||
          key0 === "itemId" ||
          key0 === "traversalId" ||
          key0 === "assignmentId" ||
          key0 === "runId" ||
          key0 === "sessionId"
        )
      ) {
        const err1 = {
          instancePath,
          schemaPath: "#/additionalProperties",
          keyword: "additionalProperties",
          params: { additionalProperty: key0 },
          message: "must NOT have additional properties",
        };
        if (vErrors === null) {
          vErrors = [err1];
        } else {
          vErrors.push(err1);
        }
        errors++;
      }
    }
    if (data.projectId !== undefined) {
      let data0 = data.projectId;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
          const err2 = {
            instancePath: instancePath + "/projectId",
            schemaPath: "urn:factory:common:ProjectId:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
            message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err2];
          } else {
            vErrors.push(err2);
          }
          errors++;
        }
      } else {
        const err3 = {
          instancePath: instancePath + "/projectId",
          schemaPath: "urn:factory:common:ProjectId:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err3];
        } else {
          vErrors.push(err3);
        }
        errors++;
      }
    }
    if (data.itemId !== undefined) {
      let data1 = data.itemId;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
          const err4 = {
            instancePath: instancePath + "/itemId",
            schemaPath: "urn:factory:common:ItemId:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
            message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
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
          instancePath: instancePath + "/itemId",
          schemaPath: "urn:factory:common:ItemId:1/type",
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
    if (data.traversalId !== undefined) {
      let data2 = data.traversalId;
      if (typeof data2 === "string") {
        if (!pattern4.test(data2)) {
          const err6 = {
            instancePath: instancePath + "/traversalId",
            schemaPath: "urn:factory:common:Id:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
            message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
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
          instancePath: instancePath + "/traversalId",
          schemaPath: "urn:factory:common:Id:1/type",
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
    if (data.assignmentId !== undefined) {
      let data3 = data.assignmentId;
      if (typeof data3 === "string") {
        if (!pattern4.test(data3)) {
          const err8 = {
            instancePath: instancePath + "/assignmentId",
            schemaPath: "urn:factory:common:AssignmentId:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
            message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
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
          instancePath: instancePath + "/assignmentId",
          schemaPath: "urn:factory:common:AssignmentId:1/type",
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
    if (data.runId !== undefined) {
      let data4 = data.runId;
      if (typeof data4 === "string") {
        if (!pattern4.test(data4)) {
          const err10 = {
            instancePath: instancePath + "/runId",
            schemaPath: "urn:factory:common:RunId:1/pattern",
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
          instancePath: instancePath + "/runId",
          schemaPath: "urn:factory:common:RunId:1/type",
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
    if (data.sessionId !== undefined) {
      let data5 = data.sessionId;
      if (typeof data5 === "string") {
        if (!pattern4.test(data5)) {
          const err12 = {
            instancePath: instancePath + "/sessionId",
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
          instancePath: instancePath + "/sessionId",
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
  } else {
    const err14 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "object" },
      message: "must be object",
    };
    if (vErrors === null) {
      vErrors = [err14];
    } else {
      vErrors.push(err14);
    }
    errors++;
  }
  validate24.errors = vErrors;
  return errors === 0;
}
validate24.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
const schema52 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:security:StepTarget:1",
  title: "StepTarget",
  description: "What one approved step acts on, in the target system's own terms.",
  type: "object",
  additionalProperties: false,
  required: ["system", "object"],
  properties: {
    system: { $ref: "urn:factory:common:Id:1" },
    object: { type: "string", minLength: 1 },
    revision: { type: "string", minLength: 1 },
  },
};
const func1 = req1.default;
function validate26(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:security:StepTarget:1" */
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
    if (data.system === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "system" },
        message: "must have required property '" + "system" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.object === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "object" },
        message: "must have required property '" + "object" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "system" || key0 === "object" || key0 === "revision")) {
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
    if (data.system !== undefined) {
      let data0 = data.system;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
          const err3 = {
            instancePath: instancePath + "/system",
            schemaPath: "urn:factory:common:Id:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
            message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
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
          instancePath: instancePath + "/system",
          schemaPath: "urn:factory:common:Id:1/type",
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
    if (data.object !== undefined) {
      let data1 = data.object;
      if (typeof data1 === "string") {
        if (func1(data1) < 1) {
          const err5 = {
            instancePath: instancePath + "/object",
            schemaPath: "#/properties/object/minLength",
            keyword: "minLength",
            params: { limit: 1 },
            message: "must NOT have fewer than 1 characters",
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
          instancePath: instancePath + "/object",
          schemaPath: "#/properties/object/type",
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
    if (data.revision !== undefined) {
      let data2 = data.revision;
      if (typeof data2 === "string") {
        if (func1(data2) < 1) {
          const err7 = {
            instancePath: instancePath + "/revision",
            schemaPath: "#/properties/revision/minLength",
            keyword: "minLength",
            params: { limit: 1 },
            message: "must NOT have fewer than 1 characters",
          };
          if (vErrors === null) {
            vErrors = [err7];
          } else {
            vErrors.push(err7);
          }
          errors++;
        }
      } else {
        const err8 = {
          instancePath: instancePath + "/revision",
          schemaPath: "#/properties/revision/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err8];
        } else {
          vErrors.push(err8);
        }
        errors++;
      }
    }
  } else {
    const err9 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "object" },
      message: "must be object",
    };
    if (vErrors === null) {
      vErrors = [err9];
    } else {
      vErrors.push(err9);
    }
    errors++;
  }
  validate26.errors = vErrors;
  return errors === 0;
}
validate26.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
function validate23(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:human-desk:HumanStepObservationRequest:1" */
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
    const tag0 = data.variant;
    if (typeof tag0 == "string") {
      if (tag0 === "poll") {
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
          if (data.stepId === undefined) {
            const err1 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "stepId" },
              message: "must have required property '" + "stepId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err1];
            } else {
              vErrors.push(err1);
            }
            errors++;
          }
          if (data.scope === undefined) {
            const err2 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "scope" },
              message: "must have required property '" + "scope" + "'",
            };
            if (vErrors === null) {
              vErrors = [err2];
            } else {
              vErrors.push(err2);
            }
            errors++;
          }
          if (data.target === undefined) {
            const err3 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "target" },
              message: "must have required property '" + "target" + "'",
            };
            if (vErrors === null) {
              vErrors = [err3];
            } else {
              vErrors.push(err3);
            }
            errors++;
          }
          if (data.criteriaRef === undefined) {
            const err4 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "criteriaRef" },
              message: "must have required property '" + "criteriaRef" + "'",
            };
            if (vErrors === null) {
              vErrors = [err4];
            } else {
              vErrors.push(err4);
            }
            errors++;
          }
          for (const key0 in data) {
            if (
              !(
                key0 === "variant" ||
                key0 === "stepId" ||
                key0 === "scope" ||
                key0 === "target" ||
                key0 === "criteriaRef"
              )
            ) {
              const err5 = {
                instancePath,
                schemaPath: "#/oneOf/0/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key0 },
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
          if (data.variant !== undefined) {
            if ("poll" !== data.variant) {
              const err6 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/0/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "poll" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err6];
              } else {
                vErrors.push(err6);
              }
              errors++;
            }
          }
          if (data.stepId !== undefined) {
            let data1 = data.stepId;
            if (typeof data1 === "string") {
              if (!pattern4.test(data1)) {
                const err7 = {
                  instancePath: instancePath + "/stepId",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err7];
                } else {
                  vErrors.push(err7);
                }
                errors++;
              }
            } else {
              const err8 = {
                instancePath: instancePath + "/stepId",
                schemaPath: "urn:factory:common:Id:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err8];
              } else {
                vErrors.push(err8);
              }
              errors++;
            }
          }
          if (data.scope !== undefined) {
            if (
              !validate24(data.scope, {
                instancePath: instancePath + "/scope",
                parentData: data,
                parentDataProperty: "scope",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate24.errors : vErrors.concat(validate24.errors);
              errors = vErrors.length;
            }
          }
          if (data.target !== undefined) {
            if (
              !validate26(data.target, {
                instancePath: instancePath + "/target",
                parentData: data,
                parentDataProperty: "target",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate26.errors : vErrors.concat(validate26.errors);
              errors = vErrors.length;
            }
          }
          if (data.criteriaRef !== undefined) {
            let data4 = data.criteriaRef;
            if (typeof data4 === "string") {
              if (!pattern4.test(data4)) {
                const err9 = {
                  instancePath: instancePath + "/criteriaRef",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err9];
                } else {
                  vErrors.push(err9);
                }
                errors++;
              }
            } else {
              const err10 = {
                instancePath: instancePath + "/criteriaRef",
                schemaPath: "urn:factory:common:Id:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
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
            schemaPath: "#/oneOf/0/type",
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
        var props0 = true;
      } else if (tag0 === "webhook") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.variant === undefined) {
            const err12 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "variant" },
              message: "must have required property '" + "variant" + "'",
            };
            if (vErrors === null) {
              vErrors = [err12];
            } else {
              vErrors.push(err12);
            }
            errors++;
          }
          if (data.stepId === undefined) {
            const err13 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "stepId" },
              message: "must have required property '" + "stepId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err13];
            } else {
              vErrors.push(err13);
            }
            errors++;
          }
          if (data.scope === undefined) {
            const err14 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "scope" },
              message: "must have required property '" + "scope" + "'",
            };
            if (vErrors === null) {
              vErrors = [err14];
            } else {
              vErrors.push(err14);
            }
            errors++;
          }
          if (data.target === undefined) {
            const err15 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "target" },
              message: "must have required property '" + "target" + "'",
            };
            if (vErrors === null) {
              vErrors = [err15];
            } else {
              vErrors.push(err15);
            }
            errors++;
          }
          if (data.criteriaRef === undefined) {
            const err16 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "criteriaRef" },
              message: "must have required property '" + "criteriaRef" + "'",
            };
            if (vErrors === null) {
              vErrors = [err16];
            } else {
              vErrors.push(err16);
            }
            errors++;
          }
          if (data.sourceEventRef === undefined) {
            const err17 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "sourceEventRef" },
              message: "must have required property '" + "sourceEventRef" + "'",
            };
            if (vErrors === null) {
              vErrors = [err17];
            } else {
              vErrors.push(err17);
            }
            errors++;
          }
          for (const key1 in data) {
            if (
              !(
                key1 === "variant" ||
                key1 === "stepId" ||
                key1 === "scope" ||
                key1 === "target" ||
                key1 === "criteriaRef" ||
                key1 === "sourceEventRef"
              )
            ) {
              const err18 = {
                instancePath,
                schemaPath: "#/oneOf/1/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key1 },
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
            if ("webhook" !== data.variant) {
              const err19 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/1/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "webhook" },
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
          if (data.stepId !== undefined) {
            let data6 = data.stepId;
            if (typeof data6 === "string") {
              if (!pattern4.test(data6)) {
                const err20 = {
                  instancePath: instancePath + "/stepId",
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
                instancePath: instancePath + "/stepId",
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
          if (data.scope !== undefined) {
            if (
              !validate24(data.scope, {
                instancePath: instancePath + "/scope",
                parentData: data,
                parentDataProperty: "scope",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate24.errors : vErrors.concat(validate24.errors);
              errors = vErrors.length;
            }
          }
          if (data.target !== undefined) {
            if (
              !validate26(data.target, {
                instancePath: instancePath + "/target",
                parentData: data,
                parentDataProperty: "target",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate26.errors : vErrors.concat(validate26.errors);
              errors = vErrors.length;
            }
          }
          if (data.criteriaRef !== undefined) {
            let data9 = data.criteriaRef;
            if (typeof data9 === "string") {
              if (!pattern4.test(data9)) {
                const err22 = {
                  instancePath: instancePath + "/criteriaRef",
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
                instancePath: instancePath + "/criteriaRef",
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
          if (data.sourceEventRef !== undefined) {
            let data10 = data.sourceEventRef;
            if (typeof data10 === "string") {
              if (!pattern4.test(data10)) {
                const err24 = {
                  instancePath: instancePath + "/sourceEventRef",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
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
                instancePath: instancePath + "/sourceEventRef",
                schemaPath: "urn:factory:common:Id:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err25];
              } else {
                vErrors.push(err25);
              }
              errors++;
            }
          }
        } else {
          const err26 = {
            instancePath,
            schemaPath: "#/oneOf/1/type",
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
        if (props0 !== true) {
          props0 = true;
        }
      } else {
        const err27 = {
          instancePath,
          schemaPath: "#/discriminator",
          keyword: "discriminator",
          params: { error: "mapping", tag: "variant", tagValue: tag0 },
          message: 'value of tag "variant" must be in oneOf',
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
        instancePath,
        schemaPath: "#/discriminator",
        keyword: "discriminator",
        params: { error: "tag", tag: "variant", tagValue: tag0 },
        message: 'tag "variant" must be string',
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
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "object" },
      message: "must be object",
    };
    if (vErrors === null) {
      vErrors = [err29];
    } else {
      vErrors.push(err29);
    }
    errors++;
  }
  validate23.errors = vErrors;
  evaluated0.props = props0;
  return errors === 0;
}
validate23.evaluated = { dynamicProps: true, dynamicItems: false };
export const validateHumanStepStart = validate30;
const schema58 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:human-desk:HumanStepStart:1",
  title: "HumanStepStart",
  $comment:
    "lifecycle: draft. The design names this shape without fields; the owning feature sets the final fields before it moves to published.",
  description:
    "The input that starts the child workflow humanDesk.HumanStepWorkflow.v1 for one human-only step: self-contained instructions by reference, the assignee, the locked guard keys, and the external target and criteria its verification checks.",
  type: "object",
  additionalProperties: false,
  required: ["stepId", "scope", "preparationRef", "assignee", "guardKeys", "target", "criteriaRef"],
  properties: {
    stepId: { $ref: "urn:factory:common:Id:1" },
    scope: { $ref: "urn:factory:common:Scope:1" },
    preparationRef: { $ref: "urn:factory:common:Id:1" },
    assignee: { $ref: "urn:factory:common:ActorRef:1" },
    guardKeys: {
      type: "array",
      minItems: 1,
      uniqueItems: true,
      "x-factory-set": true,
      items: { type: "string", pattern: "^[a-z][a-z0-9_.]{0,63}$" },
    },
    target: { $ref: "urn:factory:security:StepTarget:1" },
    criteriaRef: { $ref: "urn:factory:common:Id:1" },
    verificationHold: { type: "boolean" },
  },
};
const pattern31 = new RegExp("^[a-z][a-z0-9_.]{0,63}$", "u");
const schema61 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:ActorRef:1",
  title: "ActorRef",
  description:
    "Who acted, derived from the authenticated context and never supplied by the caller. Delegation records the originating principal (onBehalfOf) and the intermediary (via) separately.",
  type: "object",
  additionalProperties: false,
  required: ["instanceId", "actorId", "kind"],
  properties: {
    instanceId: { $ref: "urn:factory:common:Id:1" },
    actorId: { $ref: "urn:factory:common:Id:1" },
    kind: { type: "string", enum: ["human", "client", "run", "connector", "service", "instance"] },
    onBehalfOf: { $ref: "urn:factory:common:Id:1" },
    via: { $ref: "urn:factory:common:Id:1" },
  },
};
function validate32(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:common:ActorRef:1" */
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
    if (data.instanceId === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "instanceId" },
        message: "must have required property '" + "instanceId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.actorId === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "actorId" },
        message: "must have required property '" + "actorId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.kind === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "kind" },
        message: "must have required property '" + "kind" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    for (const key0 in data) {
      if (
        !(key0 === "instanceId" || key0 === "actorId" || key0 === "kind" || key0 === "onBehalfOf" || key0 === "via")
      ) {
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
    if (data.instanceId !== undefined) {
      let data0 = data.instanceId;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
          const err4 = {
            instancePath: instancePath + "/instanceId",
            schemaPath: "urn:factory:common:Id:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
            message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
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
          instancePath: instancePath + "/instanceId",
          schemaPath: "urn:factory:common:Id:1/type",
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
    if (data.actorId !== undefined) {
      let data1 = data.actorId;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
          const err6 = {
            instancePath: instancePath + "/actorId",
            schemaPath: "urn:factory:common:Id:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
            message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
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
          instancePath: instancePath + "/actorId",
          schemaPath: "urn:factory:common:Id:1/type",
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
    if (data.kind !== undefined) {
      let data2 = data.kind;
      if (typeof data2 !== "string") {
        const err8 = {
          instancePath: instancePath + "/kind",
          schemaPath: "#/properties/kind/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err8];
        } else {
          vErrors.push(err8);
        }
        errors++;
      }
      if (
        !(
          data2 === "human" ||
          data2 === "client" ||
          data2 === "run" ||
          data2 === "connector" ||
          data2 === "service" ||
          data2 === "instance"
        )
      ) {
        const err9 = {
          instancePath: instancePath + "/kind",
          schemaPath: "#/properties/kind/enum",
          keyword: "enum",
          params: { allowedValues: schema61.properties.kind.enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err9];
        } else {
          vErrors.push(err9);
        }
        errors++;
      }
    }
    if (data.onBehalfOf !== undefined) {
      let data3 = data.onBehalfOf;
      if (typeof data3 === "string") {
        if (!pattern4.test(data3)) {
          const err10 = {
            instancePath: instancePath + "/onBehalfOf",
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
          instancePath: instancePath + "/onBehalfOf",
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
    if (data.via !== undefined) {
      let data4 = data.via;
      if (typeof data4 === "string") {
        if (!pattern4.test(data4)) {
          const err12 = {
            instancePath: instancePath + "/via",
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
          instancePath: instancePath + "/via",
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
  } else {
    const err14 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "object" },
      message: "must be object",
    };
    if (vErrors === null) {
      vErrors = [err14];
    } else {
      vErrors.push(err14);
    }
    errors++;
  }
  validate32.errors = vErrors;
  return errors === 0;
}
validate32.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
function validate30(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:human-desk:HumanStepStart:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate30.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (data && typeof data == "object" && !Array.isArray(data)) {
    if (data.stepId === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "stepId" },
        message: "must have required property '" + "stepId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.scope === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "scope" },
        message: "must have required property '" + "scope" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.preparationRef === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "preparationRef" },
        message: "must have required property '" + "preparationRef" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.assignee === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "assignee" },
        message: "must have required property '" + "assignee" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.guardKeys === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "guardKeys" },
        message: "must have required property '" + "guardKeys" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.target === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "target" },
        message: "must have required property '" + "target" + "'",
      };
      if (vErrors === null) {
        vErrors = [err5];
      } else {
        vErrors.push(err5);
      }
      errors++;
    }
    if (data.criteriaRef === undefined) {
      const err6 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "criteriaRef" },
        message: "must have required property '" + "criteriaRef" + "'",
      };
      if (vErrors === null) {
        vErrors = [err6];
      } else {
        vErrors.push(err6);
      }
      errors++;
    }
    for (const key0 in data) {
      if (
        !(
          key0 === "stepId" ||
          key0 === "scope" ||
          key0 === "preparationRef" ||
          key0 === "assignee" ||
          key0 === "guardKeys" ||
          key0 === "target" ||
          key0 === "criteriaRef" ||
          key0 === "verificationHold"
        )
      ) {
        const err7 = {
          instancePath,
          schemaPath: "#/additionalProperties",
          keyword: "additionalProperties",
          params: { additionalProperty: key0 },
          message: "must NOT have additional properties",
        };
        if (vErrors === null) {
          vErrors = [err7];
        } else {
          vErrors.push(err7);
        }
        errors++;
      }
    }
    if (data.stepId !== undefined) {
      let data0 = data.stepId;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
          const err8 = {
            instancePath: instancePath + "/stepId",
            schemaPath: "urn:factory:common:Id:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
            message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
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
          instancePath: instancePath + "/stepId",
          schemaPath: "urn:factory:common:Id:1/type",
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
    if (data.scope !== undefined) {
      if (
        !validate24(data.scope, {
          instancePath: instancePath + "/scope",
          parentData: data,
          parentDataProperty: "scope",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate24.errors : vErrors.concat(validate24.errors);
        errors = vErrors.length;
      }
    }
    if (data.preparationRef !== undefined) {
      let data2 = data.preparationRef;
      if (typeof data2 === "string") {
        if (!pattern4.test(data2)) {
          const err10 = {
            instancePath: instancePath + "/preparationRef",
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
          instancePath: instancePath + "/preparationRef",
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
    if (data.assignee !== undefined) {
      if (
        !validate32(data.assignee, {
          instancePath: instancePath + "/assignee",
          parentData: data,
          parentDataProperty: "assignee",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate32.errors : vErrors.concat(validate32.errors);
        errors = vErrors.length;
      }
    }
    if (data.guardKeys !== undefined) {
      let data4 = data.guardKeys;
      if (Array.isArray(data4)) {
        if (data4.length < 1) {
          const err12 = {
            instancePath: instancePath + "/guardKeys",
            schemaPath: "#/properties/guardKeys/minItems",
            keyword: "minItems",
            params: { limit: 1 },
            message: "must NOT have fewer than 1 items",
          };
          if (vErrors === null) {
            vErrors = [err12];
          } else {
            vErrors.push(err12);
          }
          errors++;
        }
        const len0 = data4.length;
        for (let i0 = 0; i0 < len0; i0++) {
          let data5 = data4[i0];
          if (typeof data5 === "string") {
            if (!pattern31.test(data5)) {
              const err13 = {
                instancePath: instancePath + "/guardKeys/" + i0,
                schemaPath: "#/properties/guardKeys/items/pattern",
                keyword: "pattern",
                params: { pattern: "^[a-z][a-z0-9_.]{0,63}$" },
                message: 'must match pattern "' + "^[a-z][a-z0-9_.]{0,63}$" + '"',
              };
              if (vErrors === null) {
                vErrors = [err13];
              } else {
                vErrors.push(err13);
              }
              errors++;
            }
          } else {
            const err14 = {
              instancePath: instancePath + "/guardKeys/" + i0,
              schemaPath: "#/properties/guardKeys/items/type",
              keyword: "type",
              params: { type: "string" },
              message: "must be string",
            };
            if (vErrors === null) {
              vErrors = [err14];
            } else {
              vErrors.push(err14);
            }
            errors++;
          }
        }
        let i1 = data4.length;
        let j0;
        if (i1 > 1) {
          const indices0 = {};
          for (; i1--; ) {
            let item0 = data4[i1];
            if (typeof item0 !== "string") {
              continue;
            }
            if (typeof indices0[item0] == "number") {
              j0 = indices0[item0];
              const err15 = {
                instancePath: instancePath + "/guardKeys",
                schemaPath: "#/properties/guardKeys/uniqueItems",
                keyword: "uniqueItems",
                params: { i: i1, j: j0 },
                message: "must NOT have duplicate items (items ## " + j0 + " and " + i1 + " are identical)",
              };
              if (vErrors === null) {
                vErrors = [err15];
              } else {
                vErrors.push(err15);
              }
              errors++;
              break;
            }
            indices0[item0] = i1;
          }
        }
      } else {
        const err16 = {
          instancePath: instancePath + "/guardKeys",
          schemaPath: "#/properties/guardKeys/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err16];
        } else {
          vErrors.push(err16);
        }
        errors++;
      }
    }
    if (data.target !== undefined) {
      if (
        !validate26(data.target, {
          instancePath: instancePath + "/target",
          parentData: data,
          parentDataProperty: "target",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate26.errors : vErrors.concat(validate26.errors);
        errors = vErrors.length;
      }
    }
    if (data.criteriaRef !== undefined) {
      let data7 = data.criteriaRef;
      if (typeof data7 === "string") {
        if (!pattern4.test(data7)) {
          const err17 = {
            instancePath: instancePath + "/criteriaRef",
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
          instancePath: instancePath + "/criteriaRef",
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
    if (data.verificationHold !== undefined) {
      if (typeof data.verificationHold !== "boolean") {
        const err19 = {
          instancePath: instancePath + "/verificationHold",
          schemaPath: "#/properties/verificationHold/type",
          keyword: "type",
          params: { type: "boolean" },
          message: "must be boolean",
        };
        if (vErrors === null) {
          vErrors = [err19];
        } else {
          vErrors.push(err19);
        }
        errors++;
      }
    }
  } else {
    const err20 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "object" },
      message: "must be object",
    };
    if (vErrors === null) {
      vErrors = [err20];
    } else {
      vErrors.push(err20);
    }
    errors++;
  }
  validate30.errors = vErrors;
  return errors === 0;
}
validate30.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validatePolicyApprovalRequest = validate35;
const schema67 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:human-desk:PolicyApprovalRequest:1",
  title: "PolicyApprovalRequest",
  $comment:
    "lifecycle: draft. The design names this shape without fields; the owning feature sets the final fields before it moves to published.",
  description:
    "The input of approval.request.v1, after a policy decision: open an approval with a scope fixed when it opens, or attach a step to an existing approval. The authority context is never supplied by the caller.",
  type: "object",
  discriminator: { propertyName: "variant" },
  oneOf: [
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "scope", "authorizationRef", "proposalRef", "approvalScope"],
      properties: {
        variant: { const: "open" },
        scope: { $ref: "urn:factory:common:Scope:1" },
        authorizationRef: { $ref: "urn:factory:common:Id:1" },
        proposalRef: { $ref: "urn:factory:common:Id:1" },
        approvalScope: { $ref: "urn:factory:security:ApprovalScope:1" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "scope", "authorizationRef", "approvalId", "operationKey", "stepId"],
      properties: {
        variant: { const: "attach" },
        scope: { $ref: "urn:factory:common:Scope:1" },
        authorizationRef: { $ref: "urn:factory:common:Id:1" },
        approvalId: { $ref: "urn:factory:common:Id:1" },
        operationKey: { $ref: "urn:factory:common:Id:1" },
        stepId: { $ref: "urn:factory:common:Id:1" },
      },
    },
  ],
};
const schema70 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:security:ApprovalScope:1",
  title: "ApprovalScope",
  description:
    "One approval decision over an immutable, ordered, non-empty list of step scopes. scopeDigest covers the whole approval and is never an invocation key: every step of a gate shares it. evidenceDigest is the digest of the whole ApprovalEvidenceBundle shown to the approver. An action approval covers one step and expires; a gate has no actionKind, no expiry and riskTier T3; no two steps share an identity (rules approval-kind and steps-distinct in src/rules.ts).",
  type: "object",
  additionalProperties: false,
  required: [
    "approvalId",
    "kind",
    "actorRef",
    "approverEligibilityRef",
    "policyRevision",
    "riskTier",
    "evidenceRefs",
    "evidenceDigest",
    "steps",
    "scopeDigest",
  ],
  properties: {
    approvalId: { $ref: "urn:factory:common:Id:1" },
    kind: { type: "string", enum: ["action", "gate"] },
    actionKind: { type: "string", enum: ["ordinary", "release"] },
    actorRef: { $ref: "urn:factory:common:ActorRef:1" },
    approverEligibilityRef: { $ref: "urn:factory:common:Id:1" },
    policyRevision: { $ref: "urn:factory:common:Id:1" },
    expiresAt: { $ref: "urn:factory:common:Instant:1" },
    riskTier: { type: "string", enum: ["T0", "T1", "T2", "T3"] },
    evidenceRefs: {
      type: "array",
      items: { $ref: "urn:factory:common:Id:1" },
      uniqueItems: true,
      "x-factory-set": true,
    },
    evidenceDigest: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "canonical" },
    steps: { type: "array", minItems: 1, items: { $ref: "urn:factory:security:ApprovalStepScope:1" } },
    scopeDigest: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "canonical" },
  },
};
const func3 = Object.prototype.hasOwnProperty;
const func0 = req2.default;
const schema77 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:security:ApprovalStepScope:1",
  title: "ApprovalStepScope",
  description:
    "One step of an approval: what that step, and no other, is authorized to do. stepScopeDigest is the digest of this entry without stepScopeDigest (absent optional fields omitted, never null), computed only by stepScopeDigest in the ./digest entry; it keys the step's invocation record with the approval ID.",
  type: "object",
  additionalProperties: false,
  required: [
    "operationKey",
    "stepId",
    "action",
    "targetRef",
    "audience",
    "finalRepresentationDigest",
    "evidenceDigest",
    "conditions",
    "maximumInvocations",
    "stepScopeDigest",
  ],
  properties: {
    operationKey: { $ref: "urn:factory:common:Id:1" },
    stepId: { $ref: "urn:factory:common:Id:1" },
    action: { $ref: "urn:factory:common:Id:1" },
    targetRef: { $ref: "urn:factory:security:StepTarget:1" },
    audience: { $ref: "urn:factory:common:Digest:1" },
    finalRepresentationDigest: { $ref: "urn:factory:common:Digest:1" },
    artifactRevision: { type: "string", minLength: 1 },
    evidenceDigest: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "canonical" },
    conditions: {
      description: "Ordered; not a set, so reordering changes the digest.",
      type: "array",
      items: { $ref: "urn:factory:security:DeterministicCondition:1" },
    },
    maximumInvocations: {
      description:
        "Exactly one in this major; the invocation record keyed by (approvalId, stepScopeDigest) holds one use.",
      const: 1,
    },
    stepScopeDigest: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "canonical" },
  },
};
const schema84 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:security:DeterministicCondition:1",
  title: "DeterministicCondition",
  description:
    'A condition trusted code evaluates from closed values in a step\'s final check, such as "hosted CI green on this head". An unmet condition denies the step without voiding the approval.',
  type: "object",
  additionalProperties: false,
  required: ["variant"],
  properties: {
    variant: { $ref: "urn:factory:common:Id:1" },
    parameters: {
      type: "object",
      description:
        "Named string parameters; any name the condition defines, except an authority field, which trusted code derives and a condition cannot set.",
      "x-factory-map": {
        key: "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)[\\s\\S]*$",
      },
      additionalProperties: false,
      patternProperties: {
        "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)[\\s\\S]*$": {
          type: "string",
        },
      },
    },
  },
};
const pattern48 = new RegExp(
  "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)[\\s\\S]*$",
  "u",
);
function validate41(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:security:DeterministicCondition:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate41.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (data && typeof data == "object" && !Array.isArray(data)) {
    if (data.variant === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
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
    for (const key0 in data) {
      if (!(key0 === "variant" || key0 === "parameters")) {
        const err1 = {
          instancePath,
          schemaPath: "#/additionalProperties",
          keyword: "additionalProperties",
          params: { additionalProperty: key0 },
          message: "must NOT have additional properties",
        };
        if (vErrors === null) {
          vErrors = [err1];
        } else {
          vErrors.push(err1);
        }
        errors++;
      }
    }
    if (data.variant !== undefined) {
      let data0 = data.variant;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
          const err2 = {
            instancePath: instancePath + "/variant",
            schemaPath: "urn:factory:common:Id:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
            message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err2];
          } else {
            vErrors.push(err2);
          }
          errors++;
        }
      } else {
        const err3 = {
          instancePath: instancePath + "/variant",
          schemaPath: "urn:factory:common:Id:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err3];
        } else {
          vErrors.push(err3);
        }
        errors++;
      }
    }
    if (data.parameters !== undefined) {
      let data1 = data.parameters;
      if (data1 && typeof data1 == "object" && !Array.isArray(data1)) {
        for (const key1 in data1) {
          if (!pattern48.test(key1)) {
            const err4 = {
              instancePath: instancePath + "/parameters",
              schemaPath: "#/properties/parameters/additionalProperties",
              keyword: "additionalProperties",
              params: { additionalProperty: key1 },
              message: "must NOT have additional properties",
            };
            if (vErrors === null) {
              vErrors = [err4];
            } else {
              vErrors.push(err4);
            }
            errors++;
          }
        }
        for (const key2 in data1) {
          if (pattern48.test(key2)) {
            if (typeof data1[key2] !== "string") {
              const err5 = {
                instancePath: instancePath + "/parameters/" + key2.replace(/~/g, "~0").replace(/\//g, "~1"),
                schemaPath:
                  "#/properties/parameters/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)%5B%5Cs%5CS%5D*%24/type",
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
        }
      } else {
        const err6 = {
          instancePath: instancePath + "/parameters",
          schemaPath: "#/properties/parameters/type",
          keyword: "type",
          params: { type: "object" },
          message: "must be object",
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
  validate41.errors = vErrors;
  return errors === 0;
}
validate41.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
function validate39(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:security:ApprovalStepScope:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate39.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (data && typeof data == "object" && !Array.isArray(data)) {
    if (data.operationKey === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "operationKey" },
        message: "must have required property '" + "operationKey" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.stepId === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "stepId" },
        message: "must have required property '" + "stepId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.action === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "action" },
        message: "must have required property '" + "action" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.targetRef === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "targetRef" },
        message: "must have required property '" + "targetRef" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.audience === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "audience" },
        message: "must have required property '" + "audience" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.finalRepresentationDigest === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "finalRepresentationDigest" },
        message: "must have required property '" + "finalRepresentationDigest" + "'",
      };
      if (vErrors === null) {
        vErrors = [err5];
      } else {
        vErrors.push(err5);
      }
      errors++;
    }
    if (data.evidenceDigest === undefined) {
      const err6 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "evidenceDigest" },
        message: "must have required property '" + "evidenceDigest" + "'",
      };
      if (vErrors === null) {
        vErrors = [err6];
      } else {
        vErrors.push(err6);
      }
      errors++;
    }
    if (data.conditions === undefined) {
      const err7 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "conditions" },
        message: "must have required property '" + "conditions" + "'",
      };
      if (vErrors === null) {
        vErrors = [err7];
      } else {
        vErrors.push(err7);
      }
      errors++;
    }
    if (data.maximumInvocations === undefined) {
      const err8 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "maximumInvocations" },
        message: "must have required property '" + "maximumInvocations" + "'",
      };
      if (vErrors === null) {
        vErrors = [err8];
      } else {
        vErrors.push(err8);
      }
      errors++;
    }
    if (data.stepScopeDigest === undefined) {
      const err9 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "stepScopeDigest" },
        message: "must have required property '" + "stepScopeDigest" + "'",
      };
      if (vErrors === null) {
        vErrors = [err9];
      } else {
        vErrors.push(err9);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!func3.call(schema77.properties, key0)) {
        const err10 = {
          instancePath,
          schemaPath: "#/additionalProperties",
          keyword: "additionalProperties",
          params: { additionalProperty: key0 },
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
    if (data.operationKey !== undefined) {
      let data0 = data.operationKey;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
          const err11 = {
            instancePath: instancePath + "/operationKey",
            schemaPath: "urn:factory:common:Id:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
            message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err11];
          } else {
            vErrors.push(err11);
          }
          errors++;
        }
      } else {
        const err12 = {
          instancePath: instancePath + "/operationKey",
          schemaPath: "urn:factory:common:Id:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err12];
        } else {
          vErrors.push(err12);
        }
        errors++;
      }
    }
    if (data.stepId !== undefined) {
      let data1 = data.stepId;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
          const err13 = {
            instancePath: instancePath + "/stepId",
            schemaPath: "urn:factory:common:Id:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
            message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err13];
          } else {
            vErrors.push(err13);
          }
          errors++;
        }
      } else {
        const err14 = {
          instancePath: instancePath + "/stepId",
          schemaPath: "urn:factory:common:Id:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err14];
        } else {
          vErrors.push(err14);
        }
        errors++;
      }
    }
    if (data.action !== undefined) {
      let data2 = data.action;
      if (typeof data2 === "string") {
        if (!pattern4.test(data2)) {
          const err15 = {
            instancePath: instancePath + "/action",
            schemaPath: "urn:factory:common:Id:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
            message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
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
          instancePath: instancePath + "/action",
          schemaPath: "urn:factory:common:Id:1/type",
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
    if (data.targetRef !== undefined) {
      if (
        !validate26(data.targetRef, {
          instancePath: instancePath + "/targetRef",
          parentData: data,
          parentDataProperty: "targetRef",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate26.errors : vErrors.concat(validate26.errors);
        errors = vErrors.length;
      }
    }
    if (data.audience !== undefined) {
      let data4 = data.audience;
      if (typeof data4 === "string") {
        if (!pattern5.test(data4)) {
          const err17 = {
            instancePath: instancePath + "/audience",
            schemaPath: "urn:factory:common:Digest:1/pattern",
            keyword: "pattern",
            params: { pattern: "^sha256:[0-9a-f]{64}$" },
            message: 'must match pattern "' + "^sha256:[0-9a-f]{64}$" + '"',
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
          instancePath: instancePath + "/audience",
          schemaPath: "urn:factory:common:Digest:1/type",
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
    if (data.finalRepresentationDigest !== undefined) {
      let data5 = data.finalRepresentationDigest;
      if (typeof data5 === "string") {
        if (!pattern5.test(data5)) {
          const err19 = {
            instancePath: instancePath + "/finalRepresentationDigest",
            schemaPath: "urn:factory:common:Digest:1/pattern",
            keyword: "pattern",
            params: { pattern: "^sha256:[0-9a-f]{64}$" },
            message: 'must match pattern "' + "^sha256:[0-9a-f]{64}$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err19];
          } else {
            vErrors.push(err19);
          }
          errors++;
        }
      } else {
        const err20 = {
          instancePath: instancePath + "/finalRepresentationDigest",
          schemaPath: "urn:factory:common:Digest:1/type",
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
    }
    if (data.artifactRevision !== undefined) {
      let data6 = data.artifactRevision;
      if (typeof data6 === "string") {
        if (func1(data6) < 1) {
          const err21 = {
            instancePath: instancePath + "/artifactRevision",
            schemaPath: "#/properties/artifactRevision/minLength",
            keyword: "minLength",
            params: { limit: 1 },
            message: "must NOT have fewer than 1 characters",
          };
          if (vErrors === null) {
            vErrors = [err21];
          } else {
            vErrors.push(err21);
          }
          errors++;
        }
      } else {
        const err22 = {
          instancePath: instancePath + "/artifactRevision",
          schemaPath: "#/properties/artifactRevision/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err22];
        } else {
          vErrors.push(err22);
        }
        errors++;
      }
    }
    if (data.evidenceDigest !== undefined) {
      let data7 = data.evidenceDigest;
      if (typeof data7 === "string") {
        if (!pattern5.test(data7)) {
          const err23 = {
            instancePath: instancePath + "/evidenceDigest",
            schemaPath: "urn:factory:common:Digest:1/pattern",
            keyword: "pattern",
            params: { pattern: "^sha256:[0-9a-f]{64}$" },
            message: 'must match pattern "' + "^sha256:[0-9a-f]{64}$" + '"',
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
          instancePath: instancePath + "/evidenceDigest",
          schemaPath: "urn:factory:common:Digest:1/type",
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
    if (data.conditions !== undefined) {
      let data8 = data.conditions;
      if (Array.isArray(data8)) {
        const len0 = data8.length;
        for (let i0 = 0; i0 < len0; i0++) {
          if (
            !validate41(data8[i0], {
              instancePath: instancePath + "/conditions/" + i0,
              parentData: data8,
              parentDataProperty: i0,
              rootData,
              dynamicAnchors,
            })
          ) {
            vErrors = vErrors === null ? validate41.errors : vErrors.concat(validate41.errors);
            errors = vErrors.length;
          }
        }
      } else {
        const err25 = {
          instancePath: instancePath + "/conditions",
          schemaPath: "#/properties/conditions/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err25];
        } else {
          vErrors.push(err25);
        }
        errors++;
      }
    }
    if (data.maximumInvocations !== undefined) {
      if (1 !== data.maximumInvocations) {
        const err26 = {
          instancePath: instancePath + "/maximumInvocations",
          schemaPath: "#/properties/maximumInvocations/const",
          keyword: "const",
          params: { allowedValue: 1 },
          message: "must be equal to constant",
        };
        if (vErrors === null) {
          vErrors = [err26];
        } else {
          vErrors.push(err26);
        }
        errors++;
      }
    }
    if (data.stepScopeDigest !== undefined) {
      let data11 = data.stepScopeDigest;
      if (typeof data11 === "string") {
        if (!pattern5.test(data11)) {
          const err27 = {
            instancePath: instancePath + "/stepScopeDigest",
            schemaPath: "urn:factory:common:Digest:1/pattern",
            keyword: "pattern",
            params: { pattern: "^sha256:[0-9a-f]{64}$" },
            message: 'must match pattern "' + "^sha256:[0-9a-f]{64}$" + '"',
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
          instancePath: instancePath + "/stepScopeDigest",
          schemaPath: "urn:factory:common:Digest:1/type",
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
  } else {
    const err29 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "object" },
      message: "must be object",
    };
    if (vErrors === null) {
      vErrors = [err29];
    } else {
      vErrors.push(err29);
    }
    errors++;
  }
  validate39.errors = vErrors;
  return errors === 0;
}
validate39.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
function validate37(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:security:ApprovalScope:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate37.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (data && typeof data == "object" && !Array.isArray(data)) {
    if (data.approvalId === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "approvalId" },
        message: "must have required property '" + "approvalId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.kind === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "kind" },
        message: "must have required property '" + "kind" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.actorRef === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "actorRef" },
        message: "must have required property '" + "actorRef" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.approverEligibilityRef === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "approverEligibilityRef" },
        message: "must have required property '" + "approverEligibilityRef" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.policyRevision === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "policyRevision" },
        message: "must have required property '" + "policyRevision" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.riskTier === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "riskTier" },
        message: "must have required property '" + "riskTier" + "'",
      };
      if (vErrors === null) {
        vErrors = [err5];
      } else {
        vErrors.push(err5);
      }
      errors++;
    }
    if (data.evidenceRefs === undefined) {
      const err6 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "evidenceRefs" },
        message: "must have required property '" + "evidenceRefs" + "'",
      };
      if (vErrors === null) {
        vErrors = [err6];
      } else {
        vErrors.push(err6);
      }
      errors++;
    }
    if (data.evidenceDigest === undefined) {
      const err7 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "evidenceDigest" },
        message: "must have required property '" + "evidenceDigest" + "'",
      };
      if (vErrors === null) {
        vErrors = [err7];
      } else {
        vErrors.push(err7);
      }
      errors++;
    }
    if (data.steps === undefined) {
      const err8 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "steps" },
        message: "must have required property '" + "steps" + "'",
      };
      if (vErrors === null) {
        vErrors = [err8];
      } else {
        vErrors.push(err8);
      }
      errors++;
    }
    if (data.scopeDigest === undefined) {
      const err9 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "scopeDigest" },
        message: "must have required property '" + "scopeDigest" + "'",
      };
      if (vErrors === null) {
        vErrors = [err9];
      } else {
        vErrors.push(err9);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!func3.call(schema70.properties, key0)) {
        const err10 = {
          instancePath,
          schemaPath: "#/additionalProperties",
          keyword: "additionalProperties",
          params: { additionalProperty: key0 },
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
    if (data.approvalId !== undefined) {
      let data0 = data.approvalId;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
          const err11 = {
            instancePath: instancePath + "/approvalId",
            schemaPath: "urn:factory:common:Id:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
            message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err11];
          } else {
            vErrors.push(err11);
          }
          errors++;
        }
      } else {
        const err12 = {
          instancePath: instancePath + "/approvalId",
          schemaPath: "urn:factory:common:Id:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err12];
        } else {
          vErrors.push(err12);
        }
        errors++;
      }
    }
    if (data.kind !== undefined) {
      let data1 = data.kind;
      if (typeof data1 !== "string") {
        const err13 = {
          instancePath: instancePath + "/kind",
          schemaPath: "#/properties/kind/type",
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
      if (!(data1 === "action" || data1 === "gate")) {
        const err14 = {
          instancePath: instancePath + "/kind",
          schemaPath: "#/properties/kind/enum",
          keyword: "enum",
          params: { allowedValues: schema70.properties.kind.enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err14];
        } else {
          vErrors.push(err14);
        }
        errors++;
      }
    }
    if (data.actionKind !== undefined) {
      let data2 = data.actionKind;
      if (typeof data2 !== "string") {
        const err15 = {
          instancePath: instancePath + "/actionKind",
          schemaPath: "#/properties/actionKind/type",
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
      if (!(data2 === "ordinary" || data2 === "release")) {
        const err16 = {
          instancePath: instancePath + "/actionKind",
          schemaPath: "#/properties/actionKind/enum",
          keyword: "enum",
          params: { allowedValues: schema70.properties.actionKind.enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err16];
        } else {
          vErrors.push(err16);
        }
        errors++;
      }
    }
    if (data.actorRef !== undefined) {
      if (
        !validate32(data.actorRef, {
          instancePath: instancePath + "/actorRef",
          parentData: data,
          parentDataProperty: "actorRef",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate32.errors : vErrors.concat(validate32.errors);
        errors = vErrors.length;
      }
    }
    if (data.approverEligibilityRef !== undefined) {
      let data4 = data.approverEligibilityRef;
      if (typeof data4 === "string") {
        if (!pattern4.test(data4)) {
          const err17 = {
            instancePath: instancePath + "/approverEligibilityRef",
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
          instancePath: instancePath + "/approverEligibilityRef",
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
    if (data.policyRevision !== undefined) {
      let data5 = data.policyRevision;
      if (typeof data5 === "string") {
        if (!pattern4.test(data5)) {
          const err19 = {
            instancePath: instancePath + "/policyRevision",
            schemaPath: "urn:factory:common:Id:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
            message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err19];
          } else {
            vErrors.push(err19);
          }
          errors++;
        }
      } else {
        const err20 = {
          instancePath: instancePath + "/policyRevision",
          schemaPath: "urn:factory:common:Id:1/type",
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
    }
    if (data.expiresAt !== undefined) {
      let data6 = data.expiresAt;
      if (typeof data6 === "string") {
        if (!pattern8.test(data6)) {
          const err21 = {
            instancePath: instancePath + "/expiresAt",
            schemaPath: "urn:factory:common:Instant:1/pattern",
            keyword: "pattern",
            params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
            message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err21];
          } else {
            vErrors.push(err21);
          }
          errors++;
        }
        if (!formats0(data6)) {
          const err22 = {
            instancePath: instancePath + "/expiresAt",
            schemaPath: "urn:factory:common:Instant:1/format",
            keyword: "format",
            params: { format: "date-time" },
            message: 'must match format "' + "date-time" + '"',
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
          instancePath: instancePath + "/expiresAt",
          schemaPath: "urn:factory:common:Instant:1/type",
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
    if (data.riskTier !== undefined) {
      let data7 = data.riskTier;
      if (typeof data7 !== "string") {
        const err24 = {
          instancePath: instancePath + "/riskTier",
          schemaPath: "#/properties/riskTier/type",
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
      if (!(data7 === "T0" || data7 === "T1" || data7 === "T2" || data7 === "T3")) {
        const err25 = {
          instancePath: instancePath + "/riskTier",
          schemaPath: "#/properties/riskTier/enum",
          keyword: "enum",
          params: { allowedValues: schema70.properties.riskTier.enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err25];
        } else {
          vErrors.push(err25);
        }
        errors++;
      }
    }
    if (data.evidenceRefs !== undefined) {
      let data8 = data.evidenceRefs;
      if (Array.isArray(data8)) {
        const len0 = data8.length;
        for (let i0 = 0; i0 < len0; i0++) {
          let data9 = data8[i0];
          if (typeof data9 === "string") {
            if (!pattern4.test(data9)) {
              const err26 = {
                instancePath: instancePath + "/evidenceRefs/" + i0,
                schemaPath: "urn:factory:common:Id:1/pattern",
                keyword: "pattern",
                params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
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
              instancePath: instancePath + "/evidenceRefs/" + i0,
              schemaPath: "urn:factory:common:Id:1/type",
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
        let i1 = data8.length;
        let j0;
        if (i1 > 1) {
          outer0: for (; i1--; ) {
            for (j0 = i1; j0--; ) {
              if (func0(data8[i1], data8[j0])) {
                const err28 = {
                  instancePath: instancePath + "/evidenceRefs",
                  schemaPath: "#/properties/evidenceRefs/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i1, j: j0 },
                  message: "must NOT have duplicate items (items ## " + j0 + " and " + i1 + " are identical)",
                };
                if (vErrors === null) {
                  vErrors = [err28];
                } else {
                  vErrors.push(err28);
                }
                errors++;
                break outer0;
              }
            }
          }
        }
      } else {
        const err29 = {
          instancePath: instancePath + "/evidenceRefs",
          schemaPath: "#/properties/evidenceRefs/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err29];
        } else {
          vErrors.push(err29);
        }
        errors++;
      }
    }
    if (data.evidenceDigest !== undefined) {
      let data10 = data.evidenceDigest;
      if (typeof data10 === "string") {
        if (!pattern5.test(data10)) {
          const err30 = {
            instancePath: instancePath + "/evidenceDigest",
            schemaPath: "urn:factory:common:Digest:1/pattern",
            keyword: "pattern",
            params: { pattern: "^sha256:[0-9a-f]{64}$" },
            message: 'must match pattern "' + "^sha256:[0-9a-f]{64}$" + '"',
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
          instancePath: instancePath + "/evidenceDigest",
          schemaPath: "urn:factory:common:Digest:1/type",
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
    if (data.steps !== undefined) {
      let data11 = data.steps;
      if (Array.isArray(data11)) {
        if (data11.length < 1) {
          const err32 = {
            instancePath: instancePath + "/steps",
            schemaPath: "#/properties/steps/minItems",
            keyword: "minItems",
            params: { limit: 1 },
            message: "must NOT have fewer than 1 items",
          };
          if (vErrors === null) {
            vErrors = [err32];
          } else {
            vErrors.push(err32);
          }
          errors++;
        }
        const len1 = data11.length;
        for (let i2 = 0; i2 < len1; i2++) {
          if (
            !validate39(data11[i2], {
              instancePath: instancePath + "/steps/" + i2,
              parentData: data11,
              parentDataProperty: i2,
              rootData,
              dynamicAnchors,
            })
          ) {
            vErrors = vErrors === null ? validate39.errors : vErrors.concat(validate39.errors);
            errors = vErrors.length;
          }
        }
      } else {
        const err33 = {
          instancePath: instancePath + "/steps",
          schemaPath: "#/properties/steps/type",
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
    if (data.scopeDigest !== undefined) {
      let data13 = data.scopeDigest;
      if (typeof data13 === "string") {
        if (!pattern5.test(data13)) {
          const err34 = {
            instancePath: instancePath + "/scopeDigest",
            schemaPath: "urn:factory:common:Digest:1/pattern",
            keyword: "pattern",
            params: { pattern: "^sha256:[0-9a-f]{64}$" },
            message: 'must match pattern "' + "^sha256:[0-9a-f]{64}$" + '"',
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
          instancePath: instancePath + "/scopeDigest",
          schemaPath: "urn:factory:common:Digest:1/type",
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
      instancePath,
      schemaPath: "#/type",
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
  validate37.errors = vErrors;
  return errors === 0;
}
validate37.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
function validate35(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:human-desk:PolicyApprovalRequest:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate35.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (data && typeof data == "object" && !Array.isArray(data)) {
    const tag0 = data.variant;
    if (typeof tag0 == "string") {
      if (tag0 === "open") {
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
          if (data.scope === undefined) {
            const err1 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "scope" },
              message: "must have required property '" + "scope" + "'",
            };
            if (vErrors === null) {
              vErrors = [err1];
            } else {
              vErrors.push(err1);
            }
            errors++;
          }
          if (data.authorizationRef === undefined) {
            const err2 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "authorizationRef" },
              message: "must have required property '" + "authorizationRef" + "'",
            };
            if (vErrors === null) {
              vErrors = [err2];
            } else {
              vErrors.push(err2);
            }
            errors++;
          }
          if (data.proposalRef === undefined) {
            const err3 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "proposalRef" },
              message: "must have required property '" + "proposalRef" + "'",
            };
            if (vErrors === null) {
              vErrors = [err3];
            } else {
              vErrors.push(err3);
            }
            errors++;
          }
          if (data.approvalScope === undefined) {
            const err4 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "approvalScope" },
              message: "must have required property '" + "approvalScope" + "'",
            };
            if (vErrors === null) {
              vErrors = [err4];
            } else {
              vErrors.push(err4);
            }
            errors++;
          }
          for (const key0 in data) {
            if (
              !(
                key0 === "variant" ||
                key0 === "scope" ||
                key0 === "authorizationRef" ||
                key0 === "proposalRef" ||
                key0 === "approvalScope"
              )
            ) {
              const err5 = {
                instancePath,
                schemaPath: "#/oneOf/0/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key0 },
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
          if (data.variant !== undefined) {
            if ("open" !== data.variant) {
              const err6 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/0/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "open" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err6];
              } else {
                vErrors.push(err6);
              }
              errors++;
            }
          }
          if (data.scope !== undefined) {
            if (
              !validate24(data.scope, {
                instancePath: instancePath + "/scope",
                parentData: data,
                parentDataProperty: "scope",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate24.errors : vErrors.concat(validate24.errors);
              errors = vErrors.length;
            }
          }
          if (data.authorizationRef !== undefined) {
            let data2 = data.authorizationRef;
            if (typeof data2 === "string") {
              if (!pattern4.test(data2)) {
                const err7 = {
                  instancePath: instancePath + "/authorizationRef",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err7];
                } else {
                  vErrors.push(err7);
                }
                errors++;
              }
            } else {
              const err8 = {
                instancePath: instancePath + "/authorizationRef",
                schemaPath: "urn:factory:common:Id:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err8];
              } else {
                vErrors.push(err8);
              }
              errors++;
            }
          }
          if (data.proposalRef !== undefined) {
            let data3 = data.proposalRef;
            if (typeof data3 === "string") {
              if (!pattern4.test(data3)) {
                const err9 = {
                  instancePath: instancePath + "/proposalRef",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err9];
                } else {
                  vErrors.push(err9);
                }
                errors++;
              }
            } else {
              const err10 = {
                instancePath: instancePath + "/proposalRef",
                schemaPath: "urn:factory:common:Id:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err10];
              } else {
                vErrors.push(err10);
              }
              errors++;
            }
          }
          if (data.approvalScope !== undefined) {
            if (
              !validate37(data.approvalScope, {
                instancePath: instancePath + "/approvalScope",
                parentData: data,
                parentDataProperty: "approvalScope",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate37.errors : vErrors.concat(validate37.errors);
              errors = vErrors.length;
            }
          }
        } else {
          const err11 = {
            instancePath,
            schemaPath: "#/oneOf/0/type",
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
        var props0 = true;
      } else if (tag0 === "attach") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.variant === undefined) {
            const err12 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "variant" },
              message: "must have required property '" + "variant" + "'",
            };
            if (vErrors === null) {
              vErrors = [err12];
            } else {
              vErrors.push(err12);
            }
            errors++;
          }
          if (data.scope === undefined) {
            const err13 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "scope" },
              message: "must have required property '" + "scope" + "'",
            };
            if (vErrors === null) {
              vErrors = [err13];
            } else {
              vErrors.push(err13);
            }
            errors++;
          }
          if (data.authorizationRef === undefined) {
            const err14 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "authorizationRef" },
              message: "must have required property '" + "authorizationRef" + "'",
            };
            if (vErrors === null) {
              vErrors = [err14];
            } else {
              vErrors.push(err14);
            }
            errors++;
          }
          if (data.approvalId === undefined) {
            const err15 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "approvalId" },
              message: "must have required property '" + "approvalId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err15];
            } else {
              vErrors.push(err15);
            }
            errors++;
          }
          if (data.operationKey === undefined) {
            const err16 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "operationKey" },
              message: "must have required property '" + "operationKey" + "'",
            };
            if (vErrors === null) {
              vErrors = [err16];
            } else {
              vErrors.push(err16);
            }
            errors++;
          }
          if (data.stepId === undefined) {
            const err17 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "stepId" },
              message: "must have required property '" + "stepId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err17];
            } else {
              vErrors.push(err17);
            }
            errors++;
          }
          for (const key1 in data) {
            if (
              !(
                key1 === "variant" ||
                key1 === "scope" ||
                key1 === "authorizationRef" ||
                key1 === "approvalId" ||
                key1 === "operationKey" ||
                key1 === "stepId"
              )
            ) {
              const err18 = {
                instancePath,
                schemaPath: "#/oneOf/1/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key1 },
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
            if ("attach" !== data.variant) {
              const err19 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/1/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "attach" },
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
          if (data.scope !== undefined) {
            if (
              !validate24(data.scope, {
                instancePath: instancePath + "/scope",
                parentData: data,
                parentDataProperty: "scope",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate24.errors : vErrors.concat(validate24.errors);
              errors = vErrors.length;
            }
          }
          if (data.authorizationRef !== undefined) {
            let data7 = data.authorizationRef;
            if (typeof data7 === "string") {
              if (!pattern4.test(data7)) {
                const err20 = {
                  instancePath: instancePath + "/authorizationRef",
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
                instancePath: instancePath + "/authorizationRef",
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
          if (data.approvalId !== undefined) {
            let data8 = data.approvalId;
            if (typeof data8 === "string") {
              if (!pattern4.test(data8)) {
                const err22 = {
                  instancePath: instancePath + "/approvalId",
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
                instancePath: instancePath + "/approvalId",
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
          if (data.operationKey !== undefined) {
            let data9 = data.operationKey;
            if (typeof data9 === "string") {
              if (!pattern4.test(data9)) {
                const err24 = {
                  instancePath: instancePath + "/operationKey",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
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
                instancePath: instancePath + "/operationKey",
                schemaPath: "urn:factory:common:Id:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err25];
              } else {
                vErrors.push(err25);
              }
              errors++;
            }
          }
          if (data.stepId !== undefined) {
            let data10 = data.stepId;
            if (typeof data10 === "string") {
              if (!pattern4.test(data10)) {
                const err26 = {
                  instancePath: instancePath + "/stepId",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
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
                instancePath: instancePath + "/stepId",
                schemaPath: "urn:factory:common:Id:1/type",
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
        } else {
          const err28 = {
            instancePath,
            schemaPath: "#/oneOf/1/type",
            keyword: "type",
            params: { type: "object" },
            message: "must be object",
          };
          if (vErrors === null) {
            vErrors = [err28];
          } else {
            vErrors.push(err28);
          }
          errors++;
        }
        if (props0 !== true) {
          props0 = true;
        }
      } else {
        const err29 = {
          instancePath,
          schemaPath: "#/discriminator",
          keyword: "discriminator",
          params: { error: "mapping", tag: "variant", tagValue: tag0 },
          message: 'value of tag "variant" must be in oneOf',
        };
        if (vErrors === null) {
          vErrors = [err29];
        } else {
          vErrors.push(err29);
        }
        errors++;
      }
    } else {
      const err30 = {
        instancePath,
        schemaPath: "#/discriminator",
        keyword: "discriminator",
        params: { error: "tag", tag: "variant", tagValue: tag0 },
        message: 'tag "variant" must be string',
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
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "object" },
      message: "must be object",
    };
    if (vErrors === null) {
      vErrors = [err31];
    } else {
      vErrors.push(err31);
    }
    errors++;
  }
  validate35.errors = vErrors;
  evaluated0.props = props0;
  return errors === 0;
}
validate35.evaluated = { dynamicProps: true, dynamicItems: false };
export const validateStepNotificationReceipt = validate46;
const schema92 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:human-desk:StepNotificationReceipt:1",
  title: "StepNotificationReceipt",
  $comment: "lifecycle: draft. The owning feature sets the final fields before it moves to published.",
  description: "Result of humanDesk.notifyStep.v1: the notification ID and delivery timestamp.",
  type: "object",
  additionalProperties: false,
  required: ["notificationId", "sentAt"],
  properties: { notificationId: { $ref: "urn:factory:common:Id:1" }, sentAt: { $ref: "urn:factory:common:Instant:1" } },
};
function validate46(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:human-desk:StepNotificationReceipt:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate46.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (data && typeof data == "object" && !Array.isArray(data)) {
    if (data.notificationId === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "notificationId" },
        message: "must have required property '" + "notificationId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.sentAt === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "sentAt" },
        message: "must have required property '" + "sentAt" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "notificationId" || key0 === "sentAt")) {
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
    if (data.notificationId !== undefined) {
      let data0 = data.notificationId;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
          const err3 = {
            instancePath: instancePath + "/notificationId",
            schemaPath: "urn:factory:common:Id:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
            message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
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
          instancePath: instancePath + "/notificationId",
          schemaPath: "urn:factory:common:Id:1/type",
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
    if (data.sentAt !== undefined) {
      let data1 = data.sentAt;
      if (typeof data1 === "string") {
        if (!pattern8.test(data1)) {
          const err5 = {
            instancePath: instancePath + "/sentAt",
            schemaPath: "urn:factory:common:Instant:1/pattern",
            keyword: "pattern",
            params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
            message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err5];
          } else {
            vErrors.push(err5);
          }
          errors++;
        }
        if (!formats0(data1)) {
          const err6 = {
            instancePath: instancePath + "/sentAt",
            schemaPath: "urn:factory:common:Instant:1/format",
            keyword: "format",
            params: { format: "date-time" },
            message: 'must match format "' + "date-time" + '"',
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
          instancePath: instancePath + "/sentAt",
          schemaPath: "urn:factory:common:Instant:1/type",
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
  } else {
    const err8 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "object" },
      message: "must be object",
    };
    if (vErrors === null) {
      vErrors = [err8];
    } else {
      vErrors.push(err8);
    }
    errors++;
  }
  validate46.errors = vErrors;
  return errors === 0;
}
validate46.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateStepNotificationRequest = validate47;
const schema95 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:human-desk:StepNotificationRequest:1",
  title: "StepNotificationRequest",
  $comment: "lifecycle: draft. The owning feature sets the final fields before it moves to published.",
  description: "Input to humanDesk.notifyStep.v1: notify the assigned human about a pending human step.",
  type: "object",
  additionalProperties: false,
  required: ["projectId", "stepId", "assigneeRef", "channelRef"],
  properties: {
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    stepId: { $ref: "urn:factory:common:Id:1" },
    assigneeRef: { $ref: "urn:factory:common:Id:1" },
    channelRef: { $ref: "urn:factory:common:Id:1" },
  },
};
function validate47(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:human-desk:StepNotificationRequest:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate47.evaluated;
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
    if (data.stepId === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "stepId" },
        message: "must have required property '" + "stepId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.assigneeRef === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "assigneeRef" },
        message: "must have required property '" + "assigneeRef" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.channelRef === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "channelRef" },
        message: "must have required property '" + "channelRef" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "projectId" || key0 === "stepId" || key0 === "assigneeRef" || key0 === "channelRef")) {
        const err4 = {
          instancePath,
          schemaPath: "#/additionalProperties",
          keyword: "additionalProperties",
          params: { additionalProperty: key0 },
          message: "must NOT have additional properties",
        };
        if (vErrors === null) {
          vErrors = [err4];
        } else {
          vErrors.push(err4);
        }
        errors++;
      }
    }
    if (data.projectId !== undefined) {
      let data0 = data.projectId;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
          const err5 = {
            instancePath: instancePath + "/projectId",
            schemaPath: "urn:factory:common:ProjectId:1/pattern",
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
          instancePath: instancePath + "/projectId",
          schemaPath: "urn:factory:common:ProjectId:1/type",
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
    if (data.stepId !== undefined) {
      let data1 = data.stepId;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
          const err7 = {
            instancePath: instancePath + "/stepId",
            schemaPath: "urn:factory:common:Id:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
            message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err7];
          } else {
            vErrors.push(err7);
          }
          errors++;
        }
      } else {
        const err8 = {
          instancePath: instancePath + "/stepId",
          schemaPath: "urn:factory:common:Id:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err8];
        } else {
          vErrors.push(err8);
        }
        errors++;
      }
    }
    if (data.assigneeRef !== undefined) {
      let data2 = data.assigneeRef;
      if (typeof data2 === "string") {
        if (!pattern4.test(data2)) {
          const err9 = {
            instancePath: instancePath + "/assigneeRef",
            schemaPath: "urn:factory:common:Id:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
            message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err9];
          } else {
            vErrors.push(err9);
          }
          errors++;
        }
      } else {
        const err10 = {
          instancePath: instancePath + "/assigneeRef",
          schemaPath: "urn:factory:common:Id:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err10];
        } else {
          vErrors.push(err10);
        }
        errors++;
      }
    }
    if (data.channelRef !== undefined) {
      let data3 = data.channelRef;
      if (typeof data3 === "string") {
        if (!pattern4.test(data3)) {
          const err11 = {
            instancePath: instancePath + "/channelRef",
            schemaPath: "urn:factory:common:Id:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
            message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err11];
          } else {
            vErrors.push(err11);
          }
          errors++;
        }
      } else {
        const err12 = {
          instancePath: instancePath + "/channelRef",
          schemaPath: "urn:factory:common:Id:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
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
  validate47.errors = vErrors;
  return errors === 0;
}
validate47.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateVerifiedHumanOutcome = validate48;
const schema100 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:human-desk:VerifiedHumanOutcome:1",
  title: "VerifiedHumanOutcome",
  $comment:
    "lifecycle: draft. The design names this shape without fields; the owning feature sets the final fields before it moves to published.",
  description:
    "The result of humanDesk.HumanStepWorkflow.v1: done, once verification against the external system has observed it, with the reports recorded beside it; or cancelled. A reported failure never ends a step.",
  type: "object",
  discriminator: { propertyName: "variant" },
  oneOf: [
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "stepId", "verificationEvidenceRef", "observationRefs", "reportRefs"],
      properties: {
        variant: { const: "done" },
        stepId: { $ref: "urn:factory:common:Id:1" },
        verificationEvidenceRef: { $ref: "urn:factory:common:Id:1" },
        observationRefs: {
          type: "array",
          minItems: 1,
          items: { $ref: "urn:factory:common:Id:1" },
          uniqueItems: true,
          "x-factory-set": true,
        },
        reportRefs: {
          type: "array",
          items: { $ref: "urn:factory:common:Id:1" },
          uniqueItems: true,
          "x-factory-set": true,
        },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "stepId", "reason"],
      properties: {
        variant: { const: "cancelled" },
        stepId: { $ref: "urn:factory:common:Id:1" },
        reason: { type: "string", enum: ["item_cancelled", "owner_cancelled"] },
      },
    },
  ],
};
function validate48(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:human-desk:VerifiedHumanOutcome:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate48.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (data && typeof data == "object" && !Array.isArray(data)) {
    const tag0 = data.variant;
    if (typeof tag0 == "string") {
      if (tag0 === "done") {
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
          if (data.stepId === undefined) {
            const err1 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "stepId" },
              message: "must have required property '" + "stepId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err1];
            } else {
              vErrors.push(err1);
            }
            errors++;
          }
          if (data.verificationEvidenceRef === undefined) {
            const err2 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "verificationEvidenceRef" },
              message: "must have required property '" + "verificationEvidenceRef" + "'",
            };
            if (vErrors === null) {
              vErrors = [err2];
            } else {
              vErrors.push(err2);
            }
            errors++;
          }
          if (data.observationRefs === undefined) {
            const err3 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "observationRefs" },
              message: "must have required property '" + "observationRefs" + "'",
            };
            if (vErrors === null) {
              vErrors = [err3];
            } else {
              vErrors.push(err3);
            }
            errors++;
          }
          if (data.reportRefs === undefined) {
            const err4 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "reportRefs" },
              message: "must have required property '" + "reportRefs" + "'",
            };
            if (vErrors === null) {
              vErrors = [err4];
            } else {
              vErrors.push(err4);
            }
            errors++;
          }
          for (const key0 in data) {
            if (
              !(
                key0 === "variant" ||
                key0 === "stepId" ||
                key0 === "verificationEvidenceRef" ||
                key0 === "observationRefs" ||
                key0 === "reportRefs"
              )
            ) {
              const err5 = {
                instancePath,
                schemaPath: "#/oneOf/0/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key0 },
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
          if (data.variant !== undefined) {
            if ("done" !== data.variant) {
              const err6 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/0/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "done" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err6];
              } else {
                vErrors.push(err6);
              }
              errors++;
            }
          }
          if (data.stepId !== undefined) {
            let data1 = data.stepId;
            if (typeof data1 === "string") {
              if (!pattern4.test(data1)) {
                const err7 = {
                  instancePath: instancePath + "/stepId",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err7];
                } else {
                  vErrors.push(err7);
                }
                errors++;
              }
            } else {
              const err8 = {
                instancePath: instancePath + "/stepId",
                schemaPath: "urn:factory:common:Id:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err8];
              } else {
                vErrors.push(err8);
              }
              errors++;
            }
          }
          if (data.verificationEvidenceRef !== undefined) {
            let data2 = data.verificationEvidenceRef;
            if (typeof data2 === "string") {
              if (!pattern4.test(data2)) {
                const err9 = {
                  instancePath: instancePath + "/verificationEvidenceRef",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err9];
                } else {
                  vErrors.push(err9);
                }
                errors++;
              }
            } else {
              const err10 = {
                instancePath: instancePath + "/verificationEvidenceRef",
                schemaPath: "urn:factory:common:Id:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err10];
              } else {
                vErrors.push(err10);
              }
              errors++;
            }
          }
          if (data.observationRefs !== undefined) {
            let data3 = data.observationRefs;
            if (Array.isArray(data3)) {
              if (data3.length < 1) {
                const err11 = {
                  instancePath: instancePath + "/observationRefs",
                  schemaPath: "#/oneOf/0/properties/observationRefs/minItems",
                  keyword: "minItems",
                  params: { limit: 1 },
                  message: "must NOT have fewer than 1 items",
                };
                if (vErrors === null) {
                  vErrors = [err11];
                } else {
                  vErrors.push(err11);
                }
                errors++;
              }
              const len0 = data3.length;
              for (let i0 = 0; i0 < len0; i0++) {
                let data4 = data3[i0];
                if (typeof data4 === "string") {
                  if (!pattern4.test(data4)) {
                    const err12 = {
                      instancePath: instancePath + "/observationRefs/" + i0,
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
                    instancePath: instancePath + "/observationRefs/" + i0,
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
              let i1 = data3.length;
              let j0;
              if (i1 > 1) {
                outer0: for (; i1--; ) {
                  for (j0 = i1; j0--; ) {
                    if (func0(data3[i1], data3[j0])) {
                      const err14 = {
                        instancePath: instancePath + "/observationRefs",
                        schemaPath: "#/oneOf/0/properties/observationRefs/uniqueItems",
                        keyword: "uniqueItems",
                        params: { i: i1, j: j0 },
                        message: "must NOT have duplicate items (items ## " + j0 + " and " + i1 + " are identical)",
                      };
                      if (vErrors === null) {
                        vErrors = [err14];
                      } else {
                        vErrors.push(err14);
                      }
                      errors++;
                      break outer0;
                    }
                  }
                }
              }
            } else {
              const err15 = {
                instancePath: instancePath + "/observationRefs",
                schemaPath: "#/oneOf/0/properties/observationRefs/type",
                keyword: "type",
                params: { type: "array" },
                message: "must be array",
              };
              if (vErrors === null) {
                vErrors = [err15];
              } else {
                vErrors.push(err15);
              }
              errors++;
            }
          }
          if (data.reportRefs !== undefined) {
            let data5 = data.reportRefs;
            if (Array.isArray(data5)) {
              const len1 = data5.length;
              for (let i2 = 0; i2 < len1; i2++) {
                let data6 = data5[i2];
                if (typeof data6 === "string") {
                  if (!pattern4.test(data6)) {
                    const err16 = {
                      instancePath: instancePath + "/reportRefs/" + i2,
                      schemaPath: "urn:factory:common:Id:1/pattern",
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
                    instancePath: instancePath + "/reportRefs/" + i2,
                    schemaPath: "urn:factory:common:Id:1/type",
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
              let i3 = data5.length;
              let j1;
              if (i3 > 1) {
                outer1: for (; i3--; ) {
                  for (j1 = i3; j1--; ) {
                    if (func0(data5[i3], data5[j1])) {
                      const err18 = {
                        instancePath: instancePath + "/reportRefs",
                        schemaPath: "#/oneOf/0/properties/reportRefs/uniqueItems",
                        keyword: "uniqueItems",
                        params: { i: i3, j: j1 },
                        message: "must NOT have duplicate items (items ## " + j1 + " and " + i3 + " are identical)",
                      };
                      if (vErrors === null) {
                        vErrors = [err18];
                      } else {
                        vErrors.push(err18);
                      }
                      errors++;
                      break outer1;
                    }
                  }
                }
              }
            } else {
              const err19 = {
                instancePath: instancePath + "/reportRefs",
                schemaPath: "#/oneOf/0/properties/reportRefs/type",
                keyword: "type",
                params: { type: "array" },
                message: "must be array",
              };
              if (vErrors === null) {
                vErrors = [err19];
              } else {
                vErrors.push(err19);
              }
              errors++;
            }
          }
        } else {
          const err20 = {
            instancePath,
            schemaPath: "#/oneOf/0/type",
            keyword: "type",
            params: { type: "object" },
            message: "must be object",
          };
          if (vErrors === null) {
            vErrors = [err20];
          } else {
            vErrors.push(err20);
          }
          errors++;
        }
        var props0 = true;
      } else if (tag0 === "cancelled") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.variant === undefined) {
            const err21 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "variant" },
              message: "must have required property '" + "variant" + "'",
            };
            if (vErrors === null) {
              vErrors = [err21];
            } else {
              vErrors.push(err21);
            }
            errors++;
          }
          if (data.stepId === undefined) {
            const err22 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "stepId" },
              message: "must have required property '" + "stepId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err22];
            } else {
              vErrors.push(err22);
            }
            errors++;
          }
          if (data.reason === undefined) {
            const err23 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "reason" },
              message: "must have required property '" + "reason" + "'",
            };
            if (vErrors === null) {
              vErrors = [err23];
            } else {
              vErrors.push(err23);
            }
            errors++;
          }
          for (const key1 in data) {
            if (!(key1 === "variant" || key1 === "stepId" || key1 === "reason")) {
              const err24 = {
                instancePath,
                schemaPath: "#/oneOf/1/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key1 },
                message: "must NOT have additional properties",
              };
              if (vErrors === null) {
                vErrors = [err24];
              } else {
                vErrors.push(err24);
              }
              errors++;
            }
          }
          if (data.variant !== undefined) {
            if ("cancelled" !== data.variant) {
              const err25 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/1/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "cancelled" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err25];
              } else {
                vErrors.push(err25);
              }
              errors++;
            }
          }
          if (data.stepId !== undefined) {
            let data8 = data.stepId;
            if (typeof data8 === "string") {
              if (!pattern4.test(data8)) {
                const err26 = {
                  instancePath: instancePath + "/stepId",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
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
                instancePath: instancePath + "/stepId",
                schemaPath: "urn:factory:common:Id:1/type",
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
          if (data.reason !== undefined) {
            let data9 = data.reason;
            if (typeof data9 !== "string") {
              const err28 = {
                instancePath: instancePath + "/reason",
                schemaPath: "#/oneOf/1/properties/reason/type",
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
            if (!(data9 === "item_cancelled" || data9 === "owner_cancelled")) {
              const err29 = {
                instancePath: instancePath + "/reason",
                schemaPath: "#/oneOf/1/properties/reason/enum",
                keyword: "enum",
                params: { allowedValues: schema100.oneOf[1].properties.reason.enum },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err29];
              } else {
                vErrors.push(err29);
              }
              errors++;
            }
          }
        } else {
          const err30 = {
            instancePath,
            schemaPath: "#/oneOf/1/type",
            keyword: "type",
            params: { type: "object" },
            message: "must be object",
          };
          if (vErrors === null) {
            vErrors = [err30];
          } else {
            vErrors.push(err30);
          }
          errors++;
        }
        if (props0 !== true) {
          props0 = true;
        }
      } else {
        const err31 = {
          instancePath,
          schemaPath: "#/discriminator",
          keyword: "discriminator",
          params: { error: "mapping", tag: "variant", tagValue: tag0 },
          message: 'value of tag "variant" must be in oneOf',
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
        instancePath,
        schemaPath: "#/discriminator",
        keyword: "discriminator",
        params: { error: "tag", tag: "variant", tagValue: tag0 },
        message: 'tag "variant" must be string',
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
      instancePath,
      schemaPath: "#/type",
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
  validate48.errors = vErrors;
  evaluated0.props = props0;
  return errors === 0;
}
validate48.evaluated = { dynamicProps: true, dynamicItems: false };
