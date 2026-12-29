import * as req0__ns from "../../src/formats.ts";

const req0 = typeof req0__ns.default === "function" ? req0__ns : (req0__ns.default ?? req0__ns);

import * as req1__ns from "ajv/dist/runtime/equal.js";

const req1 = typeof req1__ns.default === "function" ? req1__ns : (req1__ns.default ?? req1__ns);

import * as req2__ns from "ajv/dist/runtime/ucs2length.js";

const req2 = typeof req2__ns.default === "function" ? req2__ns : (req2__ns.default ?? req2__ns);
("use strict");
export const validateActorRef = validate20;
const schema31 = {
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
  /*# sourceURL="urn:factory:common:ActorRef:1" */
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
          params: { allowedValues: schema31.properties.kind.enum },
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
  validate20.errors = vErrors;
  return errors === 0;
}
validate20.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateAssignmentId = validate21;
const schema36 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:AssignmentId:1",
  title: "AssignmentId",
  description: "An assignment of a work item to an agent (kernel AssignmentId).",
  type: "string",
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
  "x-factory-brand": "AssignmentId",
};
function validate21(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:common:AssignmentId:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate21.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (typeof data === "string") {
    if (!pattern4.test(data)) {
      const err0 = {
        instancePath,
        schemaPath: "#/pattern",
        keyword: "pattern",
        params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
        message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
  } else {
    const err1 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "string" },
      message: "must be string",
    };
    if (vErrors === null) {
      vErrors = [err1];
    } else {
      vErrors.push(err1);
    }
    errors++;
  }
  validate21.errors = vErrors;
  return errors === 0;
}
validate21.evaluated = { dynamicProps: false, dynamicItems: false };
export const validateAttemptId = validate22;
const schema37 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:AttemptId:1",
  title: "AttemptId",
  description: "One attempt of a run (kernel AttemptId); a recovered run gets a new one.",
  type: "string",
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
  "x-factory-brand": "AttemptId",
};
function validate22(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:common:AttemptId:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate22.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (typeof data === "string") {
    if (!pattern4.test(data)) {
      const err0 = {
        instancePath,
        schemaPath: "#/pattern",
        keyword: "pattern",
        params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
        message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
  } else {
    const err1 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "string" },
      message: "must be string",
    };
    if (vErrors === null) {
      vErrors = [err1];
    } else {
      vErrors.push(err1);
    }
    errors++;
  }
  validate22.errors = vErrors;
  return errors === 0;
}
validate22.evaluated = { dynamicProps: false, dynamicItems: false };
export const validateCausation = validate23;
const schema38 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:Causation:1",
  title: "Causation",
  description:
    "What caused a record: exactly one primary cause, or the root marker for ingress. Supporting observations are referenced separately.",
  type: "object",
  discriminator: { propertyName: "variant" },
  oneOf: [
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "commandId", "correlationId"],
      properties: {
        variant: { const: "command" },
        commandId: { $ref: "urn:factory:common:CommandId:1" },
        correlationId: { $ref: "urn:factory:common:Id:1" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "eventId", "correlationId"],
      properties: {
        variant: { const: "event" },
        eventId: { $ref: "urn:factory:common:Id:1" },
        correlationId: { $ref: "urn:factory:common:Id:1" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "requestId", "correlationId"],
      properties: {
        variant: { const: "request" },
        requestId: { $ref: "urn:factory:common:Id:1" },
        correlationId: { $ref: "urn:factory:common:Id:1" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "operationId", "correlationId"],
      properties: {
        variant: { const: "operation" },
        operationId: { $ref: "urn:factory:common:Id:1" },
        correlationId: { $ref: "urn:factory:common:Id:1" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "correlationId"],
      properties: { variant: { const: "root" }, correlationId: { $ref: "urn:factory:common:Id:1" } },
    },
  ],
};
const schema39 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:CommandId:1",
  title: "CommandId",
  description: "A command's identity (kernel CommandId).",
  type: "string",
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
  "x-factory-brand": "CommandId",
};
function validate23(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:common:Causation:1" */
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
      if (tag0 === "command") {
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
          if (data.commandId === undefined) {
            const err1 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "commandId" },
              message: "must have required property '" + "commandId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err1];
            } else {
              vErrors.push(err1);
            }
            errors++;
          }
          if (data.correlationId === undefined) {
            const err2 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "correlationId" },
              message: "must have required property '" + "correlationId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err2];
            } else {
              vErrors.push(err2);
            }
            errors++;
          }
          for (const key0 in data) {
            if (!(key0 === "variant" || key0 === "commandId" || key0 === "correlationId")) {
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
            if ("command" !== data.variant) {
              const err4 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/0/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "command" },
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
          if (data.commandId !== undefined) {
            let data1 = data.commandId;
            if (typeof data1 === "string") {
              if (!pattern4.test(data1)) {
                const err5 = {
                  instancePath: instancePath + "/commandId",
                  schemaPath: "urn:factory:common:CommandId:1/pattern",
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
                instancePath: instancePath + "/commandId",
                schemaPath: "urn:factory:common:CommandId:1/type",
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
          if (data.correlationId !== undefined) {
            let data2 = data.correlationId;
            if (typeof data2 === "string") {
              if (!pattern4.test(data2)) {
                const err7 = {
                  instancePath: instancePath + "/correlationId",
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
                instancePath: instancePath + "/correlationId",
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
      } else if (tag0 === "event") {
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
          if (data.eventId === undefined) {
            const err11 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "eventId" },
              message: "must have required property '" + "eventId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err11];
            } else {
              vErrors.push(err11);
            }
            errors++;
          }
          if (data.correlationId === undefined) {
            const err12 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "correlationId" },
              message: "must have required property '" + "correlationId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err12];
            } else {
              vErrors.push(err12);
            }
            errors++;
          }
          for (const key1 in data) {
            if (!(key1 === "variant" || key1 === "eventId" || key1 === "correlationId")) {
              const err13 = {
                instancePath,
                schemaPath: "#/oneOf/1/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key1 },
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
          if (data.variant !== undefined) {
            if ("event" !== data.variant) {
              const err14 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/1/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "event" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err14];
              } else {
                vErrors.push(err14);
              }
              errors++;
            }
          }
          if (data.eventId !== undefined) {
            let data4 = data.eventId;
            if (typeof data4 === "string") {
              if (!pattern4.test(data4)) {
                const err15 = {
                  instancePath: instancePath + "/eventId",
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
                instancePath: instancePath + "/eventId",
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
          if (data.correlationId !== undefined) {
            let data5 = data.correlationId;
            if (typeof data5 === "string") {
              if (!pattern4.test(data5)) {
                const err17 = {
                  instancePath: instancePath + "/correlationId",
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
                instancePath: instancePath + "/correlationId",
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
            schemaPath: "#/oneOf/1/type",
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
        if (props0 !== true) {
          props0 = true;
        }
      } else if (tag0 === "request") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.variant === undefined) {
            const err20 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "variant" },
              message: "must have required property '" + "variant" + "'",
            };
            if (vErrors === null) {
              vErrors = [err20];
            } else {
              vErrors.push(err20);
            }
            errors++;
          }
          if (data.requestId === undefined) {
            const err21 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "requestId" },
              message: "must have required property '" + "requestId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err21];
            } else {
              vErrors.push(err21);
            }
            errors++;
          }
          if (data.correlationId === undefined) {
            const err22 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "correlationId" },
              message: "must have required property '" + "correlationId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err22];
            } else {
              vErrors.push(err22);
            }
            errors++;
          }
          for (const key2 in data) {
            if (!(key2 === "variant" || key2 === "requestId" || key2 === "correlationId")) {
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
            if ("request" !== data.variant) {
              const err24 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/2/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "request" },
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
          if (data.requestId !== undefined) {
            let data7 = data.requestId;
            if (typeof data7 === "string") {
              if (!pattern4.test(data7)) {
                const err25 = {
                  instancePath: instancePath + "/requestId",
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
                instancePath: instancePath + "/requestId",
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
          if (data.correlationId !== undefined) {
            let data8 = data.correlationId;
            if (typeof data8 === "string") {
              if (!pattern4.test(data8)) {
                const err27 = {
                  instancePath: instancePath + "/correlationId",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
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
                instancePath: instancePath + "/correlationId",
                schemaPath: "urn:factory:common:Id:1/type",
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
            schemaPath: "#/oneOf/2/type",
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
        if (props0 !== true) {
          props0 = true;
        }
      } else if (tag0 === "operation") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.variant === undefined) {
            const err30 = {
              instancePath,
              schemaPath: "#/oneOf/3/required",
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
          if (data.operationId === undefined) {
            const err31 = {
              instancePath,
              schemaPath: "#/oneOf/3/required",
              keyword: "required",
              params: { missingProperty: "operationId" },
              message: "must have required property '" + "operationId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err31];
            } else {
              vErrors.push(err31);
            }
            errors++;
          }
          if (data.correlationId === undefined) {
            const err32 = {
              instancePath,
              schemaPath: "#/oneOf/3/required",
              keyword: "required",
              params: { missingProperty: "correlationId" },
              message: "must have required property '" + "correlationId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err32];
            } else {
              vErrors.push(err32);
            }
            errors++;
          }
          for (const key3 in data) {
            if (!(key3 === "variant" || key3 === "operationId" || key3 === "correlationId")) {
              const err33 = {
                instancePath,
                schemaPath: "#/oneOf/3/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key3 },
                message: "must NOT have additional properties",
              };
              if (vErrors === null) {
                vErrors = [err33];
              } else {
                vErrors.push(err33);
              }
              errors++;
            }
          }
          if (data.variant !== undefined) {
            if ("operation" !== data.variant) {
              const err34 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/3/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "operation" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err34];
              } else {
                vErrors.push(err34);
              }
              errors++;
            }
          }
          if (data.operationId !== undefined) {
            let data10 = data.operationId;
            if (typeof data10 === "string") {
              if (!pattern4.test(data10)) {
                const err35 = {
                  instancePath: instancePath + "/operationId",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err35];
                } else {
                  vErrors.push(err35);
                }
                errors++;
              }
            } else {
              const err36 = {
                instancePath: instancePath + "/operationId",
                schemaPath: "urn:factory:common:Id:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err36];
              } else {
                vErrors.push(err36);
              }
              errors++;
            }
          }
          if (data.correlationId !== undefined) {
            let data11 = data.correlationId;
            if (typeof data11 === "string") {
              if (!pattern4.test(data11)) {
                const err37 = {
                  instancePath: instancePath + "/correlationId",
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
                instancePath: instancePath + "/correlationId",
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
            schemaPath: "#/oneOf/3/type",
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
        if (props0 !== true) {
          props0 = true;
        }
      } else if (tag0 === "root") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.variant === undefined) {
            const err40 = {
              instancePath,
              schemaPath: "#/oneOf/4/required",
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
          if (data.correlationId === undefined) {
            const err41 = {
              instancePath,
              schemaPath: "#/oneOf/4/required",
              keyword: "required",
              params: { missingProperty: "correlationId" },
              message: "must have required property '" + "correlationId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err41];
            } else {
              vErrors.push(err41);
            }
            errors++;
          }
          for (const key4 in data) {
            if (!(key4 === "variant" || key4 === "correlationId")) {
              const err42 = {
                instancePath,
                schemaPath: "#/oneOf/4/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key4 },
                message: "must NOT have additional properties",
              };
              if (vErrors === null) {
                vErrors = [err42];
              } else {
                vErrors.push(err42);
              }
              errors++;
            }
          }
          if (data.variant !== undefined) {
            if ("root" !== data.variant) {
              const err43 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/4/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "root" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err43];
              } else {
                vErrors.push(err43);
              }
              errors++;
            }
          }
          if (data.correlationId !== undefined) {
            let data13 = data.correlationId;
            if (typeof data13 === "string") {
              if (!pattern4.test(data13)) {
                const err44 = {
                  instancePath: instancePath + "/correlationId",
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
                instancePath: instancePath + "/correlationId",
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
            instancePath,
            schemaPath: "#/oneOf/4/type",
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
        if (props0 !== true) {
          props0 = true;
        }
      } else {
        const err47 = {
          instancePath,
          schemaPath: "#/discriminator",
          keyword: "discriminator",
          params: { error: "mapping", tag: "variant", tagValue: tag0 },
          message: 'value of tag "variant" must be in oneOf',
        };
        if (vErrors === null) {
          vErrors = [err47];
        } else {
          vErrors.push(err47);
        }
        errors++;
      }
    } else {
      const err48 = {
        instancePath,
        schemaPath: "#/discriminator",
        keyword: "discriminator",
        params: { error: "tag", tag: "variant", tagValue: tag0 },
        message: 'tag "variant" must be string',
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
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "object" },
      message: "must be object",
    };
    if (vErrors === null) {
      vErrors = [err49];
    } else {
      vErrors.push(err49);
    }
    errors++;
  }
  validate23.errors = vErrors;
  evaluated0.props = props0;
  return errors === 0;
}
validate23.evaluated = { dynamicProps: true, dynamicItems: false };
export const validateCommandId = validate24;
function validate24(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:common:CommandId:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate24.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (typeof data === "string") {
    if (!pattern4.test(data)) {
      const err0 = {
        instancePath,
        schemaPath: "#/pattern",
        keyword: "pattern",
        params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
        message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
  } else {
    const err1 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "string" },
      message: "must be string",
    };
    if (vErrors === null) {
      vErrors = [err1];
    } else {
      vErrors.push(err1);
    }
    errors++;
  }
  validate24.errors = vErrors;
  return errors === 0;
}
validate24.evaluated = { dynamicProps: false, dynamicItems: false };
export const validateDestination = validate25;
const schema49 = {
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
const schema54 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:Instant:1",
  title: "Instant",
  description:
    "A UTC instant in its one spelling, exactly what Date.prototype.toISOString produces. The wire form is this string, not the kernel Instant (epoch milliseconds).",
  type: "string",
  format: "date-time",
  pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$",
};
const func1 = Object.prototype.hasOwnProperty;
const pattern20 = new RegExp("^[a-z][a-z0-9_]{0,63}$", "u");
const pattern25 = new RegExp("^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$", "u");
const formats0 = req0["date-time"];
function validate25(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:common:Destination:1" */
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
      if (!func1.call(schema49.properties, key0)) {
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
        if (!pattern20.test(data0)) {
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
          params: { allowedValues: schema49.properties.reach.enum },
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
          params: { allowedValues: schema49.properties.triggersExecutor.enum },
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
        if (!pattern25.test(data8)) {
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
  validate25.errors = vErrors;
  return errors === 0;
}
validate25.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateDigest = validate26;
const schema55 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:Digest:1",
  title: "Digest",
  description:
    'A SHA-256 digest: "sha256:" and 64 lowercase hex digits, over the RFC 8785 canonical JSON of a value or over raw bytes. A field that holds one says which with x-factory-digest.',
  type: "string",
  pattern: "^sha256:[0-9a-f]{64}$",
};
const pattern26 = new RegExp("^sha256:[0-9a-f]{64}$", "u");
function validate26(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:common:Digest:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate26.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (typeof data === "string") {
    if (!pattern26.test(data)) {
      const err0 = {
        instancePath,
        schemaPath: "#/pattern",
        keyword: "pattern",
        params: { pattern: "^sha256:[0-9a-f]{64}$" },
        message: 'must match pattern "' + "^sha256:[0-9a-f]{64}$" + '"',
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
  } else {
    const err1 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "string" },
      message: "must be string",
    };
    if (vErrors === null) {
      vErrors = [err1];
    } else {
      vErrors.push(err1);
    }
    errors++;
  }
  validate26.errors = vErrors;
  return errors === 0;
}
validate26.evaluated = { dynamicProps: false, dynamicItems: false };
export const validateDuration = validate27;
const schema56 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:Duration:1",
  title: "Duration",
  description:
    "A duration in the compact settings form: a whole number and its unit (ms, s, m, h, d, mo). Wire fields that hold a duration otherwise use integer milliseconds in a field named ...Ms.",
  type: "string",
  pattern: "^[0-9]+(ms|s|m|h|d|mo)$",
};
const pattern27 = new RegExp("^[0-9]+(ms|s|m|h|d|mo)$", "u");
function validate27(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:common:Duration:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate27.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (typeof data === "string") {
    if (!pattern27.test(data)) {
      const err0 = {
        instancePath,
        schemaPath: "#/pattern",
        keyword: "pattern",
        params: { pattern: "^[0-9]+(ms|s|m|h|d|mo)$" },
        message: 'must match pattern "' + "^[0-9]+(ms|s|m|h|d|mo)$" + '"',
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
  } else {
    const err1 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "string" },
      message: "must be string",
    };
    if (vErrors === null) {
      vErrors = [err1];
    } else {
      vErrors.push(err1);
    }
    errors++;
  }
  validate27.errors = vErrors;
  return errors === 0;
}
validate27.evaluated = { dynamicProps: false, dynamicItems: false };
export const validateFence = validate28;
const schema57 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:Fence:1",
  title: "Fence",
  description:
    "An attempt fence. A mutation under a fence that is not the current one is rejected with attempt_superseded.",
  type: "object",
  additionalProperties: false,
  required: ["runId", "attemptId", "generation"],
  properties: {
    runId: { $ref: "urn:factory:common:RunId:1" },
    attemptId: { $ref: "urn:factory:common:AttemptId:1" },
    generation: { type: "integer", minimum: 0, maximum: 9007199254740991 },
  },
};
const schema58 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:RunId:1",
  title: "RunId",
  description: "One run of an assignment (kernel RunId).",
  type: "string",
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
  "x-factory-brand": "RunId",
};
function validate28(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:common:Fence:1" */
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
    if (data.runId === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "runId" },
        message: "must have required property '" + "runId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.attemptId === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "attemptId" },
        message: "must have required property '" + "attemptId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.generation === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "generation" },
        message: "must have required property '" + "generation" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "runId" || key0 === "attemptId" || key0 === "generation")) {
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
    if (data.runId !== undefined) {
      let data0 = data.runId;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
          const err4 = {
            instancePath: instancePath + "/runId",
            schemaPath: "urn:factory:common:RunId:1/pattern",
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
          instancePath: instancePath + "/runId",
          schemaPath: "urn:factory:common:RunId:1/type",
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
    if (data.attemptId !== undefined) {
      let data1 = data.attemptId;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
          const err6 = {
            instancePath: instancePath + "/attemptId",
            schemaPath: "urn:factory:common:AttemptId:1/pattern",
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
          instancePath: instancePath + "/attemptId",
          schemaPath: "urn:factory:common:AttemptId:1/type",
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
    if (data.generation !== undefined) {
      let data2 = data.generation;
      if (!(typeof data2 == "number" && !(data2 % 1) && !isNaN(data2) && isFinite(data2))) {
        const err8 = {
          instancePath: instancePath + "/generation",
          schemaPath: "#/properties/generation/type",
          keyword: "type",
          params: { type: "integer" },
          message: "must be integer",
        };
        if (vErrors === null) {
          vErrors = [err8];
        } else {
          vErrors.push(err8);
        }
        errors++;
      }
      if (typeof data2 == "number" && isFinite(data2)) {
        if (data2 > 9007199254740991 || isNaN(data2)) {
          const err9 = {
            instancePath: instancePath + "/generation",
            schemaPath: "#/properties/generation/maximum",
            keyword: "maximum",
            params: { comparison: "<=", limit: 9007199254740991 },
            message: "must be <= 9007199254740991",
          };
          if (vErrors === null) {
            vErrors = [err9];
          } else {
            vErrors.push(err9);
          }
          errors++;
        }
        if (data2 < 0 || isNaN(data2)) {
          const err10 = {
            instancePath: instancePath + "/generation",
            schemaPath: "#/properties/generation/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 0 },
            message: "must be >= 0",
          };
          if (vErrors === null) {
            vErrors = [err10];
          } else {
            vErrors.push(err10);
          }
          errors++;
        }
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
export const validateId = validate29;
function validate29(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:common:Id:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate29.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (typeof data === "string") {
    if (!pattern4.test(data)) {
      const err0 = {
        instancePath,
        schemaPath: "#/pattern",
        keyword: "pattern",
        params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
        message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
  } else {
    const err1 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "string" },
      message: "must be string",
    };
    if (vErrors === null) {
      vErrors = [err1];
    } else {
      vErrors.push(err1);
    }
    errors++;
  }
  validate29.errors = vErrors;
  return errors === 0;
}
validate29.evaluated = { dynamicProps: false, dynamicItems: false };
export const validateInputRef = validate30;
const schema61 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:InputRef:1",
  title: "InputRef",
  description:
    "A caller-supplied reference to a stored object within the authenticated session's project; the host resolves it to a Ref with its project, labels and provenance.",
  type: "object",
  additionalProperties: false,
  required: ["kind", "id"],
  properties: {
    kind: { type: "string", pattern: "^[a-z][a-z0-9_]{0,63}$" },
    id: { $ref: "urn:factory:common:Id:1" },
    revision: { $ref: "urn:factory:common:Id:1" },
    digest: { $ref: "urn:factory:common:Digest:1" },
  },
};
function validate30(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:common:InputRef:1" */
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
    if (data.kind === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "kind" },
        message: "must have required property '" + "kind" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.id === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "id" },
        message: "must have required property '" + "id" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "kind" || key0 === "id" || key0 === "revision" || key0 === "digest")) {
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
    if (data.kind !== undefined) {
      let data0 = data.kind;
      if (typeof data0 === "string") {
        if (!pattern20.test(data0)) {
          const err3 = {
            instancePath: instancePath + "/kind",
            schemaPath: "#/properties/kind/pattern",
            keyword: "pattern",
            params: { pattern: "^[a-z][a-z0-9_]{0,63}$" },
            message: 'must match pattern "' + "^[a-z][a-z0-9_]{0,63}$" + '"',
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
          instancePath: instancePath + "/kind",
          schemaPath: "#/properties/kind/type",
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
    if (data.id !== undefined) {
      let data1 = data.id;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
          const err5 = {
            instancePath: instancePath + "/id",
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
          instancePath: instancePath + "/id",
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
    if (data.revision !== undefined) {
      let data2 = data.revision;
      if (typeof data2 === "string") {
        if (!pattern4.test(data2)) {
          const err7 = {
            instancePath: instancePath + "/revision",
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
          instancePath: instancePath + "/revision",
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
    if (data.digest !== undefined) {
      let data3 = data.digest;
      if (typeof data3 === "string") {
        if (!pattern26.test(data3)) {
          const err9 = {
            instancePath: instancePath + "/digest",
            schemaPath: "urn:factory:common:Digest:1/pattern",
            keyword: "pattern",
            params: { pattern: "^sha256:[0-9a-f]{64}$" },
            message: 'must match pattern "' + "^sha256:[0-9a-f]{64}$" + '"',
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
          instancePath: instancePath + "/digest",
          schemaPath: "urn:factory:common:Digest:1/type",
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
  validate30.errors = vErrors;
  return errors === 0;
}
validate30.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateInstant = validate31;
function validate31(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:common:Instant:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate31.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (typeof data === "string") {
    if (!pattern25.test(data)) {
      const err0 = {
        instancePath,
        schemaPath: "#/pattern",
        keyword: "pattern",
        params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
        message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (!formats0(data)) {
      const err1 = {
        instancePath,
        schemaPath: "#/format",
        keyword: "format",
        params: { format: "date-time" },
        message: 'must match format "' + "date-time" + '"',
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
  } else {
    const err2 = {
      instancePath,
      schemaPath: "#/type",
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
  validate31.errors = vErrors;
  return errors === 0;
}
validate31.evaluated = { dynamicProps: false, dynamicItems: false };
export const validateItemId = validate32;
const schema66 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:ItemId:1",
  title: "ItemId",
  description: "A work item (kernel ItemId).",
  type: "string",
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
  "x-factory-brand": "ItemId",
};
function validate32(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:common:ItemId:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate32.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (typeof data === "string") {
    if (!pattern4.test(data)) {
      const err0 = {
        instancePath,
        schemaPath: "#/pattern",
        keyword: "pattern",
        params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
        message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
  } else {
    const err1 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "string" },
      message: "must be string",
    };
    if (vErrors === null) {
      vErrors = [err1];
    } else {
      vErrors.push(err1);
    }
    errors++;
  }
  validate32.errors = vErrors;
  return errors === 0;
}
validate32.evaluated = { dynamicProps: false, dynamicItems: false };
export const validateLabels = validate33;
const schema67 = {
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
function validate33(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:common:Labels:1" */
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
  validate33.errors = vErrors;
  return errors === 0;
}
validate33.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateLogicalTurn = validate34;
const schema70 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:LogicalTurn:1",
  title: "LogicalTurn",
  description:
    "The authoritative identity of a turn. Run, attempt and generation are attributes of its execution, not part of it.",
  type: "object",
  additionalProperties: false,
  required: ["projectId", "assignmentId", "logicalTurnSeq"],
  properties: {
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    assignmentId: { $ref: "urn:factory:common:AssignmentId:1" },
    logicalTurnSeq: { $ref: "urn:factory:common:TurnSeq:1" },
  },
};
const schema71 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:ProjectId:1",
  title: "ProjectId",
  description:
    "The project an object belongs to (kernel ProjectId). Every project record and every nested reference carries it.",
  type: "string",
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
  "x-factory-brand": "ProjectId",
};
const schema73 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:TurnSeq:1",
  title: "TurnSeq",
  description: "The sequence number of a logical turn within its assignment (kernel TurnSeq).",
  type: "integer",
  minimum: 0,
  maximum: 9007199254740991,
  "x-factory-brand": "TurnSeq",
};
function validate34(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:common:LogicalTurn:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate34.evaluated;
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
    if (data.assignmentId === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "assignmentId" },
        message: "must have required property '" + "assignmentId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.logicalTurnSeq === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "logicalTurnSeq" },
        message: "must have required property '" + "logicalTurnSeq" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "projectId" || key0 === "assignmentId" || key0 === "logicalTurnSeq")) {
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
    if (data.projectId !== undefined) {
      let data0 = data.projectId;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
          const err4 = {
            instancePath: instancePath + "/projectId",
            schemaPath: "urn:factory:common:ProjectId:1/pattern",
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
          instancePath: instancePath + "/projectId",
          schemaPath: "urn:factory:common:ProjectId:1/type",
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
    if (data.assignmentId !== undefined) {
      let data1 = data.assignmentId;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
          const err6 = {
            instancePath: instancePath + "/assignmentId",
            schemaPath: "urn:factory:common:AssignmentId:1/pattern",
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
          instancePath: instancePath + "/assignmentId",
          schemaPath: "urn:factory:common:AssignmentId:1/type",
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
    if (data.logicalTurnSeq !== undefined) {
      let data2 = data.logicalTurnSeq;
      if (!(typeof data2 == "number" && !(data2 % 1) && !isNaN(data2) && isFinite(data2))) {
        const err8 = {
          instancePath: instancePath + "/logicalTurnSeq",
          schemaPath: "urn:factory:common:TurnSeq:1/type",
          keyword: "type",
          params: { type: "integer" },
          message: "must be integer",
        };
        if (vErrors === null) {
          vErrors = [err8];
        } else {
          vErrors.push(err8);
        }
        errors++;
      }
      if (typeof data2 == "number" && isFinite(data2)) {
        if (data2 > 9007199254740991 || isNaN(data2)) {
          const err9 = {
            instancePath: instancePath + "/logicalTurnSeq",
            schemaPath: "urn:factory:common:TurnSeq:1/maximum",
            keyword: "maximum",
            params: { comparison: "<=", limit: 9007199254740991 },
            message: "must be <= 9007199254740991",
          };
          if (vErrors === null) {
            vErrors = [err9];
          } else {
            vErrors.push(err9);
          }
          errors++;
        }
        if (data2 < 0 || isNaN(data2)) {
          const err10 = {
            instancePath: instancePath + "/logicalTurnSeq",
            schemaPath: "urn:factory:common:TurnSeq:1/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 0 },
            message: "must be >= 0",
          };
          if (vErrors === null) {
            vErrors = [err10];
          } else {
            vErrors.push(err10);
          }
          errors++;
        }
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
  validate34.errors = vErrors;
  return errors === 0;
}
validate34.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateMachineScope = validate35;
const schema74 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:MachineScope:1",
  title: "MachineScope",
  description:
    "The scope of a machine operation. It never permits unscoped resolution of project content; content without a project belongs to the reserved _instance tenant.",
  type: "object",
  additionalProperties: false,
  required: ["instanceId"],
  properties: { instanceId: { $ref: "urn:factory:common:Id:1" }, machineId: { $ref: "urn:factory:common:Id:1" } },
};
function validate35(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:common:MachineScope:1" */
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
    for (const key0 in data) {
      if (!(key0 === "instanceId" || key0 === "machineId")) {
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
    if (data.instanceId !== undefined) {
      let data0 = data.instanceId;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
          const err2 = {
            instancePath: instancePath + "/instanceId",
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
          instancePath: instancePath + "/instanceId",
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
    if (data.machineId !== undefined) {
      let data1 = data.machineId;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
          const err4 = {
            instancePath: instancePath + "/machineId",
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
          instancePath: instancePath + "/machineId",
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
  } else {
    const err6 = {
      instancePath,
      schemaPath: "#/type",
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
  validate35.errors = vErrors;
  return errors === 0;
}
validate35.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateMoney = validate36;
const schema77 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:Money:1",
  title: "Money",
  description: "An exact decimal amount with its currency or unit; never a binary floating-point number.",
  type: "object",
  additionalProperties: false,
  required: ["amount", "currency"],
  properties: { amount: { type: "string", pattern: "^-?\\d+(\\.\\d+)?$" }, currency: { type: "string", minLength: 1 } },
};
const pattern43 = new RegExp("^-?\\d+(\\.\\d+)?$", "u");
const func4 = req2.default;
function validate36(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:common:Money:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate36.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (data && typeof data == "object" && !Array.isArray(data)) {
    if (data.amount === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "amount" },
        message: "must have required property '" + "amount" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.currency === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "currency" },
        message: "must have required property '" + "currency" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "amount" || key0 === "currency")) {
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
    if (data.amount !== undefined) {
      let data0 = data.amount;
      if (typeof data0 === "string") {
        if (!pattern43.test(data0)) {
          const err3 = {
            instancePath: instancePath + "/amount",
            schemaPath: "#/properties/amount/pattern",
            keyword: "pattern",
            params: { pattern: "^-?\\d+(\\.\\d+)?$" },
            message: 'must match pattern "' + "^-?\\d+(\\.\\d+)?$" + '"',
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
          instancePath: instancePath + "/amount",
          schemaPath: "#/properties/amount/type",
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
    if (data.currency !== undefined) {
      let data1 = data.currency;
      if (typeof data1 === "string") {
        if (func4(data1) < 1) {
          const err5 = {
            instancePath: instancePath + "/currency",
            schemaPath: "#/properties/currency/minLength",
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
          instancePath: instancePath + "/currency",
          schemaPath: "#/properties/currency/type",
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
  validate36.errors = vErrors;
  return errors === 0;
}
validate36.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateProblem = validate37;
const schema78 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:Problem:1",
  title: "Problem",
  description:
    "A business error, served as application/problem+json (RFC 9457) and major-versioned with this family. Its type, title, status, code, retryable and correlationId members mean what they mean in the frozen BootstrapProblem, whose open code takes every ProblemCode, so a client of any age reads that core (decodeProblemCore in src/problems.ts). Text that may hold user data travels only in message, as labelled Content.",
  type: "object",
  additionalProperties: false,
  required: ["type", "title", "status", "code", "retryable", "correlationId"],
  properties: {
    type: {
      description: "urn:factory:problem:<code>.",
      type: "string",
      format: "uri",
      pattern: "^urn:factory:problem:[A-Za-z][A-Za-z0-9_]{0,63}$",
    },
    title: {
      description: "A short summary of the code; the same for every occurrence (RFC 9457 §3.1.3).",
      type: "string",
      minLength: 1,
      maxLength: 200,
    },
    status: {
      description: "The HTTP status the code maps to, and the status of the response that carries it.",
      type: "integer",
      minimum: 400,
      maximum: 599,
    },
    code: { $ref: "urn:factory:common:ProblemCode:1" },
    retryable: { type: "boolean" },
    correlationId: { $ref: "urn:factory:common:Id:1" },
    message: { $ref: "urn:factory:common:ContentOfText:1" },
    currentRevision: { $ref: "urn:factory:common:Id:1" },
    retryAfterMs: { type: "integer", minimum: 0, maximum: 9007199254740991 },
    recovery: {
      description: "What the caller may do next.",
      type: "object",
      additionalProperties: false,
      required: ["kind"],
      properties: {
        kind: { type: "string", pattern: "^[a-z][a-z0-9_]{0,63}$" },
        permittedAction: { type: "string", pattern: "^[a-z][a-z0-9_]{0,63}$" },
        reference: { $ref: "urn:factory:common:Id:1" },
      },
    },
  },
};
const schema79 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:ProblemCode:1",
  title: "ProblemCode",
  description:
    "The closed error vocabulary every surface shares. Codes are kept verbatim from the designs that own them, mixed casing included. HTTP maps each code to a status (HTTP_STATUS in src/problems.ts); a Temporal activity failure carries the code as its ApplicationFailure type, so a workflow can branch on it.",
  type: "string",
  enum: [
    "unauthenticated",
    "invalid_request",
    "IDEMPOTENCY_CONFLICT",
    "stale_revision",
    "attempt_superseded",
    "access_denied",
    "project_required",
    "unroutable",
    "client_too_old",
    "unsupported_version",
    "cursor_expired",
    "transcript_expired",
    "MIGRATION_REQUIRED",
    "runtime_revoked",
    "AUTH_ISOLATION_UNSUPPORTED",
    "quarantined",
    "redacted",
    "POLICY_STORE_UNAVAILABLE",
    "FORBIDDEN_AGENT_CONFIG_WRITE",
    "INVARIANT_FLOOR_VIOLATION",
    "PRIVILEGED_KEY_UNCITED",
    "SETTINGS_VALIDATION_FAILED",
    "EMPTY_ACTIVE_BINDING",
    "UNVERIFIED_CLOSING_EVIDENCE",
    "validator_pending",
    "turn_lost",
  ],
};
const formats4 = req0.uri;
const pattern44 = new RegExp("^urn:factory:problem:[A-Za-z][A-Za-z0-9_]{0,63}$", "u");
const schema81 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:ContentOfText:1",
  title: "ContentOfText",
  description:
    "The envelope of every contract that carries content: the value inline or by reference, with its labels, provenance and disclosure scope. A template: a field uses it as x-factory-generic { of: Content, arg: <id> }.",
  type: "object",
  additionalProperties: false,
  required: ["schemaId", "value", "labels", "provenanceRef", "disclosureScopeRef"],
  properties: {
    schemaId: {
      description: "The schema of the content, inline or referenced; each instance pins it to its argument.",
      const: "urn:factory:common:Text:1",
    },
    value: {
      type: "object",
      discriminator: { propertyName: "variant" },
      oneOf: [
        {
          type: "object",
          additionalProperties: false,
          required: ["variant", "data"],
          properties: { variant: { const: "inline" }, data: { $ref: "urn:factory:common:Text:1" } },
        },
        {
          type: "object",
          additionalProperties: false,
          required: ["variant", "ref"],
          properties: {
            variant: { const: "ref" },
            ref: {
              description:
                "A reference to a stored object. It carries its project (a reference never crosses projects: rule ref-in-project in src/rules.ts), its labels and its provenance. An opaque ID gives no access.",
              type: "object",
              additionalProperties: false,
              required: ["projectId", "kind", "id", "schemaId", "labels", "provenanceRef"],
              properties: {
                projectId: { $ref: "urn:factory:common:ProjectId:1" },
                kind: { type: "string", pattern: "^[a-z][a-z0-9_]{0,63}$" },
                id: { $ref: "urn:factory:common:Id:1" },
                revision: { $ref: "urn:factory:common:Id:1" },
                digest: { $ref: "urn:factory:common:Digest:1" },
                schemaId: { const: "urn:factory:common:Text:1" },
                labels: { $ref: "urn:factory:common:Labels:1" },
                provenanceRef: { $ref: "urn:factory:common:Id:1" },
                released: { $ref: "urn:factory:common:Id:1" },
              },
            },
          },
        },
      ],
    },
    labels: { $ref: "urn:factory:common:Labels:1" },
    provenanceRef: { $ref: "urn:factory:common:Id:1" },
    disclosureScopeRef: { $ref: "urn:factory:common:Id:1" },
    released: { $ref: "urn:factory:common:Id:1" },
  },
};
const schema82 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:Text:1",
  title: "Text",
  description: "Human-readable text. A field that carries it as content instantiates Content with it as the argument.",
  type: "string",
};
function validate38(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:common:ContentOfText:1" */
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
    if (data.schemaId === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "schemaId" },
        message: "must have required property '" + "schemaId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.value === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "value" },
        message: "must have required property '" + "value" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.labels === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "labels" },
        message: "must have required property '" + "labels" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.provenanceRef === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "provenanceRef" },
        message: "must have required property '" + "provenanceRef" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.disclosureScopeRef === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "disclosureScopeRef" },
        message: "must have required property '" + "disclosureScopeRef" + "'",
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
          key0 === "schemaId" ||
          key0 === "value" ||
          key0 === "labels" ||
          key0 === "provenanceRef" ||
          key0 === "disclosureScopeRef" ||
          key0 === "released"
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
    if (data.schemaId !== undefined) {
      if ("urn:factory:common:Text:1" !== data.schemaId) {
        const err6 = {
          instancePath: instancePath + "/schemaId",
          schemaPath: "#/properties/schemaId/const",
          keyword: "const",
          params: { allowedValue: "urn:factory:common:Text:1" },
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
    if (data.value !== undefined) {
      let data1 = data.value;
      if (data1 && typeof data1 == "object" && !Array.isArray(data1)) {
        const tag0 = data1.variant;
        if (typeof tag0 == "string") {
          if (tag0 === "inline") {
            if (data1 && typeof data1 == "object" && !Array.isArray(data1)) {
              if (data1.variant === undefined) {
                const err7 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/properties/value/oneOf/0/required",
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
              if (data1.data === undefined) {
                const err8 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/properties/value/oneOf/0/required",
                  keyword: "required",
                  params: { missingProperty: "data" },
                  message: "must have required property '" + "data" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err8];
                } else {
                  vErrors.push(err8);
                }
                errors++;
              }
              for (const key1 in data1) {
                if (!(key1 === "variant" || key1 === "data")) {
                  const err9 = {
                    instancePath: instancePath + "/value",
                    schemaPath: "#/properties/value/oneOf/0/additionalProperties",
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
              if (data1.variant !== undefined) {
                if ("inline" !== data1.variant) {
                  const err10 = {
                    instancePath: instancePath + "/value/variant",
                    schemaPath: "#/properties/value/oneOf/0/properties/variant/const",
                    keyword: "const",
                    params: { allowedValue: "inline" },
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
              if (data1.data !== undefined) {
                if (typeof data1.data !== "string") {
                  const err11 = {
                    instancePath: instancePath + "/value/data",
                    schemaPath: "urn:factory:common:Text:1/type",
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
            } else {
              const err12 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/properties/value/oneOf/0/type",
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
            var props0 = true;
          } else if (tag0 === "ref") {
            if (data1 && typeof data1 == "object" && !Array.isArray(data1)) {
              if (data1.variant === undefined) {
                const err13 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/properties/value/oneOf/1/required",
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
              if (data1.ref === undefined) {
                const err14 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/properties/value/oneOf/1/required",
                  keyword: "required",
                  params: { missingProperty: "ref" },
                  message: "must have required property '" + "ref" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err14];
                } else {
                  vErrors.push(err14);
                }
                errors++;
              }
              for (const key2 in data1) {
                if (!(key2 === "variant" || key2 === "ref")) {
                  const err15 = {
                    instancePath: instancePath + "/value",
                    schemaPath: "#/properties/value/oneOf/1/additionalProperties",
                    keyword: "additionalProperties",
                    params: { additionalProperty: key2 },
                    message: "must NOT have additional properties",
                  };
                  if (vErrors === null) {
                    vErrors = [err15];
                  } else {
                    vErrors.push(err15);
                  }
                  errors++;
                }
              }
              if (data1.variant !== undefined) {
                if ("ref" !== data1.variant) {
                  const err16 = {
                    instancePath: instancePath + "/value/variant",
                    schemaPath: "#/properties/value/oneOf/1/properties/variant/const",
                    keyword: "const",
                    params: { allowedValue: "ref" },
                    message: "must be equal to constant",
                  };
                  if (vErrors === null) {
                    vErrors = [err16];
                  } else {
                    vErrors.push(err16);
                  }
                  errors++;
                }
              }
              if (data1.ref !== undefined) {
                let data5 = data1.ref;
                if (data5 && typeof data5 == "object" && !Array.isArray(data5)) {
                  if (data5.projectId === undefined) {
                    const err17 = {
                      instancePath: instancePath + "/value/ref",
                      schemaPath: "#/properties/value/oneOf/1/properties/ref/required",
                      keyword: "required",
                      params: { missingProperty: "projectId" },
                      message: "must have required property '" + "projectId" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err17];
                    } else {
                      vErrors.push(err17);
                    }
                    errors++;
                  }
                  if (data5.kind === undefined) {
                    const err18 = {
                      instancePath: instancePath + "/value/ref",
                      schemaPath: "#/properties/value/oneOf/1/properties/ref/required",
                      keyword: "required",
                      params: { missingProperty: "kind" },
                      message: "must have required property '" + "kind" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err18];
                    } else {
                      vErrors.push(err18);
                    }
                    errors++;
                  }
                  if (data5.id === undefined) {
                    const err19 = {
                      instancePath: instancePath + "/value/ref",
                      schemaPath: "#/properties/value/oneOf/1/properties/ref/required",
                      keyword: "required",
                      params: { missingProperty: "id" },
                      message: "must have required property '" + "id" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err19];
                    } else {
                      vErrors.push(err19);
                    }
                    errors++;
                  }
                  if (data5.schemaId === undefined) {
                    const err20 = {
                      instancePath: instancePath + "/value/ref",
                      schemaPath: "#/properties/value/oneOf/1/properties/ref/required",
                      keyword: "required",
                      params: { missingProperty: "schemaId" },
                      message: "must have required property '" + "schemaId" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err20];
                    } else {
                      vErrors.push(err20);
                    }
                    errors++;
                  }
                  if (data5.labels === undefined) {
                    const err21 = {
                      instancePath: instancePath + "/value/ref",
                      schemaPath: "#/properties/value/oneOf/1/properties/ref/required",
                      keyword: "required",
                      params: { missingProperty: "labels" },
                      message: "must have required property '" + "labels" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err21];
                    } else {
                      vErrors.push(err21);
                    }
                    errors++;
                  }
                  if (data5.provenanceRef === undefined) {
                    const err22 = {
                      instancePath: instancePath + "/value/ref",
                      schemaPath: "#/properties/value/oneOf/1/properties/ref/required",
                      keyword: "required",
                      params: { missingProperty: "provenanceRef" },
                      message: "must have required property '" + "provenanceRef" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err22];
                    } else {
                      vErrors.push(err22);
                    }
                    errors++;
                  }
                  for (const key3 in data5) {
                    if (!func1.call(schema81.properties.value.oneOf[1].properties.ref.properties, key3)) {
                      const err23 = {
                        instancePath: instancePath + "/value/ref",
                        schemaPath: "#/properties/value/oneOf/1/properties/ref/additionalProperties",
                        keyword: "additionalProperties",
                        params: { additionalProperty: key3 },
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
                  if (data5.projectId !== undefined) {
                    let data6 = data5.projectId;
                    if (typeof data6 === "string") {
                      if (!pattern4.test(data6)) {
                        const err24 = {
                          instancePath: instancePath + "/value/ref/projectId",
                          schemaPath: "urn:factory:common:ProjectId:1/pattern",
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
                        instancePath: instancePath + "/value/ref/projectId",
                        schemaPath: "urn:factory:common:ProjectId:1/type",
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
                  if (data5.kind !== undefined) {
                    let data7 = data5.kind;
                    if (typeof data7 === "string") {
                      if (!pattern20.test(data7)) {
                        const err26 = {
                          instancePath: instancePath + "/value/ref/kind",
                          schemaPath: "#/properties/value/oneOf/1/properties/ref/properties/kind/pattern",
                          keyword: "pattern",
                          params: { pattern: "^[a-z][a-z0-9_]{0,63}$" },
                          message: 'must match pattern "' + "^[a-z][a-z0-9_]{0,63}$" + '"',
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
                        instancePath: instancePath + "/value/ref/kind",
                        schemaPath: "#/properties/value/oneOf/1/properties/ref/properties/kind/type",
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
                  if (data5.id !== undefined) {
                    let data8 = data5.id;
                    if (typeof data8 === "string") {
                      if (!pattern4.test(data8)) {
                        const err28 = {
                          instancePath: instancePath + "/value/ref/id",
                          schemaPath: "urn:factory:common:Id:1/pattern",
                          keyword: "pattern",
                          params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                          message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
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
                        instancePath: instancePath + "/value/ref/id",
                        schemaPath: "urn:factory:common:Id:1/type",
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
                  if (data5.revision !== undefined) {
                    let data9 = data5.revision;
                    if (typeof data9 === "string") {
                      if (!pattern4.test(data9)) {
                        const err30 = {
                          instancePath: instancePath + "/value/ref/revision",
                          schemaPath: "urn:factory:common:Id:1/pattern",
                          keyword: "pattern",
                          params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                          message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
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
                        instancePath: instancePath + "/value/ref/revision",
                        schemaPath: "urn:factory:common:Id:1/type",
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
                  if (data5.digest !== undefined) {
                    let data10 = data5.digest;
                    if (typeof data10 === "string") {
                      if (!pattern26.test(data10)) {
                        const err32 = {
                          instancePath: instancePath + "/value/ref/digest",
                          schemaPath: "urn:factory:common:Digest:1/pattern",
                          keyword: "pattern",
                          params: { pattern: "^sha256:[0-9a-f]{64}$" },
                          message: 'must match pattern "' + "^sha256:[0-9a-f]{64}$" + '"',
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
                        instancePath: instancePath + "/value/ref/digest",
                        schemaPath: "urn:factory:common:Digest:1/type",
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
                  if (data5.schemaId !== undefined) {
                    if ("urn:factory:common:Text:1" !== data5.schemaId) {
                      const err34 = {
                        instancePath: instancePath + "/value/ref/schemaId",
                        schemaPath: "#/properties/value/oneOf/1/properties/ref/properties/schemaId/const",
                        keyword: "const",
                        params: { allowedValue: "urn:factory:common:Text:1" },
                        message: "must be equal to constant",
                      };
                      if (vErrors === null) {
                        vErrors = [err34];
                      } else {
                        vErrors.push(err34);
                      }
                      errors++;
                    }
                  }
                  if (data5.labels !== undefined) {
                    if (
                      !validate33(data5.labels, {
                        instancePath: instancePath + "/value/ref/labels",
                        parentData: data5,
                        parentDataProperty: "labels",
                        rootData,
                        dynamicAnchors,
                      })
                    ) {
                      vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
                      errors = vErrors.length;
                    }
                  }
                  if (data5.provenanceRef !== undefined) {
                    let data13 = data5.provenanceRef;
                    if (typeof data13 === "string") {
                      if (!pattern4.test(data13)) {
                        const err35 = {
                          instancePath: instancePath + "/value/ref/provenanceRef",
                          schemaPath: "urn:factory:common:Id:1/pattern",
                          keyword: "pattern",
                          params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                          message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                        };
                        if (vErrors === null) {
                          vErrors = [err35];
                        } else {
                          vErrors.push(err35);
                        }
                        errors++;
                      }
                    } else {
                      const err36 = {
                        instancePath: instancePath + "/value/ref/provenanceRef",
                        schemaPath: "urn:factory:common:Id:1/type",
                        keyword: "type",
                        params: { type: "string" },
                        message: "must be string",
                      };
                      if (vErrors === null) {
                        vErrors = [err36];
                      } else {
                        vErrors.push(err36);
                      }
                      errors++;
                    }
                  }
                  if (data5.released !== undefined) {
                    let data14 = data5.released;
                    if (typeof data14 === "string") {
                      if (!pattern4.test(data14)) {
                        const err37 = {
                          instancePath: instancePath + "/value/ref/released",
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
                        instancePath: instancePath + "/value/ref/released",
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
                    instancePath: instancePath + "/value/ref",
                    schemaPath: "#/properties/value/oneOf/1/properties/ref/type",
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
              }
            } else {
              const err40 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/properties/value/oneOf/1/type",
                keyword: "type",
                params: { type: "object" },
                message: "must be object",
              };
              if (vErrors === null) {
                vErrors = [err40];
              } else {
                vErrors.push(err40);
              }
              errors++;
            }
            if (props0 !== true) {
              props0 = true;
            }
          } else {
            const err41 = {
              instancePath: instancePath + "/value",
              schemaPath: "#/properties/value/discriminator",
              keyword: "discriminator",
              params: { error: "mapping", tag: "variant", tagValue: tag0 },
              message: 'value of tag "variant" must be in oneOf',
            };
            if (vErrors === null) {
              vErrors = [err41];
            } else {
              vErrors.push(err41);
            }
            errors++;
          }
        } else {
          const err42 = {
            instancePath: instancePath + "/value",
            schemaPath: "#/properties/value/discriminator",
            keyword: "discriminator",
            params: { error: "tag", tag: "variant", tagValue: tag0 },
            message: 'tag "variant" must be string',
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
          instancePath: instancePath + "/value",
          schemaPath: "#/properties/value/type",
          keyword: "type",
          params: { type: "object" },
          message: "must be object",
        };
        if (vErrors === null) {
          vErrors = [err43];
        } else {
          vErrors.push(err43);
        }
        errors++;
      }
    }
    if (data.labels !== undefined) {
      if (
        !validate33(data.labels, {
          instancePath: instancePath + "/labels",
          parentData: data,
          parentDataProperty: "labels",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data.provenanceRef !== undefined) {
      let data16 = data.provenanceRef;
      if (typeof data16 === "string") {
        if (!pattern4.test(data16)) {
          const err44 = {
            instancePath: instancePath + "/provenanceRef",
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
          instancePath: instancePath + "/provenanceRef",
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
    if (data.disclosureScopeRef !== undefined) {
      let data17 = data.disclosureScopeRef;
      if (typeof data17 === "string") {
        if (!pattern4.test(data17)) {
          const err46 = {
            instancePath: instancePath + "/disclosureScopeRef",
            schemaPath: "urn:factory:common:Id:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
            message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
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
          instancePath: instancePath + "/disclosureScopeRef",
          schemaPath: "urn:factory:common:Id:1/type",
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
    if (data.released !== undefined) {
      let data18 = data.released;
      if (typeof data18 === "string") {
        if (!pattern4.test(data18)) {
          const err48 = {
            instancePath: instancePath + "/released",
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
          instancePath: instancePath + "/released",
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
  } else {
    const err50 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "object" },
      message: "must be object",
    };
    if (vErrors === null) {
      vErrors = [err50];
    } else {
      vErrors.push(err50);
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
  /*# sourceURL="urn:factory:common:Problem:1" */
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
    if (data.type === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "type" },
        message: "must have required property '" + "type" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.title === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "title" },
        message: "must have required property '" + "title" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.status === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "status" },
        message: "must have required property '" + "status" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.code === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "code" },
        message: "must have required property '" + "code" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.retryable === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "retryable" },
        message: "must have required property '" + "retryable" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.correlationId === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "correlationId" },
        message: "must have required property '" + "correlationId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err5];
      } else {
        vErrors.push(err5);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!func1.call(schema78.properties, key0)) {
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
    if (data.type !== undefined) {
      let data0 = data.type;
      if (typeof data0 === "string") {
        if (!pattern44.test(data0)) {
          const err7 = {
            instancePath: instancePath + "/type",
            schemaPath: "#/properties/type/pattern",
            keyword: "pattern",
            params: { pattern: "^urn:factory:problem:[A-Za-z][A-Za-z0-9_]{0,63}$" },
            message: 'must match pattern "' + "^urn:factory:problem:[A-Za-z][A-Za-z0-9_]{0,63}$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err7];
          } else {
            vErrors.push(err7);
          }
          errors++;
        }
        if (!formats4(data0)) {
          const err8 = {
            instancePath: instancePath + "/type",
            schemaPath: "#/properties/type/format",
            keyword: "format",
            params: { format: "uri" },
            message: 'must match format "' + "uri" + '"',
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
          instancePath: instancePath + "/type",
          schemaPath: "#/properties/type/type",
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
    if (data.title !== undefined) {
      let data1 = data.title;
      if (typeof data1 === "string") {
        if (func4(data1) > 200) {
          const err10 = {
            instancePath: instancePath + "/title",
            schemaPath: "#/properties/title/maxLength",
            keyword: "maxLength",
            params: { limit: 200 },
            message: "must NOT have more than 200 characters",
          };
          if (vErrors === null) {
            vErrors = [err10];
          } else {
            vErrors.push(err10);
          }
          errors++;
        }
        if (func4(data1) < 1) {
          const err11 = {
            instancePath: instancePath + "/title",
            schemaPath: "#/properties/title/minLength",
            keyword: "minLength",
            params: { limit: 1 },
            message: "must NOT have fewer than 1 characters",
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
          instancePath: instancePath + "/title",
          schemaPath: "#/properties/title/type",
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
    if (data.status !== undefined) {
      let data2 = data.status;
      if (!(typeof data2 == "number" && !(data2 % 1) && !isNaN(data2) && isFinite(data2))) {
        const err13 = {
          instancePath: instancePath + "/status",
          schemaPath: "#/properties/status/type",
          keyword: "type",
          params: { type: "integer" },
          message: "must be integer",
        };
        if (vErrors === null) {
          vErrors = [err13];
        } else {
          vErrors.push(err13);
        }
        errors++;
      }
      if (typeof data2 == "number" && isFinite(data2)) {
        if (data2 > 599 || isNaN(data2)) {
          const err14 = {
            instancePath: instancePath + "/status",
            schemaPath: "#/properties/status/maximum",
            keyword: "maximum",
            params: { comparison: "<=", limit: 599 },
            message: "must be <= 599",
          };
          if (vErrors === null) {
            vErrors = [err14];
          } else {
            vErrors.push(err14);
          }
          errors++;
        }
        if (data2 < 400 || isNaN(data2)) {
          const err15 = {
            instancePath: instancePath + "/status",
            schemaPath: "#/properties/status/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 400 },
            message: "must be >= 400",
          };
          if (vErrors === null) {
            vErrors = [err15];
          } else {
            vErrors.push(err15);
          }
          errors++;
        }
      }
    }
    if (data.code !== undefined) {
      let data3 = data.code;
      if (typeof data3 !== "string") {
        const err16 = {
          instancePath: instancePath + "/code",
          schemaPath: "urn:factory:common:ProblemCode:1/type",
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
          data3 === "unauthenticated" ||
          data3 === "invalid_request" ||
          data3 === "IDEMPOTENCY_CONFLICT" ||
          data3 === "stale_revision" ||
          data3 === "attempt_superseded" ||
          data3 === "access_denied" ||
          data3 === "project_required" ||
          data3 === "unroutable" ||
          data3 === "client_too_old" ||
          data3 === "unsupported_version" ||
          data3 === "cursor_expired" ||
          data3 === "transcript_expired" ||
          data3 === "MIGRATION_REQUIRED" ||
          data3 === "runtime_revoked" ||
          data3 === "AUTH_ISOLATION_UNSUPPORTED" ||
          data3 === "quarantined" ||
          data3 === "redacted" ||
          data3 === "POLICY_STORE_UNAVAILABLE" ||
          data3 === "FORBIDDEN_AGENT_CONFIG_WRITE" ||
          data3 === "INVARIANT_FLOOR_VIOLATION" ||
          data3 === "PRIVILEGED_KEY_UNCITED" ||
          data3 === "SETTINGS_VALIDATION_FAILED" ||
          data3 === "EMPTY_ACTIVE_BINDING" ||
          data3 === "UNVERIFIED_CLOSING_EVIDENCE" ||
          data3 === "validator_pending" ||
          data3 === "turn_lost"
        )
      ) {
        const err17 = {
          instancePath: instancePath + "/code",
          schemaPath: "urn:factory:common:ProblemCode:1/enum",
          keyword: "enum",
          params: { allowedValues: schema79.enum },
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
    if (data.retryable !== undefined) {
      if (typeof data.retryable !== "boolean") {
        const err18 = {
          instancePath: instancePath + "/retryable",
          schemaPath: "#/properties/retryable/type",
          keyword: "type",
          params: { type: "boolean" },
          message: "must be boolean",
        };
        if (vErrors === null) {
          vErrors = [err18];
        } else {
          vErrors.push(err18);
        }
        errors++;
      }
    }
    if (data.correlationId !== undefined) {
      let data5 = data.correlationId;
      if (typeof data5 === "string") {
        if (!pattern4.test(data5)) {
          const err19 = {
            instancePath: instancePath + "/correlationId",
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
          instancePath: instancePath + "/correlationId",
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
    if (data.message !== undefined) {
      if (
        !validate38(data.message, {
          instancePath: instancePath + "/message",
          parentData: data,
          parentDataProperty: "message",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate38.errors : vErrors.concat(validate38.errors);
        errors = vErrors.length;
      }
    }
    if (data.currentRevision !== undefined) {
      let data7 = data.currentRevision;
      if (typeof data7 === "string") {
        if (!pattern4.test(data7)) {
          const err21 = {
            instancePath: instancePath + "/currentRevision",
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
          instancePath: instancePath + "/currentRevision",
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
    if (data.retryAfterMs !== undefined) {
      let data8 = data.retryAfterMs;
      if (!(typeof data8 == "number" && !(data8 % 1) && !isNaN(data8) && isFinite(data8))) {
        const err23 = {
          instancePath: instancePath + "/retryAfterMs",
          schemaPath: "#/properties/retryAfterMs/type",
          keyword: "type",
          params: { type: "integer" },
          message: "must be integer",
        };
        if (vErrors === null) {
          vErrors = [err23];
        } else {
          vErrors.push(err23);
        }
        errors++;
      }
      if (typeof data8 == "number" && isFinite(data8)) {
        if (data8 > 9007199254740991 || isNaN(data8)) {
          const err24 = {
            instancePath: instancePath + "/retryAfterMs",
            schemaPath: "#/properties/retryAfterMs/maximum",
            keyword: "maximum",
            params: { comparison: "<=", limit: 9007199254740991 },
            message: "must be <= 9007199254740991",
          };
          if (vErrors === null) {
            vErrors = [err24];
          } else {
            vErrors.push(err24);
          }
          errors++;
        }
        if (data8 < 0 || isNaN(data8)) {
          const err25 = {
            instancePath: instancePath + "/retryAfterMs",
            schemaPath: "#/properties/retryAfterMs/minimum",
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
      }
    }
    if (data.recovery !== undefined) {
      let data9 = data.recovery;
      if (data9 && typeof data9 == "object" && !Array.isArray(data9)) {
        if (data9.kind === undefined) {
          const err26 = {
            instancePath: instancePath + "/recovery",
            schemaPath: "#/properties/recovery/required",
            keyword: "required",
            params: { missingProperty: "kind" },
            message: "must have required property '" + "kind" + "'",
          };
          if (vErrors === null) {
            vErrors = [err26];
          } else {
            vErrors.push(err26);
          }
          errors++;
        }
        for (const key1 in data9) {
          if (!(key1 === "kind" || key1 === "permittedAction" || key1 === "reference")) {
            const err27 = {
              instancePath: instancePath + "/recovery",
              schemaPath: "#/properties/recovery/additionalProperties",
              keyword: "additionalProperties",
              params: { additionalProperty: key1 },
              message: "must NOT have additional properties",
            };
            if (vErrors === null) {
              vErrors = [err27];
            } else {
              vErrors.push(err27);
            }
            errors++;
          }
        }
        if (data9.kind !== undefined) {
          let data10 = data9.kind;
          if (typeof data10 === "string") {
            if (!pattern20.test(data10)) {
              const err28 = {
                instancePath: instancePath + "/recovery/kind",
                schemaPath: "#/properties/recovery/properties/kind/pattern",
                keyword: "pattern",
                params: { pattern: "^[a-z][a-z0-9_]{0,63}$" },
                message: 'must match pattern "' + "^[a-z][a-z0-9_]{0,63}$" + '"',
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
              instancePath: instancePath + "/recovery/kind",
              schemaPath: "#/properties/recovery/properties/kind/type",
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
        if (data9.permittedAction !== undefined) {
          let data11 = data9.permittedAction;
          if (typeof data11 === "string") {
            if (!pattern20.test(data11)) {
              const err30 = {
                instancePath: instancePath + "/recovery/permittedAction",
                schemaPath: "#/properties/recovery/properties/permittedAction/pattern",
                keyword: "pattern",
                params: { pattern: "^[a-z][a-z0-9_]{0,63}$" },
                message: 'must match pattern "' + "^[a-z][a-z0-9_]{0,63}$" + '"',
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
              instancePath: instancePath + "/recovery/permittedAction",
              schemaPath: "#/properties/recovery/properties/permittedAction/type",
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
        if (data9.reference !== undefined) {
          let data12 = data9.reference;
          if (typeof data12 === "string") {
            if (!pattern4.test(data12)) {
              const err32 = {
                instancePath: instancePath + "/recovery/reference",
                schemaPath: "urn:factory:common:Id:1/pattern",
                keyword: "pattern",
                params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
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
              instancePath: instancePath + "/recovery/reference",
              schemaPath: "urn:factory:common:Id:1/type",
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
      } else {
        const err34 = {
          instancePath: instancePath + "/recovery",
          schemaPath: "#/properties/recovery/type",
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
  return errors === 0;
}
validate37.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateProblemCode = validate42;
function validate42(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:common:ProblemCode:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate42.evaluated;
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
      data === "unauthenticated" ||
      data === "invalid_request" ||
      data === "IDEMPOTENCY_CONFLICT" ||
      data === "stale_revision" ||
      data === "attempt_superseded" ||
      data === "access_denied" ||
      data === "project_required" ||
      data === "unroutable" ||
      data === "client_too_old" ||
      data === "unsupported_version" ||
      data === "cursor_expired" ||
      data === "transcript_expired" ||
      data === "MIGRATION_REQUIRED" ||
      data === "runtime_revoked" ||
      data === "AUTH_ISOLATION_UNSUPPORTED" ||
      data === "quarantined" ||
      data === "redacted" ||
      data === "POLICY_STORE_UNAVAILABLE" ||
      data === "FORBIDDEN_AGENT_CONFIG_WRITE" ||
      data === "INVARIANT_FLOOR_VIOLATION" ||
      data === "PRIVILEGED_KEY_UNCITED" ||
      data === "SETTINGS_VALIDATION_FAILED" ||
      data === "EMPTY_ACTIVE_BINDING" ||
      data === "UNVERIFIED_CLOSING_EVIDENCE" ||
      data === "validator_pending" ||
      data === "turn_lost"
    )
  ) {
    const err1 = {
      instancePath,
      schemaPath: "#/enum",
      keyword: "enum",
      params: { allowedValues: schema79.enum },
      message: "must be equal to one of the allowed values",
    };
    if (vErrors === null) {
      vErrors = [err1];
    } else {
      vErrors.push(err1);
    }
    errors++;
  }
  validate42.errors = vErrors;
  return errors === 0;
}
validate42.evaluated = { dynamicProps: false, dynamicItems: false };
export const validateProjectId = validate43;
function validate43(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:common:ProjectId:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate43.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (typeof data === "string") {
    if (!pattern4.test(data)) {
      const err0 = {
        instancePath,
        schemaPath: "#/pattern",
        keyword: "pattern",
        params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
        message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
  } else {
    const err1 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "string" },
      message: "must be string",
    };
    if (vErrors === null) {
      vErrors = [err1];
    } else {
      vErrors.push(err1);
    }
    errors++;
  }
  validate43.errors = vErrors;
  return errors === 0;
}
validate43.evaluated = { dynamicProps: false, dynamicItems: false };
export const validateProvenance = validate44;
const schema96 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:Provenance:1",
  title: "Provenance",
  description: "Where content came from. Unknown provenance is untrusted; derived content keeps its parents' labels.",
  type: "object",
  additionalProperties: false,
  required: ["provenanceId", "sourceKind", "producer", "parentRefs", "observedAt", "labels"],
  properties: {
    provenanceId: { $ref: "urn:factory:common:Id:1" },
    sourceKind: { type: "string", pattern: "^[a-z][a-z0-9_]{0,63}$" },
    connectorInstanceId: { $ref: "urn:factory:common:Id:1" },
    sourceObjectId: { $ref: "urn:factory:common:Id:1" },
    sourceRevision: { $ref: "urn:factory:common:Id:1" },
    authorshipProofRef: { $ref: "urn:factory:common:Id:1" },
    producer: { $ref: "urn:factory:common:ActorRef:1" },
    parentRefs: { type: "array", items: { $ref: "urn:factory:common:Id:1" }, uniqueItems: true, "x-factory-set": true },
    observedAt: { $ref: "urn:factory:common:Instant:1" },
    labels: { $ref: "urn:factory:common:Labels:1" },
  },
};
function validate44(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:common:Provenance:1" */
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
    if (data.provenanceId === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "provenanceId" },
        message: "must have required property '" + "provenanceId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.sourceKind === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "sourceKind" },
        message: "must have required property '" + "sourceKind" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.producer === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "producer" },
        message: "must have required property '" + "producer" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.parentRefs === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "parentRefs" },
        message: "must have required property '" + "parentRefs" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.observedAt === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "observedAt" },
        message: "must have required property '" + "observedAt" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.labels === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "labels" },
        message: "must have required property '" + "labels" + "'",
      };
      if (vErrors === null) {
        vErrors = [err5];
      } else {
        vErrors.push(err5);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!func1.call(schema96.properties, key0)) {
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
    if (data.provenanceId !== undefined) {
      let data0 = data.provenanceId;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
          const err7 = {
            instancePath: instancePath + "/provenanceId",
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
          instancePath: instancePath + "/provenanceId",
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
    if (data.sourceKind !== undefined) {
      let data1 = data.sourceKind;
      if (typeof data1 === "string") {
        if (!pattern20.test(data1)) {
          const err9 = {
            instancePath: instancePath + "/sourceKind",
            schemaPath: "#/properties/sourceKind/pattern",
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
          instancePath: instancePath + "/sourceKind",
          schemaPath: "#/properties/sourceKind/type",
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
      let data2 = data.connectorInstanceId;
      if (typeof data2 === "string") {
        if (!pattern4.test(data2)) {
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
    if (data.sourceObjectId !== undefined) {
      let data3 = data.sourceObjectId;
      if (typeof data3 === "string") {
        if (!pattern4.test(data3)) {
          const err13 = {
            instancePath: instancePath + "/sourceObjectId",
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
          instancePath: instancePath + "/sourceObjectId",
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
    if (data.sourceRevision !== undefined) {
      let data4 = data.sourceRevision;
      if (typeof data4 === "string") {
        if (!pattern4.test(data4)) {
          const err15 = {
            instancePath: instancePath + "/sourceRevision",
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
          instancePath: instancePath + "/sourceRevision",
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
    if (data.authorshipProofRef !== undefined) {
      let data5 = data.authorshipProofRef;
      if (typeof data5 === "string") {
        if (!pattern4.test(data5)) {
          const err17 = {
            instancePath: instancePath + "/authorshipProofRef",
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
          instancePath: instancePath + "/authorshipProofRef",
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
    if (data.producer !== undefined) {
      if (
        !validate20(data.producer, {
          instancePath: instancePath + "/producer",
          parentData: data,
          parentDataProperty: "producer",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate20.errors : vErrors.concat(validate20.errors);
        errors = vErrors.length;
      }
    }
    if (data.parentRefs !== undefined) {
      let data7 = data.parentRefs;
      if (Array.isArray(data7)) {
        const len0 = data7.length;
        for (let i0 = 0; i0 < len0; i0++) {
          let data8 = data7[i0];
          if (typeof data8 === "string") {
            if (!pattern4.test(data8)) {
              const err19 = {
                instancePath: instancePath + "/parentRefs/" + i0,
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
              instancePath: instancePath + "/parentRefs/" + i0,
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
        let i1 = data7.length;
        let j0;
        if (i1 > 1) {
          outer0: for (; i1--; ) {
            for (j0 = i1; j0--; ) {
              if (func0(data7[i1], data7[j0])) {
                const err21 = {
                  instancePath: instancePath + "/parentRefs",
                  schemaPath: "#/properties/parentRefs/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i1, j: j0 },
                  message: "must NOT have duplicate items (items ## " + j0 + " and " + i1 + " are identical)",
                };
                if (vErrors === null) {
                  vErrors = [err21];
                } else {
                  vErrors.push(err21);
                }
                errors++;
                break outer0;
              }
            }
          }
        }
      } else {
        const err22 = {
          instancePath: instancePath + "/parentRefs",
          schemaPath: "#/properties/parentRefs/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err22];
        } else {
          vErrors.push(err22);
        }
        errors++;
      }
    }
    if (data.observedAt !== undefined) {
      let data9 = data.observedAt;
      if (typeof data9 === "string") {
        if (!pattern25.test(data9)) {
          const err23 = {
            instancePath: instancePath + "/observedAt",
            schemaPath: "urn:factory:common:Instant:1/pattern",
            keyword: "pattern",
            params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
            message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err23];
          } else {
            vErrors.push(err23);
          }
          errors++;
        }
        if (!formats0(data9)) {
          const err24 = {
            instancePath: instancePath + "/observedAt",
            schemaPath: "urn:factory:common:Instant:1/format",
            keyword: "format",
            params: { format: "date-time" },
            message: 'must match format "' + "date-time" + '"',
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
          instancePath: instancePath + "/observedAt",
          schemaPath: "urn:factory:common:Instant:1/type",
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
    if (data.labels !== undefined) {
      if (
        !validate33(data.labels, {
          instancePath: instancePath + "/labels",
          parentData: data,
          parentDataProperty: "labels",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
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
  validate44.errors = vErrors;
  return errors === 0;
}
validate44.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateRef = validate47;
const schema104 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:Ref:1",
  title: "Ref",
  description:
    "A reference to a stored object. It carries its project (a reference never crosses projects: rule ref-in-project in src/rules.ts), its labels and its provenance. An opaque ID gives no access.",
  type: "object",
  additionalProperties: false,
  required: ["projectId", "kind", "id", "schemaId", "labels", "provenanceRef"],
  properties: {
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    kind: { type: "string", pattern: "^[a-z][a-z0-9_]{0,63}$" },
    id: { $ref: "urn:factory:common:Id:1" },
    revision: { $ref: "urn:factory:common:Id:1" },
    digest: { $ref: "urn:factory:common:Digest:1" },
    schemaId: { type: "string", pattern: "^urn:factory:[a-z][a-z0-9-]*:[A-Z][A-Za-z0-9]*:[1-9][0-9]*$" },
    labels: { $ref: "urn:factory:common:Labels:1" },
    provenanceRef: { $ref: "urn:factory:common:Id:1" },
    released: { $ref: "urn:factory:common:Id:1" },
  },
};
const pattern74 = new RegExp("^urn:factory:[a-z][a-z0-9-]*:[A-Z][A-Za-z0-9]*:[1-9][0-9]*$", "u");
function validate47(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:common:Ref:1" */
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
    if (data.id === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "id" },
        message: "must have required property '" + "id" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.schemaId === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "schemaId" },
        message: "must have required property '" + "schemaId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.labels === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "labels" },
        message: "must have required property '" + "labels" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.provenanceRef === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "provenanceRef" },
        message: "must have required property '" + "provenanceRef" + "'",
      };
      if (vErrors === null) {
        vErrors = [err5];
      } else {
        vErrors.push(err5);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!func1.call(schema104.properties, key0)) {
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
    if (data.kind !== undefined) {
      let data1 = data.kind;
      if (typeof data1 === "string") {
        if (!pattern20.test(data1)) {
          const err9 = {
            instancePath: instancePath + "/kind",
            schemaPath: "#/properties/kind/pattern",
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
          instancePath: instancePath + "/kind",
          schemaPath: "#/properties/kind/type",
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
    if (data.id !== undefined) {
      let data2 = data.id;
      if (typeof data2 === "string") {
        if (!pattern4.test(data2)) {
          const err11 = {
            instancePath: instancePath + "/id",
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
          instancePath: instancePath + "/id",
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
    if (data.revision !== undefined) {
      let data3 = data.revision;
      if (typeof data3 === "string") {
        if (!pattern4.test(data3)) {
          const err13 = {
            instancePath: instancePath + "/revision",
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
          instancePath: instancePath + "/revision",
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
    if (data.digest !== undefined) {
      let data4 = data.digest;
      if (typeof data4 === "string") {
        if (!pattern26.test(data4)) {
          const err15 = {
            instancePath: instancePath + "/digest",
            schemaPath: "urn:factory:common:Digest:1/pattern",
            keyword: "pattern",
            params: { pattern: "^sha256:[0-9a-f]{64}$" },
            message: 'must match pattern "' + "^sha256:[0-9a-f]{64}$" + '"',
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
          instancePath: instancePath + "/digest",
          schemaPath: "urn:factory:common:Digest:1/type",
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
    if (data.schemaId !== undefined) {
      let data5 = data.schemaId;
      if (typeof data5 === "string") {
        if (!pattern74.test(data5)) {
          const err17 = {
            instancePath: instancePath + "/schemaId",
            schemaPath: "#/properties/schemaId/pattern",
            keyword: "pattern",
            params: { pattern: "^urn:factory:[a-z][a-z0-9-]*:[A-Z][A-Za-z0-9]*:[1-9][0-9]*$" },
            message: 'must match pattern "' + "^urn:factory:[a-z][a-z0-9-]*:[A-Z][A-Za-z0-9]*:[1-9][0-9]*$" + '"',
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
          instancePath: instancePath + "/schemaId",
          schemaPath: "#/properties/schemaId/type",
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
    if (data.labels !== undefined) {
      if (
        !validate33(data.labels, {
          instancePath: instancePath + "/labels",
          parentData: data,
          parentDataProperty: "labels",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data.provenanceRef !== undefined) {
      let data7 = data.provenanceRef;
      if (typeof data7 === "string") {
        if (!pattern4.test(data7)) {
          const err19 = {
            instancePath: instancePath + "/provenanceRef",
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
          instancePath: instancePath + "/provenanceRef",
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
    if (data.released !== undefined) {
      let data8 = data.released;
      if (typeof data8 === "string") {
        if (!pattern4.test(data8)) {
          const err21 = {
            instancePath: instancePath + "/released",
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
          instancePath: instancePath + "/released",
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
  validate47.errors = vErrors;
  return errors === 0;
}
validate47.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateRequestIdentity = validate49;
const schema111 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:RequestIdentity:1",
  title: "RequestIdentity",
  description:
    "The identity of a request a turn publishes; the gateway allocates the slot and persists it before acknowledging.",
  type: "object",
  additionalProperties: false,
  required: ["logicalTurn", "publicationSlot"],
  properties: {
    logicalTurn: { $ref: "urn:factory:common:LogicalTurn:1" },
    publicationSlot: { type: "integer", minimum: 0, maximum: 9007199254740991 },
  },
};
function validate49(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:common:RequestIdentity:1" */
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
    if (data.logicalTurn === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "logicalTurn" },
        message: "must have required property '" + "logicalTurn" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.publicationSlot === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "publicationSlot" },
        message: "must have required property '" + "publicationSlot" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "logicalTurn" || key0 === "publicationSlot")) {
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
    if (data.logicalTurn !== undefined) {
      if (
        !validate34(data.logicalTurn, {
          instancePath: instancePath + "/logicalTurn",
          parentData: data,
          parentDataProperty: "logicalTurn",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate34.errors : vErrors.concat(validate34.errors);
        errors = vErrors.length;
      }
    }
    if (data.publicationSlot !== undefined) {
      let data1 = data.publicationSlot;
      if (!(typeof data1 == "number" && !(data1 % 1) && !isNaN(data1) && isFinite(data1))) {
        const err3 = {
          instancePath: instancePath + "/publicationSlot",
          schemaPath: "#/properties/publicationSlot/type",
          keyword: "type",
          params: { type: "integer" },
          message: "must be integer",
        };
        if (vErrors === null) {
          vErrors = [err3];
        } else {
          vErrors.push(err3);
        }
        errors++;
      }
      if (typeof data1 == "number" && isFinite(data1)) {
        if (data1 > 9007199254740991 || isNaN(data1)) {
          const err4 = {
            instancePath: instancePath + "/publicationSlot",
            schemaPath: "#/properties/publicationSlot/maximum",
            keyword: "maximum",
            params: { comparison: "<=", limit: 9007199254740991 },
            message: "must be <= 9007199254740991",
          };
          if (vErrors === null) {
            vErrors = [err4];
          } else {
            vErrors.push(err4);
          }
          errors++;
        }
        if (data1 < 0 || isNaN(data1)) {
          const err5 = {
            instancePath: instancePath + "/publicationSlot",
            schemaPath: "#/properties/publicationSlot/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 0 },
            message: "must be >= 0",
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
      instancePath,
      schemaPath: "#/type",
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
  validate49.errors = vErrors;
  return errors === 0;
}
validate49.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateRunId = validate51;
function validate51(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:common:RunId:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate51.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (typeof data === "string") {
    if (!pattern4.test(data)) {
      const err0 = {
        instancePath,
        schemaPath: "#/pattern",
        keyword: "pattern",
        params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
        message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
  } else {
    const err1 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "string" },
      message: "must be string",
    };
    if (vErrors === null) {
      vErrors = [err1];
    } else {
      vErrors.push(err1);
    }
    errors++;
  }
  validate51.errors = vErrors;
  return errors === 0;
}
validate51.evaluated = { dynamicProps: false, dynamicItems: false };
export const validateScheduleDuration = validate52;
const schema113 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:ScheduleDuration:1",
  title: "ScheduleDuration",
  description:
    "A positive compact settings duration of at least 1 millisecond and within safe integer milliseconds, used by schedule settings whose resolved millisecond values must stay within [1, MAX_SAFE_INTEGER].",
  type: "string",
  pattern:
    "^([1-9][0-9]{0,14}ms|[1-9][0-9]{0,11}s|[1-9][0-9]{0,9}m|[1-9][0-9]{0,7}h|[1-9][0-9]{0,6}d|[1-9][0-9]{0,5}mo)$",
};
const pattern78 = new RegExp(
  "^([1-9][0-9]{0,14}ms|[1-9][0-9]{0,11}s|[1-9][0-9]{0,9}m|[1-9][0-9]{0,7}h|[1-9][0-9]{0,6}d|[1-9][0-9]{0,5}mo)$",
  "u",
);
function validate52(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:common:ScheduleDuration:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate52.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (typeof data === "string") {
    if (!pattern78.test(data)) {
      const err0 = {
        instancePath,
        schemaPath: "#/pattern",
        keyword: "pattern",
        params: {
          pattern:
            "^([1-9][0-9]{0,14}ms|[1-9][0-9]{0,11}s|[1-9][0-9]{0,9}m|[1-9][0-9]{0,7}h|[1-9][0-9]{0,6}d|[1-9][0-9]{0,5}mo)$",
        },
        message:
          'must match pattern "' +
          "^([1-9][0-9]{0,14}ms|[1-9][0-9]{0,11}s|[1-9][0-9]{0,9}m|[1-9][0-9]{0,7}h|[1-9][0-9]{0,6}d|[1-9][0-9]{0,5}mo)$" +
          '"',
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
  } else {
    const err1 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "string" },
      message: "must be string",
    };
    if (vErrors === null) {
      vErrors = [err1];
    } else {
      vErrors.push(err1);
    }
    errors++;
  }
  validate52.errors = vErrors;
  return errors === 0;
}
validate52.evaluated = { dynamicProps: false, dynamicItems: false };
export const validateScope = validate53;
const schema114 = {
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
function validate53(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:common:Scope:1" */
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
  validate53.errors = vErrors;
  return errors === 0;
}
validate53.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateText = validate54;
function validate54(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:common:Text:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate54.evaluated;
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
  validate54.errors = vErrors;
  return errors === 0;
}
validate54.evaluated = { dynamicProps: false, dynamicItems: false };
export const validateTurnSeq = validate55;
function validate55(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:common:TurnSeq:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate55.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (!(typeof data == "number" && !(data % 1) && !isNaN(data) && isFinite(data))) {
    const err0 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "integer" },
      message: "must be integer",
    };
    if (vErrors === null) {
      vErrors = [err0];
    } else {
      vErrors.push(err0);
    }
    errors++;
  }
  if (typeof data == "number" && isFinite(data)) {
    if (data > 9007199254740991 || isNaN(data)) {
      const err1 = {
        instancePath,
        schemaPath: "#/maximum",
        keyword: "maximum",
        params: { comparison: "<=", limit: 9007199254740991 },
        message: "must be <= 9007199254740991",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data < 0 || isNaN(data)) {
      const err2 = {
        instancePath,
        schemaPath: "#/minimum",
        keyword: "minimum",
        params: { comparison: ">=", limit: 0 },
        message: "must be >= 0",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
  }
  validate55.errors = vErrors;
  return errors === 0;
}
validate55.evaluated = { dynamicProps: false, dynamicItems: false };
