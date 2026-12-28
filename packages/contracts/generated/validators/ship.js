import * as req0__ns from "ajv/dist/runtime/ucs2length.js";

const req0 = req0__ns.default ?? req0__ns;

import * as req1__ns from "ajv/dist/runtime/equal.js";

const req1 = req1__ns.default ?? req1__ns;

import * as req2__ns from "../../src/formats.ts";

const req2 = req2__ns.default ?? req2__ns;
("use strict");
export const validateAutomaticReturn = validate20;
const schema31 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:ship:AutomaticReturn:1",
  title: "AutomaticReturn",
  $comment: "lifecycle: draft.",
  description:
    "Only a recorded return gives the reference and the number among all returns of the item. The finding stays in the project's artifact store.",
  type: "object",
  discriminator: { propertyName: "variant" },
  oneOf: [
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "ref", "number"],
      properties: {
        variant: { const: "returned" },
        ref: { $ref: "urn:factory:common:Id:1" },
        number: { type: "integer", minimum: 1, maximum: 9007199254740991 },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant"],
      properties: { variant: { const: "exhausted" } },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "reason"],
      properties: {
        variant: { const: "ineligible" },
        reason: {
          type: "string",
          enum: [
            "ci_evidence_changed",
            "ci_wait_exhausted",
            "ci_evidence_unsupported",
            "ci_joined_head_unsupported",
            "ci_startup_failure",
            "ci_cancelled",
            "ci_timed_out",
            "ci_base_failed",
            "ci_base_unknown",
            "ci_no_failed_step",
            "ci_log_withheld",
            "ci_log_unavailable",
          ],
        },
      },
    },
  ],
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
const pattern4 = new RegExp("^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$", "u");
function validate20(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:ship:AutomaticReturn:1" */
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
    const tag0 = data.variant;
    if (typeof tag0 == "string") {
      if (tag0 === "returned") {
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
          if (data.ref === undefined) {
            const err1 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "ref" },
              message: "must have required property '" + "ref" + "'",
            };
            if (vErrors === null) {
              vErrors = [err1];
            } else {
              vErrors.push(err1);
            }
            errors++;
          }
          if (data.number === undefined) {
            const err2 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "number" },
              message: "must have required property '" + "number" + "'",
            };
            if (vErrors === null) {
              vErrors = [err2];
            } else {
              vErrors.push(err2);
            }
            errors++;
          }
          for (const key0 in data) {
            if (!(key0 === "variant" || key0 === "ref" || key0 === "number")) {
              const err3 = {
                instancePath,
                schemaPath: "#/oneOf/0/additionalProperties",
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
          if (data.variant !== undefined) {
            if ("returned" !== data.variant) {
              const err4 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/0/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "returned" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err4];
              } else {
                vErrors.push(err4);
              }
              errors++;
            }
          }
          if (data.ref !== undefined) {
            let data1 = data.ref;
            if (typeof data1 === "string") {
              if (!pattern4.test(data1)) {
                const err5 = {
                  instancePath: instancePath + "/ref",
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
                instancePath: instancePath + "/ref",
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
          if (data.number !== undefined) {
            let data2 = data.number;
            if (!(typeof data2 == "number" && !(data2 % 1) && !isNaN(data2) && isFinite(data2))) {
              const err7 = {
                instancePath: instancePath + "/number",
                schemaPath: "#/oneOf/0/properties/number/type",
                keyword: "type",
                params: { type: "integer" },
                message: "must be integer",
              };
              if (vErrors === null) {
                vErrors = [err7];
              } else {
                vErrors.push(err7);
              }
              errors++;
            }
            if (typeof data2 == "number" && isFinite(data2)) {
              if (data2 > 9007199254740991 || isNaN(data2)) {
                const err8 = {
                  instancePath: instancePath + "/number",
                  schemaPath: "#/oneOf/0/properties/number/maximum",
                  keyword: "maximum",
                  params: { comparison: "<=", limit: 9007199254740991 },
                  message: "must be <= 9007199254740991",
                };
                if (vErrors === null) {
                  vErrors = [err8];
                } else {
                  vErrors.push(err8);
                }
                errors++;
              }
              if (data2 < 1 || isNaN(data2)) {
                const err9 = {
                  instancePath: instancePath + "/number",
                  schemaPath: "#/oneOf/0/properties/number/minimum",
                  keyword: "minimum",
                  params: { comparison: ">=", limit: 1 },
                  message: "must be >= 1",
                };
                if (vErrors === null) {
                  vErrors = [err9];
                } else {
                  vErrors.push(err9);
                }
                errors++;
              }
            }
          }
        } else {
          const err10 = {
            instancePath,
            schemaPath: "#/oneOf/0/type",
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
        var props0 = true;
      } else if (tag0 === "exhausted") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.variant === undefined) {
            const err11 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "variant" },
              message: "must have required property '" + "variant" + "'",
            };
            if (vErrors === null) {
              vErrors = [err11];
            } else {
              vErrors.push(err11);
            }
            errors++;
          }
          for (const key1 in data) {
            if (!(key1 === "variant")) {
              const err12 = {
                instancePath,
                schemaPath: "#/oneOf/1/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key1 },
                message: "must NOT have additional properties",
              };
              if (vErrors === null) {
                vErrors = [err12];
              } else {
                vErrors.push(err12);
              }
              errors++;
            }
          }
          if (data.variant !== undefined) {
            if ("exhausted" !== data.variant) {
              const err13 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/1/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "exhausted" },
                message: "must be equal to constant",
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
            schemaPath: "#/oneOf/1/type",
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
        if (props0 !== true) {
          props0 = true;
        }
      } else if (tag0 === "ineligible") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.variant === undefined) {
            const err15 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "variant" },
              message: "must have required property '" + "variant" + "'",
            };
            if (vErrors === null) {
              vErrors = [err15];
            } else {
              vErrors.push(err15);
            }
            errors++;
          }
          if (data.reason === undefined) {
            const err16 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "reason" },
              message: "must have required property '" + "reason" + "'",
            };
            if (vErrors === null) {
              vErrors = [err16];
            } else {
              vErrors.push(err16);
            }
            errors++;
          }
          for (const key2 in data) {
            if (!(key2 === "variant" || key2 === "reason")) {
              const err17 = {
                instancePath,
                schemaPath: "#/oneOf/2/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key2 },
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
            if ("ineligible" !== data.variant) {
              const err18 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/2/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "ineligible" },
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
          if (data.reason !== undefined) {
            let data5 = data.reason;
            if (typeof data5 !== "string") {
              const err19 = {
                instancePath: instancePath + "/reason",
                schemaPath: "#/oneOf/2/properties/reason/type",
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
            if (
              !(
                data5 === "ci_evidence_changed" ||
                data5 === "ci_wait_exhausted" ||
                data5 === "ci_evidence_unsupported" ||
                data5 === "ci_joined_head_unsupported" ||
                data5 === "ci_startup_failure" ||
                data5 === "ci_cancelled" ||
                data5 === "ci_timed_out" ||
                data5 === "ci_base_failed" ||
                data5 === "ci_base_unknown" ||
                data5 === "ci_no_failed_step" ||
                data5 === "ci_log_withheld" ||
                data5 === "ci_log_unavailable"
              )
            ) {
              const err20 = {
                instancePath: instancePath + "/reason",
                schemaPath: "#/oneOf/2/properties/reason/enum",
                keyword: "enum",
                params: { allowedValues: schema31.oneOf[2].properties.reason.enum },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err20];
              } else {
                vErrors.push(err20);
              }
              errors++;
            }
          }
        } else {
          const err21 = {
            instancePath,
            schemaPath: "#/oneOf/2/type",
            keyword: "type",
            params: { type: "object" },
            message: "must be object",
          };
          if (vErrors === null) {
            vErrors = [err21];
          } else {
            vErrors.push(err21);
          }
          errors++;
        }
        if (props0 !== true) {
          props0 = true;
        }
      } else {
        const err22 = {
          instancePath,
          schemaPath: "#/discriminator",
          keyword: "discriminator",
          params: { error: "mapping", tag: "variant", tagValue: tag0 },
          message: 'value of tag "variant" must be in oneOf',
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
        instancePath,
        schemaPath: "#/discriminator",
        keyword: "discriminator",
        params: { error: "tag", tag: "variant", tagValue: tag0 },
        message: 'tag "variant" must be string',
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
      instancePath,
      schemaPath: "#/type",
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
  validate20.errors = vErrors;
  evaluated0.props = props0;
  return errors === 0;
}
validate20.evaluated = { dynamicProps: true, dynamicItems: false };
export const validateAutomaticReturnRequest = validate21;
const schema33 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:ship:AutomaticReturnRequest:1",
  title: "AutomaticReturnRequest",
  $comment: "lifecycle: draft.",
  description:
    "Request a return for the exact merge attempt denied on this ship traversal. Retry with the same request to read the first recorded answer. A different request for that traversal conflicts.",
  type: "object",
  additionalProperties: false,
  required: [
    "projectId",
    "itemId",
    "traversalId",
    "stageId",
    "requestId",
    "approvalId",
    "operationId",
    "dispatchAttemptId",
  ],
  properties: {
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    itemId: { $ref: "urn:factory:common:ItemId:1" },
    traversalId: { $ref: "urn:factory:common:Id:1" },
    stageId: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
    requestId: { $ref: "urn:factory:common:Id:1" },
    approvalId: { $ref: "urn:factory:common:Id:1" },
    operationId: { $ref: "urn:factory:common:Id:1" },
    dispatchAttemptId: { $ref: "urn:factory:common:Id:1" },
  },
};
const schema34 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:ProjectId:1",
  title: "ProjectId",
  description:
    "The project an object belongs to (kernel ProjectId). Every project record and every nested reference carries it.",
  type: "string",
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
  "x-factory-brand": "ProjectId",
};
const schema35 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:ItemId:1",
  title: "ItemId",
  description: "A work item (kernel ItemId).",
  type: "string",
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
  "x-factory-brand": "ItemId",
};
const pattern8 = new RegExp("^[a-z][a-z0-9_-]{0,63}$", "u");
function validate21(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:ship:AutomaticReturnRequest:1" */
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
    if (data.itemId === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "itemId" },
        message: "must have required property '" + "itemId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.traversalId === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "traversalId" },
        message: "must have required property '" + "traversalId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.stageId === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "stageId" },
        message: "must have required property '" + "stageId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.requestId === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "requestId" },
        message: "must have required property '" + "requestId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.approvalId === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "approvalId" },
        message: "must have required property '" + "approvalId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err5];
      } else {
        vErrors.push(err5);
      }
      errors++;
    }
    if (data.operationId === undefined) {
      const err6 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "operationId" },
        message: "must have required property '" + "operationId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err6];
      } else {
        vErrors.push(err6);
      }
      errors++;
    }
    if (data.dispatchAttemptId === undefined) {
      const err7 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "dispatchAttemptId" },
        message: "must have required property '" + "dispatchAttemptId" + "'",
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
          key0 === "projectId" ||
          key0 === "itemId" ||
          key0 === "traversalId" ||
          key0 === "stageId" ||
          key0 === "requestId" ||
          key0 === "approvalId" ||
          key0 === "operationId" ||
          key0 === "dispatchAttemptId"
        )
      ) {
        const err8 = {
          instancePath,
          schemaPath: "#/additionalProperties",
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
    if (data.projectId !== undefined) {
      let data0 = data.projectId;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
          const err9 = {
            instancePath: instancePath + "/projectId",
            schemaPath: "urn:factory:common:ProjectId:1/pattern",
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
          instancePath: instancePath + "/projectId",
          schemaPath: "urn:factory:common:ProjectId:1/type",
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
    if (data.itemId !== undefined) {
      let data1 = data.itemId;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
          const err11 = {
            instancePath: instancePath + "/itemId",
            schemaPath: "urn:factory:common:ItemId:1/pattern",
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
          instancePath: instancePath + "/itemId",
          schemaPath: "urn:factory:common:ItemId:1/type",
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
    if (data.traversalId !== undefined) {
      let data2 = data.traversalId;
      if (typeof data2 === "string") {
        if (!pattern4.test(data2)) {
          const err13 = {
            instancePath: instancePath + "/traversalId",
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
          instancePath: instancePath + "/traversalId",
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
    if (data.stageId !== undefined) {
      let data3 = data.stageId;
      if (typeof data3 === "string") {
        if (!pattern8.test(data3)) {
          const err15 = {
            instancePath: instancePath + "/stageId",
            schemaPath: "#/properties/stageId/pattern",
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
          instancePath: instancePath + "/stageId",
          schemaPath: "#/properties/stageId/type",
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
    if (data.requestId !== undefined) {
      let data4 = data.requestId;
      if (typeof data4 === "string") {
        if (!pattern4.test(data4)) {
          const err17 = {
            instancePath: instancePath + "/requestId",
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
          instancePath: instancePath + "/requestId",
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
    if (data.approvalId !== undefined) {
      let data5 = data.approvalId;
      if (typeof data5 === "string") {
        if (!pattern4.test(data5)) {
          const err19 = {
            instancePath: instancePath + "/approvalId",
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
          instancePath: instancePath + "/approvalId",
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
    if (data.operationId !== undefined) {
      let data6 = data.operationId;
      if (typeof data6 === "string") {
        if (!pattern4.test(data6)) {
          const err21 = {
            instancePath: instancePath + "/operationId",
            schemaPath: "urn:factory:common:Id:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
            message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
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
          instancePath: instancePath + "/operationId",
          schemaPath: "urn:factory:common:Id:1/type",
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
    if (data.dispatchAttemptId !== undefined) {
      let data7 = data.dispatchAttemptId;
      if (typeof data7 === "string") {
        if (!pattern4.test(data7)) {
          const err23 = {
            instancePath: instancePath + "/dispatchAttemptId",
            schemaPath: "urn:factory:common:Id:1/pattern",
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
          instancePath: instancePath + "/dispatchAttemptId",
          schemaPath: "urn:factory:common:Id:1/type",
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
  } else {
    const err25 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "object" },
      message: "must be object",
    };
    if (vErrors === null) {
      vErrors = [err25];
    } else {
      vErrors.push(err25);
    }
    errors++;
  }
  validate21.errors = vErrors;
  return errors === 0;
}
validate21.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateBaseJoin = validate22;
const schema41 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:ship:BaseJoin:1",
  title: "BaseJoin",
  $comment: "lifecycle: draft.",
  description:
    "What became of joining a finished change with a target branch that moved before the push. A joined change is a new commit: it needs a new plan, assessment and approval. Return the first answer on retry.",
  type: "object",
  discriminator: { propertyName: "variant" },
  oneOf: [
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "headRevision", "baseRevision"],
      properties: {
        variant: { const: "joined" },
        headRevision: { $ref: "urn:factory:common:Id:1" },
        baseRevision: { $ref: "urn:factory:common:Id:1" },
      },
    },
    {
      type: "object",
      description: "The target branch is still where the change began, so a join would not help.",
      additionalProperties: false,
      required: ["variant"],
      properties: { variant: { const: "unmoved" } },
    },
    {
      type: "object",
      description: "The change can't be joined. The reason names why, and may name files after a colon.",
      additionalProperties: false,
      required: ["variant", "reason"],
      properties: { variant: { const: "refused" }, reason: { $ref: "urn:factory:common:Id:1" } },
    },
  ],
};
function validate22(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:ship:BaseJoin:1" */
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
      if (tag0 === "joined") {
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
          if (data.headRevision === undefined) {
            const err1 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "headRevision" },
              message: "must have required property '" + "headRevision" + "'",
            };
            if (vErrors === null) {
              vErrors = [err1];
            } else {
              vErrors.push(err1);
            }
            errors++;
          }
          if (data.baseRevision === undefined) {
            const err2 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "baseRevision" },
              message: "must have required property '" + "baseRevision" + "'",
            };
            if (vErrors === null) {
              vErrors = [err2];
            } else {
              vErrors.push(err2);
            }
            errors++;
          }
          for (const key0 in data) {
            if (!(key0 === "variant" || key0 === "headRevision" || key0 === "baseRevision")) {
              const err3 = {
                instancePath,
                schemaPath: "#/oneOf/0/additionalProperties",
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
          if (data.variant !== undefined) {
            if ("joined" !== data.variant) {
              const err4 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/0/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "joined" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err4];
              } else {
                vErrors.push(err4);
              }
              errors++;
            }
          }
          if (data.headRevision !== undefined) {
            let data1 = data.headRevision;
            if (typeof data1 === "string") {
              if (!pattern4.test(data1)) {
                const err5 = {
                  instancePath: instancePath + "/headRevision",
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
                instancePath: instancePath + "/headRevision",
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
          if (data.baseRevision !== undefined) {
            let data2 = data.baseRevision;
            if (typeof data2 === "string") {
              if (!pattern4.test(data2)) {
                const err7 = {
                  instancePath: instancePath + "/baseRevision",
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
                instancePath: instancePath + "/baseRevision",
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
        } else {
          const err9 = {
            instancePath,
            schemaPath: "#/oneOf/0/type",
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
        var props0 = true;
      } else if (tag0 === "unmoved") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.variant === undefined) {
            const err10 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "variant" },
              message: "must have required property '" + "variant" + "'",
            };
            if (vErrors === null) {
              vErrors = [err10];
            } else {
              vErrors.push(err10);
            }
            errors++;
          }
          for (const key1 in data) {
            if (!(key1 === "variant")) {
              const err11 = {
                instancePath,
                schemaPath: "#/oneOf/1/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key1 },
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
          if (data.variant !== undefined) {
            if ("unmoved" !== data.variant) {
              const err12 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/1/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "unmoved" },
                message: "must be equal to constant",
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
            schemaPath: "#/oneOf/1/type",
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
        if (props0 !== true) {
          props0 = true;
        }
      } else if (tag0 === "refused") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.variant === undefined) {
            const err14 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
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
          if (data.reason === undefined) {
            const err15 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "reason" },
              message: "must have required property '" + "reason" + "'",
            };
            if (vErrors === null) {
              vErrors = [err15];
            } else {
              vErrors.push(err15);
            }
            errors++;
          }
          for (const key2 in data) {
            if (!(key2 === "variant" || key2 === "reason")) {
              const err16 = {
                instancePath,
                schemaPath: "#/oneOf/2/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key2 },
                message: "must NOT have additional properties",
              };
              if (vErrors === null) {
                vErrors = [err16];
              } else {
                vErrors.push(err16);
              }
              errors++;
            }
          }
          if (data.variant !== undefined) {
            if ("refused" !== data.variant) {
              const err17 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/2/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "refused" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err17];
              } else {
                vErrors.push(err17);
              }
              errors++;
            }
          }
          if (data.reason !== undefined) {
            let data5 = data.reason;
            if (typeof data5 === "string") {
              if (!pattern4.test(data5)) {
                const err18 = {
                  instancePath: instancePath + "/reason",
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
                instancePath: instancePath + "/reason",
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
        } else {
          const err20 = {
            instancePath,
            schemaPath: "#/oneOf/2/type",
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
        if (props0 !== true) {
          props0 = true;
        }
      } else {
        const err21 = {
          instancePath,
          schemaPath: "#/discriminator",
          keyword: "discriminator",
          params: { error: "mapping", tag: "variant", tagValue: tag0 },
          message: 'value of tag "variant" must be in oneOf',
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
        instancePath,
        schemaPath: "#/discriminator",
        keyword: "discriminator",
        params: { error: "tag", tag: "variant", tagValue: tag0 },
        message: 'tag "variant" must be string',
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
      instancePath,
      schemaPath: "#/type",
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
  validate22.errors = vErrors;
  evaluated0.props = props0;
  return errors === 0;
}
validate22.evaluated = { dynamicProps: true, dynamicItems: false };
export const validateBaseJoinRequest = validate23;
const schema45 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:ship:BaseJoinRequest:1",
  title: "BaseJoinRequest",
  $comment: "lifecycle: draft.",
  description:
    "Join the finished change of a recorded stage traversal with its target branch, which moved before the push or merge. Reuse the request for the first answer. The number is the join's place among all joins of the item, over all its traversals. A second request with the same number is refused.",
  type: "object",
  additionalProperties: false,
  required: ["projectId", "itemId", "traversalId", "stageId", "requestId", "number"],
  properties: {
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    itemId: { $ref: "urn:factory:common:ItemId:1" },
    traversalId: { $ref: "urn:factory:common:Id:1" },
    stageId: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
    requestId: { $ref: "urn:factory:common:Id:1" },
    number: { type: "integer", minimum: 1, maximum: 1000 },
    pushed: {
      type: "object",
      additionalProperties: false,
      required: ["operationId", "approvalId"],
      properties: { operationId: { $ref: "urn:factory:common:Id:1" }, approvalId: { $ref: "urn:factory:common:Id:1" } },
    },
  },
};
function validate23(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:ship:BaseJoinRequest:1" */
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
    if (data.itemId === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "itemId" },
        message: "must have required property '" + "itemId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.traversalId === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "traversalId" },
        message: "must have required property '" + "traversalId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.stageId === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "stageId" },
        message: "must have required property '" + "stageId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.requestId === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "requestId" },
        message: "must have required property '" + "requestId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.number === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "number" },
        message: "must have required property '" + "number" + "'",
      };
      if (vErrors === null) {
        vErrors = [err5];
      } else {
        vErrors.push(err5);
      }
      errors++;
    }
    for (const key0 in data) {
      if (
        !(
          key0 === "projectId" ||
          key0 === "itemId" ||
          key0 === "traversalId" ||
          key0 === "stageId" ||
          key0 === "requestId" ||
          key0 === "number" ||
          key0 === "pushed"
        )
      ) {
        const err6 = {
          instancePath,
          schemaPath: "#/additionalProperties",
          keyword: "additionalProperties",
          params: { additionalProperty: key0 },
          message: "must NOT have additional properties",
        };
        if (vErrors === null) {
          vErrors = [err6];
        } else {
          vErrors.push(err6);
        }
        errors++;
      }
    }
    if (data.projectId !== undefined) {
      let data0 = data.projectId;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
          const err7 = {
            instancePath: instancePath + "/projectId",
            schemaPath: "urn:factory:common:ProjectId:1/pattern",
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
          instancePath: instancePath + "/projectId",
          schemaPath: "urn:factory:common:ProjectId:1/type",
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
    if (data.itemId !== undefined) {
      let data1 = data.itemId;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
          const err9 = {
            instancePath: instancePath + "/itemId",
            schemaPath: "urn:factory:common:ItemId:1/pattern",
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
          instancePath: instancePath + "/itemId",
          schemaPath: "urn:factory:common:ItemId:1/type",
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
    if (data.traversalId !== undefined) {
      let data2 = data.traversalId;
      if (typeof data2 === "string") {
        if (!pattern4.test(data2)) {
          const err11 = {
            instancePath: instancePath + "/traversalId",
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
          instancePath: instancePath + "/traversalId",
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
    if (data.stageId !== undefined) {
      let data3 = data.stageId;
      if (typeof data3 === "string") {
        if (!pattern8.test(data3)) {
          const err13 = {
            instancePath: instancePath + "/stageId",
            schemaPath: "#/properties/stageId/pattern",
            keyword: "pattern",
            params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
            message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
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
          instancePath: instancePath + "/stageId",
          schemaPath: "#/properties/stageId/type",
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
    if (data.requestId !== undefined) {
      let data4 = data.requestId;
      if (typeof data4 === "string") {
        if (!pattern4.test(data4)) {
          const err15 = {
            instancePath: instancePath + "/requestId",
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
          instancePath: instancePath + "/requestId",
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
    if (data.number !== undefined) {
      let data5 = data.number;
      if (!(typeof data5 == "number" && !(data5 % 1) && !isNaN(data5) && isFinite(data5))) {
        const err17 = {
          instancePath: instancePath + "/number",
          schemaPath: "#/properties/number/type",
          keyword: "type",
          params: { type: "integer" },
          message: "must be integer",
        };
        if (vErrors === null) {
          vErrors = [err17];
        } else {
          vErrors.push(err17);
        }
        errors++;
      }
      if (typeof data5 == "number" && isFinite(data5)) {
        if (data5 > 1000 || isNaN(data5)) {
          const err18 = {
            instancePath: instancePath + "/number",
            schemaPath: "#/properties/number/maximum",
            keyword: "maximum",
            params: { comparison: "<=", limit: 1000 },
            message: "must be <= 1000",
          };
          if (vErrors === null) {
            vErrors = [err18];
          } else {
            vErrors.push(err18);
          }
          errors++;
        }
        if (data5 < 1 || isNaN(data5)) {
          const err19 = {
            instancePath: instancePath + "/number",
            schemaPath: "#/properties/number/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 1 },
            message: "must be >= 1",
          };
          if (vErrors === null) {
            vErrors = [err19];
          } else {
            vErrors.push(err19);
          }
          errors++;
        }
      }
    }
    if (data.pushed !== undefined) {
      let data6 = data.pushed;
      if (data6 && typeof data6 == "object" && !Array.isArray(data6)) {
        if (data6.operationId === undefined) {
          const err20 = {
            instancePath: instancePath + "/pushed",
            schemaPath: "#/properties/pushed/required",
            keyword: "required",
            params: { missingProperty: "operationId" },
            message: "must have required property '" + "operationId" + "'",
          };
          if (vErrors === null) {
            vErrors = [err20];
          } else {
            vErrors.push(err20);
          }
          errors++;
        }
        if (data6.approvalId === undefined) {
          const err21 = {
            instancePath: instancePath + "/pushed",
            schemaPath: "#/properties/pushed/required",
            keyword: "required",
            params: { missingProperty: "approvalId" },
            message: "must have required property '" + "approvalId" + "'",
          };
          if (vErrors === null) {
            vErrors = [err21];
          } else {
            vErrors.push(err21);
          }
          errors++;
        }
        for (const key1 in data6) {
          if (!(key1 === "operationId" || key1 === "approvalId")) {
            const err22 = {
              instancePath: instancePath + "/pushed",
              schemaPath: "#/properties/pushed/additionalProperties",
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
        if (data6.operationId !== undefined) {
          let data7 = data6.operationId;
          if (typeof data7 === "string") {
            if (!pattern4.test(data7)) {
              const err23 = {
                instancePath: instancePath + "/pushed/operationId",
                schemaPath: "urn:factory:common:Id:1/pattern",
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
              instancePath: instancePath + "/pushed/operationId",
              schemaPath: "urn:factory:common:Id:1/type",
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
        if (data6.approvalId !== undefined) {
          let data8 = data6.approvalId;
          if (typeof data8 === "string") {
            if (!pattern4.test(data8)) {
              const err25 = {
                instancePath: instancePath + "/pushed/approvalId",
                schemaPath: "urn:factory:common:Id:1/pattern",
                keyword: "pattern",
                params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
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
              instancePath: instancePath + "/pushed/approvalId",
              schemaPath: "urn:factory:common:Id:1/type",
              keyword: "type",
              params: { type: "string" },
              message: "must be string",
            };
            if (vErrors === null) {
              vErrors = [err26];
            } else {
              vErrors.push(err26);
            }
            errors++;
          }
        }
      } else {
        const err27 = {
          instancePath: instancePath + "/pushed",
          schemaPath: "#/properties/pushed/type",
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
    }
  } else {
    const err28 = {
      instancePath,
      schemaPath: "#/type",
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
  validate23.errors = vErrors;
  return errors === 0;
}
validate23.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateChangeSummary = validate24;
const schema52 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:ship:ChangeSummary:1",
  title: "ChangeSummary",
  $comment:
    "lifecycle: draft. Final fields set by the ship gate; moves to published when reviewed. Stricter wire bounds kept intentionally: baseRevision, headRevision and files[].path are non-empty strings; additions, deletions and commitCount are non-negative safe integers per the wire profile.",
  description:
    "A change summary produced by trusted host code from the repository mirror with rename detection disabled, so every rename appears as a deletion and an addition.",
  type: "object",
  additionalProperties: false,
  required: [
    "repository",
    "baseRevision",
    "headRevision",
    "truncated",
    "files",
    "diffRef",
    "diffDigest",
    "commitCount",
    "labels",
  ],
  properties: {
    repository: { $ref: "urn:factory:common:Id:1" },
    baseRevision: { type: "string", minLength: 1 },
    headRevision: { type: "string", minLength: 1 },
    truncated: { type: "boolean" },
    files: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["path", "status", "additions", "deletions", "binary"],
        properties: {
          path: { type: "string", minLength: 1 },
          status: { type: "string", enum: ["added", "modified", "deleted"] },
          additions: { type: "integer", minimum: 0, maximum: 9007199254740991 },
          deletions: { type: "integer", minimum: 0, maximum: 9007199254740991 },
          binary: { type: "boolean" },
        },
      },
    },
    diffRef: { $ref: "urn:factory:common:Id:1" },
    diffDigest: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "bytes" },
    commitCount: { type: "integer", minimum: 0, maximum: 9007199254740991 },
    labels: { $ref: "urn:factory:common:Labels:1" },
    checks: {
      description:
        "The commands that the ticket names, as the host ran them on this commit in the writer's sandbox. The writer could change that sandbox, so they show mistakes and prove nothing against a hostile change. Absent when the ticket names none, and for a commit made outside a writer's turn. oldCode is the same command with only the change's tests on the base.",
      type: "array",
      minItems: 1,
      maxItems: 20,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["command", "end"],
        properties: {
          command: { type: "string", minLength: 1, maxLength: 1000 },
          end: { $ref: "urn:factory:ship:CheckEnd:1" },
          oldCode: { $ref: "urn:factory:ship:CheckEnd:1" },
        },
      },
    },
  },
};
const schema55 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:Digest:1",
  title: "Digest",
  description:
    'A SHA-256 digest: "sha256:" and 64 lowercase hex digits, over the RFC 8785 canonical JSON of a value or over raw bytes. A field that holds one says which with x-factory-digest.',
  type: "string",
  pattern: "^sha256:[0-9a-f]{64}$",
};
const schema59 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:ship:CheckEnd:1",
  title: "CheckEnd",
  $comment: "lifecycle: draft.",
  description: "How a command that the host ran in a sandbox ended.",
  type: "object",
  discriminator: { propertyName: "variant" },
  oneOf: [
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "exitCode"],
      properties: { variant: { const: "exited" }, exitCode: { type: "integer", minimum: 0, maximum: 255 } },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "reason"],
      properties: {
        variant: { const: "not_finished" },
        reason: { type: "string", enum: ["time_limit", "output_limit", "sandbox_failed"] },
      },
    },
  ],
};
const func1 = Object.prototype.hasOwnProperty;
const func2 = req0.default;
const pattern25 = new RegExp("^sha256:[0-9a-f]{64}$", "u");
const schema56 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:Labels:1",
  title: "Labels",
  description:
    "Integrity and confidentiality labels with their sources. A set label names at least one source, and a cleared label names none (rules sensitive-sources and untrusted-sources in src/rules.ts). No operation clears a label.",
  type: "object",
  additionalProperties: false,
  required: ["untrusted", "sensitive", "uSources", "sSources"],
  properties: {
    untrusted: { type: "boolean" },
    sensitive: { type: "boolean" },
    uSources: {
      description: "Provenance references that made the content untrusted.",
      type: "array",
      items: { $ref: "urn:factory:common:Id:1" },
      uniqueItems: true,
      "x-factory-set": true,
    },
    sSources: {
      description: "Sensitive-source references that made the content sensitive.",
      type: "array",
      items: { $ref: "urn:factory:common:Id:1" },
      uniqueItems: true,
      "x-factory-set": true,
    },
  },
};
const func0 = req1.default;
function validate25(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:common:Labels:1" */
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
    if (data.untrusted === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "untrusted" },
        message: "must have required property '" + "untrusted" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.sensitive === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "sensitive" },
        message: "must have required property '" + "sensitive" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.uSources === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "uSources" },
        message: "must have required property '" + "uSources" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.sSources === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "sSources" },
        message: "must have required property '" + "sSources" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "untrusted" || key0 === "sensitive" || key0 === "uSources" || key0 === "sSources")) {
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
    if (data.untrusted !== undefined) {
      if (typeof data.untrusted !== "boolean") {
        const err5 = {
          instancePath: instancePath + "/untrusted",
          schemaPath: "#/properties/untrusted/type",
          keyword: "type",
          params: { type: "boolean" },
          message: "must be boolean",
        };
        if (vErrors === null) {
          vErrors = [err5];
        } else {
          vErrors.push(err5);
        }
        errors++;
      }
    }
    if (data.sensitive !== undefined) {
      if (typeof data.sensitive !== "boolean") {
        const err6 = {
          instancePath: instancePath + "/sensitive",
          schemaPath: "#/properties/sensitive/type",
          keyword: "type",
          params: { type: "boolean" },
          message: "must be boolean",
        };
        if (vErrors === null) {
          vErrors = [err6];
        } else {
          vErrors.push(err6);
        }
        errors++;
      }
    }
    if (data.uSources !== undefined) {
      let data2 = data.uSources;
      if (Array.isArray(data2)) {
        const len0 = data2.length;
        for (let i0 = 0; i0 < len0; i0++) {
          let data3 = data2[i0];
          if (typeof data3 === "string") {
            if (!pattern4.test(data3)) {
              const err7 = {
                instancePath: instancePath + "/uSources/" + i0,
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
              instancePath: instancePath + "/uSources/" + i0,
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
        let i1 = data2.length;
        let j0;
        if (i1 > 1) {
          outer0: for (; i1--; ) {
            for (j0 = i1; j0--; ) {
              if (func0(data2[i1], data2[j0])) {
                const err9 = {
                  instancePath: instancePath + "/uSources",
                  schemaPath: "#/properties/uSources/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i1, j: j0 },
                  message: "must NOT have duplicate items (items ## " + j0 + " and " + i1 + " are identical)",
                };
                if (vErrors === null) {
                  vErrors = [err9];
                } else {
                  vErrors.push(err9);
                }
                errors++;
                break outer0;
              }
            }
          }
        }
      } else {
        const err10 = {
          instancePath: instancePath + "/uSources",
          schemaPath: "#/properties/uSources/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err10];
        } else {
          vErrors.push(err10);
        }
        errors++;
      }
    }
    if (data.sSources !== undefined) {
      let data4 = data.sSources;
      if (Array.isArray(data4)) {
        const len1 = data4.length;
        for (let i2 = 0; i2 < len1; i2++) {
          let data5 = data4[i2];
          if (typeof data5 === "string") {
            if (!pattern4.test(data5)) {
              const err11 = {
                instancePath: instancePath + "/sSources/" + i2,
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
              instancePath: instancePath + "/sSources/" + i2,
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
        let i3 = data4.length;
        let j1;
        if (i3 > 1) {
          outer1: for (; i3--; ) {
            for (j1 = i3; j1--; ) {
              if (func0(data4[i3], data4[j1])) {
                const err13 = {
                  instancePath: instancePath + "/sSources",
                  schemaPath: "#/properties/sSources/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i3, j: j1 },
                  message: "must NOT have duplicate items (items ## " + j1 + " and " + i3 + " are identical)",
                };
                if (vErrors === null) {
                  vErrors = [err13];
                } else {
                  vErrors.push(err13);
                }
                errors++;
                break outer1;
              }
            }
          }
        }
      } else {
        const err14 = {
          instancePath: instancePath + "/sSources",
          schemaPath: "#/properties/sSources/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err14];
        } else {
          vErrors.push(err14);
        }
        errors++;
      }
    }
  } else {
    const err15 = {
      instancePath,
      schemaPath: "#/type",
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
  validate25.errors = vErrors;
  return errors === 0;
}
validate25.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
function validate24(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:ship:ChangeSummary:1" */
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
    if (data.repository === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "repository" },
        message: "must have required property '" + "repository" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.baseRevision === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "baseRevision" },
        message: "must have required property '" + "baseRevision" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.headRevision === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "headRevision" },
        message: "must have required property '" + "headRevision" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.truncated === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "truncated" },
        message: "must have required property '" + "truncated" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.files === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "files" },
        message: "must have required property '" + "files" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.diffRef === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "diffRef" },
        message: "must have required property '" + "diffRef" + "'",
      };
      if (vErrors === null) {
        vErrors = [err5];
      } else {
        vErrors.push(err5);
      }
      errors++;
    }
    if (data.diffDigest === undefined) {
      const err6 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "diffDigest" },
        message: "must have required property '" + "diffDigest" + "'",
      };
      if (vErrors === null) {
        vErrors = [err6];
      } else {
        vErrors.push(err6);
      }
      errors++;
    }
    if (data.commitCount === undefined) {
      const err7 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "commitCount" },
        message: "must have required property '" + "commitCount" + "'",
      };
      if (vErrors === null) {
        vErrors = [err7];
      } else {
        vErrors.push(err7);
      }
      errors++;
    }
    if (data.labels === undefined) {
      const err8 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "labels" },
        message: "must have required property '" + "labels" + "'",
      };
      if (vErrors === null) {
        vErrors = [err8];
      } else {
        vErrors.push(err8);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!func1.call(schema52.properties, key0)) {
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
    if (data.repository !== undefined) {
      let data0 = data.repository;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
          const err10 = {
            instancePath: instancePath + "/repository",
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
          instancePath: instancePath + "/repository",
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
    if (data.baseRevision !== undefined) {
      let data1 = data.baseRevision;
      if (typeof data1 === "string") {
        if (func2(data1) < 1) {
          const err12 = {
            instancePath: instancePath + "/baseRevision",
            schemaPath: "#/properties/baseRevision/minLength",
            keyword: "minLength",
            params: { limit: 1 },
            message: "must NOT have fewer than 1 characters",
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
          instancePath: instancePath + "/baseRevision",
          schemaPath: "#/properties/baseRevision/type",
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
    if (data.headRevision !== undefined) {
      let data2 = data.headRevision;
      if (typeof data2 === "string") {
        if (func2(data2) < 1) {
          const err14 = {
            instancePath: instancePath + "/headRevision",
            schemaPath: "#/properties/headRevision/minLength",
            keyword: "minLength",
            params: { limit: 1 },
            message: "must NOT have fewer than 1 characters",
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
          instancePath: instancePath + "/headRevision",
          schemaPath: "#/properties/headRevision/type",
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
    if (data.truncated !== undefined) {
      if (typeof data.truncated !== "boolean") {
        const err16 = {
          instancePath: instancePath + "/truncated",
          schemaPath: "#/properties/truncated/type",
          keyword: "type",
          params: { type: "boolean" },
          message: "must be boolean",
        };
        if (vErrors === null) {
          vErrors = [err16];
        } else {
          vErrors.push(err16);
        }
        errors++;
      }
    }
    if (data.files !== undefined) {
      let data4 = data.files;
      if (Array.isArray(data4)) {
        const len0 = data4.length;
        for (let i0 = 0; i0 < len0; i0++) {
          let data5 = data4[i0];
          if (data5 && typeof data5 == "object" && !Array.isArray(data5)) {
            if (data5.path === undefined) {
              const err17 = {
                instancePath: instancePath + "/files/" + i0,
                schemaPath: "#/properties/files/items/required",
                keyword: "required",
                params: { missingProperty: "path" },
                message: "must have required property '" + "path" + "'",
              };
              if (vErrors === null) {
                vErrors = [err17];
              } else {
                vErrors.push(err17);
              }
              errors++;
            }
            if (data5.status === undefined) {
              const err18 = {
                instancePath: instancePath + "/files/" + i0,
                schemaPath: "#/properties/files/items/required",
                keyword: "required",
                params: { missingProperty: "status" },
                message: "must have required property '" + "status" + "'",
              };
              if (vErrors === null) {
                vErrors = [err18];
              } else {
                vErrors.push(err18);
              }
              errors++;
            }
            if (data5.additions === undefined) {
              const err19 = {
                instancePath: instancePath + "/files/" + i0,
                schemaPath: "#/properties/files/items/required",
                keyword: "required",
                params: { missingProperty: "additions" },
                message: "must have required property '" + "additions" + "'",
              };
              if (vErrors === null) {
                vErrors = [err19];
              } else {
                vErrors.push(err19);
              }
              errors++;
            }
            if (data5.deletions === undefined) {
              const err20 = {
                instancePath: instancePath + "/files/" + i0,
                schemaPath: "#/properties/files/items/required",
                keyword: "required",
                params: { missingProperty: "deletions" },
                message: "must have required property '" + "deletions" + "'",
              };
              if (vErrors === null) {
                vErrors = [err20];
              } else {
                vErrors.push(err20);
              }
              errors++;
            }
            if (data5.binary === undefined) {
              const err21 = {
                instancePath: instancePath + "/files/" + i0,
                schemaPath: "#/properties/files/items/required",
                keyword: "required",
                params: { missingProperty: "binary" },
                message: "must have required property '" + "binary" + "'",
              };
              if (vErrors === null) {
                vErrors = [err21];
              } else {
                vErrors.push(err21);
              }
              errors++;
            }
            for (const key1 in data5) {
              if (
                !(
                  key1 === "path" ||
                  key1 === "status" ||
                  key1 === "additions" ||
                  key1 === "deletions" ||
                  key1 === "binary"
                )
              ) {
                const err22 = {
                  instancePath: instancePath + "/files/" + i0,
                  schemaPath: "#/properties/files/items/additionalProperties",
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
            if (data5.path !== undefined) {
              let data6 = data5.path;
              if (typeof data6 === "string") {
                if (func2(data6) < 1) {
                  const err23 = {
                    instancePath: instancePath + "/files/" + i0 + "/path",
                    schemaPath: "#/properties/files/items/properties/path/minLength",
                    keyword: "minLength",
                    params: { limit: 1 },
                    message: "must NOT have fewer than 1 characters",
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
                  instancePath: instancePath + "/files/" + i0 + "/path",
                  schemaPath: "#/properties/files/items/properties/path/type",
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
            if (data5.status !== undefined) {
              let data7 = data5.status;
              if (typeof data7 !== "string") {
                const err25 = {
                  instancePath: instancePath + "/files/" + i0 + "/status",
                  schemaPath: "#/properties/files/items/properties/status/type",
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
              if (!(data7 === "added" || data7 === "modified" || data7 === "deleted")) {
                const err26 = {
                  instancePath: instancePath + "/files/" + i0 + "/status",
                  schemaPath: "#/properties/files/items/properties/status/enum",
                  keyword: "enum",
                  params: { allowedValues: schema52.properties.files.items.properties.status.enum },
                  message: "must be equal to one of the allowed values",
                };
                if (vErrors === null) {
                  vErrors = [err26];
                } else {
                  vErrors.push(err26);
                }
                errors++;
              }
            }
            if (data5.additions !== undefined) {
              let data8 = data5.additions;
              if (!(typeof data8 == "number" && !(data8 % 1) && !isNaN(data8) && isFinite(data8))) {
                const err27 = {
                  instancePath: instancePath + "/files/" + i0 + "/additions",
                  schemaPath: "#/properties/files/items/properties/additions/type",
                  keyword: "type",
                  params: { type: "integer" },
                  message: "must be integer",
                };
                if (vErrors === null) {
                  vErrors = [err27];
                } else {
                  vErrors.push(err27);
                }
                errors++;
              }
              if (typeof data8 == "number" && isFinite(data8)) {
                if (data8 > 9007199254740991 || isNaN(data8)) {
                  const err28 = {
                    instancePath: instancePath + "/files/" + i0 + "/additions",
                    schemaPath: "#/properties/files/items/properties/additions/maximum",
                    keyword: "maximum",
                    params: { comparison: "<=", limit: 9007199254740991 },
                    message: "must be <= 9007199254740991",
                  };
                  if (vErrors === null) {
                    vErrors = [err28];
                  } else {
                    vErrors.push(err28);
                  }
                  errors++;
                }
                if (data8 < 0 || isNaN(data8)) {
                  const err29 = {
                    instancePath: instancePath + "/files/" + i0 + "/additions",
                    schemaPath: "#/properties/files/items/properties/additions/minimum",
                    keyword: "minimum",
                    params: { comparison: ">=", limit: 0 },
                    message: "must be >= 0",
                  };
                  if (vErrors === null) {
                    vErrors = [err29];
                  } else {
                    vErrors.push(err29);
                  }
                  errors++;
                }
              }
            }
            if (data5.deletions !== undefined) {
              let data9 = data5.deletions;
              if (!(typeof data9 == "number" && !(data9 % 1) && !isNaN(data9) && isFinite(data9))) {
                const err30 = {
                  instancePath: instancePath + "/files/" + i0 + "/deletions",
                  schemaPath: "#/properties/files/items/properties/deletions/type",
                  keyword: "type",
                  params: { type: "integer" },
                  message: "must be integer",
                };
                if (vErrors === null) {
                  vErrors = [err30];
                } else {
                  vErrors.push(err30);
                }
                errors++;
              }
              if (typeof data9 == "number" && isFinite(data9)) {
                if (data9 > 9007199254740991 || isNaN(data9)) {
                  const err31 = {
                    instancePath: instancePath + "/files/" + i0 + "/deletions",
                    schemaPath: "#/properties/files/items/properties/deletions/maximum",
                    keyword: "maximum",
                    params: { comparison: "<=", limit: 9007199254740991 },
                    message: "must be <= 9007199254740991",
                  };
                  if (vErrors === null) {
                    vErrors = [err31];
                  } else {
                    vErrors.push(err31);
                  }
                  errors++;
                }
                if (data9 < 0 || isNaN(data9)) {
                  const err32 = {
                    instancePath: instancePath + "/files/" + i0 + "/deletions",
                    schemaPath: "#/properties/files/items/properties/deletions/minimum",
                    keyword: "minimum",
                    params: { comparison: ">=", limit: 0 },
                    message: "must be >= 0",
                  };
                  if (vErrors === null) {
                    vErrors = [err32];
                  } else {
                    vErrors.push(err32);
                  }
                  errors++;
                }
              }
            }
            if (data5.binary !== undefined) {
              if (typeof data5.binary !== "boolean") {
                const err33 = {
                  instancePath: instancePath + "/files/" + i0 + "/binary",
                  schemaPath: "#/properties/files/items/properties/binary/type",
                  keyword: "type",
                  params: { type: "boolean" },
                  message: "must be boolean",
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
              instancePath: instancePath + "/files/" + i0,
              schemaPath: "#/properties/files/items/type",
              keyword: "type",
              params: { type: "object" },
              message: "must be object",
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
          instancePath: instancePath + "/files",
          schemaPath: "#/properties/files/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err35];
        } else {
          vErrors.push(err35);
        }
        errors++;
      }
    }
    if (data.diffRef !== undefined) {
      let data11 = data.diffRef;
      if (typeof data11 === "string") {
        if (!pattern4.test(data11)) {
          const err36 = {
            instancePath: instancePath + "/diffRef",
            schemaPath: "urn:factory:common:Id:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
            message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err36];
          } else {
            vErrors.push(err36);
          }
          errors++;
        }
      } else {
        const err37 = {
          instancePath: instancePath + "/diffRef",
          schemaPath: "urn:factory:common:Id:1/type",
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
    }
    if (data.diffDigest !== undefined) {
      let data12 = data.diffDigest;
      if (typeof data12 === "string") {
        if (!pattern25.test(data12)) {
          const err38 = {
            instancePath: instancePath + "/diffDigest",
            schemaPath: "urn:factory:common:Digest:1/pattern",
            keyword: "pattern",
            params: { pattern: "^sha256:[0-9a-f]{64}$" },
            message: 'must match pattern "' + "^sha256:[0-9a-f]{64}$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err38];
          } else {
            vErrors.push(err38);
          }
          errors++;
        }
      } else {
        const err39 = {
          instancePath: instancePath + "/diffDigest",
          schemaPath: "urn:factory:common:Digest:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err39];
        } else {
          vErrors.push(err39);
        }
        errors++;
      }
    }
    if (data.commitCount !== undefined) {
      let data13 = data.commitCount;
      if (!(typeof data13 == "number" && !(data13 % 1) && !isNaN(data13) && isFinite(data13))) {
        const err40 = {
          instancePath: instancePath + "/commitCount",
          schemaPath: "#/properties/commitCount/type",
          keyword: "type",
          params: { type: "integer" },
          message: "must be integer",
        };
        if (vErrors === null) {
          vErrors = [err40];
        } else {
          vErrors.push(err40);
        }
        errors++;
      }
      if (typeof data13 == "number" && isFinite(data13)) {
        if (data13 > 9007199254740991 || isNaN(data13)) {
          const err41 = {
            instancePath: instancePath + "/commitCount",
            schemaPath: "#/properties/commitCount/maximum",
            keyword: "maximum",
            params: { comparison: "<=", limit: 9007199254740991 },
            message: "must be <= 9007199254740991",
          };
          if (vErrors === null) {
            vErrors = [err41];
          } else {
            vErrors.push(err41);
          }
          errors++;
        }
        if (data13 < 0 || isNaN(data13)) {
          const err42 = {
            instancePath: instancePath + "/commitCount",
            schemaPath: "#/properties/commitCount/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 0 },
            message: "must be >= 0",
          };
          if (vErrors === null) {
            vErrors = [err42];
          } else {
            vErrors.push(err42);
          }
          errors++;
        }
      }
    }
    if (data.labels !== undefined) {
      if (
        !validate25(data.labels, {
          instancePath: instancePath + "/labels",
          parentData: data,
          parentDataProperty: "labels",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate25.errors : vErrors.concat(validate25.errors);
        errors = vErrors.length;
      }
    }
    if (data.checks !== undefined) {
      let data15 = data.checks;
      if (Array.isArray(data15)) {
        if (data15.length > 20) {
          const err43 = {
            instancePath: instancePath + "/checks",
            schemaPath: "#/properties/checks/maxItems",
            keyword: "maxItems",
            params: { limit: 20 },
            message: "must NOT have more than 20 items",
          };
          if (vErrors === null) {
            vErrors = [err43];
          } else {
            vErrors.push(err43);
          }
          errors++;
        }
        if (data15.length < 1) {
          const err44 = {
            instancePath: instancePath + "/checks",
            schemaPath: "#/properties/checks/minItems",
            keyword: "minItems",
            params: { limit: 1 },
            message: "must NOT have fewer than 1 items",
          };
          if (vErrors === null) {
            vErrors = [err44];
          } else {
            vErrors.push(err44);
          }
          errors++;
        }
        const len1 = data15.length;
        for (let i1 = 0; i1 < len1; i1++) {
          let data16 = data15[i1];
          if (data16 && typeof data16 == "object" && !Array.isArray(data16)) {
            if (data16.command === undefined) {
              const err45 = {
                instancePath: instancePath + "/checks/" + i1,
                schemaPath: "#/properties/checks/items/required",
                keyword: "required",
                params: { missingProperty: "command" },
                message: "must have required property '" + "command" + "'",
              };
              if (vErrors === null) {
                vErrors = [err45];
              } else {
                vErrors.push(err45);
              }
              errors++;
            }
            if (data16.end === undefined) {
              const err46 = {
                instancePath: instancePath + "/checks/" + i1,
                schemaPath: "#/properties/checks/items/required",
                keyword: "required",
                params: { missingProperty: "end" },
                message: "must have required property '" + "end" + "'",
              };
              if (vErrors === null) {
                vErrors = [err46];
              } else {
                vErrors.push(err46);
              }
              errors++;
            }
            for (const key2 in data16) {
              if (!(key2 === "command" || key2 === "end" || key2 === "oldCode")) {
                const err47 = {
                  instancePath: instancePath + "/checks/" + i1,
                  schemaPath: "#/properties/checks/items/additionalProperties",
                  keyword: "additionalProperties",
                  params: { additionalProperty: key2 },
                  message: "must NOT have additional properties",
                };
                if (vErrors === null) {
                  vErrors = [err47];
                } else {
                  vErrors.push(err47);
                }
                errors++;
              }
            }
            if (data16.command !== undefined) {
              let data17 = data16.command;
              if (typeof data17 === "string") {
                if (func2(data17) > 1000) {
                  const err48 = {
                    instancePath: instancePath + "/checks/" + i1 + "/command",
                    schemaPath: "#/properties/checks/items/properties/command/maxLength",
                    keyword: "maxLength",
                    params: { limit: 1000 },
                    message: "must NOT have more than 1000 characters",
                  };
                  if (vErrors === null) {
                    vErrors = [err48];
                  } else {
                    vErrors.push(err48);
                  }
                  errors++;
                }
                if (func2(data17) < 1) {
                  const err49 = {
                    instancePath: instancePath + "/checks/" + i1 + "/command",
                    schemaPath: "#/properties/checks/items/properties/command/minLength",
                    keyword: "minLength",
                    params: { limit: 1 },
                    message: "must NOT have fewer than 1 characters",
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
                  instancePath: instancePath + "/checks/" + i1 + "/command",
                  schemaPath: "#/properties/checks/items/properties/command/type",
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
            if (data16.end !== undefined) {
              let data18 = data16.end;
              if (data18 && typeof data18 == "object" && !Array.isArray(data18)) {
                const tag0 = data18.variant;
                if (typeof tag0 == "string") {
                  if (tag0 === "exited") {
                    if (data18 && typeof data18 == "object" && !Array.isArray(data18)) {
                      if (data18.variant === undefined) {
                        const err51 = {
                          instancePath: instancePath + "/checks/" + i1 + "/end",
                          schemaPath: "urn:factory:ship:CheckEnd:1/oneOf/0/required",
                          keyword: "required",
                          params: { missingProperty: "variant" },
                          message: "must have required property '" + "variant" + "'",
                        };
                        if (vErrors === null) {
                          vErrors = [err51];
                        } else {
                          vErrors.push(err51);
                        }
                        errors++;
                      }
                      if (data18.exitCode === undefined) {
                        const err52 = {
                          instancePath: instancePath + "/checks/" + i1 + "/end",
                          schemaPath: "urn:factory:ship:CheckEnd:1/oneOf/0/required",
                          keyword: "required",
                          params: { missingProperty: "exitCode" },
                          message: "must have required property '" + "exitCode" + "'",
                        };
                        if (vErrors === null) {
                          vErrors = [err52];
                        } else {
                          vErrors.push(err52);
                        }
                        errors++;
                      }
                      for (const key3 in data18) {
                        if (!(key3 === "variant" || key3 === "exitCode")) {
                          const err53 = {
                            instancePath: instancePath + "/checks/" + i1 + "/end",
                            schemaPath: "urn:factory:ship:CheckEnd:1/oneOf/0/additionalProperties",
                            keyword: "additionalProperties",
                            params: { additionalProperty: key3 },
                            message: "must NOT have additional properties",
                          };
                          if (vErrors === null) {
                            vErrors = [err53];
                          } else {
                            vErrors.push(err53);
                          }
                          errors++;
                        }
                      }
                      if (data18.variant !== undefined) {
                        if ("exited" !== data18.variant) {
                          const err54 = {
                            instancePath: instancePath + "/checks/" + i1 + "/end/variant",
                            schemaPath: "urn:factory:ship:CheckEnd:1/oneOf/0/properties/variant/const",
                            keyword: "const",
                            params: { allowedValue: "exited" },
                            message: "must be equal to constant",
                          };
                          if (vErrors === null) {
                            vErrors = [err54];
                          } else {
                            vErrors.push(err54);
                          }
                          errors++;
                        }
                      }
                      if (data18.exitCode !== undefined) {
                        let data20 = data18.exitCode;
                        if (!(typeof data20 == "number" && !(data20 % 1) && !isNaN(data20) && isFinite(data20))) {
                          const err55 = {
                            instancePath: instancePath + "/checks/" + i1 + "/end/exitCode",
                            schemaPath: "urn:factory:ship:CheckEnd:1/oneOf/0/properties/exitCode/type",
                            keyword: "type",
                            params: { type: "integer" },
                            message: "must be integer",
                          };
                          if (vErrors === null) {
                            vErrors = [err55];
                          } else {
                            vErrors.push(err55);
                          }
                          errors++;
                        }
                        if (typeof data20 == "number" && isFinite(data20)) {
                          if (data20 > 255 || isNaN(data20)) {
                            const err56 = {
                              instancePath: instancePath + "/checks/" + i1 + "/end/exitCode",
                              schemaPath: "urn:factory:ship:CheckEnd:1/oneOf/0/properties/exitCode/maximum",
                              keyword: "maximum",
                              params: { comparison: "<=", limit: 255 },
                              message: "must be <= 255",
                            };
                            if (vErrors === null) {
                              vErrors = [err56];
                            } else {
                              vErrors.push(err56);
                            }
                            errors++;
                          }
                          if (data20 < 0 || isNaN(data20)) {
                            const err57 = {
                              instancePath: instancePath + "/checks/" + i1 + "/end/exitCode",
                              schemaPath: "urn:factory:ship:CheckEnd:1/oneOf/0/properties/exitCode/minimum",
                              keyword: "minimum",
                              params: { comparison: ">=", limit: 0 },
                              message: "must be >= 0",
                            };
                            if (vErrors === null) {
                              vErrors = [err57];
                            } else {
                              vErrors.push(err57);
                            }
                            errors++;
                          }
                        }
                      }
                    } else {
                      const err58 = {
                        instancePath: instancePath + "/checks/" + i1 + "/end",
                        schemaPath: "urn:factory:ship:CheckEnd:1/oneOf/0/type",
                        keyword: "type",
                        params: { type: "object" },
                        message: "must be object",
                      };
                      if (vErrors === null) {
                        vErrors = [err58];
                      } else {
                        vErrors.push(err58);
                      }
                      errors++;
                    }
                    var props0 = true;
                  } else if (tag0 === "not_finished") {
                    if (data18 && typeof data18 == "object" && !Array.isArray(data18)) {
                      if (data18.variant === undefined) {
                        const err59 = {
                          instancePath: instancePath + "/checks/" + i1 + "/end",
                          schemaPath: "urn:factory:ship:CheckEnd:1/oneOf/1/required",
                          keyword: "required",
                          params: { missingProperty: "variant" },
                          message: "must have required property '" + "variant" + "'",
                        };
                        if (vErrors === null) {
                          vErrors = [err59];
                        } else {
                          vErrors.push(err59);
                        }
                        errors++;
                      }
                      if (data18.reason === undefined) {
                        const err60 = {
                          instancePath: instancePath + "/checks/" + i1 + "/end",
                          schemaPath: "urn:factory:ship:CheckEnd:1/oneOf/1/required",
                          keyword: "required",
                          params: { missingProperty: "reason" },
                          message: "must have required property '" + "reason" + "'",
                        };
                        if (vErrors === null) {
                          vErrors = [err60];
                        } else {
                          vErrors.push(err60);
                        }
                        errors++;
                      }
                      for (const key4 in data18) {
                        if (!(key4 === "variant" || key4 === "reason")) {
                          const err61 = {
                            instancePath: instancePath + "/checks/" + i1 + "/end",
                            schemaPath: "urn:factory:ship:CheckEnd:1/oneOf/1/additionalProperties",
                            keyword: "additionalProperties",
                            params: { additionalProperty: key4 },
                            message: "must NOT have additional properties",
                          };
                          if (vErrors === null) {
                            vErrors = [err61];
                          } else {
                            vErrors.push(err61);
                          }
                          errors++;
                        }
                      }
                      if (data18.variant !== undefined) {
                        if ("not_finished" !== data18.variant) {
                          const err62 = {
                            instancePath: instancePath + "/checks/" + i1 + "/end/variant",
                            schemaPath: "urn:factory:ship:CheckEnd:1/oneOf/1/properties/variant/const",
                            keyword: "const",
                            params: { allowedValue: "not_finished" },
                            message: "must be equal to constant",
                          };
                          if (vErrors === null) {
                            vErrors = [err62];
                          } else {
                            vErrors.push(err62);
                          }
                          errors++;
                        }
                      }
                      if (data18.reason !== undefined) {
                        let data22 = data18.reason;
                        if (typeof data22 !== "string") {
                          const err63 = {
                            instancePath: instancePath + "/checks/" + i1 + "/end/reason",
                            schemaPath: "urn:factory:ship:CheckEnd:1/oneOf/1/properties/reason/type",
                            keyword: "type",
                            params: { type: "string" },
                            message: "must be string",
                          };
                          if (vErrors === null) {
                            vErrors = [err63];
                          } else {
                            vErrors.push(err63);
                          }
                          errors++;
                        }
                        if (!(data22 === "time_limit" || data22 === "output_limit" || data22 === "sandbox_failed")) {
                          const err64 = {
                            instancePath: instancePath + "/checks/" + i1 + "/end/reason",
                            schemaPath: "urn:factory:ship:CheckEnd:1/oneOf/1/properties/reason/enum",
                            keyword: "enum",
                            params: { allowedValues: schema59.oneOf[1].properties.reason.enum },
                            message: "must be equal to one of the allowed values",
                          };
                          if (vErrors === null) {
                            vErrors = [err64];
                          } else {
                            vErrors.push(err64);
                          }
                          errors++;
                        }
                      }
                    } else {
                      const err65 = {
                        instancePath: instancePath + "/checks/" + i1 + "/end",
                        schemaPath: "urn:factory:ship:CheckEnd:1/oneOf/1/type",
                        keyword: "type",
                        params: { type: "object" },
                        message: "must be object",
                      };
                      if (vErrors === null) {
                        vErrors = [err65];
                      } else {
                        vErrors.push(err65);
                      }
                      errors++;
                    }
                    if (props0 !== true) {
                      props0 = true;
                    }
                  } else {
                    const err66 = {
                      instancePath: instancePath + "/checks/" + i1 + "/end",
                      schemaPath: "urn:factory:ship:CheckEnd:1/discriminator",
                      keyword: "discriminator",
                      params: { error: "mapping", tag: "variant", tagValue: tag0 },
                      message: 'value of tag "variant" must be in oneOf',
                    };
                    if (vErrors === null) {
                      vErrors = [err66];
                    } else {
                      vErrors.push(err66);
                    }
                    errors++;
                  }
                } else {
                  const err67 = {
                    instancePath: instancePath + "/checks/" + i1 + "/end",
                    schemaPath: "urn:factory:ship:CheckEnd:1/discriminator",
                    keyword: "discriminator",
                    params: { error: "tag", tag: "variant", tagValue: tag0 },
                    message: 'tag "variant" must be string',
                  };
                  if (vErrors === null) {
                    vErrors = [err67];
                  } else {
                    vErrors.push(err67);
                  }
                  errors++;
                }
              } else {
                const err68 = {
                  instancePath: instancePath + "/checks/" + i1 + "/end",
                  schemaPath: "urn:factory:ship:CheckEnd:1/type",
                  keyword: "type",
                  params: { type: "object" },
                  message: "must be object",
                };
                if (vErrors === null) {
                  vErrors = [err68];
                } else {
                  vErrors.push(err68);
                }
                errors++;
              }
            }
            if (data16.oldCode !== undefined) {
              let data23 = data16.oldCode;
              if (data23 && typeof data23 == "object" && !Array.isArray(data23)) {
                const tag1 = data23.variant;
                if (typeof tag1 == "string") {
                  if (tag1 === "exited") {
                    if (data23 && typeof data23 == "object" && !Array.isArray(data23)) {
                      if (data23.variant === undefined) {
                        const err69 = {
                          instancePath: instancePath + "/checks/" + i1 + "/oldCode",
                          schemaPath: "urn:factory:ship:CheckEnd:1/oneOf/0/required",
                          keyword: "required",
                          params: { missingProperty: "variant" },
                          message: "must have required property '" + "variant" + "'",
                        };
                        if (vErrors === null) {
                          vErrors = [err69];
                        } else {
                          vErrors.push(err69);
                        }
                        errors++;
                      }
                      if (data23.exitCode === undefined) {
                        const err70 = {
                          instancePath: instancePath + "/checks/" + i1 + "/oldCode",
                          schemaPath: "urn:factory:ship:CheckEnd:1/oneOf/0/required",
                          keyword: "required",
                          params: { missingProperty: "exitCode" },
                          message: "must have required property '" + "exitCode" + "'",
                        };
                        if (vErrors === null) {
                          vErrors = [err70];
                        } else {
                          vErrors.push(err70);
                        }
                        errors++;
                      }
                      for (const key5 in data23) {
                        if (!(key5 === "variant" || key5 === "exitCode")) {
                          const err71 = {
                            instancePath: instancePath + "/checks/" + i1 + "/oldCode",
                            schemaPath: "urn:factory:ship:CheckEnd:1/oneOf/0/additionalProperties",
                            keyword: "additionalProperties",
                            params: { additionalProperty: key5 },
                            message: "must NOT have additional properties",
                          };
                          if (vErrors === null) {
                            vErrors = [err71];
                          } else {
                            vErrors.push(err71);
                          }
                          errors++;
                        }
                      }
                      if (data23.variant !== undefined) {
                        if ("exited" !== data23.variant) {
                          const err72 = {
                            instancePath: instancePath + "/checks/" + i1 + "/oldCode/variant",
                            schemaPath: "urn:factory:ship:CheckEnd:1/oneOf/0/properties/variant/const",
                            keyword: "const",
                            params: { allowedValue: "exited" },
                            message: "must be equal to constant",
                          };
                          if (vErrors === null) {
                            vErrors = [err72];
                          } else {
                            vErrors.push(err72);
                          }
                          errors++;
                        }
                      }
                      if (data23.exitCode !== undefined) {
                        let data25 = data23.exitCode;
                        if (!(typeof data25 == "number" && !(data25 % 1) && !isNaN(data25) && isFinite(data25))) {
                          const err73 = {
                            instancePath: instancePath + "/checks/" + i1 + "/oldCode/exitCode",
                            schemaPath: "urn:factory:ship:CheckEnd:1/oneOf/0/properties/exitCode/type",
                            keyword: "type",
                            params: { type: "integer" },
                            message: "must be integer",
                          };
                          if (vErrors === null) {
                            vErrors = [err73];
                          } else {
                            vErrors.push(err73);
                          }
                          errors++;
                        }
                        if (typeof data25 == "number" && isFinite(data25)) {
                          if (data25 > 255 || isNaN(data25)) {
                            const err74 = {
                              instancePath: instancePath + "/checks/" + i1 + "/oldCode/exitCode",
                              schemaPath: "urn:factory:ship:CheckEnd:1/oneOf/0/properties/exitCode/maximum",
                              keyword: "maximum",
                              params: { comparison: "<=", limit: 255 },
                              message: "must be <= 255",
                            };
                            if (vErrors === null) {
                              vErrors = [err74];
                            } else {
                              vErrors.push(err74);
                            }
                            errors++;
                          }
                          if (data25 < 0 || isNaN(data25)) {
                            const err75 = {
                              instancePath: instancePath + "/checks/" + i1 + "/oldCode/exitCode",
                              schemaPath: "urn:factory:ship:CheckEnd:1/oneOf/0/properties/exitCode/minimum",
                              keyword: "minimum",
                              params: { comparison: ">=", limit: 0 },
                              message: "must be >= 0",
                            };
                            if (vErrors === null) {
                              vErrors = [err75];
                            } else {
                              vErrors.push(err75);
                            }
                            errors++;
                          }
                        }
                      }
                    } else {
                      const err76 = {
                        instancePath: instancePath + "/checks/" + i1 + "/oldCode",
                        schemaPath: "urn:factory:ship:CheckEnd:1/oneOf/0/type",
                        keyword: "type",
                        params: { type: "object" },
                        message: "must be object",
                      };
                      if (vErrors === null) {
                        vErrors = [err76];
                      } else {
                        vErrors.push(err76);
                      }
                      errors++;
                    }
                    var props1 = true;
                  } else if (tag1 === "not_finished") {
                    if (data23 && typeof data23 == "object" && !Array.isArray(data23)) {
                      if (data23.variant === undefined) {
                        const err77 = {
                          instancePath: instancePath + "/checks/" + i1 + "/oldCode",
                          schemaPath: "urn:factory:ship:CheckEnd:1/oneOf/1/required",
                          keyword: "required",
                          params: { missingProperty: "variant" },
                          message: "must have required property '" + "variant" + "'",
                        };
                        if (vErrors === null) {
                          vErrors = [err77];
                        } else {
                          vErrors.push(err77);
                        }
                        errors++;
                      }
                      if (data23.reason === undefined) {
                        const err78 = {
                          instancePath: instancePath + "/checks/" + i1 + "/oldCode",
                          schemaPath: "urn:factory:ship:CheckEnd:1/oneOf/1/required",
                          keyword: "required",
                          params: { missingProperty: "reason" },
                          message: "must have required property '" + "reason" + "'",
                        };
                        if (vErrors === null) {
                          vErrors = [err78];
                        } else {
                          vErrors.push(err78);
                        }
                        errors++;
                      }
                      for (const key6 in data23) {
                        if (!(key6 === "variant" || key6 === "reason")) {
                          const err79 = {
                            instancePath: instancePath + "/checks/" + i1 + "/oldCode",
                            schemaPath: "urn:factory:ship:CheckEnd:1/oneOf/1/additionalProperties",
                            keyword: "additionalProperties",
                            params: { additionalProperty: key6 },
                            message: "must NOT have additional properties",
                          };
                          if (vErrors === null) {
                            vErrors = [err79];
                          } else {
                            vErrors.push(err79);
                          }
                          errors++;
                        }
                      }
                      if (data23.variant !== undefined) {
                        if ("not_finished" !== data23.variant) {
                          const err80 = {
                            instancePath: instancePath + "/checks/" + i1 + "/oldCode/variant",
                            schemaPath: "urn:factory:ship:CheckEnd:1/oneOf/1/properties/variant/const",
                            keyword: "const",
                            params: { allowedValue: "not_finished" },
                            message: "must be equal to constant",
                          };
                          if (vErrors === null) {
                            vErrors = [err80];
                          } else {
                            vErrors.push(err80);
                          }
                          errors++;
                        }
                      }
                      if (data23.reason !== undefined) {
                        let data27 = data23.reason;
                        if (typeof data27 !== "string") {
                          const err81 = {
                            instancePath: instancePath + "/checks/" + i1 + "/oldCode/reason",
                            schemaPath: "urn:factory:ship:CheckEnd:1/oneOf/1/properties/reason/type",
                            keyword: "type",
                            params: { type: "string" },
                            message: "must be string",
                          };
                          if (vErrors === null) {
                            vErrors = [err81];
                          } else {
                            vErrors.push(err81);
                          }
                          errors++;
                        }
                        if (!(data27 === "time_limit" || data27 === "output_limit" || data27 === "sandbox_failed")) {
                          const err82 = {
                            instancePath: instancePath + "/checks/" + i1 + "/oldCode/reason",
                            schemaPath: "urn:factory:ship:CheckEnd:1/oneOf/1/properties/reason/enum",
                            keyword: "enum",
                            params: { allowedValues: schema59.oneOf[1].properties.reason.enum },
                            message: "must be equal to one of the allowed values",
                          };
                          if (vErrors === null) {
                            vErrors = [err82];
                          } else {
                            vErrors.push(err82);
                          }
                          errors++;
                        }
                      }
                    } else {
                      const err83 = {
                        instancePath: instancePath + "/checks/" + i1 + "/oldCode",
                        schemaPath: "urn:factory:ship:CheckEnd:1/oneOf/1/type",
                        keyword: "type",
                        params: { type: "object" },
                        message: "must be object",
                      };
                      if (vErrors === null) {
                        vErrors = [err83];
                      } else {
                        vErrors.push(err83);
                      }
                      errors++;
                    }
                    if (props1 !== true) {
                      props1 = true;
                    }
                  } else {
                    const err84 = {
                      instancePath: instancePath + "/checks/" + i1 + "/oldCode",
                      schemaPath: "urn:factory:ship:CheckEnd:1/discriminator",
                      keyword: "discriminator",
                      params: { error: "mapping", tag: "variant", tagValue: tag1 },
                      message: 'value of tag "variant" must be in oneOf',
                    };
                    if (vErrors === null) {
                      vErrors = [err84];
                    } else {
                      vErrors.push(err84);
                    }
                    errors++;
                  }
                } else {
                  const err85 = {
                    instancePath: instancePath + "/checks/" + i1 + "/oldCode",
                    schemaPath: "urn:factory:ship:CheckEnd:1/discriminator",
                    keyword: "discriminator",
                    params: { error: "tag", tag: "variant", tagValue: tag1 },
                    message: 'tag "variant" must be string',
                  };
                  if (vErrors === null) {
                    vErrors = [err85];
                  } else {
                    vErrors.push(err85);
                  }
                  errors++;
                }
              } else {
                const err86 = {
                  instancePath: instancePath + "/checks/" + i1 + "/oldCode",
                  schemaPath: "urn:factory:ship:CheckEnd:1/type",
                  keyword: "type",
                  params: { type: "object" },
                  message: "must be object",
                };
                if (vErrors === null) {
                  vErrors = [err86];
                } else {
                  vErrors.push(err86);
                }
                errors++;
              }
            }
          } else {
            const err87 = {
              instancePath: instancePath + "/checks/" + i1,
              schemaPath: "#/properties/checks/items/type",
              keyword: "type",
              params: { type: "object" },
              message: "must be object",
            };
            if (vErrors === null) {
              vErrors = [err87];
            } else {
              vErrors.push(err87);
            }
            errors++;
          }
        }
      } else {
        const err88 = {
          instancePath: instancePath + "/checks",
          schemaPath: "#/properties/checks/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err88];
        } else {
          vErrors.push(err88);
        }
        errors++;
      }
    }
  } else {
    const err89 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "object" },
      message: "must be object",
    };
    if (vErrors === null) {
      vErrors = [err89];
    } else {
      vErrors.push(err89);
    }
    errors++;
  }
  validate24.errors = vErrors;
  return errors === 0;
}
validate24.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateCheckEnd = validate27;
function validate27(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:ship:CheckEnd:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate27.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (data && typeof data == "object" && !Array.isArray(data)) {
    const tag0 = data.variant;
    if (typeof tag0 == "string") {
      if (tag0 === "exited") {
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
          if (data.exitCode === undefined) {
            const err1 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "exitCode" },
              message: "must have required property '" + "exitCode" + "'",
            };
            if (vErrors === null) {
              vErrors = [err1];
            } else {
              vErrors.push(err1);
            }
            errors++;
          }
          for (const key0 in data) {
            if (!(key0 === "variant" || key0 === "exitCode")) {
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
            if ("exited" !== data.variant) {
              const err3 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/0/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "exited" },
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
          if (data.exitCode !== undefined) {
            let data1 = data.exitCode;
            if (!(typeof data1 == "number" && !(data1 % 1) && !isNaN(data1) && isFinite(data1))) {
              const err4 = {
                instancePath: instancePath + "/exitCode",
                schemaPath: "#/oneOf/0/properties/exitCode/type",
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
              if (data1 > 255 || isNaN(data1)) {
                const err5 = {
                  instancePath: instancePath + "/exitCode",
                  schemaPath: "#/oneOf/0/properties/exitCode/maximum",
                  keyword: "maximum",
                  params: { comparison: "<=", limit: 255 },
                  message: "must be <= 255",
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
                  instancePath: instancePath + "/exitCode",
                  schemaPath: "#/oneOf/0/properties/exitCode/minimum",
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
      } else if (tag0 === "not_finished") {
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
          if (data.reason === undefined) {
            const err9 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "reason" },
              message: "must have required property '" + "reason" + "'",
            };
            if (vErrors === null) {
              vErrors = [err9];
            } else {
              vErrors.push(err9);
            }
            errors++;
          }
          for (const key1 in data) {
            if (!(key1 === "variant" || key1 === "reason")) {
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
            if ("not_finished" !== data.variant) {
              const err11 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/1/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "not_finished" },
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
          if (data.reason !== undefined) {
            let data3 = data.reason;
            if (typeof data3 !== "string") {
              const err12 = {
                instancePath: instancePath + "/reason",
                schemaPath: "#/oneOf/1/properties/reason/type",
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
            if (!(data3 === "time_limit" || data3 === "output_limit" || data3 === "sandbox_failed")) {
              const err13 = {
                instancePath: instancePath + "/reason",
                schemaPath: "#/oneOf/1/properties/reason/enum",
                keyword: "enum",
                params: { allowedValues: schema59.oneOf[1].properties.reason.enum },
                message: "must be equal to one of the allowed values",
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
            schemaPath: "#/oneOf/1/type",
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
        if (props0 !== true) {
          props0 = true;
        }
      } else {
        const err15 = {
          instancePath,
          schemaPath: "#/discriminator",
          keyword: "discriminator",
          params: { error: "mapping", tag: "variant", tagValue: tag0 },
          message: 'value of tag "variant" must be in oneOf',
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
        instancePath,
        schemaPath: "#/discriminator",
        keyword: "discriminator",
        params: { error: "tag", tag: "variant", tagValue: tag0 },
        message: 'tag "variant" must be string',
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
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "object" },
      message: "must be object",
    };
    if (vErrors === null) {
      vErrors = [err17];
    } else {
      vErrors.push(err17);
    }
    errors++;
  }
  validate27.errors = vErrors;
  evaluated0.props = props0;
  return errors === 0;
}
validate27.evaluated = { dynamicProps: true, dynamicItems: false };
export const validateCriticalMark = validate28;
const schema62 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:ship:CriticalMark:1",
  title: "CriticalMark",
  $comment: "lifecycle: draft.",
  description:
    "Why a change needs a closer look or its owner, by fixed rules over its commits. Without a hit no rule found a reason. The gate stores the mark with its assessment, and the approval's evidence digest covers it.",
  type: "object",
  additionalProperties: false,
  required: ["hits"],
  properties: {
    hits: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["rule", "reason", "subjects", "subjectCount"],
        properties: {
          rule: { type: "string", pattern: "^[a-z][a-z0-9_]{0,63}$" },
          reason: { type: "string", minLength: 1, maxLength: 1000 },
          subjects: {
            description: "First 50 affected subjects, for example paths. They come from the change and are untrusted.",
            type: "array",
            maxItems: 50,
            items: { type: "string", minLength: 1 },
          },
          subjectCount: { type: "integer", minimum: 0, maximum: 9007199254740991 },
        },
      },
    },
  },
};
const pattern28 = new RegExp("^[a-z][a-z0-9_]{0,63}$", "u");
function validate28(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:ship:CriticalMark:1" */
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
    if (data.hits === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "hits" },
        message: "must have required property '" + "hits" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "hits")) {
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
    if (data.hits !== undefined) {
      let data0 = data.hits;
      if (Array.isArray(data0)) {
        const len0 = data0.length;
        for (let i0 = 0; i0 < len0; i0++) {
          let data1 = data0[i0];
          if (data1 && typeof data1 == "object" && !Array.isArray(data1)) {
            if (data1.rule === undefined) {
              const err2 = {
                instancePath: instancePath + "/hits/" + i0,
                schemaPath: "#/properties/hits/items/required",
                keyword: "required",
                params: { missingProperty: "rule" },
                message: "must have required property '" + "rule" + "'",
              };
              if (vErrors === null) {
                vErrors = [err2];
              } else {
                vErrors.push(err2);
              }
              errors++;
            }
            if (data1.reason === undefined) {
              const err3 = {
                instancePath: instancePath + "/hits/" + i0,
                schemaPath: "#/properties/hits/items/required",
                keyword: "required",
                params: { missingProperty: "reason" },
                message: "must have required property '" + "reason" + "'",
              };
              if (vErrors === null) {
                vErrors = [err3];
              } else {
                vErrors.push(err3);
              }
              errors++;
            }
            if (data1.subjects === undefined) {
              const err4 = {
                instancePath: instancePath + "/hits/" + i0,
                schemaPath: "#/properties/hits/items/required",
                keyword: "required",
                params: { missingProperty: "subjects" },
                message: "must have required property '" + "subjects" + "'",
              };
              if (vErrors === null) {
                vErrors = [err4];
              } else {
                vErrors.push(err4);
              }
              errors++;
            }
            if (data1.subjectCount === undefined) {
              const err5 = {
                instancePath: instancePath + "/hits/" + i0,
                schemaPath: "#/properties/hits/items/required",
                keyword: "required",
                params: { missingProperty: "subjectCount" },
                message: "must have required property '" + "subjectCount" + "'",
              };
              if (vErrors === null) {
                vErrors = [err5];
              } else {
                vErrors.push(err5);
              }
              errors++;
            }
            for (const key1 in data1) {
              if (!(key1 === "rule" || key1 === "reason" || key1 === "subjects" || key1 === "subjectCount")) {
                const err6 = {
                  instancePath: instancePath + "/hits/" + i0,
                  schemaPath: "#/properties/hits/items/additionalProperties",
                  keyword: "additionalProperties",
                  params: { additionalProperty: key1 },
                  message: "must NOT have additional properties",
                };
                if (vErrors === null) {
                  vErrors = [err6];
                } else {
                  vErrors.push(err6);
                }
                errors++;
              }
            }
            if (data1.rule !== undefined) {
              let data2 = data1.rule;
              if (typeof data2 === "string") {
                if (!pattern28.test(data2)) {
                  const err7 = {
                    instancePath: instancePath + "/hits/" + i0 + "/rule",
                    schemaPath: "#/properties/hits/items/properties/rule/pattern",
                    keyword: "pattern",
                    params: { pattern: "^[a-z][a-z0-9_]{0,63}$" },
                    message: 'must match pattern "' + "^[a-z][a-z0-9_]{0,63}$" + '"',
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
                  instancePath: instancePath + "/hits/" + i0 + "/rule",
                  schemaPath: "#/properties/hits/items/properties/rule/type",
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
            if (data1.reason !== undefined) {
              let data3 = data1.reason;
              if (typeof data3 === "string") {
                if (func2(data3) > 1000) {
                  const err9 = {
                    instancePath: instancePath + "/hits/" + i0 + "/reason",
                    schemaPath: "#/properties/hits/items/properties/reason/maxLength",
                    keyword: "maxLength",
                    params: { limit: 1000 },
                    message: "must NOT have more than 1000 characters",
                  };
                  if (vErrors === null) {
                    vErrors = [err9];
                  } else {
                    vErrors.push(err9);
                  }
                  errors++;
                }
                if (func2(data3) < 1) {
                  const err10 = {
                    instancePath: instancePath + "/hits/" + i0 + "/reason",
                    schemaPath: "#/properties/hits/items/properties/reason/minLength",
                    keyword: "minLength",
                    params: { limit: 1 },
                    message: "must NOT have fewer than 1 characters",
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
                  instancePath: instancePath + "/hits/" + i0 + "/reason",
                  schemaPath: "#/properties/hits/items/properties/reason/type",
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
            if (data1.subjects !== undefined) {
              let data4 = data1.subjects;
              if (Array.isArray(data4)) {
                if (data4.length > 50) {
                  const err12 = {
                    instancePath: instancePath + "/hits/" + i0 + "/subjects",
                    schemaPath: "#/properties/hits/items/properties/subjects/maxItems",
                    keyword: "maxItems",
                    params: { limit: 50 },
                    message: "must NOT have more than 50 items",
                  };
                  if (vErrors === null) {
                    vErrors = [err12];
                  } else {
                    vErrors.push(err12);
                  }
                  errors++;
                }
                const len1 = data4.length;
                for (let i1 = 0; i1 < len1; i1++) {
                  let data5 = data4[i1];
                  if (typeof data5 === "string") {
                    if (func2(data5) < 1) {
                      const err13 = {
                        instancePath: instancePath + "/hits/" + i0 + "/subjects/" + i1,
                        schemaPath: "#/properties/hits/items/properties/subjects/items/minLength",
                        keyword: "minLength",
                        params: { limit: 1 },
                        message: "must NOT have fewer than 1 characters",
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
                      instancePath: instancePath + "/hits/" + i0 + "/subjects/" + i1,
                      schemaPath: "#/properties/hits/items/properties/subjects/items/type",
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
              } else {
                const err15 = {
                  instancePath: instancePath + "/hits/" + i0 + "/subjects",
                  schemaPath: "#/properties/hits/items/properties/subjects/type",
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
            if (data1.subjectCount !== undefined) {
              let data6 = data1.subjectCount;
              if (!(typeof data6 == "number" && !(data6 % 1) && !isNaN(data6) && isFinite(data6))) {
                const err16 = {
                  instancePath: instancePath + "/hits/" + i0 + "/subjectCount",
                  schemaPath: "#/properties/hits/items/properties/subjectCount/type",
                  keyword: "type",
                  params: { type: "integer" },
                  message: "must be integer",
                };
                if (vErrors === null) {
                  vErrors = [err16];
                } else {
                  vErrors.push(err16);
                }
                errors++;
              }
              if (typeof data6 == "number" && isFinite(data6)) {
                if (data6 > 9007199254740991 || isNaN(data6)) {
                  const err17 = {
                    instancePath: instancePath + "/hits/" + i0 + "/subjectCount",
                    schemaPath: "#/properties/hits/items/properties/subjectCount/maximum",
                    keyword: "maximum",
                    params: { comparison: "<=", limit: 9007199254740991 },
                    message: "must be <= 9007199254740991",
                  };
                  if (vErrors === null) {
                    vErrors = [err17];
                  } else {
                    vErrors.push(err17);
                  }
                  errors++;
                }
                if (data6 < 0 || isNaN(data6)) {
                  const err18 = {
                    instancePath: instancePath + "/hits/" + i0 + "/subjectCount",
                    schemaPath: "#/properties/hits/items/properties/subjectCount/minimum",
                    keyword: "minimum",
                    params: { comparison: ">=", limit: 0 },
                    message: "must be >= 0",
                  };
                  if (vErrors === null) {
                    vErrors = [err18];
                  } else {
                    vErrors.push(err18);
                  }
                  errors++;
                }
              }
            }
          } else {
            const err19 = {
              instancePath: instancePath + "/hits/" + i0,
              schemaPath: "#/properties/hits/items/type",
              keyword: "type",
              params: { type: "object" },
              message: "must be object",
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
          instancePath: instancePath + "/hits",
          schemaPath: "#/properties/hits/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err20];
        } else {
          vErrors.push(err20);
        }
        errors++;
      }
    }
  } else {
    const err21 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "object" },
      message: "must be object",
    };
    if (vErrors === null) {
      vErrors = [err21];
    } else {
      vErrors.push(err21);
    }
    errors++;
  }
  validate28.errors = vErrors;
  return errors === 0;
}
validate28.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateGateAssessment = validate29;
const schema63 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:ship:GateAssessment:1",
  title: "GateAssessment",
  $comment:
    "lifecycle: draft. Final fields set by the ship gate; moves to published when reviewed. Stricter wire bounds kept intentionally: baseRevision, headRevision and subjects entries are non-empty strings; rule is 1 to 64 characters; code is lowercase snake_case up to 64 characters; subjectCount is a non-negative safe integer per the wire profile; findingIds and evidenceRefs are unique sets.",
  description:
    "The full record of one ship or deployment gate assessment, stored as the data of a gate_assessed fact. Cross-field rules gate-scope, gate-question-answer and gate-verdict-findings apply (src/rules-ship.ts).",
  type: "object",
  additionalProperties: false,
  required: [
    "assessmentId",
    "gateKind",
    "scope",
    "operationKey",
    "inputDigest",
    "questions",
    "findings",
    "ci",
    "verdict",
    "labels",
  ],
  properties: {
    assessmentId: { $ref: "urn:factory:common:Id:1" },
    gateKind: { type: "string", enum: ["ship", "deploy"] },
    scope: { $ref: "urn:factory:common:Scope:1" },
    operationKey: { $ref: "urn:factory:common:Id:1" },
    baseRevision: { type: "string", minLength: 1 },
    headRevision: { type: "string", minLength: 1 },
    policyVersion: { $ref: "urn:factory:common:Id:1" },
    inputDigest: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "canonical" },
    questions: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["question", "answer", "basis", "findingIds"],
        properties: {
          question: { type: "string", enum: ["reversibility", "risk", "toggle"] },
          answer: {
            type: "string",
            enum: ["one_way", "two_way", "high", "low", "toggled", "not_toggled", "undetermined"],
          },
          basis: { type: "string", enum: ["fact", "judged", "not_judged"] },
          findingIds: {
            type: "array",
            items: { $ref: "urn:factory:common:Id:1" },
            uniqueItems: true,
            "x-factory-set": true,
          },
          ballotSetRef: { $ref: "urn:factory:common:Id:1" },
        },
      },
    },
    findings: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["findingId", "rule", "effect", "code", "subjects", "subjectCount", "evidenceRefs"],
        properties: {
          findingId: { $ref: "urn:factory:common:Id:1" },
          rule: { type: "string", minLength: 1, maxLength: 64 },
          effect: { type: "string", enum: ["blocks", "asks_owner"] },
          code: { type: "string", pattern: "^[a-z][a-z0-9_]{0,63}$" },
          subjects: {
            description: "First 50 affected subjects (for example paths or steer references).",
            type: "array",
            maxItems: 50,
            items: { type: "string", minLength: 1 },
          },
          subjectCount: { type: "integer", minimum: 0, maximum: 9007199254740991 },
          evidenceRefs: {
            type: "array",
            items: { $ref: "urn:factory:common:Id:1" },
            uniqueItems: true,
            "x-factory-set": true,
          },
        },
      },
    },
    ci: { type: "string", enum: ["green", "red", "running", "deferred", "missing"] },
    verdict: { type: "string", enum: ["passed", "failed", "owner_required"] },
    triviallyRevertible: {
      description:
        "Whether the change meets the trivially-revertible exception (one squash commit with no one-way path); required to be true when a passed assessment has toggle answer not_toggled.",
      type: "boolean",
    },
    previousApprovalId: { $ref: "urn:factory:common:Id:1" },
    approvalId: { $ref: "urn:factory:common:Id:1" },
    scopeDigest: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "canonical" },
    labels: { $ref: "urn:factory:common:Labels:1" },
  },
};
const schema65 = {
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
const schema69 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:AssignmentId:1",
  title: "AssignmentId",
  description: "An assignment of a work item to an agent (kernel AssignmentId).",
  type: "string",
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
  "x-factory-brand": "AssignmentId",
};
const schema70 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:RunId:1",
  title: "RunId",
  description: "One run of an assignment (kernel RunId).",
  type: "string",
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
  "x-factory-brand": "RunId",
};
function validate30(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:common:Scope:1" */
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
  validate30.errors = vErrors;
  return errors === 0;
}
validate30.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
function validate29(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:ship:GateAssessment:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate29.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (data && typeof data == "object" && !Array.isArray(data)) {
    if (data.assessmentId === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "assessmentId" },
        message: "must have required property '" + "assessmentId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.gateKind === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "gateKind" },
        message: "must have required property '" + "gateKind" + "'",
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
        schemaPath: "#/required",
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
    if (data.operationKey === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "operationKey" },
        message: "must have required property '" + "operationKey" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.inputDigest === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "inputDigest" },
        message: "must have required property '" + "inputDigest" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.questions === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "questions" },
        message: "must have required property '" + "questions" + "'",
      };
      if (vErrors === null) {
        vErrors = [err5];
      } else {
        vErrors.push(err5);
      }
      errors++;
    }
    if (data.findings === undefined) {
      const err6 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "findings" },
        message: "must have required property '" + "findings" + "'",
      };
      if (vErrors === null) {
        vErrors = [err6];
      } else {
        vErrors.push(err6);
      }
      errors++;
    }
    if (data.ci === undefined) {
      const err7 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "ci" },
        message: "must have required property '" + "ci" + "'",
      };
      if (vErrors === null) {
        vErrors = [err7];
      } else {
        vErrors.push(err7);
      }
      errors++;
    }
    if (data.verdict === undefined) {
      const err8 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "verdict" },
        message: "must have required property '" + "verdict" + "'",
      };
      if (vErrors === null) {
        vErrors = [err8];
      } else {
        vErrors.push(err8);
      }
      errors++;
    }
    if (data.labels === undefined) {
      const err9 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "labels" },
        message: "must have required property '" + "labels" + "'",
      };
      if (vErrors === null) {
        vErrors = [err9];
      } else {
        vErrors.push(err9);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!func1.call(schema63.properties, key0)) {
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
    if (data.assessmentId !== undefined) {
      let data0 = data.assessmentId;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
          const err11 = {
            instancePath: instancePath + "/assessmentId",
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
          instancePath: instancePath + "/assessmentId",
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
    if (data.gateKind !== undefined) {
      let data1 = data.gateKind;
      if (typeof data1 !== "string") {
        const err13 = {
          instancePath: instancePath + "/gateKind",
          schemaPath: "#/properties/gateKind/type",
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
      if (!(data1 === "ship" || data1 === "deploy")) {
        const err14 = {
          instancePath: instancePath + "/gateKind",
          schemaPath: "#/properties/gateKind/enum",
          keyword: "enum",
          params: { allowedValues: schema63.properties.gateKind.enum },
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
    if (data.scope !== undefined) {
      if (
        !validate30(data.scope, {
          instancePath: instancePath + "/scope",
          parentData: data,
          parentDataProperty: "scope",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate30.errors : vErrors.concat(validate30.errors);
        errors = vErrors.length;
      }
    }
    if (data.operationKey !== undefined) {
      let data3 = data.operationKey;
      if (typeof data3 === "string") {
        if (!pattern4.test(data3)) {
          const err15 = {
            instancePath: instancePath + "/operationKey",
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
          instancePath: instancePath + "/operationKey",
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
    if (data.baseRevision !== undefined) {
      let data4 = data.baseRevision;
      if (typeof data4 === "string") {
        if (func2(data4) < 1) {
          const err17 = {
            instancePath: instancePath + "/baseRevision",
            schemaPath: "#/properties/baseRevision/minLength",
            keyword: "minLength",
            params: { limit: 1 },
            message: "must NOT have fewer than 1 characters",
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
          instancePath: instancePath + "/baseRevision",
          schemaPath: "#/properties/baseRevision/type",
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
    if (data.headRevision !== undefined) {
      let data5 = data.headRevision;
      if (typeof data5 === "string") {
        if (func2(data5) < 1) {
          const err19 = {
            instancePath: instancePath + "/headRevision",
            schemaPath: "#/properties/headRevision/minLength",
            keyword: "minLength",
            params: { limit: 1 },
            message: "must NOT have fewer than 1 characters",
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
          instancePath: instancePath + "/headRevision",
          schemaPath: "#/properties/headRevision/type",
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
    if (data.policyVersion !== undefined) {
      let data6 = data.policyVersion;
      if (typeof data6 === "string") {
        if (!pattern4.test(data6)) {
          const err21 = {
            instancePath: instancePath + "/policyVersion",
            schemaPath: "urn:factory:common:Id:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
            message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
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
          instancePath: instancePath + "/policyVersion",
          schemaPath: "urn:factory:common:Id:1/type",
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
    if (data.inputDigest !== undefined) {
      let data7 = data.inputDigest;
      if (typeof data7 === "string") {
        if (!pattern25.test(data7)) {
          const err23 = {
            instancePath: instancePath + "/inputDigest",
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
          instancePath: instancePath + "/inputDigest",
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
    if (data.questions !== undefined) {
      let data8 = data.questions;
      if (Array.isArray(data8)) {
        const len0 = data8.length;
        for (let i0 = 0; i0 < len0; i0++) {
          let data9 = data8[i0];
          if (data9 && typeof data9 == "object" && !Array.isArray(data9)) {
            if (data9.question === undefined) {
              const err25 = {
                instancePath: instancePath + "/questions/" + i0,
                schemaPath: "#/properties/questions/items/required",
                keyword: "required",
                params: { missingProperty: "question" },
                message: "must have required property '" + "question" + "'",
              };
              if (vErrors === null) {
                vErrors = [err25];
              } else {
                vErrors.push(err25);
              }
              errors++;
            }
            if (data9.answer === undefined) {
              const err26 = {
                instancePath: instancePath + "/questions/" + i0,
                schemaPath: "#/properties/questions/items/required",
                keyword: "required",
                params: { missingProperty: "answer" },
                message: "must have required property '" + "answer" + "'",
              };
              if (vErrors === null) {
                vErrors = [err26];
              } else {
                vErrors.push(err26);
              }
              errors++;
            }
            if (data9.basis === undefined) {
              const err27 = {
                instancePath: instancePath + "/questions/" + i0,
                schemaPath: "#/properties/questions/items/required",
                keyword: "required",
                params: { missingProperty: "basis" },
                message: "must have required property '" + "basis" + "'",
              };
              if (vErrors === null) {
                vErrors = [err27];
              } else {
                vErrors.push(err27);
              }
              errors++;
            }
            if (data9.findingIds === undefined) {
              const err28 = {
                instancePath: instancePath + "/questions/" + i0,
                schemaPath: "#/properties/questions/items/required",
                keyword: "required",
                params: { missingProperty: "findingIds" },
                message: "must have required property '" + "findingIds" + "'",
              };
              if (vErrors === null) {
                vErrors = [err28];
              } else {
                vErrors.push(err28);
              }
              errors++;
            }
            for (const key1 in data9) {
              if (
                !(
                  key1 === "question" ||
                  key1 === "answer" ||
                  key1 === "basis" ||
                  key1 === "findingIds" ||
                  key1 === "ballotSetRef"
                )
              ) {
                const err29 = {
                  instancePath: instancePath + "/questions/" + i0,
                  schemaPath: "#/properties/questions/items/additionalProperties",
                  keyword: "additionalProperties",
                  params: { additionalProperty: key1 },
                  message: "must NOT have additional properties",
                };
                if (vErrors === null) {
                  vErrors = [err29];
                } else {
                  vErrors.push(err29);
                }
                errors++;
              }
            }
            if (data9.question !== undefined) {
              let data10 = data9.question;
              if (typeof data10 !== "string") {
                const err30 = {
                  instancePath: instancePath + "/questions/" + i0 + "/question",
                  schemaPath: "#/properties/questions/items/properties/question/type",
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
              if (!(data10 === "reversibility" || data10 === "risk" || data10 === "toggle")) {
                const err31 = {
                  instancePath: instancePath + "/questions/" + i0 + "/question",
                  schemaPath: "#/properties/questions/items/properties/question/enum",
                  keyword: "enum",
                  params: { allowedValues: schema63.properties.questions.items.properties.question.enum },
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
            if (data9.answer !== undefined) {
              let data11 = data9.answer;
              if (typeof data11 !== "string") {
                const err32 = {
                  instancePath: instancePath + "/questions/" + i0 + "/answer",
                  schemaPath: "#/properties/questions/items/properties/answer/type",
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
              if (
                !(
                  data11 === "one_way" ||
                  data11 === "two_way" ||
                  data11 === "high" ||
                  data11 === "low" ||
                  data11 === "toggled" ||
                  data11 === "not_toggled" ||
                  data11 === "undetermined"
                )
              ) {
                const err33 = {
                  instancePath: instancePath + "/questions/" + i0 + "/answer",
                  schemaPath: "#/properties/questions/items/properties/answer/enum",
                  keyword: "enum",
                  params: { allowedValues: schema63.properties.questions.items.properties.answer.enum },
                  message: "must be equal to one of the allowed values",
                };
                if (vErrors === null) {
                  vErrors = [err33];
                } else {
                  vErrors.push(err33);
                }
                errors++;
              }
            }
            if (data9.basis !== undefined) {
              let data12 = data9.basis;
              if (typeof data12 !== "string") {
                const err34 = {
                  instancePath: instancePath + "/questions/" + i0 + "/basis",
                  schemaPath: "#/properties/questions/items/properties/basis/type",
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
              if (!(data12 === "fact" || data12 === "judged" || data12 === "not_judged")) {
                const err35 = {
                  instancePath: instancePath + "/questions/" + i0 + "/basis",
                  schemaPath: "#/properties/questions/items/properties/basis/enum",
                  keyword: "enum",
                  params: { allowedValues: schema63.properties.questions.items.properties.basis.enum },
                  message: "must be equal to one of the allowed values",
                };
                if (vErrors === null) {
                  vErrors = [err35];
                } else {
                  vErrors.push(err35);
                }
                errors++;
              }
            }
            if (data9.findingIds !== undefined) {
              let data13 = data9.findingIds;
              if (Array.isArray(data13)) {
                const len1 = data13.length;
                for (let i1 = 0; i1 < len1; i1++) {
                  let data14 = data13[i1];
                  if (typeof data14 === "string") {
                    if (!pattern4.test(data14)) {
                      const err36 = {
                        instancePath: instancePath + "/questions/" + i0 + "/findingIds/" + i1,
                        schemaPath: "urn:factory:common:Id:1/pattern",
                        keyword: "pattern",
                        params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                        message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                      };
                      if (vErrors === null) {
                        vErrors = [err36];
                      } else {
                        vErrors.push(err36);
                      }
                      errors++;
                    }
                  } else {
                    const err37 = {
                      instancePath: instancePath + "/questions/" + i0 + "/findingIds/" + i1,
                      schemaPath: "urn:factory:common:Id:1/type",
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
                }
                let i2 = data13.length;
                let j0;
                if (i2 > 1) {
                  outer0: for (; i2--; ) {
                    for (j0 = i2; j0--; ) {
                      if (func0(data13[i2], data13[j0])) {
                        const err38 = {
                          instancePath: instancePath + "/questions/" + i0 + "/findingIds",
                          schemaPath: "#/properties/questions/items/properties/findingIds/uniqueItems",
                          keyword: "uniqueItems",
                          params: { i: i2, j: j0 },
                          message: "must NOT have duplicate items (items ## " + j0 + " and " + i2 + " are identical)",
                        };
                        if (vErrors === null) {
                          vErrors = [err38];
                        } else {
                          vErrors.push(err38);
                        }
                        errors++;
                        break outer0;
                      }
                    }
                  }
                }
              } else {
                const err39 = {
                  instancePath: instancePath + "/questions/" + i0 + "/findingIds",
                  schemaPath: "#/properties/questions/items/properties/findingIds/type",
                  keyword: "type",
                  params: { type: "array" },
                  message: "must be array",
                };
                if (vErrors === null) {
                  vErrors = [err39];
                } else {
                  vErrors.push(err39);
                }
                errors++;
              }
            }
            if (data9.ballotSetRef !== undefined) {
              let data15 = data9.ballotSetRef;
              if (typeof data15 === "string") {
                if (!pattern4.test(data15)) {
                  const err40 = {
                    instancePath: instancePath + "/questions/" + i0 + "/ballotSetRef",
                    schemaPath: "urn:factory:common:Id:1/pattern",
                    keyword: "pattern",
                    params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                    message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                  };
                  if (vErrors === null) {
                    vErrors = [err40];
                  } else {
                    vErrors.push(err40);
                  }
                  errors++;
                }
              } else {
                const err41 = {
                  instancePath: instancePath + "/questions/" + i0 + "/ballotSetRef",
                  schemaPath: "urn:factory:common:Id:1/type",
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
            }
          } else {
            const err42 = {
              instancePath: instancePath + "/questions/" + i0,
              schemaPath: "#/properties/questions/items/type",
              keyword: "type",
              params: { type: "object" },
              message: "must be object",
            };
            if (vErrors === null) {
              vErrors = [err42];
            } else {
              vErrors.push(err42);
            }
            errors++;
          }
        }
      } else {
        const err43 = {
          instancePath: instancePath + "/questions",
          schemaPath: "#/properties/questions/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err43];
        } else {
          vErrors.push(err43);
        }
        errors++;
      }
    }
    if (data.findings !== undefined) {
      let data16 = data.findings;
      if (Array.isArray(data16)) {
        const len2 = data16.length;
        for (let i3 = 0; i3 < len2; i3++) {
          let data17 = data16[i3];
          if (data17 && typeof data17 == "object" && !Array.isArray(data17)) {
            if (data17.findingId === undefined) {
              const err44 = {
                instancePath: instancePath + "/findings/" + i3,
                schemaPath: "#/properties/findings/items/required",
                keyword: "required",
                params: { missingProperty: "findingId" },
                message: "must have required property '" + "findingId" + "'",
              };
              if (vErrors === null) {
                vErrors = [err44];
              } else {
                vErrors.push(err44);
              }
              errors++;
            }
            if (data17.rule === undefined) {
              const err45 = {
                instancePath: instancePath + "/findings/" + i3,
                schemaPath: "#/properties/findings/items/required",
                keyword: "required",
                params: { missingProperty: "rule" },
                message: "must have required property '" + "rule" + "'",
              };
              if (vErrors === null) {
                vErrors = [err45];
              } else {
                vErrors.push(err45);
              }
              errors++;
            }
            if (data17.effect === undefined) {
              const err46 = {
                instancePath: instancePath + "/findings/" + i3,
                schemaPath: "#/properties/findings/items/required",
                keyword: "required",
                params: { missingProperty: "effect" },
                message: "must have required property '" + "effect" + "'",
              };
              if (vErrors === null) {
                vErrors = [err46];
              } else {
                vErrors.push(err46);
              }
              errors++;
            }
            if (data17.code === undefined) {
              const err47 = {
                instancePath: instancePath + "/findings/" + i3,
                schemaPath: "#/properties/findings/items/required",
                keyword: "required",
                params: { missingProperty: "code" },
                message: "must have required property '" + "code" + "'",
              };
              if (vErrors === null) {
                vErrors = [err47];
              } else {
                vErrors.push(err47);
              }
              errors++;
            }
            if (data17.subjects === undefined) {
              const err48 = {
                instancePath: instancePath + "/findings/" + i3,
                schemaPath: "#/properties/findings/items/required",
                keyword: "required",
                params: { missingProperty: "subjects" },
                message: "must have required property '" + "subjects" + "'",
              };
              if (vErrors === null) {
                vErrors = [err48];
              } else {
                vErrors.push(err48);
              }
              errors++;
            }
            if (data17.subjectCount === undefined) {
              const err49 = {
                instancePath: instancePath + "/findings/" + i3,
                schemaPath: "#/properties/findings/items/required",
                keyword: "required",
                params: { missingProperty: "subjectCount" },
                message: "must have required property '" + "subjectCount" + "'",
              };
              if (vErrors === null) {
                vErrors = [err49];
              } else {
                vErrors.push(err49);
              }
              errors++;
            }
            if (data17.evidenceRefs === undefined) {
              const err50 = {
                instancePath: instancePath + "/findings/" + i3,
                schemaPath: "#/properties/findings/items/required",
                keyword: "required",
                params: { missingProperty: "evidenceRefs" },
                message: "must have required property '" + "evidenceRefs" + "'",
              };
              if (vErrors === null) {
                vErrors = [err50];
              } else {
                vErrors.push(err50);
              }
              errors++;
            }
            for (const key2 in data17) {
              if (
                !(
                  key2 === "findingId" ||
                  key2 === "rule" ||
                  key2 === "effect" ||
                  key2 === "code" ||
                  key2 === "subjects" ||
                  key2 === "subjectCount" ||
                  key2 === "evidenceRefs"
                )
              ) {
                const err51 = {
                  instancePath: instancePath + "/findings/" + i3,
                  schemaPath: "#/properties/findings/items/additionalProperties",
                  keyword: "additionalProperties",
                  params: { additionalProperty: key2 },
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
            if (data17.findingId !== undefined) {
              let data18 = data17.findingId;
              if (typeof data18 === "string") {
                if (!pattern4.test(data18)) {
                  const err52 = {
                    instancePath: instancePath + "/findings/" + i3 + "/findingId",
                    schemaPath: "urn:factory:common:Id:1/pattern",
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
                  instancePath: instancePath + "/findings/" + i3 + "/findingId",
                  schemaPath: "urn:factory:common:Id:1/type",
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
            if (data17.rule !== undefined) {
              let data19 = data17.rule;
              if (typeof data19 === "string") {
                if (func2(data19) > 64) {
                  const err54 = {
                    instancePath: instancePath + "/findings/" + i3 + "/rule",
                    schemaPath: "#/properties/findings/items/properties/rule/maxLength",
                    keyword: "maxLength",
                    params: { limit: 64 },
                    message: "must NOT have more than 64 characters",
                  };
                  if (vErrors === null) {
                    vErrors = [err54];
                  } else {
                    vErrors.push(err54);
                  }
                  errors++;
                }
                if (func2(data19) < 1) {
                  const err55 = {
                    instancePath: instancePath + "/findings/" + i3 + "/rule",
                    schemaPath: "#/properties/findings/items/properties/rule/minLength",
                    keyword: "minLength",
                    params: { limit: 1 },
                    message: "must NOT have fewer than 1 characters",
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
                  instancePath: instancePath + "/findings/" + i3 + "/rule",
                  schemaPath: "#/properties/findings/items/properties/rule/type",
                  keyword: "type",
                  params: { type: "string" },
                  message: "must be string",
                };
                if (vErrors === null) {
                  vErrors = [err56];
                } else {
                  vErrors.push(err56);
                }
                errors++;
              }
            }
            if (data17.effect !== undefined) {
              let data20 = data17.effect;
              if (typeof data20 !== "string") {
                const err57 = {
                  instancePath: instancePath + "/findings/" + i3 + "/effect",
                  schemaPath: "#/properties/findings/items/properties/effect/type",
                  keyword: "type",
                  params: { type: "string" },
                  message: "must be string",
                };
                if (vErrors === null) {
                  vErrors = [err57];
                } else {
                  vErrors.push(err57);
                }
                errors++;
              }
              if (!(data20 === "blocks" || data20 === "asks_owner")) {
                const err58 = {
                  instancePath: instancePath + "/findings/" + i3 + "/effect",
                  schemaPath: "#/properties/findings/items/properties/effect/enum",
                  keyword: "enum",
                  params: { allowedValues: schema63.properties.findings.items.properties.effect.enum },
                  message: "must be equal to one of the allowed values",
                };
                if (vErrors === null) {
                  vErrors = [err58];
                } else {
                  vErrors.push(err58);
                }
                errors++;
              }
            }
            if (data17.code !== undefined) {
              let data21 = data17.code;
              if (typeof data21 === "string") {
                if (!pattern28.test(data21)) {
                  const err59 = {
                    instancePath: instancePath + "/findings/" + i3 + "/code",
                    schemaPath: "#/properties/findings/items/properties/code/pattern",
                    keyword: "pattern",
                    params: { pattern: "^[a-z][a-z0-9_]{0,63}$" },
                    message: 'must match pattern "' + "^[a-z][a-z0-9_]{0,63}$" + '"',
                  };
                  if (vErrors === null) {
                    vErrors = [err59];
                  } else {
                    vErrors.push(err59);
                  }
                  errors++;
                }
              } else {
                const err60 = {
                  instancePath: instancePath + "/findings/" + i3 + "/code",
                  schemaPath: "#/properties/findings/items/properties/code/type",
                  keyword: "type",
                  params: { type: "string" },
                  message: "must be string",
                };
                if (vErrors === null) {
                  vErrors = [err60];
                } else {
                  vErrors.push(err60);
                }
                errors++;
              }
            }
            if (data17.subjects !== undefined) {
              let data22 = data17.subjects;
              if (Array.isArray(data22)) {
                if (data22.length > 50) {
                  const err61 = {
                    instancePath: instancePath + "/findings/" + i3 + "/subjects",
                    schemaPath: "#/properties/findings/items/properties/subjects/maxItems",
                    keyword: "maxItems",
                    params: { limit: 50 },
                    message: "must NOT have more than 50 items",
                  };
                  if (vErrors === null) {
                    vErrors = [err61];
                  } else {
                    vErrors.push(err61);
                  }
                  errors++;
                }
                const len3 = data22.length;
                for (let i4 = 0; i4 < len3; i4++) {
                  let data23 = data22[i4];
                  if (typeof data23 === "string") {
                    if (func2(data23) < 1) {
                      const err62 = {
                        instancePath: instancePath + "/findings/" + i3 + "/subjects/" + i4,
                        schemaPath: "#/properties/findings/items/properties/subjects/items/minLength",
                        keyword: "minLength",
                        params: { limit: 1 },
                        message: "must NOT have fewer than 1 characters",
                      };
                      if (vErrors === null) {
                        vErrors = [err62];
                      } else {
                        vErrors.push(err62);
                      }
                      errors++;
                    }
                  } else {
                    const err63 = {
                      instancePath: instancePath + "/findings/" + i3 + "/subjects/" + i4,
                      schemaPath: "#/properties/findings/items/properties/subjects/items/type",
                      keyword: "type",
                      params: { type: "string" },
                      message: "must be string",
                    };
                    if (vErrors === null) {
                      vErrors = [err63];
                    } else {
                      vErrors.push(err63);
                    }
                    errors++;
                  }
                }
              } else {
                const err64 = {
                  instancePath: instancePath + "/findings/" + i3 + "/subjects",
                  schemaPath: "#/properties/findings/items/properties/subjects/type",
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
            if (data17.subjectCount !== undefined) {
              let data24 = data17.subjectCount;
              if (!(typeof data24 == "number" && !(data24 % 1) && !isNaN(data24) && isFinite(data24))) {
                const err65 = {
                  instancePath: instancePath + "/findings/" + i3 + "/subjectCount",
                  schemaPath: "#/properties/findings/items/properties/subjectCount/type",
                  keyword: "type",
                  params: { type: "integer" },
                  message: "must be integer",
                };
                if (vErrors === null) {
                  vErrors = [err65];
                } else {
                  vErrors.push(err65);
                }
                errors++;
              }
              if (typeof data24 == "number" && isFinite(data24)) {
                if (data24 > 9007199254740991 || isNaN(data24)) {
                  const err66 = {
                    instancePath: instancePath + "/findings/" + i3 + "/subjectCount",
                    schemaPath: "#/properties/findings/items/properties/subjectCount/maximum",
                    keyword: "maximum",
                    params: { comparison: "<=", limit: 9007199254740991 },
                    message: "must be <= 9007199254740991",
                  };
                  if (vErrors === null) {
                    vErrors = [err66];
                  } else {
                    vErrors.push(err66);
                  }
                  errors++;
                }
                if (data24 < 0 || isNaN(data24)) {
                  const err67 = {
                    instancePath: instancePath + "/findings/" + i3 + "/subjectCount",
                    schemaPath: "#/properties/findings/items/properties/subjectCount/minimum",
                    keyword: "minimum",
                    params: { comparison: ">=", limit: 0 },
                    message: "must be >= 0",
                  };
                  if (vErrors === null) {
                    vErrors = [err67];
                  } else {
                    vErrors.push(err67);
                  }
                  errors++;
                }
              }
            }
            if (data17.evidenceRefs !== undefined) {
              let data25 = data17.evidenceRefs;
              if (Array.isArray(data25)) {
                const len4 = data25.length;
                for (let i5 = 0; i5 < len4; i5++) {
                  let data26 = data25[i5];
                  if (typeof data26 === "string") {
                    if (!pattern4.test(data26)) {
                      const err68 = {
                        instancePath: instancePath + "/findings/" + i3 + "/evidenceRefs/" + i5,
                        schemaPath: "urn:factory:common:Id:1/pattern",
                        keyword: "pattern",
                        params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                        message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                      };
                      if (vErrors === null) {
                        vErrors = [err68];
                      } else {
                        vErrors.push(err68);
                      }
                      errors++;
                    }
                  } else {
                    const err69 = {
                      instancePath: instancePath + "/findings/" + i3 + "/evidenceRefs/" + i5,
                      schemaPath: "urn:factory:common:Id:1/type",
                      keyword: "type",
                      params: { type: "string" },
                      message: "must be string",
                    };
                    if (vErrors === null) {
                      vErrors = [err69];
                    } else {
                      vErrors.push(err69);
                    }
                    errors++;
                  }
                }
                let i6 = data25.length;
                let j1;
                if (i6 > 1) {
                  outer1: for (; i6--; ) {
                    for (j1 = i6; j1--; ) {
                      if (func0(data25[i6], data25[j1])) {
                        const err70 = {
                          instancePath: instancePath + "/findings/" + i3 + "/evidenceRefs",
                          schemaPath: "#/properties/findings/items/properties/evidenceRefs/uniqueItems",
                          keyword: "uniqueItems",
                          params: { i: i6, j: j1 },
                          message: "must NOT have duplicate items (items ## " + j1 + " and " + i6 + " are identical)",
                        };
                        if (vErrors === null) {
                          vErrors = [err70];
                        } else {
                          vErrors.push(err70);
                        }
                        errors++;
                        break outer1;
                      }
                    }
                  }
                }
              } else {
                const err71 = {
                  instancePath: instancePath + "/findings/" + i3 + "/evidenceRefs",
                  schemaPath: "#/properties/findings/items/properties/evidenceRefs/type",
                  keyword: "type",
                  params: { type: "array" },
                  message: "must be array",
                };
                if (vErrors === null) {
                  vErrors = [err71];
                } else {
                  vErrors.push(err71);
                }
                errors++;
              }
            }
          } else {
            const err72 = {
              instancePath: instancePath + "/findings/" + i3,
              schemaPath: "#/properties/findings/items/type",
              keyword: "type",
              params: { type: "object" },
              message: "must be object",
            };
            if (vErrors === null) {
              vErrors = [err72];
            } else {
              vErrors.push(err72);
            }
            errors++;
          }
        }
      } else {
        const err73 = {
          instancePath: instancePath + "/findings",
          schemaPath: "#/properties/findings/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err73];
        } else {
          vErrors.push(err73);
        }
        errors++;
      }
    }
    if (data.ci !== undefined) {
      let data27 = data.ci;
      if (typeof data27 !== "string") {
        const err74 = {
          instancePath: instancePath + "/ci",
          schemaPath: "#/properties/ci/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err74];
        } else {
          vErrors.push(err74);
        }
        errors++;
      }
      if (
        !(
          data27 === "green" ||
          data27 === "red" ||
          data27 === "running" ||
          data27 === "deferred" ||
          data27 === "missing"
        )
      ) {
        const err75 = {
          instancePath: instancePath + "/ci",
          schemaPath: "#/properties/ci/enum",
          keyword: "enum",
          params: { allowedValues: schema63.properties.ci.enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err75];
        } else {
          vErrors.push(err75);
        }
        errors++;
      }
    }
    if (data.verdict !== undefined) {
      let data28 = data.verdict;
      if (typeof data28 !== "string") {
        const err76 = {
          instancePath: instancePath + "/verdict",
          schemaPath: "#/properties/verdict/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err76];
        } else {
          vErrors.push(err76);
        }
        errors++;
      }
      if (!(data28 === "passed" || data28 === "failed" || data28 === "owner_required")) {
        const err77 = {
          instancePath: instancePath + "/verdict",
          schemaPath: "#/properties/verdict/enum",
          keyword: "enum",
          params: { allowedValues: schema63.properties.verdict.enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err77];
        } else {
          vErrors.push(err77);
        }
        errors++;
      }
    }
    if (data.triviallyRevertible !== undefined) {
      if (typeof data.triviallyRevertible !== "boolean") {
        const err78 = {
          instancePath: instancePath + "/triviallyRevertible",
          schemaPath: "#/properties/triviallyRevertible/type",
          keyword: "type",
          params: { type: "boolean" },
          message: "must be boolean",
        };
        if (vErrors === null) {
          vErrors = [err78];
        } else {
          vErrors.push(err78);
        }
        errors++;
      }
    }
    if (data.previousApprovalId !== undefined) {
      let data30 = data.previousApprovalId;
      if (typeof data30 === "string") {
        if (!pattern4.test(data30)) {
          const err79 = {
            instancePath: instancePath + "/previousApprovalId",
            schemaPath: "urn:factory:common:Id:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
            message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err79];
          } else {
            vErrors.push(err79);
          }
          errors++;
        }
      } else {
        const err80 = {
          instancePath: instancePath + "/previousApprovalId",
          schemaPath: "urn:factory:common:Id:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err80];
        } else {
          vErrors.push(err80);
        }
        errors++;
      }
    }
    if (data.approvalId !== undefined) {
      let data31 = data.approvalId;
      if (typeof data31 === "string") {
        if (!pattern4.test(data31)) {
          const err81 = {
            instancePath: instancePath + "/approvalId",
            schemaPath: "urn:factory:common:Id:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
            message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err81];
          } else {
            vErrors.push(err81);
          }
          errors++;
        }
      } else {
        const err82 = {
          instancePath: instancePath + "/approvalId",
          schemaPath: "urn:factory:common:Id:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err82];
        } else {
          vErrors.push(err82);
        }
        errors++;
      }
    }
    if (data.scopeDigest !== undefined) {
      let data32 = data.scopeDigest;
      if (typeof data32 === "string") {
        if (!pattern25.test(data32)) {
          const err83 = {
            instancePath: instancePath + "/scopeDigest",
            schemaPath: "urn:factory:common:Digest:1/pattern",
            keyword: "pattern",
            params: { pattern: "^sha256:[0-9a-f]{64}$" },
            message: 'must match pattern "' + "^sha256:[0-9a-f]{64}$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err83];
          } else {
            vErrors.push(err83);
          }
          errors++;
        }
      } else {
        const err84 = {
          instancePath: instancePath + "/scopeDigest",
          schemaPath: "urn:factory:common:Digest:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err84];
        } else {
          vErrors.push(err84);
        }
        errors++;
      }
    }
    if (data.labels !== undefined) {
      if (
        !validate25(data.labels, {
          instancePath: instancePath + "/labels",
          parentData: data,
          parentDataProperty: "labels",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate25.errors : vErrors.concat(validate25.errors);
        errors = vErrors.length;
      }
    }
  } else {
    const err85 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "object" },
      message: "must be object",
    };
    if (vErrors === null) {
      vErrors = [err85];
    } else {
      vErrors.push(err85);
    }
    errors++;
  }
  validate29.errors = vErrors;
  return errors === 0;
}
validate29.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateGateAssessmentInput = validate33;
const schema82 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:ship:GateAssessmentInput:1",
  title: "GateAssessmentInput",
  $comment: "lifecycle: draft. Final fields set by the ship gate; moves to published when reviewed.",
  description:
    "The input of gate.assess.v1: identifies the ship or deployment operation to assess. The gate loads all facts, evidence, labels, steers and policy itself rather than trusting caller-supplied references. A ship assessment names its item and traversal (rule gate-scope in src/rules-ship.ts).",
  type: "object",
  additionalProperties: false,
  required: ["gateKind", "scope", "operationKey"],
  properties: {
    gateKind: { type: "string", enum: ["ship", "deploy"] },
    scope: { $ref: "urn:factory:common:Scope:1" },
    operationKey: { $ref: "urn:factory:common:Id:1" },
    previousApprovalId: { $ref: "urn:factory:common:Id:1" },
  },
};
function validate33(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:ship:GateAssessmentInput:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate33.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (data && typeof data == "object" && !Array.isArray(data)) {
    if (data.gateKind === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "gateKind" },
        message: "must have required property '" + "gateKind" + "'",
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
    if (data.operationKey === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "operationKey" },
        message: "must have required property '" + "operationKey" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "gateKind" || key0 === "scope" || key0 === "operationKey" || key0 === "previousApprovalId")) {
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
    if (data.gateKind !== undefined) {
      let data0 = data.gateKind;
      if (typeof data0 !== "string") {
        const err4 = {
          instancePath: instancePath + "/gateKind",
          schemaPath: "#/properties/gateKind/type",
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
      if (!(data0 === "ship" || data0 === "deploy")) {
        const err5 = {
          instancePath: instancePath + "/gateKind",
          schemaPath: "#/properties/gateKind/enum",
          keyword: "enum",
          params: { allowedValues: schema82.properties.gateKind.enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err5];
        } else {
          vErrors.push(err5);
        }
        errors++;
      }
    }
    if (data.scope !== undefined) {
      if (
        !validate30(data.scope, {
          instancePath: instancePath + "/scope",
          parentData: data,
          parentDataProperty: "scope",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate30.errors : vErrors.concat(validate30.errors);
        errors = vErrors.length;
      }
    }
    if (data.operationKey !== undefined) {
      let data2 = data.operationKey;
      if (typeof data2 === "string") {
        if (!pattern4.test(data2)) {
          const err6 = {
            instancePath: instancePath + "/operationKey",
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
          instancePath: instancePath + "/operationKey",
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
    if (data.previousApprovalId !== undefined) {
      let data3 = data.previousApprovalId;
      if (typeof data3 === "string") {
        if (!pattern4.test(data3)) {
          const err8 = {
            instancePath: instancePath + "/previousApprovalId",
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
          instancePath: instancePath + "/previousApprovalId",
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
  validate33.errors = vErrors;
  return errors === 0;
}
validate33.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateGateOwnerReason = validate35;
const schema85 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:ship:GateOwnerReason:1",
  title: "GateOwnerReason",
  description: "Reason a ship or deployment gate requires an owner decision.",
  type: "string",
  enum: [
    "policy_always_ask",
    "auto_ship_unavailable",
    "tainted_change",
    "protected_path",
    "one_way_door",
    "steer_unresolved",
    "evidence_missing",
    "out_of_scope_justified",
    "abstention",
    "single_voter",
    "disagreement",
    "unfavourable",
  ],
};
function validate35(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:ship:GateOwnerReason:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate35.evaluated;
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
  if (
    !(
      data === "policy_always_ask" ||
      data === "auto_ship_unavailable" ||
      data === "tainted_change" ||
      data === "protected_path" ||
      data === "one_way_door" ||
      data === "steer_unresolved" ||
      data === "evidence_missing" ||
      data === "out_of_scope_justified" ||
      data === "abstention" ||
      data === "single_voter" ||
      data === "disagreement" ||
      data === "unfavourable"
    )
  ) {
    const err1 = {
      instancePath,
      schemaPath: "#/enum",
      keyword: "enum",
      params: { allowedValues: schema85.enum },
      message: "must be equal to one of the allowed values",
    };
    if (vErrors === null) {
      vErrors = [err1];
    } else {
      vErrors.push(err1);
    }
    errors++;
  }
  validate35.errors = vErrors;
  return errors === 0;
}
validate35.evaluated = { dynamicProps: false, dynamicItems: false };
export const validateGateReasonCode = validate36;
const schema86 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:ship:GateReasonCode:1",
  title: "GateReasonCode",
  description: "Reason a ship or deployment gate failed before requesting approval.",
  type: "string",
  enum: [
    "inputs_unbound",
    "unsupported_gate_kind",
    "merge_forbidden",
    "ci_failed",
    "head_moved",
    "validation_failed",
    "contract_unamended",
    "out_of_scope",
  ],
};
function validate36(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:ship:GateReasonCode:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate36.evaluated;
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
  if (
    !(
      data === "inputs_unbound" ||
      data === "unsupported_gate_kind" ||
      data === "merge_forbidden" ||
      data === "ci_failed" ||
      data === "head_moved" ||
      data === "validation_failed" ||
      data === "contract_unamended" ||
      data === "out_of_scope"
    )
  ) {
    const err1 = {
      instancePath,
      schemaPath: "#/enum",
      keyword: "enum",
      params: { allowedValues: schema86.enum },
      message: "must be equal to one of the allowed values",
    };
    if (vErrors === null) {
      vErrors = [err1];
    } else {
      vErrors.push(err1);
    }
    errors++;
  }
  validate36.errors = vErrors;
  return errors === 0;
}
validate36.evaluated = { dynamicProps: false, dynamicItems: false };
export const validateGateVerdict = validate37;
const schema87 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:ship:GateVerdict:1",
  title: "GateVerdict",
  $comment: "lifecycle: draft. Final fields set by the ship gate; moves to published when reviewed.",
  description:
    "The result of gate.assess.v1: the gate passed, failed with a reason code, or requires an owner decision with every reason that fired and the complete approval scope (rule gate-approval-bound in src/rules-ship.ts).",
  type: "object",
  discriminator: { propertyName: "variant" },
  oneOf: [
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "assessmentRef"],
      properties: {
        variant: { const: "passed" },
        assessmentRef: { $ref: "urn:factory:common:Id:1" },
        ballotSetRef: { $ref: "urn:factory:common:Id:1" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "assessmentRef", "reasonCode"],
      properties: {
        variant: { const: "failed" },
        assessmentRef: { $ref: "urn:factory:common:Id:1" },
        reasonCode: { $ref: "urn:factory:ship:GateReasonCode:1" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "assessmentRef", "reasons", "approvalScope"],
      properties: {
        variant: { const: "owner_required" },
        assessmentRef: { $ref: "urn:factory:common:Id:1" },
        reasons: {
          type: "array",
          minItems: 1,
          uniqueItems: true,
          "x-factory-set": true,
          items: { $ref: "urn:factory:ship:GateOwnerReason:1" },
        },
        approvalScope: { $ref: "urn:factory:security:ApprovalScope:1" },
      },
    },
  ],
};
const schema94 = {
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
const schema103 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:Instant:1",
  title: "Instant",
  description:
    "A UTC instant in its one spelling, exactly what Date.prototype.toISOString produces. The wire form is this string, not the kernel Instant (epoch milliseconds).",
  type: "string",
  format: "date-time",
  pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$",
};
const pattern60 = new RegExp("^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$", "u");
const schema96 = {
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
function validate39(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:common:ActorRef:1" */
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
          params: { allowedValues: schema96.properties.kind.enum },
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
  validate39.errors = vErrors;
  return errors === 0;
}
validate39.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
const schema106 = {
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
const schema110 = {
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
function validate42(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:security:StepTarget:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate42.evaluated;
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
        if (func2(data1) < 1) {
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
        if (func2(data2) < 1) {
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
  validate42.errors = vErrors;
  return errors === 0;
}
validate42.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
const schema115 = {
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
const pattern71 = new RegExp(
  "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)[\\s\\S]*$",
  "u",
);
function validate44(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:security:DeterministicCondition:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate44.evaluated;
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
          if (!pattern71.test(key1)) {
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
          if (pattern71.test(key2)) {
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
  validate44.errors = vErrors;
  return errors === 0;
}
validate44.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
function validate41(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:security:ApprovalStepScope:1" */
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
      if (!func1.call(schema106.properties, key0)) {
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
        !validate42(data.targetRef, {
          instancePath: instancePath + "/targetRef",
          parentData: data,
          parentDataProperty: "targetRef",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate42.errors : vErrors.concat(validate42.errors);
        errors = vErrors.length;
      }
    }
    if (data.audience !== undefined) {
      let data4 = data.audience;
      if (typeof data4 === "string") {
        if (!pattern25.test(data4)) {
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
        if (!pattern25.test(data5)) {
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
        if (func2(data6) < 1) {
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
        if (!pattern25.test(data7)) {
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
            !validate44(data8[i0], {
              instancePath: instancePath + "/conditions/" + i0,
              parentData: data8,
              parentDataProperty: i0,
              rootData,
              dynamicAnchors,
            })
          ) {
            vErrors = vErrors === null ? validate44.errors : vErrors.concat(validate44.errors);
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
        if (!pattern25.test(data11)) {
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
  validate41.errors = vErrors;
  return errors === 0;
}
validate41.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
const formats0 = req2["date-time"];
function validate38(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:security:ApprovalScope:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate38.evaluated;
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
      if (!func1.call(schema94.properties, key0)) {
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
          params: { allowedValues: schema94.properties.kind.enum },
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
          params: { allowedValues: schema94.properties.actionKind.enum },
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
        !validate39(data.actorRef, {
          instancePath: instancePath + "/actorRef",
          parentData: data,
          parentDataProperty: "actorRef",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate39.errors : vErrors.concat(validate39.errors);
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
        if (!pattern60.test(data6)) {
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
          params: { allowedValues: schema94.properties.riskTier.enum },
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
        if (!pattern25.test(data10)) {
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
            !validate41(data11[i2], {
              instancePath: instancePath + "/steps/" + i2,
              parentData: data11,
              parentDataProperty: i2,
              rootData,
              dynamicAnchors,
            })
          ) {
            vErrors = vErrors === null ? validate41.errors : vErrors.concat(validate41.errors);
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
        if (!pattern25.test(data13)) {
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
  validate38.errors = vErrors;
  return errors === 0;
}
validate38.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
function validate37(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:ship:GateVerdict:1" */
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
    const tag0 = data.variant;
    if (typeof tag0 == "string") {
      if (tag0 === "passed") {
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
          if (data.assessmentRef === undefined) {
            const err1 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "assessmentRef" },
              message: "must have required property '" + "assessmentRef" + "'",
            };
            if (vErrors === null) {
              vErrors = [err1];
            } else {
              vErrors.push(err1);
            }
            errors++;
          }
          for (const key0 in data) {
            if (!(key0 === "variant" || key0 === "assessmentRef" || key0 === "ballotSetRef")) {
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
            if ("passed" !== data.variant) {
              const err3 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/0/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "passed" },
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
          if (data.assessmentRef !== undefined) {
            let data1 = data.assessmentRef;
            if (typeof data1 === "string") {
              if (!pattern4.test(data1)) {
                const err4 = {
                  instancePath: instancePath + "/assessmentRef",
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
                instancePath: instancePath + "/assessmentRef",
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
          if (data.ballotSetRef !== undefined) {
            let data2 = data.ballotSetRef;
            if (typeof data2 === "string") {
              if (!pattern4.test(data2)) {
                const err6 = {
                  instancePath: instancePath + "/ballotSetRef",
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
                instancePath: instancePath + "/ballotSetRef",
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
        } else {
          const err8 = {
            instancePath,
            schemaPath: "#/oneOf/0/type",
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
        var props0 = true;
      } else if (tag0 === "failed") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.variant === undefined) {
            const err9 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "variant" },
              message: "must have required property '" + "variant" + "'",
            };
            if (vErrors === null) {
              vErrors = [err9];
            } else {
              vErrors.push(err9);
            }
            errors++;
          }
          if (data.assessmentRef === undefined) {
            const err10 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "assessmentRef" },
              message: "must have required property '" + "assessmentRef" + "'",
            };
            if (vErrors === null) {
              vErrors = [err10];
            } else {
              vErrors.push(err10);
            }
            errors++;
          }
          if (data.reasonCode === undefined) {
            const err11 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "reasonCode" },
              message: "must have required property '" + "reasonCode" + "'",
            };
            if (vErrors === null) {
              vErrors = [err11];
            } else {
              vErrors.push(err11);
            }
            errors++;
          }
          for (const key1 in data) {
            if (!(key1 === "variant" || key1 === "assessmentRef" || key1 === "reasonCode")) {
              const err12 = {
                instancePath,
                schemaPath: "#/oneOf/1/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key1 },
                message: "must NOT have additional properties",
              };
              if (vErrors === null) {
                vErrors = [err12];
              } else {
                vErrors.push(err12);
              }
              errors++;
            }
          }
          if (data.variant !== undefined) {
            if ("failed" !== data.variant) {
              const err13 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/1/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "failed" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err13];
              } else {
                vErrors.push(err13);
              }
              errors++;
            }
          }
          if (data.assessmentRef !== undefined) {
            let data4 = data.assessmentRef;
            if (typeof data4 === "string") {
              if (!pattern4.test(data4)) {
                const err14 = {
                  instancePath: instancePath + "/assessmentRef",
                  schemaPath: "urn:factory:common:Id:1/pattern",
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
                instancePath: instancePath + "/assessmentRef",
                schemaPath: "urn:factory:common:Id:1/type",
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
          if (data.reasonCode !== undefined) {
            let data5 = data.reasonCode;
            if (typeof data5 !== "string") {
              const err16 = {
                instancePath: instancePath + "/reasonCode",
                schemaPath: "urn:factory:ship:GateReasonCode:1/type",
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
            if (
              !(
                data5 === "inputs_unbound" ||
                data5 === "unsupported_gate_kind" ||
                data5 === "merge_forbidden" ||
                data5 === "ci_failed" ||
                data5 === "head_moved" ||
                data5 === "validation_failed" ||
                data5 === "contract_unamended" ||
                data5 === "out_of_scope"
              )
            ) {
              const err17 = {
                instancePath: instancePath + "/reasonCode",
                schemaPath: "urn:factory:ship:GateReasonCode:1/enum",
                keyword: "enum",
                params: { allowedValues: schema86.enum },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err17];
              } else {
                vErrors.push(err17);
              }
              errors++;
            }
          }
        } else {
          const err18 = {
            instancePath,
            schemaPath: "#/oneOf/1/type",
            keyword: "type",
            params: { type: "object" },
            message: "must be object",
          };
          if (vErrors === null) {
            vErrors = [err18];
          } else {
            vErrors.push(err18);
          }
          errors++;
        }
        if (props0 !== true) {
          props0 = true;
        }
      } else if (tag0 === "owner_required") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.variant === undefined) {
            const err19 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "variant" },
              message: "must have required property '" + "variant" + "'",
            };
            if (vErrors === null) {
              vErrors = [err19];
            } else {
              vErrors.push(err19);
            }
            errors++;
          }
          if (data.assessmentRef === undefined) {
            const err20 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "assessmentRef" },
              message: "must have required property '" + "assessmentRef" + "'",
            };
            if (vErrors === null) {
              vErrors = [err20];
            } else {
              vErrors.push(err20);
            }
            errors++;
          }
          if (data.reasons === undefined) {
            const err21 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "reasons" },
              message: "must have required property '" + "reasons" + "'",
            };
            if (vErrors === null) {
              vErrors = [err21];
            } else {
              vErrors.push(err21);
            }
            errors++;
          }
          if (data.approvalScope === undefined) {
            const err22 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "approvalScope" },
              message: "must have required property '" + "approvalScope" + "'",
            };
            if (vErrors === null) {
              vErrors = [err22];
            } else {
              vErrors.push(err22);
            }
            errors++;
          }
          for (const key2 in data) {
            if (!(key2 === "variant" || key2 === "assessmentRef" || key2 === "reasons" || key2 === "approvalScope")) {
              const err23 = {
                instancePath,
                schemaPath: "#/oneOf/2/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key2 },
                message: "must NOT have additional properties",
              };
              if (vErrors === null) {
                vErrors = [err23];
              } else {
                vErrors.push(err23);
              }
              errors++;
            }
          }
          if (data.variant !== undefined) {
            if ("owner_required" !== data.variant) {
              const err24 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/2/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "owner_required" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err24];
              } else {
                vErrors.push(err24);
              }
              errors++;
            }
          }
          if (data.assessmentRef !== undefined) {
            let data7 = data.assessmentRef;
            if (typeof data7 === "string") {
              if (!pattern4.test(data7)) {
                const err25 = {
                  instancePath: instancePath + "/assessmentRef",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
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
                instancePath: instancePath + "/assessmentRef",
                schemaPath: "urn:factory:common:Id:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err26];
              } else {
                vErrors.push(err26);
              }
              errors++;
            }
          }
          if (data.reasons !== undefined) {
            let data8 = data.reasons;
            if (Array.isArray(data8)) {
              if (data8.length < 1) {
                const err27 = {
                  instancePath: instancePath + "/reasons",
                  schemaPath: "#/oneOf/2/properties/reasons/minItems",
                  keyword: "minItems",
                  params: { limit: 1 },
                  message: "must NOT have fewer than 1 items",
                };
                if (vErrors === null) {
                  vErrors = [err27];
                } else {
                  vErrors.push(err27);
                }
                errors++;
              }
              const len0 = data8.length;
              for (let i0 = 0; i0 < len0; i0++) {
                let data9 = data8[i0];
                if (typeof data9 !== "string") {
                  const err28 = {
                    instancePath: instancePath + "/reasons/" + i0,
                    schemaPath: "urn:factory:ship:GateOwnerReason:1/type",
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
                if (
                  !(
                    data9 === "policy_always_ask" ||
                    data9 === "auto_ship_unavailable" ||
                    data9 === "tainted_change" ||
                    data9 === "protected_path" ||
                    data9 === "one_way_door" ||
                    data9 === "steer_unresolved" ||
                    data9 === "evidence_missing" ||
                    data9 === "out_of_scope_justified" ||
                    data9 === "abstention" ||
                    data9 === "single_voter" ||
                    data9 === "disagreement" ||
                    data9 === "unfavourable"
                  )
                ) {
                  const err29 = {
                    instancePath: instancePath + "/reasons/" + i0,
                    schemaPath: "urn:factory:ship:GateOwnerReason:1/enum",
                    keyword: "enum",
                    params: { allowedValues: schema85.enum },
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
              let i1 = data8.length;
              let j0;
              if (i1 > 1) {
                outer0: for (; i1--; ) {
                  for (j0 = i1; j0--; ) {
                    if (func0(data8[i1], data8[j0])) {
                      const err30 = {
                        instancePath: instancePath + "/reasons",
                        schemaPath: "#/oneOf/2/properties/reasons/uniqueItems",
                        keyword: "uniqueItems",
                        params: { i: i1, j: j0 },
                        message: "must NOT have duplicate items (items ## " + j0 + " and " + i1 + " are identical)",
                      };
                      if (vErrors === null) {
                        vErrors = [err30];
                      } else {
                        vErrors.push(err30);
                      }
                      errors++;
                      break outer0;
                    }
                  }
                }
              }
            } else {
              const err31 = {
                instancePath: instancePath + "/reasons",
                schemaPath: "#/oneOf/2/properties/reasons/type",
                keyword: "type",
                params: { type: "array" },
                message: "must be array",
              };
              if (vErrors === null) {
                vErrors = [err31];
              } else {
                vErrors.push(err31);
              }
              errors++;
            }
          }
          if (data.approvalScope !== undefined) {
            if (
              !validate38(data.approvalScope, {
                instancePath: instancePath + "/approvalScope",
                parentData: data,
                parentDataProperty: "approvalScope",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate38.errors : vErrors.concat(validate38.errors);
              errors = vErrors.length;
            }
          }
        } else {
          const err32 = {
            instancePath,
            schemaPath: "#/oneOf/2/type",
            keyword: "type",
            params: { type: "object" },
            message: "must be object",
          };
          if (vErrors === null) {
            vErrors = [err32];
          } else {
            vErrors.push(err32);
          }
          errors++;
        }
        if (props0 !== true) {
          props0 = true;
        }
      } else {
        const err33 = {
          instancePath,
          schemaPath: "#/discriminator",
          keyword: "discriminator",
          params: { error: "mapping", tag: "variant", tagValue: tag0 },
          message: 'value of tag "variant" must be in oneOf',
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
        instancePath,
        schemaPath: "#/discriminator",
        keyword: "discriminator",
        params: { error: "tag", tag: "variant", tagValue: tag0 },
        message: 'tag "variant" must be string',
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
      instancePath,
      schemaPath: "#/type",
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
  validate37.errors = vErrors;
  evaluated0.props = props0;
  return errors === 0;
}
validate37.evaluated = { dynamicProps: true, dynamicItems: false };
export const validateMainVerification = validate48;
const schema119 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:ship:MainVerification:1",
  title: "MainVerification",
  $comment: "lifecycle: draft.",
  type: "object",
  discriminator: { propertyName: "variant" },
  oneOf: [
    {
      type: "object",
      additionalProperties: false,
      required: ["variant"],
      properties: { variant: { const: "passed" } },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "check"],
      properties: {
        variant: { const: "failed" },
        check: { type: "string", pattern: "^[A-Za-z0-9._~-]{1,119}$" },
        cause: { type: "string", enum: ["caused_here", "broken_before", "maybe_chance", "unknown"] },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant"],
      properties: { variant: { const: "pending" } },
    },
    { type: "object", additionalProperties: false, required: ["variant"], properties: { variant: { const: "none" } } },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant"],
      properties: { variant: { const: "unavailable" } },
    },
  ],
};
const pattern75 = new RegExp("^[A-Za-z0-9._~-]{1,119}$", "u");
function validate48(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:ship:MainVerification:1" */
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
      if (tag0 === "passed") {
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
          for (const key0 in data) {
            if (!(key0 === "variant")) {
              const err1 = {
                instancePath,
                schemaPath: "#/oneOf/0/additionalProperties",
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
            if ("passed" !== data.variant) {
              const err2 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/0/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "passed" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err2];
              } else {
                vErrors.push(err2);
              }
              errors++;
            }
          }
        } else {
          const err3 = {
            instancePath,
            schemaPath: "#/oneOf/0/type",
            keyword: "type",
            params: { type: "object" },
            message: "must be object",
          };
          if (vErrors === null) {
            vErrors = [err3];
          } else {
            vErrors.push(err3);
          }
          errors++;
        }
        var props0 = true;
      } else if (tag0 === "failed") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.variant === undefined) {
            const err4 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "variant" },
              message: "must have required property '" + "variant" + "'",
            };
            if (vErrors === null) {
              vErrors = [err4];
            } else {
              vErrors.push(err4);
            }
            errors++;
          }
          if (data.check === undefined) {
            const err5 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "check" },
              message: "must have required property '" + "check" + "'",
            };
            if (vErrors === null) {
              vErrors = [err5];
            } else {
              vErrors.push(err5);
            }
            errors++;
          }
          for (const key1 in data) {
            if (!(key1 === "variant" || key1 === "check" || key1 === "cause")) {
              const err6 = {
                instancePath,
                schemaPath: "#/oneOf/1/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key1 },
                message: "must NOT have additional properties",
              };
              if (vErrors === null) {
                vErrors = [err6];
              } else {
                vErrors.push(err6);
              }
              errors++;
            }
          }
          if (data.variant !== undefined) {
            if ("failed" !== data.variant) {
              const err7 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/1/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "failed" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err7];
              } else {
                vErrors.push(err7);
              }
              errors++;
            }
          }
          if (data.check !== undefined) {
            let data2 = data.check;
            if (typeof data2 === "string") {
              if (!pattern75.test(data2)) {
                const err8 = {
                  instancePath: instancePath + "/check",
                  schemaPath: "#/oneOf/1/properties/check/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9._~-]{1,119}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9._~-]{1,119}$" + '"',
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
                instancePath: instancePath + "/check",
                schemaPath: "#/oneOf/1/properties/check/type",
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
          if (data.cause !== undefined) {
            let data3 = data.cause;
            if (typeof data3 !== "string") {
              const err10 = {
                instancePath: instancePath + "/cause",
                schemaPath: "#/oneOf/1/properties/cause/type",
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
            if (
              !(data3 === "caused_here" || data3 === "broken_before" || data3 === "maybe_chance" || data3 === "unknown")
            ) {
              const err11 = {
                instancePath: instancePath + "/cause",
                schemaPath: "#/oneOf/1/properties/cause/enum",
                keyword: "enum",
                params: { allowedValues: schema119.oneOf[1].properties.cause.enum },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err11];
              } else {
                vErrors.push(err11);
              }
              errors++;
            }
          }
        } else {
          const err12 = {
            instancePath,
            schemaPath: "#/oneOf/1/type",
            keyword: "type",
            params: { type: "object" },
            message: "must be object",
          };
          if (vErrors === null) {
            vErrors = [err12];
          } else {
            vErrors.push(err12);
          }
          errors++;
        }
        if (props0 !== true) {
          props0 = true;
        }
      } else if (tag0 === "pending") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.variant === undefined) {
            const err13 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "variant" },
              message: "must have required property '" + "variant" + "'",
            };
            if (vErrors === null) {
              vErrors = [err13];
            } else {
              vErrors.push(err13);
            }
            errors++;
          }
          for (const key2 in data) {
            if (!(key2 === "variant")) {
              const err14 = {
                instancePath,
                schemaPath: "#/oneOf/2/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key2 },
                message: "must NOT have additional properties",
              };
              if (vErrors === null) {
                vErrors = [err14];
              } else {
                vErrors.push(err14);
              }
              errors++;
            }
          }
          if (data.variant !== undefined) {
            if ("pending" !== data.variant) {
              const err15 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/2/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "pending" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err15];
              } else {
                vErrors.push(err15);
              }
              errors++;
            }
          }
        } else {
          const err16 = {
            instancePath,
            schemaPath: "#/oneOf/2/type",
            keyword: "type",
            params: { type: "object" },
            message: "must be object",
          };
          if (vErrors === null) {
            vErrors = [err16];
          } else {
            vErrors.push(err16);
          }
          errors++;
        }
        if (props0 !== true) {
          props0 = true;
        }
      } else if (tag0 === "none") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.variant === undefined) {
            const err17 = {
              instancePath,
              schemaPath: "#/oneOf/3/required",
              keyword: "required",
              params: { missingProperty: "variant" },
              message: "must have required property '" + "variant" + "'",
            };
            if (vErrors === null) {
              vErrors = [err17];
            } else {
              vErrors.push(err17);
            }
            errors++;
          }
          for (const key3 in data) {
            if (!(key3 === "variant")) {
              const err18 = {
                instancePath,
                schemaPath: "#/oneOf/3/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key3 },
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
            if ("none" !== data.variant) {
              const err19 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/3/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "none" },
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
        } else {
          const err20 = {
            instancePath,
            schemaPath: "#/oneOf/3/type",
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
        if (props0 !== true) {
          props0 = true;
        }
      } else if (tag0 === "unavailable") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.variant === undefined) {
            const err21 = {
              instancePath,
              schemaPath: "#/oneOf/4/required",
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
          for (const key4 in data) {
            if (!(key4 === "variant")) {
              const err22 = {
                instancePath,
                schemaPath: "#/oneOf/4/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key4 },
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
          if (data.variant !== undefined) {
            if ("unavailable" !== data.variant) {
              const err23 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/4/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "unavailable" },
                message: "must be equal to constant",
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
            schemaPath: "#/oneOf/4/type",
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
  validate48.errors = vErrors;
  evaluated0.props = props0;
  return errors === 0;
}
validate48.evaluated = { dynamicProps: true, dynamicItems: false };
export const validateMainVerificationRequest = validate49;
const schema120 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:ship:MainVerificationRequest:1",
  title: "MainVerificationRequest",
  $comment: "lifecycle: draft.",
  type: "object",
  additionalProperties: false,
  required: ["projectId", "itemId", "traversalId", "revisionRef"],
  properties: {
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    itemId: { $ref: "urn:factory:common:ItemId:1" },
    traversalId: { $ref: "urn:factory:common:Id:1" },
    revisionRef: { $ref: "urn:factory:common:Id:1" },
  },
};
function validate49(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:ship:MainVerificationRequest:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate49.evaluated;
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
    if (data.itemId === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "itemId" },
        message: "must have required property '" + "itemId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.traversalId === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "traversalId" },
        message: "must have required property '" + "traversalId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.revisionRef === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "revisionRef" },
        message: "must have required property '" + "revisionRef" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "projectId" || key0 === "itemId" || key0 === "traversalId" || key0 === "revisionRef")) {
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
    if (data.itemId !== undefined) {
      let data1 = data.itemId;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
          const err7 = {
            instancePath: instancePath + "/itemId",
            schemaPath: "urn:factory:common:ItemId:1/pattern",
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
          instancePath: instancePath + "/itemId",
          schemaPath: "urn:factory:common:ItemId:1/type",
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
    if (data.traversalId !== undefined) {
      let data2 = data.traversalId;
      if (typeof data2 === "string") {
        if (!pattern4.test(data2)) {
          const err9 = {
            instancePath: instancePath + "/traversalId",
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
          instancePath: instancePath + "/traversalId",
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
    if (data.revisionRef !== undefined) {
      let data3 = data.revisionRef;
      if (typeof data3 === "string") {
        if (!pattern4.test(data3)) {
          const err11 = {
            instancePath: instancePath + "/revisionRef",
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
          instancePath: instancePath + "/revisionRef",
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
  validate49.errors = vErrors;
  return errors === 0;
}
validate49.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validatePrObservation = validate50;
const schema125 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:ship:PrObservation:1",
  title: "PrObservation",
  $comment: "lifecycle: draft.",
  description: "The first successful observation under the request ID. An unavailable answer leaves the ID free.",
  type: "object",
  discriminator: { propertyName: "variant" },
  oneOf: [
    {
      type: "object",
      additionalProperties: false,
      required: [
        "variant",
        "observationId",
        "observedAt",
        "operationId",
        "prNumber",
        "publishedRevision",
        "headRevision",
        "baseBranch",
        "targetBranch",
        "status",
      ],
      properties: {
        variant: { const: "observed" },
        observationId: { $ref: "urn:factory:common:Id:1" },
        observedAt: { $ref: "urn:factory:common:Instant:1" },
        operationId: { $ref: "urn:factory:common:Id:1" },
        prNumber: { type: "integer", minimum: 1, maximum: 9007199254740991 },
        publishedRevision: { type: "string", pattern: "^([0-9a-f]{40}|[0-9a-f]{64})$" },
        headRevision: { type: "string", pattern: "^([0-9a-f]{40}|[0-9a-f]{64})$" },
        baseBranch: { description: "Where the approved publication goes.", type: "string", minLength: 1 },
        targetBranch: {
          description: "Where the pull request goes now. Another branch than baseBranch was never approved.",
          type: "string",
          minLength: 1,
        },
        status: {
          type: "object",
          discriminator: { propertyName: "variant" },
          oneOf: [
            {
              type: "object",
              additionalProperties: false,
              required: ["variant", "mergeability", "review", "checks", "baseRevision", "requiresUpToDate", "route"],
              properties: {
                variant: { const: "open" },
                mergeability: { type: "string", enum: ["mergeable", "conflict", "behind", "blocked", "calculating"] },
                review: { type: "string", enum: ["enough", "missing", "changes_requested", "unknown"] },
                checks: { type: "string", enum: ["passed", "failed", "running", "none", "unknown"] },
                awaited: { $ref: "urn:factory:common:Id:1" },
                baseRevision: { type: ["string", "null"], pattern: "^([0-9a-f]{40}|[0-9a-f]{64})$" },
                requiresUpToDate: { enum: [true, false, "unknown"] },
                route: { type: "string", enum: ["direct", "queue", "external", "unknown"] },
              },
            },
            {
              type: "object",
              additionalProperties: false,
              required: ["variant"],
              properties: { variant: { const: "closed" } },
            },
            {
              type: "object",
              additionalProperties: false,
              required: ["variant", "mergedRevision"],
              properties: {
                variant: { const: "merged" },
                mergedRevision: { type: "string", pattern: "^([0-9a-f]{40}|[0-9a-f]{64})$" },
              },
            },
          ],
        },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "reason"],
      properties: {
        variant: { const: "unavailable" },
        reason: { type: "string", enum: ["host_unreadable", "access_withdrawn"] },
      },
    },
  ],
};
const pattern83 = new RegExp("^([0-9a-f]{40}|[0-9a-f]{64})$", "u");
function validate50(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:ship:PrObservation:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate50.evaluated;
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
          if (data.observationId === undefined) {
            const err1 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "observationId" },
              message: "must have required property '" + "observationId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err1];
            } else {
              vErrors.push(err1);
            }
            errors++;
          }
          if (data.observedAt === undefined) {
            const err2 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "observedAt" },
              message: "must have required property '" + "observedAt" + "'",
            };
            if (vErrors === null) {
              vErrors = [err2];
            } else {
              vErrors.push(err2);
            }
            errors++;
          }
          if (data.operationId === undefined) {
            const err3 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "operationId" },
              message: "must have required property '" + "operationId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err3];
            } else {
              vErrors.push(err3);
            }
            errors++;
          }
          if (data.prNumber === undefined) {
            const err4 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "prNumber" },
              message: "must have required property '" + "prNumber" + "'",
            };
            if (vErrors === null) {
              vErrors = [err4];
            } else {
              vErrors.push(err4);
            }
            errors++;
          }
          if (data.publishedRevision === undefined) {
            const err5 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "publishedRevision" },
              message: "must have required property '" + "publishedRevision" + "'",
            };
            if (vErrors === null) {
              vErrors = [err5];
            } else {
              vErrors.push(err5);
            }
            errors++;
          }
          if (data.headRevision === undefined) {
            const err6 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "headRevision" },
              message: "must have required property '" + "headRevision" + "'",
            };
            if (vErrors === null) {
              vErrors = [err6];
            } else {
              vErrors.push(err6);
            }
            errors++;
          }
          if (data.baseBranch === undefined) {
            const err7 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "baseBranch" },
              message: "must have required property '" + "baseBranch" + "'",
            };
            if (vErrors === null) {
              vErrors = [err7];
            } else {
              vErrors.push(err7);
            }
            errors++;
          }
          if (data.targetBranch === undefined) {
            const err8 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "targetBranch" },
              message: "must have required property '" + "targetBranch" + "'",
            };
            if (vErrors === null) {
              vErrors = [err8];
            } else {
              vErrors.push(err8);
            }
            errors++;
          }
          if (data.status === undefined) {
            const err9 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "status" },
              message: "must have required property '" + "status" + "'",
            };
            if (vErrors === null) {
              vErrors = [err9];
            } else {
              vErrors.push(err9);
            }
            errors++;
          }
          for (const key0 in data) {
            if (!func1.call(schema125.oneOf[0].properties, key0)) {
              const err10 = {
                instancePath,
                schemaPath: "#/oneOf/0/additionalProperties",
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
          if (data.variant !== undefined) {
            if ("observed" !== data.variant) {
              const err11 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/0/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "observed" },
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
          if (data.observationId !== undefined) {
            let data1 = data.observationId;
            if (typeof data1 === "string") {
              if (!pattern4.test(data1)) {
                const err12 = {
                  instancePath: instancePath + "/observationId",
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
                instancePath: instancePath + "/observationId",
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
            let data2 = data.observedAt;
            if (typeof data2 === "string") {
              if (!pattern60.test(data2)) {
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
              if (!formats0(data2)) {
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
          if (data.operationId !== undefined) {
            let data3 = data.operationId;
            if (typeof data3 === "string") {
              if (!pattern4.test(data3)) {
                const err17 = {
                  instancePath: instancePath + "/operationId",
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
                instancePath: instancePath + "/operationId",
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
          if (data.prNumber !== undefined) {
            let data4 = data.prNumber;
            if (!(typeof data4 == "number" && !(data4 % 1) && !isNaN(data4) && isFinite(data4))) {
              const err19 = {
                instancePath: instancePath + "/prNumber",
                schemaPath: "#/oneOf/0/properties/prNumber/type",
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
            if (typeof data4 == "number" && isFinite(data4)) {
              if (data4 > 9007199254740991 || isNaN(data4)) {
                const err20 = {
                  instancePath: instancePath + "/prNumber",
                  schemaPath: "#/oneOf/0/properties/prNumber/maximum",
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
              if (data4 < 1 || isNaN(data4)) {
                const err21 = {
                  instancePath: instancePath + "/prNumber",
                  schemaPath: "#/oneOf/0/properties/prNumber/minimum",
                  keyword: "minimum",
                  params: { comparison: ">=", limit: 1 },
                  message: "must be >= 1",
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
          if (data.publishedRevision !== undefined) {
            let data5 = data.publishedRevision;
            if (typeof data5 === "string") {
              if (!pattern83.test(data5)) {
                const err22 = {
                  instancePath: instancePath + "/publishedRevision",
                  schemaPath: "#/oneOf/0/properties/publishedRevision/pattern",
                  keyword: "pattern",
                  params: { pattern: "^([0-9a-f]{40}|[0-9a-f]{64})$" },
                  message: 'must match pattern "' + "^([0-9a-f]{40}|[0-9a-f]{64})$" + '"',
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
                instancePath: instancePath + "/publishedRevision",
                schemaPath: "#/oneOf/0/properties/publishedRevision/type",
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
          if (data.headRevision !== undefined) {
            let data6 = data.headRevision;
            if (typeof data6 === "string") {
              if (!pattern83.test(data6)) {
                const err24 = {
                  instancePath: instancePath + "/headRevision",
                  schemaPath: "#/oneOf/0/properties/headRevision/pattern",
                  keyword: "pattern",
                  params: { pattern: "^([0-9a-f]{40}|[0-9a-f]{64})$" },
                  message: 'must match pattern "' + "^([0-9a-f]{40}|[0-9a-f]{64})$" + '"',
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
                instancePath: instancePath + "/headRevision",
                schemaPath: "#/oneOf/0/properties/headRevision/type",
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
          if (data.baseBranch !== undefined) {
            let data7 = data.baseBranch;
            if (typeof data7 === "string") {
              if (func2(data7) < 1) {
                const err26 = {
                  instancePath: instancePath + "/baseBranch",
                  schemaPath: "#/oneOf/0/properties/baseBranch/minLength",
                  keyword: "minLength",
                  params: { limit: 1 },
                  message: "must NOT have fewer than 1 characters",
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
                instancePath: instancePath + "/baseBranch",
                schemaPath: "#/oneOf/0/properties/baseBranch/type",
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
          if (data.targetBranch !== undefined) {
            let data8 = data.targetBranch;
            if (typeof data8 === "string") {
              if (func2(data8) < 1) {
                const err28 = {
                  instancePath: instancePath + "/targetBranch",
                  schemaPath: "#/oneOf/0/properties/targetBranch/minLength",
                  keyword: "minLength",
                  params: { limit: 1 },
                  message: "must NOT have fewer than 1 characters",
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
                instancePath: instancePath + "/targetBranch",
                schemaPath: "#/oneOf/0/properties/targetBranch/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err29];
              } else {
                vErrors.push(err29);
              }
              errors++;
            }
          }
          if (data.status !== undefined) {
            let data9 = data.status;
            if (data9 && typeof data9 == "object" && !Array.isArray(data9)) {
              const tag1 = data9.variant;
              if (typeof tag1 == "string") {
                if (tag1 === "open") {
                  if (data9 && typeof data9 == "object" && !Array.isArray(data9)) {
                    if (data9.variant === undefined) {
                      const err30 = {
                        instancePath: instancePath + "/status",
                        schemaPath: "#/oneOf/0/properties/status/oneOf/0/required",
                        keyword: "required",
                        params: { missingProperty: "variant" },
                        message: "must have required property '" + "variant" + "'",
                      };
                      if (vErrors === null) {
                        vErrors = [err30];
                      } else {
                        vErrors.push(err30);
                      }
                      errors++;
                    }
                    if (data9.mergeability === undefined) {
                      const err31 = {
                        instancePath: instancePath + "/status",
                        schemaPath: "#/oneOf/0/properties/status/oneOf/0/required",
                        keyword: "required",
                        params: { missingProperty: "mergeability" },
                        message: "must have required property '" + "mergeability" + "'",
                      };
                      if (vErrors === null) {
                        vErrors = [err31];
                      } else {
                        vErrors.push(err31);
                      }
                      errors++;
                    }
                    if (data9.review === undefined) {
                      const err32 = {
                        instancePath: instancePath + "/status",
                        schemaPath: "#/oneOf/0/properties/status/oneOf/0/required",
                        keyword: "required",
                        params: { missingProperty: "review" },
                        message: "must have required property '" + "review" + "'",
                      };
                      if (vErrors === null) {
                        vErrors = [err32];
                      } else {
                        vErrors.push(err32);
                      }
                      errors++;
                    }
                    if (data9.checks === undefined) {
                      const err33 = {
                        instancePath: instancePath + "/status",
                        schemaPath: "#/oneOf/0/properties/status/oneOf/0/required",
                        keyword: "required",
                        params: { missingProperty: "checks" },
                        message: "must have required property '" + "checks" + "'",
                      };
                      if (vErrors === null) {
                        vErrors = [err33];
                      } else {
                        vErrors.push(err33);
                      }
                      errors++;
                    }
                    if (data9.baseRevision === undefined) {
                      const err34 = {
                        instancePath: instancePath + "/status",
                        schemaPath: "#/oneOf/0/properties/status/oneOf/0/required",
                        keyword: "required",
                        params: { missingProperty: "baseRevision" },
                        message: "must have required property '" + "baseRevision" + "'",
                      };
                      if (vErrors === null) {
                        vErrors = [err34];
                      } else {
                        vErrors.push(err34);
                      }
                      errors++;
                    }
                    if (data9.requiresUpToDate === undefined) {
                      const err35 = {
                        instancePath: instancePath + "/status",
                        schemaPath: "#/oneOf/0/properties/status/oneOf/0/required",
                        keyword: "required",
                        params: { missingProperty: "requiresUpToDate" },
                        message: "must have required property '" + "requiresUpToDate" + "'",
                      };
                      if (vErrors === null) {
                        vErrors = [err35];
                      } else {
                        vErrors.push(err35);
                      }
                      errors++;
                    }
                    if (data9.route === undefined) {
                      const err36 = {
                        instancePath: instancePath + "/status",
                        schemaPath: "#/oneOf/0/properties/status/oneOf/0/required",
                        keyword: "required",
                        params: { missingProperty: "route" },
                        message: "must have required property '" + "route" + "'",
                      };
                      if (vErrors === null) {
                        vErrors = [err36];
                      } else {
                        vErrors.push(err36);
                      }
                      errors++;
                    }
                    for (const key1 in data9) {
                      if (
                        !(
                          key1 === "variant" ||
                          key1 === "mergeability" ||
                          key1 === "review" ||
                          key1 === "checks" ||
                          key1 === "awaited" ||
                          key1 === "baseRevision" ||
                          key1 === "requiresUpToDate" ||
                          key1 === "route"
                        )
                      ) {
                        const err37 = {
                          instancePath: instancePath + "/status",
                          schemaPath: "#/oneOf/0/properties/status/oneOf/0/additionalProperties",
                          keyword: "additionalProperties",
                          params: { additionalProperty: key1 },
                          message: "must NOT have additional properties",
                        };
                        if (vErrors === null) {
                          vErrors = [err37];
                        } else {
                          vErrors.push(err37);
                        }
                        errors++;
                      }
                    }
                    if (data9.variant !== undefined) {
                      if ("open" !== data9.variant) {
                        const err38 = {
                          instancePath: instancePath + "/status/variant",
                          schemaPath: "#/oneOf/0/properties/status/oneOf/0/properties/variant/const",
                          keyword: "const",
                          params: { allowedValue: "open" },
                          message: "must be equal to constant",
                        };
                        if (vErrors === null) {
                          vErrors = [err38];
                        } else {
                          vErrors.push(err38);
                        }
                        errors++;
                      }
                    }
                    if (data9.mergeability !== undefined) {
                      let data11 = data9.mergeability;
                      if (typeof data11 !== "string") {
                        const err39 = {
                          instancePath: instancePath + "/status/mergeability",
                          schemaPath: "#/oneOf/0/properties/status/oneOf/0/properties/mergeability/type",
                          keyword: "type",
                          params: { type: "string" },
                          message: "must be string",
                        };
                        if (vErrors === null) {
                          vErrors = [err39];
                        } else {
                          vErrors.push(err39);
                        }
                        errors++;
                      }
                      if (
                        !(
                          data11 === "mergeable" ||
                          data11 === "conflict" ||
                          data11 === "behind" ||
                          data11 === "blocked" ||
                          data11 === "calculating"
                        )
                      ) {
                        const err40 = {
                          instancePath: instancePath + "/status/mergeability",
                          schemaPath: "#/oneOf/0/properties/status/oneOf/0/properties/mergeability/enum",
                          keyword: "enum",
                          params: {
                            allowedValues: schema125.oneOf[0].properties.status.oneOf[0].properties.mergeability.enum,
                          },
                          message: "must be equal to one of the allowed values",
                        };
                        if (vErrors === null) {
                          vErrors = [err40];
                        } else {
                          vErrors.push(err40);
                        }
                        errors++;
                      }
                    }
                    if (data9.review !== undefined) {
                      let data12 = data9.review;
                      if (typeof data12 !== "string") {
                        const err41 = {
                          instancePath: instancePath + "/status/review",
                          schemaPath: "#/oneOf/0/properties/status/oneOf/0/properties/review/type",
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
                      if (
                        !(
                          data12 === "enough" ||
                          data12 === "missing" ||
                          data12 === "changes_requested" ||
                          data12 === "unknown"
                        )
                      ) {
                        const err42 = {
                          instancePath: instancePath + "/status/review",
                          schemaPath: "#/oneOf/0/properties/status/oneOf/0/properties/review/enum",
                          keyword: "enum",
                          params: {
                            allowedValues: schema125.oneOf[0].properties.status.oneOf[0].properties.review.enum,
                          },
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
                    if (data9.checks !== undefined) {
                      let data13 = data9.checks;
                      if (typeof data13 !== "string") {
                        const err43 = {
                          instancePath: instancePath + "/status/checks",
                          schemaPath: "#/oneOf/0/properties/status/oneOf/0/properties/checks/type",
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
                      if (
                        !(
                          data13 === "passed" ||
                          data13 === "failed" ||
                          data13 === "running" ||
                          data13 === "none" ||
                          data13 === "unknown"
                        )
                      ) {
                        const err44 = {
                          instancePath: instancePath + "/status/checks",
                          schemaPath: "#/oneOf/0/properties/status/oneOf/0/properties/checks/enum",
                          keyword: "enum",
                          params: {
                            allowedValues: schema125.oneOf[0].properties.status.oneOf[0].properties.checks.enum,
                          },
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
                    if (data9.awaited !== undefined) {
                      let data14 = data9.awaited;
                      if (typeof data14 === "string") {
                        if (!pattern4.test(data14)) {
                          const err45 = {
                            instancePath: instancePath + "/status/awaited",
                            schemaPath: "urn:factory:common:Id:1/pattern",
                            keyword: "pattern",
                            params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                            message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                          };
                          if (vErrors === null) {
                            vErrors = [err45];
                          } else {
                            vErrors.push(err45);
                          }
                          errors++;
                        }
                      } else {
                        const err46 = {
                          instancePath: instancePath + "/status/awaited",
                          schemaPath: "urn:factory:common:Id:1/type",
                          keyword: "type",
                          params: { type: "string" },
                          message: "must be string",
                        };
                        if (vErrors === null) {
                          vErrors = [err46];
                        } else {
                          vErrors.push(err46);
                        }
                        errors++;
                      }
                    }
                    if (data9.baseRevision !== undefined) {
                      let data15 = data9.baseRevision;
                      if (typeof data15 !== "string" && data15 !== null) {
                        const err47 = {
                          instancePath: instancePath + "/status/baseRevision",
                          schemaPath: "#/oneOf/0/properties/status/oneOf/0/properties/baseRevision/type",
                          keyword: "type",
                          params: { type: schema125.oneOf[0].properties.status.oneOf[0].properties.baseRevision.type },
                          message: "must be string,null",
                        };
                        if (vErrors === null) {
                          vErrors = [err47];
                        } else {
                          vErrors.push(err47);
                        }
                        errors++;
                      }
                      if (typeof data15 === "string") {
                        if (!pattern83.test(data15)) {
                          const err48 = {
                            instancePath: instancePath + "/status/baseRevision",
                            schemaPath: "#/oneOf/0/properties/status/oneOf/0/properties/baseRevision/pattern",
                            keyword: "pattern",
                            params: { pattern: "^([0-9a-f]{40}|[0-9a-f]{64})$" },
                            message: 'must match pattern "' + "^([0-9a-f]{40}|[0-9a-f]{64})$" + '"',
                          };
                          if (vErrors === null) {
                            vErrors = [err48];
                          } else {
                            vErrors.push(err48);
                          }
                          errors++;
                        }
                      }
                    }
                    if (data9.requiresUpToDate !== undefined) {
                      let data16 = data9.requiresUpToDate;
                      if (!(data16 === true || data16 === false || data16 === "unknown")) {
                        const err49 = {
                          instancePath: instancePath + "/status/requiresUpToDate",
                          schemaPath: "#/oneOf/0/properties/status/oneOf/0/properties/requiresUpToDate/enum",
                          keyword: "enum",
                          params: {
                            allowedValues:
                              schema125.oneOf[0].properties.status.oneOf[0].properties.requiresUpToDate.enum,
                          },
                          message: "must be equal to one of the allowed values",
                        };
                        if (vErrors === null) {
                          vErrors = [err49];
                        } else {
                          vErrors.push(err49);
                        }
                        errors++;
                      }
                    }
                    if (data9.route !== undefined) {
                      let data17 = data9.route;
                      if (typeof data17 !== "string") {
                        const err50 = {
                          instancePath: instancePath + "/status/route",
                          schemaPath: "#/oneOf/0/properties/status/oneOf/0/properties/route/type",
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
                      if (
                        !(data17 === "direct" || data17 === "queue" || data17 === "external" || data17 === "unknown")
                      ) {
                        const err51 = {
                          instancePath: instancePath + "/status/route",
                          schemaPath: "#/oneOf/0/properties/status/oneOf/0/properties/route/enum",
                          keyword: "enum",
                          params: {
                            allowedValues: schema125.oneOf[0].properties.status.oneOf[0].properties.route.enum,
                          },
                          message: "must be equal to one of the allowed values",
                        };
                        if (vErrors === null) {
                          vErrors = [err51];
                        } else {
                          vErrors.push(err51);
                        }
                        errors++;
                      }
                    }
                  } else {
                    const err52 = {
                      instancePath: instancePath + "/status",
                      schemaPath: "#/oneOf/0/properties/status/oneOf/0/type",
                      keyword: "type",
                      params: { type: "object" },
                      message: "must be object",
                    };
                    if (vErrors === null) {
                      vErrors = [err52];
                    } else {
                      vErrors.push(err52);
                    }
                    errors++;
                  }
                  var props0 = true;
                } else if (tag1 === "closed") {
                  if (data9 && typeof data9 == "object" && !Array.isArray(data9)) {
                    if (data9.variant === undefined) {
                      const err53 = {
                        instancePath: instancePath + "/status",
                        schemaPath: "#/oneOf/0/properties/status/oneOf/1/required",
                        keyword: "required",
                        params: { missingProperty: "variant" },
                        message: "must have required property '" + "variant" + "'",
                      };
                      if (vErrors === null) {
                        vErrors = [err53];
                      } else {
                        vErrors.push(err53);
                      }
                      errors++;
                    }
                    for (const key2 in data9) {
                      if (!(key2 === "variant")) {
                        const err54 = {
                          instancePath: instancePath + "/status",
                          schemaPath: "#/oneOf/0/properties/status/oneOf/1/additionalProperties",
                          keyword: "additionalProperties",
                          params: { additionalProperty: key2 },
                          message: "must NOT have additional properties",
                        };
                        if (vErrors === null) {
                          vErrors = [err54];
                        } else {
                          vErrors.push(err54);
                        }
                        errors++;
                      }
                    }
                    if (data9.variant !== undefined) {
                      if ("closed" !== data9.variant) {
                        const err55 = {
                          instancePath: instancePath + "/status/variant",
                          schemaPath: "#/oneOf/0/properties/status/oneOf/1/properties/variant/const",
                          keyword: "const",
                          params: { allowedValue: "closed" },
                          message: "must be equal to constant",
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
                      instancePath: instancePath + "/status",
                      schemaPath: "#/oneOf/0/properties/status/oneOf/1/type",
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
                  if (props0 !== true) {
                    props0 = true;
                  }
                } else if (tag1 === "merged") {
                  if (data9 && typeof data9 == "object" && !Array.isArray(data9)) {
                    if (data9.variant === undefined) {
                      const err57 = {
                        instancePath: instancePath + "/status",
                        schemaPath: "#/oneOf/0/properties/status/oneOf/2/required",
                        keyword: "required",
                        params: { missingProperty: "variant" },
                        message: "must have required property '" + "variant" + "'",
                      };
                      if (vErrors === null) {
                        vErrors = [err57];
                      } else {
                        vErrors.push(err57);
                      }
                      errors++;
                    }
                    if (data9.mergedRevision === undefined) {
                      const err58 = {
                        instancePath: instancePath + "/status",
                        schemaPath: "#/oneOf/0/properties/status/oneOf/2/required",
                        keyword: "required",
                        params: { missingProperty: "mergedRevision" },
                        message: "must have required property '" + "mergedRevision" + "'",
                      };
                      if (vErrors === null) {
                        vErrors = [err58];
                      } else {
                        vErrors.push(err58);
                      }
                      errors++;
                    }
                    for (const key3 in data9) {
                      if (!(key3 === "variant" || key3 === "mergedRevision")) {
                        const err59 = {
                          instancePath: instancePath + "/status",
                          schemaPath: "#/oneOf/0/properties/status/oneOf/2/additionalProperties",
                          keyword: "additionalProperties",
                          params: { additionalProperty: key3 },
                          message: "must NOT have additional properties",
                        };
                        if (vErrors === null) {
                          vErrors = [err59];
                        } else {
                          vErrors.push(err59);
                        }
                        errors++;
                      }
                    }
                    if (data9.variant !== undefined) {
                      if ("merged" !== data9.variant) {
                        const err60 = {
                          instancePath: instancePath + "/status/variant",
                          schemaPath: "#/oneOf/0/properties/status/oneOf/2/properties/variant/const",
                          keyword: "const",
                          params: { allowedValue: "merged" },
                          message: "must be equal to constant",
                        };
                        if (vErrors === null) {
                          vErrors = [err60];
                        } else {
                          vErrors.push(err60);
                        }
                        errors++;
                      }
                    }
                    if (data9.mergedRevision !== undefined) {
                      let data20 = data9.mergedRevision;
                      if (typeof data20 === "string") {
                        if (!pattern83.test(data20)) {
                          const err61 = {
                            instancePath: instancePath + "/status/mergedRevision",
                            schemaPath: "#/oneOf/0/properties/status/oneOf/2/properties/mergedRevision/pattern",
                            keyword: "pattern",
                            params: { pattern: "^([0-9a-f]{40}|[0-9a-f]{64})$" },
                            message: 'must match pattern "' + "^([0-9a-f]{40}|[0-9a-f]{64})$" + '"',
                          };
                          if (vErrors === null) {
                            vErrors = [err61];
                          } else {
                            vErrors.push(err61);
                          }
                          errors++;
                        }
                      } else {
                        const err62 = {
                          instancePath: instancePath + "/status/mergedRevision",
                          schemaPath: "#/oneOf/0/properties/status/oneOf/2/properties/mergedRevision/type",
                          keyword: "type",
                          params: { type: "string" },
                          message: "must be string",
                        };
                        if (vErrors === null) {
                          vErrors = [err62];
                        } else {
                          vErrors.push(err62);
                        }
                        errors++;
                      }
                    }
                  } else {
                    const err63 = {
                      instancePath: instancePath + "/status",
                      schemaPath: "#/oneOf/0/properties/status/oneOf/2/type",
                      keyword: "type",
                      params: { type: "object" },
                      message: "must be object",
                    };
                    if (vErrors === null) {
                      vErrors = [err63];
                    } else {
                      vErrors.push(err63);
                    }
                    errors++;
                  }
                  if (props0 !== true) {
                    props0 = true;
                  }
                } else {
                  const err64 = {
                    instancePath: instancePath + "/status",
                    schemaPath: "#/oneOf/0/properties/status/discriminator",
                    keyword: "discriminator",
                    params: { error: "mapping", tag: "variant", tagValue: tag1 },
                    message: 'value of tag "variant" must be in oneOf',
                  };
                  if (vErrors === null) {
                    vErrors = [err64];
                  } else {
                    vErrors.push(err64);
                  }
                  errors++;
                }
              } else {
                const err65 = {
                  instancePath: instancePath + "/status",
                  schemaPath: "#/oneOf/0/properties/status/discriminator",
                  keyword: "discriminator",
                  params: { error: "tag", tag: "variant", tagValue: tag1 },
                  message: 'tag "variant" must be string',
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
                instancePath: instancePath + "/status",
                schemaPath: "#/oneOf/0/properties/status/type",
                keyword: "type",
                params: { type: "object" },
                message: "must be object",
              };
              if (vErrors === null) {
                vErrors = [err66];
              } else {
                vErrors.push(err66);
              }
              errors++;
            }
          }
        } else {
          const err67 = {
            instancePath,
            schemaPath: "#/oneOf/0/type",
            keyword: "type",
            params: { type: "object" },
            message: "must be object",
          };
          if (vErrors === null) {
            vErrors = [err67];
          } else {
            vErrors.push(err67);
          }
          errors++;
        }
        var props1 = true;
      } else if (tag0 === "unavailable") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.variant === undefined) {
            const err68 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "variant" },
              message: "must have required property '" + "variant" + "'",
            };
            if (vErrors === null) {
              vErrors = [err68];
            } else {
              vErrors.push(err68);
            }
            errors++;
          }
          if (data.reason === undefined) {
            const err69 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "reason" },
              message: "must have required property '" + "reason" + "'",
            };
            if (vErrors === null) {
              vErrors = [err69];
            } else {
              vErrors.push(err69);
            }
            errors++;
          }
          for (const key4 in data) {
            if (!(key4 === "variant" || key4 === "reason")) {
              const err70 = {
                instancePath,
                schemaPath: "#/oneOf/1/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key4 },
                message: "must NOT have additional properties",
              };
              if (vErrors === null) {
                vErrors = [err70];
              } else {
                vErrors.push(err70);
              }
              errors++;
            }
          }
          if (data.variant !== undefined) {
            if ("unavailable" !== data.variant) {
              const err71 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/1/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "unavailable" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err71];
              } else {
                vErrors.push(err71);
              }
              errors++;
            }
          }
          if (data.reason !== undefined) {
            let data22 = data.reason;
            if (typeof data22 !== "string") {
              const err72 = {
                instancePath: instancePath + "/reason",
                schemaPath: "#/oneOf/1/properties/reason/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err72];
              } else {
                vErrors.push(err72);
              }
              errors++;
            }
            if (!(data22 === "host_unreadable" || data22 === "access_withdrawn")) {
              const err73 = {
                instancePath: instancePath + "/reason",
                schemaPath: "#/oneOf/1/properties/reason/enum",
                keyword: "enum",
                params: { allowedValues: schema125.oneOf[1].properties.reason.enum },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err73];
              } else {
                vErrors.push(err73);
              }
              errors++;
            }
          }
        } else {
          const err74 = {
            instancePath,
            schemaPath: "#/oneOf/1/type",
            keyword: "type",
            params: { type: "object" },
            message: "must be object",
          };
          if (vErrors === null) {
            vErrors = [err74];
          } else {
            vErrors.push(err74);
          }
          errors++;
        }
        if (props1 !== true) {
          props1 = true;
        }
      } else {
        const err75 = {
          instancePath,
          schemaPath: "#/discriminator",
          keyword: "discriminator",
          params: { error: "mapping", tag: "variant", tagValue: tag0 },
          message: 'value of tag "variant" must be in oneOf',
        };
        if (vErrors === null) {
          vErrors = [err75];
        } else {
          vErrors.push(err75);
        }
        errors++;
      }
    } else {
      const err76 = {
        instancePath,
        schemaPath: "#/discriminator",
        keyword: "discriminator",
        params: { error: "tag", tag: "variant", tagValue: tag0 },
        message: 'tag "variant" must be string',
      };
      if (vErrors === null) {
        vErrors = [err76];
      } else {
        vErrors.push(err76);
      }
      errors++;
    }
  } else {
    const err77 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "object" },
      message: "must be object",
    };
    if (vErrors === null) {
      vErrors = [err77];
    } else {
      vErrors.push(err77);
    }
    errors++;
  }
  validate50.errors = vErrors;
  evaluated0.props = props1;
  return errors === 0;
}
validate50.evaluated = { dynamicProps: true, dynamicItems: false };
export const validatePrObservationRequest = validate51;
const schema130 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:ship:PrObservationRequest:1",
  title: "PrObservationRequest",
  $comment: "lifecycle: draft.",
  description:
    "Observe the pull request proved by this item's completed publication. Reuse the request ID for a retry.",
  type: "object",
  additionalProperties: false,
  required: ["projectId", "itemId", "traversalId", "stageId", "requestId", "operationKey"],
  properties: {
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    itemId: { $ref: "urn:factory:common:ItemId:1" },
    traversalId: { $ref: "urn:factory:common:Id:1" },
    stageId: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
    requestId: { $ref: "urn:factory:common:Id:1" },
    operationKey: { $ref: "urn:factory:common:Id:1" },
  },
};
function validate51(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:ship:PrObservationRequest:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate51.evaluated;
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
    if (data.itemId === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "itemId" },
        message: "must have required property '" + "itemId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.traversalId === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "traversalId" },
        message: "must have required property '" + "traversalId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.stageId === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "stageId" },
        message: "must have required property '" + "stageId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.requestId === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "requestId" },
        message: "must have required property '" + "requestId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.operationKey === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "operationKey" },
        message: "must have required property '" + "operationKey" + "'",
      };
      if (vErrors === null) {
        vErrors = [err5];
      } else {
        vErrors.push(err5);
      }
      errors++;
    }
    for (const key0 in data) {
      if (
        !(
          key0 === "projectId" ||
          key0 === "itemId" ||
          key0 === "traversalId" ||
          key0 === "stageId" ||
          key0 === "requestId" ||
          key0 === "operationKey"
        )
      ) {
        const err6 = {
          instancePath,
          schemaPath: "#/additionalProperties",
          keyword: "additionalProperties",
          params: { additionalProperty: key0 },
          message: "must NOT have additional properties",
        };
        if (vErrors === null) {
          vErrors = [err6];
        } else {
          vErrors.push(err6);
        }
        errors++;
      }
    }
    if (data.projectId !== undefined) {
      let data0 = data.projectId;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
          const err7 = {
            instancePath: instancePath + "/projectId",
            schemaPath: "urn:factory:common:ProjectId:1/pattern",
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
          instancePath: instancePath + "/projectId",
          schemaPath: "urn:factory:common:ProjectId:1/type",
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
    if (data.itemId !== undefined) {
      let data1 = data.itemId;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
          const err9 = {
            instancePath: instancePath + "/itemId",
            schemaPath: "urn:factory:common:ItemId:1/pattern",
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
          instancePath: instancePath + "/itemId",
          schemaPath: "urn:factory:common:ItemId:1/type",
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
    if (data.traversalId !== undefined) {
      let data2 = data.traversalId;
      if (typeof data2 === "string") {
        if (!pattern4.test(data2)) {
          const err11 = {
            instancePath: instancePath + "/traversalId",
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
          instancePath: instancePath + "/traversalId",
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
    if (data.stageId !== undefined) {
      let data3 = data.stageId;
      if (typeof data3 === "string") {
        if (!pattern8.test(data3)) {
          const err13 = {
            instancePath: instancePath + "/stageId",
            schemaPath: "#/properties/stageId/pattern",
            keyword: "pattern",
            params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
            message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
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
          instancePath: instancePath + "/stageId",
          schemaPath: "#/properties/stageId/type",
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
    if (data.requestId !== undefined) {
      let data4 = data.requestId;
      if (typeof data4 === "string") {
        if (!pattern4.test(data4)) {
          const err15 = {
            instancePath: instancePath + "/requestId",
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
          instancePath: instancePath + "/requestId",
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
    if (data.operationKey !== undefined) {
      let data5 = data.operationKey;
      if (typeof data5 === "string") {
        if (!pattern4.test(data5)) {
          const err17 = {
            instancePath: instancePath + "/operationKey",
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
          instancePath: instancePath + "/operationKey",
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
  } else {
    const err19 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "object" },
      message: "must be object",
    };
    if (vErrors === null) {
      vErrors = [err19];
    } else {
      vErrors.push(err19);
    }
    errors++;
  }
  validate51.errors = vErrors;
  return errors === 0;
}
validate51.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validatePublicationAnswer = validate52;
const schema136 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:ship:PublicationAnswer:1",
  title: "PublicationAnswer",
  $comment: "lifecycle: draft.",
  description: "A plan to publish the change for review, or no publication for this request.",
  type: "object",
  discriminator: { propertyName: "variant" },
  oneOf: [
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "plan"],
      properties: { variant: { const: "planned" }, plan: { $ref: "urn:factory:ship:PublicationPlan:1" } },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant"],
      properties: { variant: { const: "not_now" } },
    },
  ],
};
const schema137 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:ship:PublicationPlan:1",
  title: "PublicationPlan",
  $comment: "lifecycle: draft.",
  description: "A proposal to push the change and prove that its pull request is open and matches the change.",
  type: "object",
  additionalProperties: false,
  required: ["proposal"],
  properties: { proposal: { $ref: "urn:factory:effects:EffectProposal:1" } },
};
const schema138 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:effects:EffectProposal:1",
  title: "EffectProposal",
  $comment:
    "lifecycle: draft. The design names this shape without fields; the owning feature sets the final fields before it moves to published.",
  description:
    "The input of effect.propose.v1: a logical effect operation to record under its command ID and operation key, with its step plan. A different input digest under the same key is an idempotency conflict. Each planned step is the planning part of an effect step, without receipt state or observations.",
  type: "object",
  additionalProperties: false,
  required: ["commandId", "scope", "operationKey", "effectClass", "inputDigest", "onPartial", "steps"],
  properties: {
    commandId: { $ref: "urn:factory:common:CommandId:1" },
    scope: { $ref: "urn:factory:common:Scope:1" },
    operationKey: { $ref: "urn:factory:common:Id:1" },
    effectClass: { type: "string", pattern: "^[a-z][a-z0-9_]{0,63}$" },
    inputDigest: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "canonical" },
    onPartial: { type: "string", enum: ["complete_forward", "compensate"] },
    steps: { type: "array", minItems: 1, items: { $ref: "urn:factory:effects:EffectStepPlan:1" } },
  },
};
const schema139 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:CommandId:1",
  title: "CommandId",
  description: "A command's identity (kernel CommandId).",
  type: "string",
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
  "x-factory-brand": "CommandId",
};
const schema142 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:effects:EffectStepPlan:1",
  title: "EffectStepPlan",
  $comment:
    "lifecycle: draft. The design names this shape without fields; the owning feature sets the final fields before it moves to published.",
  description:
    "The planning part of an effect step, as a proposal states it: the step without its receipt state, observations or evidence. Its targetRef is its destination's (rule step-target-bound in src/rules.ts).",
  type: "object",
  additionalProperties: false,
  required: [
    "stepId",
    "dependsOn",
    "targetRef",
    "expectedTargetState",
    "inputDigest",
    "destination",
    "probeContract",
    "actionContract",
    "completionContract",
  ],
  properties: {
    stepId: { $ref: "urn:factory:common:Id:1" },
    dependsOn: { type: "array", items: { $ref: "urn:factory:common:Id:1" }, uniqueItems: true, "x-factory-set": true },
    targetRef: { $ref: "urn:factory:common:Id:1" },
    expectedTargetState: { $ref: "urn:factory:common:Id:1" },
    inputDigest: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "canonical" },
    destination: { $ref: "urn:factory:common:Destination:1" },
    probeContract: { $ref: "urn:factory:common:Id:1" },
    actionContract: { $ref: "urn:factory:common:Id:1" },
    completionContract: { $ref: "urn:factory:common:Id:1" },
  },
};
const schema148 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:Destination:1",
  title: "Destination",
  description:
    "The resolved destination of a content-moving operation, as its receipt records it. The reach is a closed set; unknown consequences fail closed, and no client-supplied value classifies a target as safe.",
  type: "object",
  additionalProperties: false,
  required: [
    "effectClass",
    "targetRef",
    "audience",
    "reach",
    "shipping",
    "triggersExecutor",
    "factsRevision",
    "checkedAt",
  ],
  properties: {
    effectClass: { type: "string", pattern: "^[a-z][a-z0-9_]{0,63}$" },
    connectorInstanceId: { $ref: "urn:factory:common:Id:1" },
    targetRef: { $ref: "urn:factory:common:Id:1" },
    audience: { $ref: "urn:factory:common:Id:1" },
    reach: { type: "string", enum: ["local", "project_inert", "project_active", "outside"] },
    shipping: { type: "boolean" },
    triggersExecutor: { type: "string", enum: ["yes", "no", "unknown"] },
    factsRevision: { $ref: "urn:factory:common:Id:1" },
    checkedAt: { $ref: "urn:factory:common:Instant:1" },
  },
};
function validate57(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:common:Destination:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate57.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (data && typeof data == "object" && !Array.isArray(data)) {
    if (data.effectClass === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "effectClass" },
        message: "must have required property '" + "effectClass" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.targetRef === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "targetRef" },
        message: "must have required property '" + "targetRef" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.audience === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "audience" },
        message: "must have required property '" + "audience" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.reach === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "reach" },
        message: "must have required property '" + "reach" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.shipping === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "shipping" },
        message: "must have required property '" + "shipping" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.triggersExecutor === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "triggersExecutor" },
        message: "must have required property '" + "triggersExecutor" + "'",
      };
      if (vErrors === null) {
        vErrors = [err5];
      } else {
        vErrors.push(err5);
      }
      errors++;
    }
    if (data.factsRevision === undefined) {
      const err6 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "factsRevision" },
        message: "must have required property '" + "factsRevision" + "'",
      };
      if (vErrors === null) {
        vErrors = [err6];
      } else {
        vErrors.push(err6);
      }
      errors++;
    }
    if (data.checkedAt === undefined) {
      const err7 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "checkedAt" },
        message: "must have required property '" + "checkedAt" + "'",
      };
      if (vErrors === null) {
        vErrors = [err7];
      } else {
        vErrors.push(err7);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!func1.call(schema148.properties, key0)) {
        const err8 = {
          instancePath,
          schemaPath: "#/additionalProperties",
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
    if (data.effectClass !== undefined) {
      let data0 = data.effectClass;
      if (typeof data0 === "string") {
        if (!pattern28.test(data0)) {
          const err9 = {
            instancePath: instancePath + "/effectClass",
            schemaPath: "#/properties/effectClass/pattern",
            keyword: "pattern",
            params: { pattern: "^[a-z][a-z0-9_]{0,63}$" },
            message: 'must match pattern "' + "^[a-z][a-z0-9_]{0,63}$" + '"',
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
          instancePath: instancePath + "/effectClass",
          schemaPath: "#/properties/effectClass/type",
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
    if (data.connectorInstanceId !== undefined) {
      let data1 = data.connectorInstanceId;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
          const err11 = {
            instancePath: instancePath + "/connectorInstanceId",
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
          instancePath: instancePath + "/connectorInstanceId",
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
    if (data.targetRef !== undefined) {
      let data2 = data.targetRef;
      if (typeof data2 === "string") {
        if (!pattern4.test(data2)) {
          const err13 = {
            instancePath: instancePath + "/targetRef",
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
          instancePath: instancePath + "/targetRef",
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
    if (data.audience !== undefined) {
      let data3 = data.audience;
      if (typeof data3 === "string") {
        if (!pattern4.test(data3)) {
          const err15 = {
            instancePath: instancePath + "/audience",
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
          instancePath: instancePath + "/audience",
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
    if (data.reach !== undefined) {
      let data4 = data.reach;
      if (typeof data4 !== "string") {
        const err17 = {
          instancePath: instancePath + "/reach",
          schemaPath: "#/properties/reach/type",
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
      if (!(data4 === "local" || data4 === "project_inert" || data4 === "project_active" || data4 === "outside")) {
        const err18 = {
          instancePath: instancePath + "/reach",
          schemaPath: "#/properties/reach/enum",
          keyword: "enum",
          params: { allowedValues: schema148.properties.reach.enum },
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
    if (data.shipping !== undefined) {
      if (typeof data.shipping !== "boolean") {
        const err19 = {
          instancePath: instancePath + "/shipping",
          schemaPath: "#/properties/shipping/type",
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
    if (data.triggersExecutor !== undefined) {
      let data6 = data.triggersExecutor;
      if (typeof data6 !== "string") {
        const err20 = {
          instancePath: instancePath + "/triggersExecutor",
          schemaPath: "#/properties/triggersExecutor/type",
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
      if (!(data6 === "yes" || data6 === "no" || data6 === "unknown")) {
        const err21 = {
          instancePath: instancePath + "/triggersExecutor",
          schemaPath: "#/properties/triggersExecutor/enum",
          keyword: "enum",
          params: { allowedValues: schema148.properties.triggersExecutor.enum },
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
    if (data.factsRevision !== undefined) {
      let data7 = data.factsRevision;
      if (typeof data7 === "string") {
        if (!pattern4.test(data7)) {
          const err22 = {
            instancePath: instancePath + "/factsRevision",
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
          instancePath: instancePath + "/factsRevision",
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
    if (data.checkedAt !== undefined) {
      let data8 = data.checkedAt;
      if (typeof data8 === "string") {
        if (!pattern60.test(data8)) {
          const err24 = {
            instancePath: instancePath + "/checkedAt",
            schemaPath: "urn:factory:common:Instant:1/pattern",
            keyword: "pattern",
            params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
            message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err24];
          } else {
            vErrors.push(err24);
          }
          errors++;
        }
        if (!formats0(data8)) {
          const err25 = {
            instancePath: instancePath + "/checkedAt",
            schemaPath: "urn:factory:common:Instant:1/format",
            keyword: "format",
            params: { format: "date-time" },
            message: 'must match format "' + "date-time" + '"',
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
          instancePath: instancePath + "/checkedAt",
          schemaPath: "urn:factory:common:Instant:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err26];
        } else {
          vErrors.push(err26);
        }
        errors++;
      }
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
  validate57.errors = vErrors;
  return errors === 0;
}
validate57.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
function validate56(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:effects:EffectStepPlan:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate56.evaluated;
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
    if (data.dependsOn === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "dependsOn" },
        message: "must have required property '" + "dependsOn" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.targetRef === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "targetRef" },
        message: "must have required property '" + "targetRef" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.expectedTargetState === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "expectedTargetState" },
        message: "must have required property '" + "expectedTargetState" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.inputDigest === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "inputDigest" },
        message: "must have required property '" + "inputDigest" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.destination === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "destination" },
        message: "must have required property '" + "destination" + "'",
      };
      if (vErrors === null) {
        vErrors = [err5];
      } else {
        vErrors.push(err5);
      }
      errors++;
    }
    if (data.probeContract === undefined) {
      const err6 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "probeContract" },
        message: "must have required property '" + "probeContract" + "'",
      };
      if (vErrors === null) {
        vErrors = [err6];
      } else {
        vErrors.push(err6);
      }
      errors++;
    }
    if (data.actionContract === undefined) {
      const err7 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "actionContract" },
        message: "must have required property '" + "actionContract" + "'",
      };
      if (vErrors === null) {
        vErrors = [err7];
      } else {
        vErrors.push(err7);
      }
      errors++;
    }
    if (data.completionContract === undefined) {
      const err8 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "completionContract" },
        message: "must have required property '" + "completionContract" + "'",
      };
      if (vErrors === null) {
        vErrors = [err8];
      } else {
        vErrors.push(err8);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!func1.call(schema142.properties, key0)) {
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
    if (data.stepId !== undefined) {
      let data0 = data.stepId;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
          const err10 = {
            instancePath: instancePath + "/stepId",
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
          instancePath: instancePath + "/stepId",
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
    if (data.dependsOn !== undefined) {
      let data1 = data.dependsOn;
      if (Array.isArray(data1)) {
        const len0 = data1.length;
        for (let i0 = 0; i0 < len0; i0++) {
          let data2 = data1[i0];
          if (typeof data2 === "string") {
            if (!pattern4.test(data2)) {
              const err12 = {
                instancePath: instancePath + "/dependsOn/" + i0,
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
              instancePath: instancePath + "/dependsOn/" + i0,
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
        let i1 = data1.length;
        let j0;
        if (i1 > 1) {
          outer0: for (; i1--; ) {
            for (j0 = i1; j0--; ) {
              if (func0(data1[i1], data1[j0])) {
                const err14 = {
                  instancePath: instancePath + "/dependsOn",
                  schemaPath: "#/properties/dependsOn/uniqueItems",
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
          instancePath: instancePath + "/dependsOn",
          schemaPath: "#/properties/dependsOn/type",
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
    if (data.targetRef !== undefined) {
      let data3 = data.targetRef;
      if (typeof data3 === "string") {
        if (!pattern4.test(data3)) {
          const err16 = {
            instancePath: instancePath + "/targetRef",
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
          instancePath: instancePath + "/targetRef",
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
    if (data.expectedTargetState !== undefined) {
      let data4 = data.expectedTargetState;
      if (typeof data4 === "string") {
        if (!pattern4.test(data4)) {
          const err18 = {
            instancePath: instancePath + "/expectedTargetState",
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
          instancePath: instancePath + "/expectedTargetState",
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
    if (data.inputDigest !== undefined) {
      let data5 = data.inputDigest;
      if (typeof data5 === "string") {
        if (!pattern25.test(data5)) {
          const err20 = {
            instancePath: instancePath + "/inputDigest",
            schemaPath: "urn:factory:common:Digest:1/pattern",
            keyword: "pattern",
            params: { pattern: "^sha256:[0-9a-f]{64}$" },
            message: 'must match pattern "' + "^sha256:[0-9a-f]{64}$" + '"',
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
          instancePath: instancePath + "/inputDigest",
          schemaPath: "urn:factory:common:Digest:1/type",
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
    if (data.destination !== undefined) {
      if (
        !validate57(data.destination, {
          instancePath: instancePath + "/destination",
          parentData: data,
          parentDataProperty: "destination",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate57.errors : vErrors.concat(validate57.errors);
        errors = vErrors.length;
      }
    }
    if (data.probeContract !== undefined) {
      let data7 = data.probeContract;
      if (typeof data7 === "string") {
        if (!pattern4.test(data7)) {
          const err22 = {
            instancePath: instancePath + "/probeContract",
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
          instancePath: instancePath + "/probeContract",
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
    if (data.actionContract !== undefined) {
      let data8 = data.actionContract;
      if (typeof data8 === "string") {
        if (!pattern4.test(data8)) {
          const err24 = {
            instancePath: instancePath + "/actionContract",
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
          instancePath: instancePath + "/actionContract",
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
    if (data.completionContract !== undefined) {
      let data9 = data.completionContract;
      if (typeof data9 === "string") {
        if (!pattern4.test(data9)) {
          const err26 = {
            instancePath: instancePath + "/completionContract",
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
          instancePath: instancePath + "/completionContract",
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
      schemaPath: "#/type",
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
  validate56.errors = vErrors;
  return errors === 0;
}
validate56.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
function validate54(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:effects:EffectProposal:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate54.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (data && typeof data == "object" && !Array.isArray(data)) {
    if (data.commandId === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "commandId" },
        message: "must have required property '" + "commandId" + "'",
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
    if (data.operationKey === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "operationKey" },
        message: "must have required property '" + "operationKey" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.effectClass === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "effectClass" },
        message: "must have required property '" + "effectClass" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.inputDigest === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "inputDigest" },
        message: "must have required property '" + "inputDigest" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.onPartial === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "onPartial" },
        message: "must have required property '" + "onPartial" + "'",
      };
      if (vErrors === null) {
        vErrors = [err5];
      } else {
        vErrors.push(err5);
      }
      errors++;
    }
    if (data.steps === undefined) {
      const err6 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "steps" },
        message: "must have required property '" + "steps" + "'",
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
          key0 === "commandId" ||
          key0 === "scope" ||
          key0 === "operationKey" ||
          key0 === "effectClass" ||
          key0 === "inputDigest" ||
          key0 === "onPartial" ||
          key0 === "steps"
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
    if (data.commandId !== undefined) {
      let data0 = data.commandId;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
          const err8 = {
            instancePath: instancePath + "/commandId",
            schemaPath: "urn:factory:common:CommandId:1/pattern",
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
          instancePath: instancePath + "/commandId",
          schemaPath: "urn:factory:common:CommandId:1/type",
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
        !validate30(data.scope, {
          instancePath: instancePath + "/scope",
          parentData: data,
          parentDataProperty: "scope",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate30.errors : vErrors.concat(validate30.errors);
        errors = vErrors.length;
      }
    }
    if (data.operationKey !== undefined) {
      let data2 = data.operationKey;
      if (typeof data2 === "string") {
        if (!pattern4.test(data2)) {
          const err10 = {
            instancePath: instancePath + "/operationKey",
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
          instancePath: instancePath + "/operationKey",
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
    if (data.effectClass !== undefined) {
      let data3 = data.effectClass;
      if (typeof data3 === "string") {
        if (!pattern28.test(data3)) {
          const err12 = {
            instancePath: instancePath + "/effectClass",
            schemaPath: "#/properties/effectClass/pattern",
            keyword: "pattern",
            params: { pattern: "^[a-z][a-z0-9_]{0,63}$" },
            message: 'must match pattern "' + "^[a-z][a-z0-9_]{0,63}$" + '"',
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
          instancePath: instancePath + "/effectClass",
          schemaPath: "#/properties/effectClass/type",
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
    if (data.inputDigest !== undefined) {
      let data4 = data.inputDigest;
      if (typeof data4 === "string") {
        if (!pattern25.test(data4)) {
          const err14 = {
            instancePath: instancePath + "/inputDigest",
            schemaPath: "urn:factory:common:Digest:1/pattern",
            keyword: "pattern",
            params: { pattern: "^sha256:[0-9a-f]{64}$" },
            message: 'must match pattern "' + "^sha256:[0-9a-f]{64}$" + '"',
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
          instancePath: instancePath + "/inputDigest",
          schemaPath: "urn:factory:common:Digest:1/type",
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
    if (data.onPartial !== undefined) {
      let data5 = data.onPartial;
      if (typeof data5 !== "string") {
        const err16 = {
          instancePath: instancePath + "/onPartial",
          schemaPath: "#/properties/onPartial/type",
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
      if (!(data5 === "complete_forward" || data5 === "compensate")) {
        const err17 = {
          instancePath: instancePath + "/onPartial",
          schemaPath: "#/properties/onPartial/enum",
          keyword: "enum",
          params: { allowedValues: schema138.properties.onPartial.enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err17];
        } else {
          vErrors.push(err17);
        }
        errors++;
      }
    }
    if (data.steps !== undefined) {
      let data6 = data.steps;
      if (Array.isArray(data6)) {
        if (data6.length < 1) {
          const err18 = {
            instancePath: instancePath + "/steps",
            schemaPath: "#/properties/steps/minItems",
            keyword: "minItems",
            params: { limit: 1 },
            message: "must NOT have fewer than 1 items",
          };
          if (vErrors === null) {
            vErrors = [err18];
          } else {
            vErrors.push(err18);
          }
          errors++;
        }
        const len0 = data6.length;
        for (let i0 = 0; i0 < len0; i0++) {
          if (
            !validate56(data6[i0], {
              instancePath: instancePath + "/steps/" + i0,
              parentData: data6,
              parentDataProperty: i0,
              rootData,
              dynamicAnchors,
            })
          ) {
            vErrors = vErrors === null ? validate56.errors : vErrors.concat(validate56.errors);
            errors = vErrors.length;
          }
        }
      } else {
        const err19 = {
          instancePath: instancePath + "/steps",
          schemaPath: "#/properties/steps/type",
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
  validate54.errors = vErrors;
  return errors === 0;
}
validate54.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
function validate53(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:ship:PublicationPlan:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate53.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (data && typeof data == "object" && !Array.isArray(data)) {
    if (data.proposal === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "proposal" },
        message: "must have required property '" + "proposal" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "proposal")) {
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
    if (data.proposal !== undefined) {
      if (
        !validate54(data.proposal, {
          instancePath: instancePath + "/proposal",
          parentData: data,
          parentDataProperty: "proposal",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate54.errors : vErrors.concat(validate54.errors);
        errors = vErrors.length;
      }
    }
  } else {
    const err2 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "object" },
      message: "must be object",
    };
    if (vErrors === null) {
      vErrors = [err2];
    } else {
      vErrors.push(err2);
    }
    errors++;
  }
  validate53.errors = vErrors;
  return errors === 0;
}
validate53.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
function validate52(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:ship:PublicationAnswer:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate52.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (data && typeof data == "object" && !Array.isArray(data)) {
    const tag0 = data.variant;
    if (typeof tag0 == "string") {
      if (tag0 === "planned") {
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
          if (data.plan === undefined) {
            const err1 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "plan" },
              message: "must have required property '" + "plan" + "'",
            };
            if (vErrors === null) {
              vErrors = [err1];
            } else {
              vErrors.push(err1);
            }
            errors++;
          }
          for (const key0 in data) {
            if (!(key0 === "variant" || key0 === "plan")) {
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
            if ("planned" !== data.variant) {
              const err3 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/0/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "planned" },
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
          if (data.plan !== undefined) {
            if (
              !validate53(data.plan, {
                instancePath: instancePath + "/plan",
                parentData: data,
                parentDataProperty: "plan",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate53.errors : vErrors.concat(validate53.errors);
              errors = vErrors.length;
            }
          }
        } else {
          const err4 = {
            instancePath,
            schemaPath: "#/oneOf/0/type",
            keyword: "type",
            params: { type: "object" },
            message: "must be object",
          };
          if (vErrors === null) {
            vErrors = [err4];
          } else {
            vErrors.push(err4);
          }
          errors++;
        }
        var props0 = true;
      } else if (tag0 === "not_now") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.variant === undefined) {
            const err5 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "variant" },
              message: "must have required property '" + "variant" + "'",
            };
            if (vErrors === null) {
              vErrors = [err5];
            } else {
              vErrors.push(err5);
            }
            errors++;
          }
          for (const key1 in data) {
            if (!(key1 === "variant")) {
              const err6 = {
                instancePath,
                schemaPath: "#/oneOf/1/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key1 },
                message: "must NOT have additional properties",
              };
              if (vErrors === null) {
                vErrors = [err6];
              } else {
                vErrors.push(err6);
              }
              errors++;
            }
          }
          if (data.variant !== undefined) {
            if ("not_now" !== data.variant) {
              const err7 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/1/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "not_now" },
                message: "must be equal to constant",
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
            schemaPath: "#/oneOf/1/type",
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
        if (props0 !== true) {
          props0 = true;
        }
      } else {
        const err9 = {
          instancePath,
          schemaPath: "#/discriminator",
          keyword: "discriminator",
          params: { error: "mapping", tag: "variant", tagValue: tag0 },
          message: 'value of tag "variant" must be in oneOf',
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
        instancePath,
        schemaPath: "#/discriminator",
        keyword: "discriminator",
        params: { error: "tag", tag: "variant", tagValue: tag0 },
        message: 'tag "variant" must be string',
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
  validate52.errors = vErrors;
  evaluated0.props = props0;
  return errors === 0;
}
validate52.evaluated = { dynamicProps: true, dynamicItems: false };
export const validatePublicationPlan = validate53;
export const validateRecordAcceptedInput = validate62;
const schema157 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:ship:RecordAcceptedInput:1",
  title: "RecordAcceptedInput",
  $comment: "lifecycle: draft. Final fields set by the ship gate; moves to published when reviewed.",
  description:
    "Input to gate.recordAccepted.v1: records an accepted revision once an approved ship operation completes its merge step.",
  type: "object",
  additionalProperties: false,
  required: ["scope", "operationKey", "approvalId", "mergeStepId"],
  properties: {
    scope: { $ref: "urn:factory:common:Scope:1" },
    operationKey: { $ref: "urn:factory:common:Id:1" },
    approvalId: { $ref: "urn:factory:common:Id:1" },
    mergeStepId: { $ref: "urn:factory:common:Id:1" },
  },
};
function validate62(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:ship:RecordAcceptedInput:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate62.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (data && typeof data == "object" && !Array.isArray(data)) {
    if (data.scope === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "scope" },
        message: "must have required property '" + "scope" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.operationKey === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "operationKey" },
        message: "must have required property '" + "operationKey" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.approvalId === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "approvalId" },
        message: "must have required property '" + "approvalId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.mergeStepId === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "mergeStepId" },
        message: "must have required property '" + "mergeStepId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "scope" || key0 === "operationKey" || key0 === "approvalId" || key0 === "mergeStepId")) {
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
    if (data.scope !== undefined) {
      if (
        !validate30(data.scope, {
          instancePath: instancePath + "/scope",
          parentData: data,
          parentDataProperty: "scope",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate30.errors : vErrors.concat(validate30.errors);
        errors = vErrors.length;
      }
    }
    if (data.operationKey !== undefined) {
      let data1 = data.operationKey;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
          const err5 = {
            instancePath: instancePath + "/operationKey",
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
          instancePath: instancePath + "/operationKey",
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
    if (data.approvalId !== undefined) {
      let data2 = data.approvalId;
      if (typeof data2 === "string") {
        if (!pattern4.test(data2)) {
          const err7 = {
            instancePath: instancePath + "/approvalId",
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
          instancePath: instancePath + "/approvalId",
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
    if (data.mergeStepId !== undefined) {
      let data3 = data.mergeStepId;
      if (typeof data3 === "string") {
        if (!pattern4.test(data3)) {
          const err9 = {
            instancePath: instancePath + "/mergeStepId",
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
          instancePath: instancePath + "/mergeStepId",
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
  validate62.errors = vErrors;
  return errors === 0;
}
validate62.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateRepairStart = validate64;
const schema161 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:ship:RepairStart:1",
  title: "RepairStart",
  $comment: "lifecycle: draft.",
  type: "object",
  discriminator: { propertyName: "variant" },
  oneOf: [
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "repairItemId"],
      properties: { variant: { const: "started" }, repairItemId: { $ref: "urn:factory:common:ItemId:1" } },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "reason"],
      properties: {
        variant: { const: "refused" },
        reason: { type: "string", enum: ["ineligible", "draining", "evidence_changed", "unproved"] },
      },
    },
  ],
};
function validate64(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:ship:RepairStart:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate64.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (data && typeof data == "object" && !Array.isArray(data)) {
    const tag0 = data.variant;
    if (typeof tag0 == "string") {
      if (tag0 === "started") {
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
          if (data.repairItemId === undefined) {
            const err1 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "repairItemId" },
              message: "must have required property '" + "repairItemId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err1];
            } else {
              vErrors.push(err1);
            }
            errors++;
          }
          for (const key0 in data) {
            if (!(key0 === "variant" || key0 === "repairItemId")) {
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
            if ("started" !== data.variant) {
              const err3 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/0/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "started" },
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
          if (data.repairItemId !== undefined) {
            let data1 = data.repairItemId;
            if (typeof data1 === "string") {
              if (!pattern4.test(data1)) {
                const err4 = {
                  instancePath: instancePath + "/repairItemId",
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
                instancePath: instancePath + "/repairItemId",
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
        } else {
          const err6 = {
            instancePath,
            schemaPath: "#/oneOf/0/type",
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
        var props0 = true;
      } else if (tag0 === "refused") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.variant === undefined) {
            const err7 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "variant" },
              message: "must have required property '" + "variant" + "'",
            };
            if (vErrors === null) {
              vErrors = [err7];
            } else {
              vErrors.push(err7);
            }
            errors++;
          }
          if (data.reason === undefined) {
            const err8 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "reason" },
              message: "must have required property '" + "reason" + "'",
            };
            if (vErrors === null) {
              vErrors = [err8];
            } else {
              vErrors.push(err8);
            }
            errors++;
          }
          for (const key1 in data) {
            if (!(key1 === "variant" || key1 === "reason")) {
              const err9 = {
                instancePath,
                schemaPath: "#/oneOf/1/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key1 },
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
          if (data.variant !== undefined) {
            if ("refused" !== data.variant) {
              const err10 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/1/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "refused" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err10];
              } else {
                vErrors.push(err10);
              }
              errors++;
            }
          }
          if (data.reason !== undefined) {
            let data3 = data.reason;
            if (typeof data3 !== "string") {
              const err11 = {
                instancePath: instancePath + "/reason",
                schemaPath: "#/oneOf/1/properties/reason/type",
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
            if (
              !(data3 === "ineligible" || data3 === "draining" || data3 === "evidence_changed" || data3 === "unproved")
            ) {
              const err12 = {
                instancePath: instancePath + "/reason",
                schemaPath: "#/oneOf/1/properties/reason/enum",
                keyword: "enum",
                params: { allowedValues: schema161.oneOf[1].properties.reason.enum },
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
            schemaPath: "#/oneOf/1/type",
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
        if (props0 !== true) {
          props0 = true;
        }
      } else {
        const err14 = {
          instancePath,
          schemaPath: "#/discriminator",
          keyword: "discriminator",
          params: { error: "mapping", tag: "variant", tagValue: tag0 },
          message: 'value of tag "variant" must be in oneOf',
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
        instancePath,
        schemaPath: "#/discriminator",
        keyword: "discriminator",
        params: { error: "tag", tag: "variant", tagValue: tag0 },
        message: 'tag "variant" must be string',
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
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "object" },
      message: "must be object",
    };
    if (vErrors === null) {
      vErrors = [err16];
    } else {
      vErrors.push(err16);
    }
    errors++;
  }
  validate64.errors = vErrors;
  evaluated0.props = props0;
  return errors === 0;
}
validate64.evaluated = { dynamicProps: true, dynamicItems: false };
export const validateRepairVerification = validate65;
const schema163 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:ship:RepairVerification:1",
  title: "RepairVerification",
  $comment: "lifecycle: draft.",
  type: "object",
  additionalProperties: false,
  required: ["variant"],
  properties: { variant: { type: "string", enum: ["waiting", "repaired", "failed"] } },
};
function validate65(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:ship:RepairVerification:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate65.evaluated;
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
      if (!(key0 === "variant")) {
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
      if (typeof data0 !== "string") {
        const err2 = {
          instancePath: instancePath + "/variant",
          schemaPath: "#/properties/variant/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err2];
        } else {
          vErrors.push(err2);
        }
        errors++;
      }
      if (!(data0 === "waiting" || data0 === "repaired" || data0 === "failed")) {
        const err3 = {
          instancePath: instancePath + "/variant",
          schemaPath: "#/properties/variant/enum",
          keyword: "enum",
          params: { allowedValues: schema163.properties.variant.enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err3];
        } else {
          vErrors.push(err3);
        }
        errors++;
      }
    }
  } else {
    const err4 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "object" },
      message: "must be object",
    };
    if (vErrors === null) {
      vErrors = [err4];
    } else {
      vErrors.push(err4);
    }
    errors++;
  }
  validate65.errors = vErrors;
  return errors === 0;
}
validate65.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateRepairVerificationRequest = validate66;
const schema164 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:ship:RepairVerificationRequest:1",
  title: "RepairVerificationRequest",
  $comment: "lifecycle: draft.",
  type: "object",
  additionalProperties: false,
  required: ["projectId", "itemId", "traversalId", "revisionRef", "repairItemId"],
  properties: {
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    itemId: { $ref: "urn:factory:common:ItemId:1" },
    traversalId: { $ref: "urn:factory:common:Id:1" },
    revisionRef: { $ref: "urn:factory:common:Id:1" },
    repairItemId: { $ref: "urn:factory:common:ItemId:1" },
  },
};
function validate66(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:ship:RepairVerificationRequest:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate66.evaluated;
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
    if (data.itemId === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "itemId" },
        message: "must have required property '" + "itemId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.traversalId === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "traversalId" },
        message: "must have required property '" + "traversalId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.revisionRef === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "revisionRef" },
        message: "must have required property '" + "revisionRef" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.repairItemId === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "repairItemId" },
        message: "must have required property '" + "repairItemId" + "'",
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
          key0 === "projectId" ||
          key0 === "itemId" ||
          key0 === "traversalId" ||
          key0 === "revisionRef" ||
          key0 === "repairItemId"
        )
      ) {
        const err5 = {
          instancePath,
          schemaPath: "#/additionalProperties",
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
    if (data.projectId !== undefined) {
      let data0 = data.projectId;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
          const err6 = {
            instancePath: instancePath + "/projectId",
            schemaPath: "urn:factory:common:ProjectId:1/pattern",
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
          instancePath: instancePath + "/projectId",
          schemaPath: "urn:factory:common:ProjectId:1/type",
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
    if (data.itemId !== undefined) {
      let data1 = data.itemId;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
          const err8 = {
            instancePath: instancePath + "/itemId",
            schemaPath: "urn:factory:common:ItemId:1/pattern",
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
          instancePath: instancePath + "/itemId",
          schemaPath: "urn:factory:common:ItemId:1/type",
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
    if (data.traversalId !== undefined) {
      let data2 = data.traversalId;
      if (typeof data2 === "string") {
        if (!pattern4.test(data2)) {
          const err10 = {
            instancePath: instancePath + "/traversalId",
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
          instancePath: instancePath + "/traversalId",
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
    if (data.revisionRef !== undefined) {
      let data3 = data.revisionRef;
      if (typeof data3 === "string") {
        if (!pattern4.test(data3)) {
          const err12 = {
            instancePath: instancePath + "/revisionRef",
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
          instancePath: instancePath + "/revisionRef",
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
    if (data.repairItemId !== undefined) {
      let data4 = data.repairItemId;
      if (typeof data4 === "string") {
        if (!pattern4.test(data4)) {
          const err14 = {
            instancePath: instancePath + "/repairItemId",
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
          instancePath: instancePath + "/repairItemId",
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
  } else {
    const err16 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "object" },
      message: "must be object",
    };
    if (vErrors === null) {
      vErrors = [err16];
    } else {
      vErrors.push(err16);
    }
    errors++;
  }
  validate66.errors = vErrors;
  return errors === 0;
}
validate66.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateReviewReturn = validate67;
const schema170 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:ship:ReviewReturn:1",
  title: "ReviewReturn",
  $comment: "lifecycle: draft.",
  description:
    "Only a recorded return gives the reference and the number among all returns of the item. The finding stays in the project's artifact store.",
  type: "object",
  discriminator: { propertyName: "variant" },
  oneOf: [
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "ref", "number"],
      properties: {
        variant: { const: "returned" },
        ref: { $ref: "urn:factory:common:Id:1" },
        number: { type: "integer", minimum: 1, maximum: 9007199254740991 },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant"],
      properties: { variant: { const: "exhausted" } },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant"],
      properties: { variant: { const: "not_needed" } },
    },
  ],
};
function validate67(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:ship:ReviewReturn:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate67.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (data && typeof data == "object" && !Array.isArray(data)) {
    const tag0 = data.variant;
    if (typeof tag0 == "string") {
      if (tag0 === "returned") {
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
          if (data.ref === undefined) {
            const err1 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "ref" },
              message: "must have required property '" + "ref" + "'",
            };
            if (vErrors === null) {
              vErrors = [err1];
            } else {
              vErrors.push(err1);
            }
            errors++;
          }
          if (data.number === undefined) {
            const err2 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "number" },
              message: "must have required property '" + "number" + "'",
            };
            if (vErrors === null) {
              vErrors = [err2];
            } else {
              vErrors.push(err2);
            }
            errors++;
          }
          for (const key0 in data) {
            if (!(key0 === "variant" || key0 === "ref" || key0 === "number")) {
              const err3 = {
                instancePath,
                schemaPath: "#/oneOf/0/additionalProperties",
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
          if (data.variant !== undefined) {
            if ("returned" !== data.variant) {
              const err4 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/0/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "returned" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err4];
              } else {
                vErrors.push(err4);
              }
              errors++;
            }
          }
          if (data.ref !== undefined) {
            let data1 = data.ref;
            if (typeof data1 === "string") {
              if (!pattern4.test(data1)) {
                const err5 = {
                  instancePath: instancePath + "/ref",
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
                instancePath: instancePath + "/ref",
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
          if (data.number !== undefined) {
            let data2 = data.number;
            if (!(typeof data2 == "number" && !(data2 % 1) && !isNaN(data2) && isFinite(data2))) {
              const err7 = {
                instancePath: instancePath + "/number",
                schemaPath: "#/oneOf/0/properties/number/type",
                keyword: "type",
                params: { type: "integer" },
                message: "must be integer",
              };
              if (vErrors === null) {
                vErrors = [err7];
              } else {
                vErrors.push(err7);
              }
              errors++;
            }
            if (typeof data2 == "number" && isFinite(data2)) {
              if (data2 > 9007199254740991 || isNaN(data2)) {
                const err8 = {
                  instancePath: instancePath + "/number",
                  schemaPath: "#/oneOf/0/properties/number/maximum",
                  keyword: "maximum",
                  params: { comparison: "<=", limit: 9007199254740991 },
                  message: "must be <= 9007199254740991",
                };
                if (vErrors === null) {
                  vErrors = [err8];
                } else {
                  vErrors.push(err8);
                }
                errors++;
              }
              if (data2 < 1 || isNaN(data2)) {
                const err9 = {
                  instancePath: instancePath + "/number",
                  schemaPath: "#/oneOf/0/properties/number/minimum",
                  keyword: "minimum",
                  params: { comparison: ">=", limit: 1 },
                  message: "must be >= 1",
                };
                if (vErrors === null) {
                  vErrors = [err9];
                } else {
                  vErrors.push(err9);
                }
                errors++;
              }
            }
          }
        } else {
          const err10 = {
            instancePath,
            schemaPath: "#/oneOf/0/type",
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
        var props0 = true;
      } else if (tag0 === "exhausted") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.variant === undefined) {
            const err11 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "variant" },
              message: "must have required property '" + "variant" + "'",
            };
            if (vErrors === null) {
              vErrors = [err11];
            } else {
              vErrors.push(err11);
            }
            errors++;
          }
          for (const key1 in data) {
            if (!(key1 === "variant")) {
              const err12 = {
                instancePath,
                schemaPath: "#/oneOf/1/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key1 },
                message: "must NOT have additional properties",
              };
              if (vErrors === null) {
                vErrors = [err12];
              } else {
                vErrors.push(err12);
              }
              errors++;
            }
          }
          if (data.variant !== undefined) {
            if ("exhausted" !== data.variant) {
              const err13 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/1/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "exhausted" },
                message: "must be equal to constant",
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
            schemaPath: "#/oneOf/1/type",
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
        if (props0 !== true) {
          props0 = true;
        }
      } else if (tag0 === "not_needed") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.variant === undefined) {
            const err15 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "variant" },
              message: "must have required property '" + "variant" + "'",
            };
            if (vErrors === null) {
              vErrors = [err15];
            } else {
              vErrors.push(err15);
            }
            errors++;
          }
          for (const key2 in data) {
            if (!(key2 === "variant")) {
              const err16 = {
                instancePath,
                schemaPath: "#/oneOf/2/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key2 },
                message: "must NOT have additional properties",
              };
              if (vErrors === null) {
                vErrors = [err16];
              } else {
                vErrors.push(err16);
              }
              errors++;
            }
          }
          if (data.variant !== undefined) {
            if ("not_needed" !== data.variant) {
              const err17 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/2/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "not_needed" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err17];
              } else {
                vErrors.push(err17);
              }
              errors++;
            }
          }
        } else {
          const err18 = {
            instancePath,
            schemaPath: "#/oneOf/2/type",
            keyword: "type",
            params: { type: "object" },
            message: "must be object",
          };
          if (vErrors === null) {
            vErrors = [err18];
          } else {
            vErrors.push(err18);
          }
          errors++;
        }
        if (props0 !== true) {
          props0 = true;
        }
      } else {
        const err19 = {
          instancePath,
          schemaPath: "#/discriminator",
          keyword: "discriminator",
          params: { error: "mapping", tag: "variant", tagValue: tag0 },
          message: 'value of tag "variant" must be in oneOf',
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
        instancePath,
        schemaPath: "#/discriminator",
        keyword: "discriminator",
        params: { error: "tag", tag: "variant", tagValue: tag0 },
        message: 'tag "variant" must be string',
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
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "object" },
      message: "must be object",
    };
    if (vErrors === null) {
      vErrors = [err21];
    } else {
      vErrors.push(err21);
    }
    errors++;
  }
  validate67.errors = vErrors;
  evaluated0.props = props0;
  return errors === 0;
}
validate67.evaluated = { dynamicProps: true, dynamicItems: false };
export const validateReviewReturnRequest = validate68;
const schema172 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:ship:ReviewReturnRequest:1",
  title: "ReviewReturnRequest",
  $comment: "lifecycle: draft.",
  description:
    "Request a return before approval on this ship traversal. Retry with the same request to read the first recorded answer. A different request for that traversal conflicts.",
  type: "object",
  additionalProperties: false,
  required: ["projectId", "itemId", "traversalId", "stageId", "requestId", "approvalId"],
  properties: {
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    itemId: { $ref: "urn:factory:common:ItemId:1" },
    traversalId: { $ref: "urn:factory:common:Id:1" },
    stageId: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
    requestId: { $ref: "urn:factory:common:Id:1" },
    approvalId: { $ref: "urn:factory:common:Id:1" },
  },
};
function validate68(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:ship:ReviewReturnRequest:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate68.evaluated;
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
    if (data.itemId === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "itemId" },
        message: "must have required property '" + "itemId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.traversalId === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "traversalId" },
        message: "must have required property '" + "traversalId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.stageId === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "stageId" },
        message: "must have required property '" + "stageId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.requestId === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "requestId" },
        message: "must have required property '" + "requestId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.approvalId === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "approvalId" },
        message: "must have required property '" + "approvalId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err5];
      } else {
        vErrors.push(err5);
      }
      errors++;
    }
    for (const key0 in data) {
      if (
        !(
          key0 === "projectId" ||
          key0 === "itemId" ||
          key0 === "traversalId" ||
          key0 === "stageId" ||
          key0 === "requestId" ||
          key0 === "approvalId"
        )
      ) {
        const err6 = {
          instancePath,
          schemaPath: "#/additionalProperties",
          keyword: "additionalProperties",
          params: { additionalProperty: key0 },
          message: "must NOT have additional properties",
        };
        if (vErrors === null) {
          vErrors = [err6];
        } else {
          vErrors.push(err6);
        }
        errors++;
      }
    }
    if (data.projectId !== undefined) {
      let data0 = data.projectId;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
          const err7 = {
            instancePath: instancePath + "/projectId",
            schemaPath: "urn:factory:common:ProjectId:1/pattern",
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
          instancePath: instancePath + "/projectId",
          schemaPath: "urn:factory:common:ProjectId:1/type",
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
    if (data.itemId !== undefined) {
      let data1 = data.itemId;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
          const err9 = {
            instancePath: instancePath + "/itemId",
            schemaPath: "urn:factory:common:ItemId:1/pattern",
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
          instancePath: instancePath + "/itemId",
          schemaPath: "urn:factory:common:ItemId:1/type",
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
    if (data.traversalId !== undefined) {
      let data2 = data.traversalId;
      if (typeof data2 === "string") {
        if (!pattern4.test(data2)) {
          const err11 = {
            instancePath: instancePath + "/traversalId",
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
          instancePath: instancePath + "/traversalId",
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
    if (data.stageId !== undefined) {
      let data3 = data.stageId;
      if (typeof data3 === "string") {
        if (!pattern8.test(data3)) {
          const err13 = {
            instancePath: instancePath + "/stageId",
            schemaPath: "#/properties/stageId/pattern",
            keyword: "pattern",
            params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
            message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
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
          instancePath: instancePath + "/stageId",
          schemaPath: "#/properties/stageId/type",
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
    if (data.requestId !== undefined) {
      let data4 = data.requestId;
      if (typeof data4 === "string") {
        if (!pattern4.test(data4)) {
          const err15 = {
            instancePath: instancePath + "/requestId",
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
          instancePath: instancePath + "/requestId",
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
    if (data.approvalId !== undefined) {
      let data5 = data.approvalId;
      if (typeof data5 === "string") {
        if (!pattern4.test(data5)) {
          const err17 = {
            instancePath: instancePath + "/approvalId",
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
          instancePath: instancePath + "/approvalId",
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
  } else {
    const err19 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "object" },
      message: "must be object",
    };
    if (vErrors === null) {
      vErrors = [err19];
    } else {
      vErrors.push(err19);
    }
    errors++;
  }
  validate68.errors = vErrors;
  return errors === 0;
}
validate68.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateShipPlan = validate69;
const schema178 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:ship:ShipPlan:1",
  title: "ShipPlan",
  $comment: "lifecycle: draft.",
  description:
    "The proposal for the current validated head and its merge step. Resolve the head, base and any existing pull request from stored evidence. A changed head gets a fresh operation key and approval. Return the original proposal on retry. The plan grants no dispatch authority.",
  type: "object",
  additionalProperties: false,
  required: ["proposal", "mergeStepId"],
  properties: {
    proposal: { $ref: "urn:factory:effects:EffectProposal:1" },
    mergeStepId: { $ref: "urn:factory:common:Id:1" },
  },
};
function validate69(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:ship:ShipPlan:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate69.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (data && typeof data == "object" && !Array.isArray(data)) {
    if (data.proposal === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "proposal" },
        message: "must have required property '" + "proposal" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.mergeStepId === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "mergeStepId" },
        message: "must have required property '" + "mergeStepId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "proposal" || key0 === "mergeStepId")) {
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
    if (data.proposal !== undefined) {
      if (
        !validate54(data.proposal, {
          instancePath: instancePath + "/proposal",
          parentData: data,
          parentDataProperty: "proposal",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate54.errors : vErrors.concat(validate54.errors);
        errors = vErrors.length;
      }
    }
    if (data.mergeStepId !== undefined) {
      let data1 = data.mergeStepId;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
          const err3 = {
            instancePath: instancePath + "/mergeStepId",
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
          instancePath: instancePath + "/mergeStepId",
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
  } else {
    const err5 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "object" },
      message: "must be object",
    };
    if (vErrors === null) {
      vErrors = [err5];
    } else {
      vErrors.push(err5);
    }
    errors++;
  }
  validate69.errors = vErrors;
  return errors === 0;
}
validate69.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
