import * as req0__ns from "../../src/formats.ts";

const req0 = typeof req0__ns.default === "function" ? req0__ns : (req0__ns.default ?? req0__ns);

import * as req1__ns from "ajv/dist/runtime/ucs2length.js";

const req1 = typeof req1__ns.default === "function" ? req1__ns : (req1__ns.default ?? req1__ns);

import * as req2__ns from "ajv/dist/runtime/equal.js";

const req2 = typeof req2__ns.default === "function" ? req2__ns : (req2__ns.default ?? req2__ns);
("use strict");
export const validateAddOwnInput = validate20;
const schema31 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:configuration:AddOwnInput:1",
  title: "AddOwnInput",
  $comment: "lifecycle: draft.",
  description:
    "Put an entry into the owner's own layer, with the text of its files. It replaces an earlier entry of the same kind and name. The own layer itself checks the kind, the name, the paths and the sizes, and says in one sentence what is wrong.",
  type: "object",
  additionalProperties: false,
  required: ["requestId", "kind", "name", "files", "why"],
  properties: {
    requestId: { type: "string", format: "uuid", description: "The answer repeats it." },
    kind: { type: "string", description: "instruction, skill, work-type, tool or connector." },
    name: { type: "string", maxLength: 128 },
    files: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["path", "content"],
        properties: {
          path: { type: "string", maxLength: 1024, description: "The path inside the entry." },
          content: { type: "string" },
          executable: { type: "boolean" },
        },
      },
    },
    why: { type: "string", maxLength: 2000 },
  },
};
const formats0 = req0.uuid;
const func1 = req1.default;
function validate20(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:configuration:AddOwnInput:1" */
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
    if (data.requestId === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "requestId" },
        message: "must have required property '" + "requestId" + "'",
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
    if (data.name === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "name" },
        message: "must have required property '" + "name" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.files === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "files" },
        message: "must have required property '" + "files" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.why === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "why" },
        message: "must have required property '" + "why" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "requestId" || key0 === "kind" || key0 === "name" || key0 === "files" || key0 === "why")) {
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
    if (data.requestId !== undefined) {
      let data0 = data.requestId;
      if (typeof data0 === "string") {
        if (!formats0(data0)) {
          const err6 = {
            instancePath: instancePath + "/requestId",
            schemaPath: "#/properties/requestId/format",
            keyword: "format",
            params: { format: "uuid" },
            message: 'must match format "' + "uuid" + '"',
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
          instancePath: instancePath + "/requestId",
          schemaPath: "#/properties/requestId/type",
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
      if (typeof data.kind !== "string") {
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
    }
    if (data.name !== undefined) {
      let data2 = data.name;
      if (typeof data2 === "string") {
        if (func1(data2) > 128) {
          const err9 = {
            instancePath: instancePath + "/name",
            schemaPath: "#/properties/name/maxLength",
            keyword: "maxLength",
            params: { limit: 128 },
            message: "must NOT have more than 128 characters",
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
          instancePath: instancePath + "/name",
          schemaPath: "#/properties/name/type",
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
    if (data.files !== undefined) {
      let data3 = data.files;
      if (Array.isArray(data3)) {
        const len0 = data3.length;
        for (let i0 = 0; i0 < len0; i0++) {
          let data4 = data3[i0];
          if (data4 && typeof data4 == "object" && !Array.isArray(data4)) {
            if (data4.path === undefined) {
              const err11 = {
                instancePath: instancePath + "/files/" + i0,
                schemaPath: "#/properties/files/items/required",
                keyword: "required",
                params: { missingProperty: "path" },
                message: "must have required property '" + "path" + "'",
              };
              if (vErrors === null) {
                vErrors = [err11];
              } else {
                vErrors.push(err11);
              }
              errors++;
            }
            if (data4.content === undefined) {
              const err12 = {
                instancePath: instancePath + "/files/" + i0,
                schemaPath: "#/properties/files/items/required",
                keyword: "required",
                params: { missingProperty: "content" },
                message: "must have required property '" + "content" + "'",
              };
              if (vErrors === null) {
                vErrors = [err12];
              } else {
                vErrors.push(err12);
              }
              errors++;
            }
            for (const key1 in data4) {
              if (!(key1 === "path" || key1 === "content" || key1 === "executable")) {
                const err13 = {
                  instancePath: instancePath + "/files/" + i0,
                  schemaPath: "#/properties/files/items/additionalProperties",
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
            if (data4.path !== undefined) {
              let data5 = data4.path;
              if (typeof data5 === "string") {
                if (func1(data5) > 1024) {
                  const err14 = {
                    instancePath: instancePath + "/files/" + i0 + "/path",
                    schemaPath: "#/properties/files/items/properties/path/maxLength",
                    keyword: "maxLength",
                    params: { limit: 1024 },
                    message: "must NOT have more than 1024 characters",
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
                  instancePath: instancePath + "/files/" + i0 + "/path",
                  schemaPath: "#/properties/files/items/properties/path/type",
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
            if (data4.content !== undefined) {
              if (typeof data4.content !== "string") {
                const err16 = {
                  instancePath: instancePath + "/files/" + i0 + "/content",
                  schemaPath: "#/properties/files/items/properties/content/type",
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
            if (data4.executable !== undefined) {
              if (typeof data4.executable !== "boolean") {
                const err17 = {
                  instancePath: instancePath + "/files/" + i0 + "/executable",
                  schemaPath: "#/properties/files/items/properties/executable/type",
                  keyword: "type",
                  params: { type: "boolean" },
                  message: "must be boolean",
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
              instancePath: instancePath + "/files/" + i0,
              schemaPath: "#/properties/files/items/type",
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
        }
      } else {
        const err19 = {
          instancePath: instancePath + "/files",
          schemaPath: "#/properties/files/type",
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
    if (data.why !== undefined) {
      let data8 = data.why;
      if (typeof data8 === "string") {
        if (func1(data8) > 2000) {
          const err20 = {
            instancePath: instancePath + "/why",
            schemaPath: "#/properties/why/maxLength",
            keyword: "maxLength",
            params: { limit: 2000 },
            message: "must NOT have more than 2000 characters",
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
          instancePath: instancePath + "/why",
          schemaPath: "#/properties/why/type",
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
  } else {
    const err22 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "object" },
      message: "must be object",
    };
    if (vErrors === null) {
      vErrors = [err22];
    } else {
      vErrors.push(err22);
    }
    errors++;
  }
  validate20.errors = vErrors;
  return errors === 0;
}
validate20.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateChooseNewVersionInput = validate21;
const schema32 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:configuration:ChooseNewVersionInput:1",
  title: "ChooseNewVersionInput",
  $comment: "lifecycle: draft.",
  type: "object",
  additionalProperties: false,
  required: ["requestId", "choice"],
  properties: {
    requestId: { type: "string", format: "uuid" },
    choice: { type: "string", enum: ["now", "once-idle", "cancel"] },
  },
};
function validate21(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:configuration:ChooseNewVersionInput:1" */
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
    if (data.requestId === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "requestId" },
        message: "must have required property '" + "requestId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.choice === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "choice" },
        message: "must have required property '" + "choice" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "requestId" || key0 === "choice")) {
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
    if (data.requestId !== undefined) {
      let data0 = data.requestId;
      if (typeof data0 === "string") {
        if (!formats0(data0)) {
          const err3 = {
            instancePath: instancePath + "/requestId",
            schemaPath: "#/properties/requestId/format",
            keyword: "format",
            params: { format: "uuid" },
            message: 'must match format "' + "uuid" + '"',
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
          instancePath: instancePath + "/requestId",
          schemaPath: "#/properties/requestId/type",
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
    if (data.choice !== undefined) {
      let data1 = data.choice;
      if (typeof data1 !== "string") {
        const err5 = {
          instancePath: instancePath + "/choice",
          schemaPath: "#/properties/choice/type",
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
      if (!(data1 === "now" || data1 === "once-idle" || data1 === "cancel")) {
        const err6 = {
          instancePath: instancePath + "/choice",
          schemaPath: "#/properties/choice/enum",
          keyword: "enum",
          params: { allowedValues: schema32.properties.choice.enum },
          message: "must be equal to one of the allowed values",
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
  validate21.errors = vErrors;
  return errors === 0;
}
validate21.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateChooseNewVersionResult = validate22;
const schema33 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:configuration:ChooseNewVersionResult:1",
  title: "ChooseNewVersionResult",
  $comment: "lifecycle: draft.",
  type: "object",
  additionalProperties: false,
  required: ["requestId", "answer"],
  properties: {
    requestId: { type: "string", format: "uuid" },
    answer: { $ref: "urn:factory:configuration:NewVersion:1" },
  },
};
const schema34 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:configuration:NewVersion:1",
  title: "NewVersion",
  $comment: "lifecycle: draft.",
  type: "object",
  additionalProperties: false,
  required: ["state", "running", "waitingFor", "staysOpen", "sentence"],
  properties: {
    state: { type: "string", enum: ["current", "available", "waiting", "due", "updating", "updated", "failed"] },
    running: { type: "string" },
    available: { type: "string", pattern: "^[0-9a-f]{40,64}$" },
    changes: { type: "array", maxItems: 5, items: { type: "string", maxLength: 160 } },
    choice: { type: "string", enum: ["now", "once-idle"] },
    waitingFor: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["projectId", "itemId", "ticket"],
        properties: {
          projectId: { $ref: "urn:factory:common:ProjectId:1" },
          itemId: { $ref: "urn:factory:common:ItemId:1" },
          ticket: { type: "string" },
        },
      },
    },
    staysOpen: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["projectId", "itemId", "ticket", "why"],
        properties: {
          projectId: { $ref: "urn:factory:common:ProjectId:1" },
          itemId: { $ref: "urn:factory:common:ItemId:1" },
          ticket: { type: "string" },
          why: { type: "string" },
        },
      },
    },
    sentence: { type: "string" },
  },
};
const schema35 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:ProjectId:1",
  title: "ProjectId",
  description:
    "The project an object belongs to (kernel ProjectId). Every project record and every nested reference carries it.",
  type: "string",
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
  "x-factory-brand": "ProjectId",
};
const schema36 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:ItemId:1",
  title: "ItemId",
  description: "A work item (kernel ItemId).",
  type: "string",
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
  "x-factory-brand": "ItemId",
};
const pattern4 = new RegExp("^[0-9a-f]{40,64}$", "u");
const pattern5 = new RegExp("^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$", "u");
function validate23(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:configuration:NewVersion:1" */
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
    if (data.state === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "state" },
        message: "must have required property '" + "state" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.running === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "running" },
        message: "must have required property '" + "running" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.waitingFor === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "waitingFor" },
        message: "must have required property '" + "waitingFor" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.staysOpen === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "staysOpen" },
        message: "must have required property '" + "staysOpen" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.sentence === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "sentence" },
        message: "must have required property '" + "sentence" + "'",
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
          key0 === "state" ||
          key0 === "running" ||
          key0 === "available" ||
          key0 === "changes" ||
          key0 === "choice" ||
          key0 === "waitingFor" ||
          key0 === "staysOpen" ||
          key0 === "sentence"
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
    if (data.state !== undefined) {
      let data0 = data.state;
      if (typeof data0 !== "string") {
        const err6 = {
          instancePath: instancePath + "/state",
          schemaPath: "#/properties/state/type",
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
      if (
        !(
          data0 === "current" ||
          data0 === "available" ||
          data0 === "waiting" ||
          data0 === "due" ||
          data0 === "updating" ||
          data0 === "updated" ||
          data0 === "failed"
        )
      ) {
        const err7 = {
          instancePath: instancePath + "/state",
          schemaPath: "#/properties/state/enum",
          keyword: "enum",
          params: { allowedValues: schema34.properties.state.enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err7];
        } else {
          vErrors.push(err7);
        }
        errors++;
      }
    }
    if (data.running !== undefined) {
      if (typeof data.running !== "string") {
        const err8 = {
          instancePath: instancePath + "/running",
          schemaPath: "#/properties/running/type",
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
    if (data.available !== undefined) {
      let data2 = data.available;
      if (typeof data2 === "string") {
        if (!pattern4.test(data2)) {
          const err9 = {
            instancePath: instancePath + "/available",
            schemaPath: "#/properties/available/pattern",
            keyword: "pattern",
            params: { pattern: "^[0-9a-f]{40,64}$" },
            message: 'must match pattern "' + "^[0-9a-f]{40,64}$" + '"',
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
          instancePath: instancePath + "/available",
          schemaPath: "#/properties/available/type",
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
    if (data.changes !== undefined) {
      let data3 = data.changes;
      if (Array.isArray(data3)) {
        if (data3.length > 5) {
          const err11 = {
            instancePath: instancePath + "/changes",
            schemaPath: "#/properties/changes/maxItems",
            keyword: "maxItems",
            params: { limit: 5 },
            message: "must NOT have more than 5 items",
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
            if (func1(data4) > 160) {
              const err12 = {
                instancePath: instancePath + "/changes/" + i0,
                schemaPath: "#/properties/changes/items/maxLength",
                keyword: "maxLength",
                params: { limit: 160 },
                message: "must NOT have more than 160 characters",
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
              instancePath: instancePath + "/changes/" + i0,
              schemaPath: "#/properties/changes/items/type",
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
          instancePath: instancePath + "/changes",
          schemaPath: "#/properties/changes/type",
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
    if (data.choice !== undefined) {
      let data5 = data.choice;
      if (typeof data5 !== "string") {
        const err15 = {
          instancePath: instancePath + "/choice",
          schemaPath: "#/properties/choice/type",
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
      if (!(data5 === "now" || data5 === "once-idle")) {
        const err16 = {
          instancePath: instancePath + "/choice",
          schemaPath: "#/properties/choice/enum",
          keyword: "enum",
          params: { allowedValues: schema34.properties.choice.enum },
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
    if (data.waitingFor !== undefined) {
      let data6 = data.waitingFor;
      if (Array.isArray(data6)) {
        const len1 = data6.length;
        for (let i1 = 0; i1 < len1; i1++) {
          let data7 = data6[i1];
          if (data7 && typeof data7 == "object" && !Array.isArray(data7)) {
            if (data7.projectId === undefined) {
              const err17 = {
                instancePath: instancePath + "/waitingFor/" + i1,
                schemaPath: "#/properties/waitingFor/items/required",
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
            if (data7.itemId === undefined) {
              const err18 = {
                instancePath: instancePath + "/waitingFor/" + i1,
                schemaPath: "#/properties/waitingFor/items/required",
                keyword: "required",
                params: { missingProperty: "itemId" },
                message: "must have required property '" + "itemId" + "'",
              };
              if (vErrors === null) {
                vErrors = [err18];
              } else {
                vErrors.push(err18);
              }
              errors++;
            }
            if (data7.ticket === undefined) {
              const err19 = {
                instancePath: instancePath + "/waitingFor/" + i1,
                schemaPath: "#/properties/waitingFor/items/required",
                keyword: "required",
                params: { missingProperty: "ticket" },
                message: "must have required property '" + "ticket" + "'",
              };
              if (vErrors === null) {
                vErrors = [err19];
              } else {
                vErrors.push(err19);
              }
              errors++;
            }
            for (const key1 in data7) {
              if (!(key1 === "projectId" || key1 === "itemId" || key1 === "ticket")) {
                const err20 = {
                  instancePath: instancePath + "/waitingFor/" + i1,
                  schemaPath: "#/properties/waitingFor/items/additionalProperties",
                  keyword: "additionalProperties",
                  params: { additionalProperty: key1 },
                  message: "must NOT have additional properties",
                };
                if (vErrors === null) {
                  vErrors = [err20];
                } else {
                  vErrors.push(err20);
                }
                errors++;
              }
            }
            if (data7.projectId !== undefined) {
              let data8 = data7.projectId;
              if (typeof data8 === "string") {
                if (!pattern5.test(data8)) {
                  const err21 = {
                    instancePath: instancePath + "/waitingFor/" + i1 + "/projectId",
                    schemaPath: "urn:factory:common:ProjectId:1/pattern",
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
                  instancePath: instancePath + "/waitingFor/" + i1 + "/projectId",
                  schemaPath: "urn:factory:common:ProjectId:1/type",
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
            if (data7.itemId !== undefined) {
              let data9 = data7.itemId;
              if (typeof data9 === "string") {
                if (!pattern5.test(data9)) {
                  const err23 = {
                    instancePath: instancePath + "/waitingFor/" + i1 + "/itemId",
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
                  instancePath: instancePath + "/waitingFor/" + i1 + "/itemId",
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
            if (data7.ticket !== undefined) {
              if (typeof data7.ticket !== "string") {
                const err25 = {
                  instancePath: instancePath + "/waitingFor/" + i1 + "/ticket",
                  schemaPath: "#/properties/waitingFor/items/properties/ticket/type",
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
              instancePath: instancePath + "/waitingFor/" + i1,
              schemaPath: "#/properties/waitingFor/items/type",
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
        }
      } else {
        const err27 = {
          instancePath: instancePath + "/waitingFor",
          schemaPath: "#/properties/waitingFor/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err27];
        } else {
          vErrors.push(err27);
        }
        errors++;
      }
    }
    if (data.staysOpen !== undefined) {
      let data11 = data.staysOpen;
      if (Array.isArray(data11)) {
        const len2 = data11.length;
        for (let i2 = 0; i2 < len2; i2++) {
          let data12 = data11[i2];
          if (data12 && typeof data12 == "object" && !Array.isArray(data12)) {
            if (data12.projectId === undefined) {
              const err28 = {
                instancePath: instancePath + "/staysOpen/" + i2,
                schemaPath: "#/properties/staysOpen/items/required",
                keyword: "required",
                params: { missingProperty: "projectId" },
                message: "must have required property '" + "projectId" + "'",
              };
              if (vErrors === null) {
                vErrors = [err28];
              } else {
                vErrors.push(err28);
              }
              errors++;
            }
            if (data12.itemId === undefined) {
              const err29 = {
                instancePath: instancePath + "/staysOpen/" + i2,
                schemaPath: "#/properties/staysOpen/items/required",
                keyword: "required",
                params: { missingProperty: "itemId" },
                message: "must have required property '" + "itemId" + "'",
              };
              if (vErrors === null) {
                vErrors = [err29];
              } else {
                vErrors.push(err29);
              }
              errors++;
            }
            if (data12.ticket === undefined) {
              const err30 = {
                instancePath: instancePath + "/staysOpen/" + i2,
                schemaPath: "#/properties/staysOpen/items/required",
                keyword: "required",
                params: { missingProperty: "ticket" },
                message: "must have required property '" + "ticket" + "'",
              };
              if (vErrors === null) {
                vErrors = [err30];
              } else {
                vErrors.push(err30);
              }
              errors++;
            }
            if (data12.why === undefined) {
              const err31 = {
                instancePath: instancePath + "/staysOpen/" + i2,
                schemaPath: "#/properties/staysOpen/items/required",
                keyword: "required",
                params: { missingProperty: "why" },
                message: "must have required property '" + "why" + "'",
              };
              if (vErrors === null) {
                vErrors = [err31];
              } else {
                vErrors.push(err31);
              }
              errors++;
            }
            for (const key2 in data12) {
              if (!(key2 === "projectId" || key2 === "itemId" || key2 === "ticket" || key2 === "why")) {
                const err32 = {
                  instancePath: instancePath + "/staysOpen/" + i2,
                  schemaPath: "#/properties/staysOpen/items/additionalProperties",
                  keyword: "additionalProperties",
                  params: { additionalProperty: key2 },
                  message: "must NOT have additional properties",
                };
                if (vErrors === null) {
                  vErrors = [err32];
                } else {
                  vErrors.push(err32);
                }
                errors++;
              }
            }
            if (data12.projectId !== undefined) {
              let data13 = data12.projectId;
              if (typeof data13 === "string") {
                if (!pattern5.test(data13)) {
                  const err33 = {
                    instancePath: instancePath + "/staysOpen/" + i2 + "/projectId",
                    schemaPath: "urn:factory:common:ProjectId:1/pattern",
                    keyword: "pattern",
                    params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                    message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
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
                  instancePath: instancePath + "/staysOpen/" + i2 + "/projectId",
                  schemaPath: "urn:factory:common:ProjectId:1/type",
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
            if (data12.itemId !== undefined) {
              let data14 = data12.itemId;
              if (typeof data14 === "string") {
                if (!pattern5.test(data14)) {
                  const err35 = {
                    instancePath: instancePath + "/staysOpen/" + i2 + "/itemId",
                    schemaPath: "urn:factory:common:ItemId:1/pattern",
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
                  instancePath: instancePath + "/staysOpen/" + i2 + "/itemId",
                  schemaPath: "urn:factory:common:ItemId:1/type",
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
            if (data12.ticket !== undefined) {
              if (typeof data12.ticket !== "string") {
                const err37 = {
                  instancePath: instancePath + "/staysOpen/" + i2 + "/ticket",
                  schemaPath: "#/properties/staysOpen/items/properties/ticket/type",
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
            if (data12.why !== undefined) {
              if (typeof data12.why !== "string") {
                const err38 = {
                  instancePath: instancePath + "/staysOpen/" + i2 + "/why",
                  schemaPath: "#/properties/staysOpen/items/properties/why/type",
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
              instancePath: instancePath + "/staysOpen/" + i2,
              schemaPath: "#/properties/staysOpen/items/type",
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
          instancePath: instancePath + "/staysOpen",
          schemaPath: "#/properties/staysOpen/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err40];
        } else {
          vErrors.push(err40);
        }
        errors++;
      }
    }
    if (data.sentence !== undefined) {
      if (typeof data.sentence !== "string") {
        const err41 = {
          instancePath: instancePath + "/sentence",
          schemaPath: "#/properties/sentence/type",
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
      instancePath,
      schemaPath: "#/type",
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
  validate23.errors = vErrors;
  return errors === 0;
}
validate23.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
function validate22(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:configuration:ChooseNewVersionResult:1" */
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
    if (data.requestId === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "requestId" },
        message: "must have required property '" + "requestId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.answer === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "answer" },
        message: "must have required property '" + "answer" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "requestId" || key0 === "answer")) {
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
    if (data.requestId !== undefined) {
      let data0 = data.requestId;
      if (typeof data0 === "string") {
        if (!formats0(data0)) {
          const err3 = {
            instancePath: instancePath + "/requestId",
            schemaPath: "#/properties/requestId/format",
            keyword: "format",
            params: { format: "uuid" },
            message: 'must match format "' + "uuid" + '"',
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
          instancePath: instancePath + "/requestId",
          schemaPath: "#/properties/requestId/type",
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
    if (data.answer !== undefined) {
      if (
        !validate23(data.answer, {
          instancePath: instancePath + "/answer",
          parentData: data,
          parentDataProperty: "answer",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate23.errors : vErrors.concat(validate23.errors);
        errors = vErrors.length;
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
  validate22.errors = vErrors;
  return errors === 0;
}
validate22.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateComposeConfiguration = validate25;
const schema39 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:configuration:ComposeConfiguration:1",
  title: "ComposeConfiguration",
  $comment: "lifecycle: draft.",
  description:
    "Select repository defaults, checked enrollments, and profile revisions. Enrollment generations are compared against verified server records.",
  type: "object",
  additionalProperties: false,
  required: ["repos", "enrollments", "profileImports"],
  properties: {
    repos: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["repoId", "codeHostInstanceId", "externalRepoId", "baseRef"],
        properties: {
          repoId: { $ref: "urn:factory:common:Id:1" },
          codeHostInstanceId: { $ref: "urn:factory:common:Id:1" },
          externalRepoId: { $ref: "urn:factory:common:Id:1" },
          baseRef: {
            type: "string",
            pattern:
              "^(?!refs/)(?!.*\\.\\.)(?!.*\\.lock(?:/|$))[A-Za-z0-9_](?:[A-Za-z0-9._-]*[A-Za-z0-9_-])?(?:/[A-Za-z0-9_](?:[A-Za-z0-9._-]*[A-Za-z0-9_-])?)*$",
          },
        },
      },
    },
    enrollments: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["connectorInstanceId", "enrollmentGeneration"],
        properties: {
          connectorInstanceId: { $ref: "urn:factory:common:Id:1" },
          enrollmentGeneration: { type: "integer", minimum: 1, maximum: 9007199254740991 },
        },
      },
    },
    profileImports: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["profileId", "sourceRevision"],
        properties: {
          profileId: { $ref: "urn:factory:common:Id:1" },
          sourceRevision: { type: "integer", minimum: 0, maximum: 9007199254740991 },
        },
      },
    },
  },
};
const schema40 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:Id:1",
  title: "Id",
  description:
    "An opaque identifier with no kernel brand. ASCII only, so a digest never depends on Unicode normalization.",
  type: "string",
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
};
const pattern12 = new RegExp(
  "^(?!refs/)(?!.*\\.\\.)(?!.*\\.lock(?:/|$))[A-Za-z0-9_](?:[A-Za-z0-9._-]*[A-Za-z0-9_-])?(?:/[A-Za-z0-9_](?:[A-Za-z0-9._-]*[A-Za-z0-9_-])?)*$",
  "u",
);
function validate25(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:configuration:ComposeConfiguration:1" */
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
    if (data.repos === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "repos" },
        message: "must have required property '" + "repos" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.enrollments === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "enrollments" },
        message: "must have required property '" + "enrollments" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.profileImports === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "profileImports" },
        message: "must have required property '" + "profileImports" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "repos" || key0 === "enrollments" || key0 === "profileImports")) {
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
    if (data.repos !== undefined) {
      let data0 = data.repos;
      if (Array.isArray(data0)) {
        const len0 = data0.length;
        for (let i0 = 0; i0 < len0; i0++) {
          let data1 = data0[i0];
          if (data1 && typeof data1 == "object" && !Array.isArray(data1)) {
            if (data1.repoId === undefined) {
              const err4 = {
                instancePath: instancePath + "/repos/" + i0,
                schemaPath: "#/properties/repos/items/required",
                keyword: "required",
                params: { missingProperty: "repoId" },
                message: "must have required property '" + "repoId" + "'",
              };
              if (vErrors === null) {
                vErrors = [err4];
              } else {
                vErrors.push(err4);
              }
              errors++;
            }
            if (data1.codeHostInstanceId === undefined) {
              const err5 = {
                instancePath: instancePath + "/repos/" + i0,
                schemaPath: "#/properties/repos/items/required",
                keyword: "required",
                params: { missingProperty: "codeHostInstanceId" },
                message: "must have required property '" + "codeHostInstanceId" + "'",
              };
              if (vErrors === null) {
                vErrors = [err5];
              } else {
                vErrors.push(err5);
              }
              errors++;
            }
            if (data1.externalRepoId === undefined) {
              const err6 = {
                instancePath: instancePath + "/repos/" + i0,
                schemaPath: "#/properties/repos/items/required",
                keyword: "required",
                params: { missingProperty: "externalRepoId" },
                message: "must have required property '" + "externalRepoId" + "'",
              };
              if (vErrors === null) {
                vErrors = [err6];
              } else {
                vErrors.push(err6);
              }
              errors++;
            }
            if (data1.baseRef === undefined) {
              const err7 = {
                instancePath: instancePath + "/repos/" + i0,
                schemaPath: "#/properties/repos/items/required",
                keyword: "required",
                params: { missingProperty: "baseRef" },
                message: "must have required property '" + "baseRef" + "'",
              };
              if (vErrors === null) {
                vErrors = [err7];
              } else {
                vErrors.push(err7);
              }
              errors++;
            }
            for (const key1 in data1) {
              if (
                !(key1 === "repoId" || key1 === "codeHostInstanceId" || key1 === "externalRepoId" || key1 === "baseRef")
              ) {
                const err8 = {
                  instancePath: instancePath + "/repos/" + i0,
                  schemaPath: "#/properties/repos/items/additionalProperties",
                  keyword: "additionalProperties",
                  params: { additionalProperty: key1 },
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
            if (data1.repoId !== undefined) {
              let data2 = data1.repoId;
              if (typeof data2 === "string") {
                if (!pattern5.test(data2)) {
                  const err9 = {
                    instancePath: instancePath + "/repos/" + i0 + "/repoId",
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
                  instancePath: instancePath + "/repos/" + i0 + "/repoId",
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
            if (data1.codeHostInstanceId !== undefined) {
              let data3 = data1.codeHostInstanceId;
              if (typeof data3 === "string") {
                if (!pattern5.test(data3)) {
                  const err11 = {
                    instancePath: instancePath + "/repos/" + i0 + "/codeHostInstanceId",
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
                  instancePath: instancePath + "/repos/" + i0 + "/codeHostInstanceId",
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
            if (data1.externalRepoId !== undefined) {
              let data4 = data1.externalRepoId;
              if (typeof data4 === "string") {
                if (!pattern5.test(data4)) {
                  const err13 = {
                    instancePath: instancePath + "/repos/" + i0 + "/externalRepoId",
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
                  instancePath: instancePath + "/repos/" + i0 + "/externalRepoId",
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
            if (data1.baseRef !== undefined) {
              let data5 = data1.baseRef;
              if (typeof data5 === "string") {
                if (!pattern12.test(data5)) {
                  const err15 = {
                    instancePath: instancePath + "/repos/" + i0 + "/baseRef",
                    schemaPath: "#/properties/repos/items/properties/baseRef/pattern",
                    keyword: "pattern",
                    params: {
                      pattern:
                        "^(?!refs/)(?!.*\\.\\.)(?!.*\\.lock(?:/|$))[A-Za-z0-9_](?:[A-Za-z0-9._-]*[A-Za-z0-9_-])?(?:/[A-Za-z0-9_](?:[A-Za-z0-9._-]*[A-Za-z0-9_-])?)*$",
                    },
                    message:
                      'must match pattern "' +
                      "^(?!refs/)(?!.*\\.\\.)(?!.*\\.lock(?:/|$))[A-Za-z0-9_](?:[A-Za-z0-9._-]*[A-Za-z0-9_-])?(?:/[A-Za-z0-9_](?:[A-Za-z0-9._-]*[A-Za-z0-9_-])?)*$" +
                      '"',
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
                  instancePath: instancePath + "/repos/" + i0 + "/baseRef",
                  schemaPath: "#/properties/repos/items/properties/baseRef/type",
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
          } else {
            const err17 = {
              instancePath: instancePath + "/repos/" + i0,
              schemaPath: "#/properties/repos/items/type",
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
        }
      } else {
        const err18 = {
          instancePath: instancePath + "/repos",
          schemaPath: "#/properties/repos/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err18];
        } else {
          vErrors.push(err18);
        }
        errors++;
      }
    }
    if (data.enrollments !== undefined) {
      let data6 = data.enrollments;
      if (Array.isArray(data6)) {
        const len1 = data6.length;
        for (let i1 = 0; i1 < len1; i1++) {
          let data7 = data6[i1];
          if (data7 && typeof data7 == "object" && !Array.isArray(data7)) {
            if (data7.connectorInstanceId === undefined) {
              const err19 = {
                instancePath: instancePath + "/enrollments/" + i1,
                schemaPath: "#/properties/enrollments/items/required",
                keyword: "required",
                params: { missingProperty: "connectorInstanceId" },
                message: "must have required property '" + "connectorInstanceId" + "'",
              };
              if (vErrors === null) {
                vErrors = [err19];
              } else {
                vErrors.push(err19);
              }
              errors++;
            }
            if (data7.enrollmentGeneration === undefined) {
              const err20 = {
                instancePath: instancePath + "/enrollments/" + i1,
                schemaPath: "#/properties/enrollments/items/required",
                keyword: "required",
                params: { missingProperty: "enrollmentGeneration" },
                message: "must have required property '" + "enrollmentGeneration" + "'",
              };
              if (vErrors === null) {
                vErrors = [err20];
              } else {
                vErrors.push(err20);
              }
              errors++;
            }
            for (const key2 in data7) {
              if (!(key2 === "connectorInstanceId" || key2 === "enrollmentGeneration")) {
                const err21 = {
                  instancePath: instancePath + "/enrollments/" + i1,
                  schemaPath: "#/properties/enrollments/items/additionalProperties",
                  keyword: "additionalProperties",
                  params: { additionalProperty: key2 },
                  message: "must NOT have additional properties",
                };
                if (vErrors === null) {
                  vErrors = [err21];
                } else {
                  vErrors.push(err21);
                }
                errors++;
              }
            }
            if (data7.connectorInstanceId !== undefined) {
              let data8 = data7.connectorInstanceId;
              if (typeof data8 === "string") {
                if (!pattern5.test(data8)) {
                  const err22 = {
                    instancePath: instancePath + "/enrollments/" + i1 + "/connectorInstanceId",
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
                  instancePath: instancePath + "/enrollments/" + i1 + "/connectorInstanceId",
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
            if (data7.enrollmentGeneration !== undefined) {
              let data9 = data7.enrollmentGeneration;
              if (!(typeof data9 == "number" && !(data9 % 1) && !isNaN(data9) && isFinite(data9))) {
                const err24 = {
                  instancePath: instancePath + "/enrollments/" + i1 + "/enrollmentGeneration",
                  schemaPath: "#/properties/enrollments/items/properties/enrollmentGeneration/type",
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
              if (typeof data9 == "number" && isFinite(data9)) {
                if (data9 > 9007199254740991 || isNaN(data9)) {
                  const err25 = {
                    instancePath: instancePath + "/enrollments/" + i1 + "/enrollmentGeneration",
                    schemaPath: "#/properties/enrollments/items/properties/enrollmentGeneration/maximum",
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
                if (data9 < 1 || isNaN(data9)) {
                  const err26 = {
                    instancePath: instancePath + "/enrollments/" + i1 + "/enrollmentGeneration",
                    schemaPath: "#/properties/enrollments/items/properties/enrollmentGeneration/minimum",
                    keyword: "minimum",
                    params: { comparison: ">=", limit: 1 },
                    message: "must be >= 1",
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
          } else {
            const err27 = {
              instancePath: instancePath + "/enrollments/" + i1,
              schemaPath: "#/properties/enrollments/items/type",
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
          instancePath: instancePath + "/enrollments",
          schemaPath: "#/properties/enrollments/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err28];
        } else {
          vErrors.push(err28);
        }
        errors++;
      }
    }
    if (data.profileImports !== undefined) {
      let data10 = data.profileImports;
      if (Array.isArray(data10)) {
        const len2 = data10.length;
        for (let i2 = 0; i2 < len2; i2++) {
          let data11 = data10[i2];
          if (data11 && typeof data11 == "object" && !Array.isArray(data11)) {
            if (data11.profileId === undefined) {
              const err29 = {
                instancePath: instancePath + "/profileImports/" + i2,
                schemaPath: "#/properties/profileImports/items/required",
                keyword: "required",
                params: { missingProperty: "profileId" },
                message: "must have required property '" + "profileId" + "'",
              };
              if (vErrors === null) {
                vErrors = [err29];
              } else {
                vErrors.push(err29);
              }
              errors++;
            }
            if (data11.sourceRevision === undefined) {
              const err30 = {
                instancePath: instancePath + "/profileImports/" + i2,
                schemaPath: "#/properties/profileImports/items/required",
                keyword: "required",
                params: { missingProperty: "sourceRevision" },
                message: "must have required property '" + "sourceRevision" + "'",
              };
              if (vErrors === null) {
                vErrors = [err30];
              } else {
                vErrors.push(err30);
              }
              errors++;
            }
            for (const key3 in data11) {
              if (!(key3 === "profileId" || key3 === "sourceRevision")) {
                const err31 = {
                  instancePath: instancePath + "/profileImports/" + i2,
                  schemaPath: "#/properties/profileImports/items/additionalProperties",
                  keyword: "additionalProperties",
                  params: { additionalProperty: key3 },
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
            if (data11.profileId !== undefined) {
              let data12 = data11.profileId;
              if (typeof data12 === "string") {
                if (!pattern5.test(data12)) {
                  const err32 = {
                    instancePath: instancePath + "/profileImports/" + i2 + "/profileId",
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
                  instancePath: instancePath + "/profileImports/" + i2 + "/profileId",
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
            if (data11.sourceRevision !== undefined) {
              let data13 = data11.sourceRevision;
              if (!(typeof data13 == "number" && !(data13 % 1) && !isNaN(data13) && isFinite(data13))) {
                const err34 = {
                  instancePath: instancePath + "/profileImports/" + i2 + "/sourceRevision",
                  schemaPath: "#/properties/profileImports/items/properties/sourceRevision/type",
                  keyword: "type",
                  params: { type: "integer" },
                  message: "must be integer",
                };
                if (vErrors === null) {
                  vErrors = [err34];
                } else {
                  vErrors.push(err34);
                }
                errors++;
              }
              if (typeof data13 == "number" && isFinite(data13)) {
                if (data13 > 9007199254740991 || isNaN(data13)) {
                  const err35 = {
                    instancePath: instancePath + "/profileImports/" + i2 + "/sourceRevision",
                    schemaPath: "#/properties/profileImports/items/properties/sourceRevision/maximum",
                    keyword: "maximum",
                    params: { comparison: "<=", limit: 9007199254740991 },
                    message: "must be <= 9007199254740991",
                  };
                  if (vErrors === null) {
                    vErrors = [err35];
                  } else {
                    vErrors.push(err35);
                  }
                  errors++;
                }
                if (data13 < 0 || isNaN(data13)) {
                  const err36 = {
                    instancePath: instancePath + "/profileImports/" + i2 + "/sourceRevision",
                    schemaPath: "#/properties/profileImports/items/properties/sourceRevision/minimum",
                    keyword: "minimum",
                    params: { comparison: ">=", limit: 0 },
                    message: "must be >= 0",
                  };
                  if (vErrors === null) {
                    vErrors = [err36];
                  } else {
                    vErrors.push(err36);
                  }
                  errors++;
                }
              }
            }
          } else {
            const err37 = {
              instancePath: instancePath + "/profileImports/" + i2,
              schemaPath: "#/properties/profileImports/items/type",
              keyword: "type",
              params: { type: "object" },
              message: "must be object",
            };
            if (vErrors === null) {
              vErrors = [err37];
            } else {
              vErrors.push(err37);
            }
            errors++;
          }
        }
      } else {
        const err38 = {
          instancePath: instancePath + "/profileImports",
          schemaPath: "#/properties/profileImports/type",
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
  } else {
    const err39 = {
      instancePath,
      schemaPath: "#/type",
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
  validate25.errors = vErrors;
  return errors === 0;
}
validate25.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateConfigurationPreview = validate26;
const schema45 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:configuration:ConfigurationPreview:1",
  title: "ConfigurationPreview",
  $comment: "lifecycle: draft.",
  description: "The checked configuration, its digest for review, and the changed selections.",
  type: "object",
  additionalProperties: false,
  required: ["configuration", "configDigest", "diff"],
  properties: {
    configuration: { $ref: "urn:factory:configuration:ProjectConfiguration:1" },
    configDigest: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "canonical" },
    diff: {
      type: "array",
      uniqueItems: true,
      "x-factory-set": true,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["kind", "id", "change"],
        properties: {
          kind: { type: "string", enum: ["repo", "enrollment", "profile"] },
          id: { $ref: "urn:factory:common:Id:1" },
          change: { type: "string", enum: ["added", "changed", "removed"] },
        },
      },
    },
  },
};
const schema54 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:Digest:1",
  title: "Digest",
  description:
    'A SHA-256 digest: "sha256:" and 64 lowercase hex digits, over the RFC 8785 canonical JSON of a value or over raw bytes. A field that holds one says which with x-factory-digest.',
  type: "string",
  pattern: "^sha256:[0-9a-f]{64}$",
};
const schema46 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:configuration:ProjectConfiguration:1",
  title: "ProjectConfiguration",
  $comment: "lifecycle: draft.",
  description: "An immutable selection of repository defaults, checked connectors, and pinned profiles.",
  type: "object",
  additionalProperties: false,
  required: ["configId", "repos", "connectors", "profileImports"],
  properties: {
    configId: { $ref: "urn:factory:common:Id:1" },
    repos: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["repoId", "codeHostInstanceId", "externalRepoId", "baseRef"],
        properties: {
          repoId: { $ref: "urn:factory:common:Id:1" },
          codeHostInstanceId: { $ref: "urn:factory:common:Id:1" },
          externalRepoId: { $ref: "urn:factory:common:Id:1" },
          baseRef: {
            type: "string",
            pattern:
              "^(?!refs/)(?!.*\\.\\.)(?!.*\\.lock(?:/|$))[A-Za-z0-9_](?:[A-Za-z0-9._-]*[A-Za-z0-9_-])?(?:/[A-Za-z0-9_](?:[A-Za-z0-9._-]*[A-Za-z0-9_-])?)*$",
          },
        },
      },
    },
    connectors: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: [
          "port",
          "connector",
          "slot",
          "requiredCapabilities",
          "connectorInstanceId",
          "enrollmentGeneration",
          "configDigest",
        ],
        properties: {
          port: { type: "string", enum: ["code-host", "work-source", "secret-store"] },
          connector: { type: "string", pattern: "^connector-[a-z0-9-]+$", maxLength: 128 },
          slot: { $ref: "urn:factory:common:Id:1" },
          requiredCapabilities: {
            type: "array",
            uniqueItems: true,
            "x-factory-set": true,
            items: { $ref: "urn:factory:common:Id:1" },
          },
          connectorInstanceId: { $ref: "urn:factory:common:Id:1" },
          enrollmentGeneration: { type: "integer", minimum: 1, maximum: 9007199254740991 },
          configDigest: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "canonical" },
        },
      },
    },
    profileImports: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["profileId", "sourceRevision"],
        properties: {
          profileId: { $ref: "urn:factory:common:Id:1" },
          sourceRevision: { type: "integer", minimum: 0, maximum: 9007199254740991 },
        },
      },
    },
  },
};
const pattern20 = new RegExp("^connector-[a-z0-9-]+$", "u");
const pattern24 = new RegExp("^sha256:[0-9a-f]{64}$", "u");
const func0 = req2.default;
function validate27(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:configuration:ProjectConfiguration:1" */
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
    if (data.configId === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "configId" },
        message: "must have required property '" + "configId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.repos === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "repos" },
        message: "must have required property '" + "repos" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.connectors === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "connectors" },
        message: "must have required property '" + "connectors" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.profileImports === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "profileImports" },
        message: "must have required property '" + "profileImports" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "configId" || key0 === "repos" || key0 === "connectors" || key0 === "profileImports")) {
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
    if (data.configId !== undefined) {
      let data0 = data.configId;
      if (typeof data0 === "string") {
        if (!pattern5.test(data0)) {
          const err5 = {
            instancePath: instancePath + "/configId",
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
          instancePath: instancePath + "/configId",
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
    if (data.repos !== undefined) {
      let data1 = data.repos;
      if (Array.isArray(data1)) {
        const len0 = data1.length;
        for (let i0 = 0; i0 < len0; i0++) {
          let data2 = data1[i0];
          if (data2 && typeof data2 == "object" && !Array.isArray(data2)) {
            if (data2.repoId === undefined) {
              const err7 = {
                instancePath: instancePath + "/repos/" + i0,
                schemaPath: "#/properties/repos/items/required",
                keyword: "required",
                params: { missingProperty: "repoId" },
                message: "must have required property '" + "repoId" + "'",
              };
              if (vErrors === null) {
                vErrors = [err7];
              } else {
                vErrors.push(err7);
              }
              errors++;
            }
            if (data2.codeHostInstanceId === undefined) {
              const err8 = {
                instancePath: instancePath + "/repos/" + i0,
                schemaPath: "#/properties/repos/items/required",
                keyword: "required",
                params: { missingProperty: "codeHostInstanceId" },
                message: "must have required property '" + "codeHostInstanceId" + "'",
              };
              if (vErrors === null) {
                vErrors = [err8];
              } else {
                vErrors.push(err8);
              }
              errors++;
            }
            if (data2.externalRepoId === undefined) {
              const err9 = {
                instancePath: instancePath + "/repos/" + i0,
                schemaPath: "#/properties/repos/items/required",
                keyword: "required",
                params: { missingProperty: "externalRepoId" },
                message: "must have required property '" + "externalRepoId" + "'",
              };
              if (vErrors === null) {
                vErrors = [err9];
              } else {
                vErrors.push(err9);
              }
              errors++;
            }
            if (data2.baseRef === undefined) {
              const err10 = {
                instancePath: instancePath + "/repos/" + i0,
                schemaPath: "#/properties/repos/items/required",
                keyword: "required",
                params: { missingProperty: "baseRef" },
                message: "must have required property '" + "baseRef" + "'",
              };
              if (vErrors === null) {
                vErrors = [err10];
              } else {
                vErrors.push(err10);
              }
              errors++;
            }
            for (const key1 in data2) {
              if (
                !(key1 === "repoId" || key1 === "codeHostInstanceId" || key1 === "externalRepoId" || key1 === "baseRef")
              ) {
                const err11 = {
                  instancePath: instancePath + "/repos/" + i0,
                  schemaPath: "#/properties/repos/items/additionalProperties",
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
            if (data2.repoId !== undefined) {
              let data3 = data2.repoId;
              if (typeof data3 === "string") {
                if (!pattern5.test(data3)) {
                  const err12 = {
                    instancePath: instancePath + "/repos/" + i0 + "/repoId",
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
                  instancePath: instancePath + "/repos/" + i0 + "/repoId",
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
            if (data2.codeHostInstanceId !== undefined) {
              let data4 = data2.codeHostInstanceId;
              if (typeof data4 === "string") {
                if (!pattern5.test(data4)) {
                  const err14 = {
                    instancePath: instancePath + "/repos/" + i0 + "/codeHostInstanceId",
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
                  instancePath: instancePath + "/repos/" + i0 + "/codeHostInstanceId",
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
            if (data2.externalRepoId !== undefined) {
              let data5 = data2.externalRepoId;
              if (typeof data5 === "string") {
                if (!pattern5.test(data5)) {
                  const err16 = {
                    instancePath: instancePath + "/repos/" + i0 + "/externalRepoId",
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
                  instancePath: instancePath + "/repos/" + i0 + "/externalRepoId",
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
            if (data2.baseRef !== undefined) {
              let data6 = data2.baseRef;
              if (typeof data6 === "string") {
                if (!pattern12.test(data6)) {
                  const err18 = {
                    instancePath: instancePath + "/repos/" + i0 + "/baseRef",
                    schemaPath: "#/properties/repos/items/properties/baseRef/pattern",
                    keyword: "pattern",
                    params: {
                      pattern:
                        "^(?!refs/)(?!.*\\.\\.)(?!.*\\.lock(?:/|$))[A-Za-z0-9_](?:[A-Za-z0-9._-]*[A-Za-z0-9_-])?(?:/[A-Za-z0-9_](?:[A-Za-z0-9._-]*[A-Za-z0-9_-])?)*$",
                    },
                    message:
                      'must match pattern "' +
                      "^(?!refs/)(?!.*\\.\\.)(?!.*\\.lock(?:/|$))[A-Za-z0-9_](?:[A-Za-z0-9._-]*[A-Za-z0-9_-])?(?:/[A-Za-z0-9_](?:[A-Za-z0-9._-]*[A-Za-z0-9_-])?)*$" +
                      '"',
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
                  instancePath: instancePath + "/repos/" + i0 + "/baseRef",
                  schemaPath: "#/properties/repos/items/properties/baseRef/type",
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
              instancePath: instancePath + "/repos/" + i0,
              schemaPath: "#/properties/repos/items/type",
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
        }
      } else {
        const err21 = {
          instancePath: instancePath + "/repos",
          schemaPath: "#/properties/repos/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err21];
        } else {
          vErrors.push(err21);
        }
        errors++;
      }
    }
    if (data.connectors !== undefined) {
      let data7 = data.connectors;
      if (Array.isArray(data7)) {
        const len1 = data7.length;
        for (let i1 = 0; i1 < len1; i1++) {
          let data8 = data7[i1];
          if (data8 && typeof data8 == "object" && !Array.isArray(data8)) {
            if (data8.port === undefined) {
              const err22 = {
                instancePath: instancePath + "/connectors/" + i1,
                schemaPath: "#/properties/connectors/items/required",
                keyword: "required",
                params: { missingProperty: "port" },
                message: "must have required property '" + "port" + "'",
              };
              if (vErrors === null) {
                vErrors = [err22];
              } else {
                vErrors.push(err22);
              }
              errors++;
            }
            if (data8.connector === undefined) {
              const err23 = {
                instancePath: instancePath + "/connectors/" + i1,
                schemaPath: "#/properties/connectors/items/required",
                keyword: "required",
                params: { missingProperty: "connector" },
                message: "must have required property '" + "connector" + "'",
              };
              if (vErrors === null) {
                vErrors = [err23];
              } else {
                vErrors.push(err23);
              }
              errors++;
            }
            if (data8.slot === undefined) {
              const err24 = {
                instancePath: instancePath + "/connectors/" + i1,
                schemaPath: "#/properties/connectors/items/required",
                keyword: "required",
                params: { missingProperty: "slot" },
                message: "must have required property '" + "slot" + "'",
              };
              if (vErrors === null) {
                vErrors = [err24];
              } else {
                vErrors.push(err24);
              }
              errors++;
            }
            if (data8.requiredCapabilities === undefined) {
              const err25 = {
                instancePath: instancePath + "/connectors/" + i1,
                schemaPath: "#/properties/connectors/items/required",
                keyword: "required",
                params: { missingProperty: "requiredCapabilities" },
                message: "must have required property '" + "requiredCapabilities" + "'",
              };
              if (vErrors === null) {
                vErrors = [err25];
              } else {
                vErrors.push(err25);
              }
              errors++;
            }
            if (data8.connectorInstanceId === undefined) {
              const err26 = {
                instancePath: instancePath + "/connectors/" + i1,
                schemaPath: "#/properties/connectors/items/required",
                keyword: "required",
                params: { missingProperty: "connectorInstanceId" },
                message: "must have required property '" + "connectorInstanceId" + "'",
              };
              if (vErrors === null) {
                vErrors = [err26];
              } else {
                vErrors.push(err26);
              }
              errors++;
            }
            if (data8.enrollmentGeneration === undefined) {
              const err27 = {
                instancePath: instancePath + "/connectors/" + i1,
                schemaPath: "#/properties/connectors/items/required",
                keyword: "required",
                params: { missingProperty: "enrollmentGeneration" },
                message: "must have required property '" + "enrollmentGeneration" + "'",
              };
              if (vErrors === null) {
                vErrors = [err27];
              } else {
                vErrors.push(err27);
              }
              errors++;
            }
            if (data8.configDigest === undefined) {
              const err28 = {
                instancePath: instancePath + "/connectors/" + i1,
                schemaPath: "#/properties/connectors/items/required",
                keyword: "required",
                params: { missingProperty: "configDigest" },
                message: "must have required property '" + "configDigest" + "'",
              };
              if (vErrors === null) {
                vErrors = [err28];
              } else {
                vErrors.push(err28);
              }
              errors++;
            }
            for (const key2 in data8) {
              if (
                !(
                  key2 === "port" ||
                  key2 === "connector" ||
                  key2 === "slot" ||
                  key2 === "requiredCapabilities" ||
                  key2 === "connectorInstanceId" ||
                  key2 === "enrollmentGeneration" ||
                  key2 === "configDigest"
                )
              ) {
                const err29 = {
                  instancePath: instancePath + "/connectors/" + i1,
                  schemaPath: "#/properties/connectors/items/additionalProperties",
                  keyword: "additionalProperties",
                  params: { additionalProperty: key2 },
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
            if (data8.port !== undefined) {
              let data9 = data8.port;
              if (typeof data9 !== "string") {
                const err30 = {
                  instancePath: instancePath + "/connectors/" + i1 + "/port",
                  schemaPath: "#/properties/connectors/items/properties/port/type",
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
              if (!(data9 === "code-host" || data9 === "work-source" || data9 === "secret-store")) {
                const err31 = {
                  instancePath: instancePath + "/connectors/" + i1 + "/port",
                  schemaPath: "#/properties/connectors/items/properties/port/enum",
                  keyword: "enum",
                  params: { allowedValues: schema46.properties.connectors.items.properties.port.enum },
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
            if (data8.connector !== undefined) {
              let data10 = data8.connector;
              if (typeof data10 === "string") {
                if (func1(data10) > 128) {
                  const err32 = {
                    instancePath: instancePath + "/connectors/" + i1 + "/connector",
                    schemaPath: "#/properties/connectors/items/properties/connector/maxLength",
                    keyword: "maxLength",
                    params: { limit: 128 },
                    message: "must NOT have more than 128 characters",
                  };
                  if (vErrors === null) {
                    vErrors = [err32];
                  } else {
                    vErrors.push(err32);
                  }
                  errors++;
                }
                if (!pattern20.test(data10)) {
                  const err33 = {
                    instancePath: instancePath + "/connectors/" + i1 + "/connector",
                    schemaPath: "#/properties/connectors/items/properties/connector/pattern",
                    keyword: "pattern",
                    params: { pattern: "^connector-[a-z0-9-]+$" },
                    message: 'must match pattern "' + "^connector-[a-z0-9-]+$" + '"',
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
                  instancePath: instancePath + "/connectors/" + i1 + "/connector",
                  schemaPath: "#/properties/connectors/items/properties/connector/type",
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
            if (data8.slot !== undefined) {
              let data11 = data8.slot;
              if (typeof data11 === "string") {
                if (!pattern5.test(data11)) {
                  const err35 = {
                    instancePath: instancePath + "/connectors/" + i1 + "/slot",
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
                  instancePath: instancePath + "/connectors/" + i1 + "/slot",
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
            if (data8.requiredCapabilities !== undefined) {
              let data12 = data8.requiredCapabilities;
              if (Array.isArray(data12)) {
                const len2 = data12.length;
                for (let i2 = 0; i2 < len2; i2++) {
                  let data13 = data12[i2];
                  if (typeof data13 === "string") {
                    if (!pattern5.test(data13)) {
                      const err37 = {
                        instancePath: instancePath + "/connectors/" + i1 + "/requiredCapabilities/" + i2,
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
                      instancePath: instancePath + "/connectors/" + i1 + "/requiredCapabilities/" + i2,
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
                let i3 = data12.length;
                let j0;
                if (i3 > 1) {
                  outer0: for (; i3--; ) {
                    for (j0 = i3; j0--; ) {
                      if (func0(data12[i3], data12[j0])) {
                        const err39 = {
                          instancePath: instancePath + "/connectors/" + i1 + "/requiredCapabilities",
                          schemaPath: "#/properties/connectors/items/properties/requiredCapabilities/uniqueItems",
                          keyword: "uniqueItems",
                          params: { i: i3, j: j0 },
                          message: "must NOT have duplicate items (items ## " + j0 + " and " + i3 + " are identical)",
                        };
                        if (vErrors === null) {
                          vErrors = [err39];
                        } else {
                          vErrors.push(err39);
                        }
                        errors++;
                        break outer0;
                      }
                    }
                  }
                }
              } else {
                const err40 = {
                  instancePath: instancePath + "/connectors/" + i1 + "/requiredCapabilities",
                  schemaPath: "#/properties/connectors/items/properties/requiredCapabilities/type",
                  keyword: "type",
                  params: { type: "array" },
                  message: "must be array",
                };
                if (vErrors === null) {
                  vErrors = [err40];
                } else {
                  vErrors.push(err40);
                }
                errors++;
              }
            }
            if (data8.connectorInstanceId !== undefined) {
              let data14 = data8.connectorInstanceId;
              if (typeof data14 === "string") {
                if (!pattern5.test(data14)) {
                  const err41 = {
                    instancePath: instancePath + "/connectors/" + i1 + "/connectorInstanceId",
                    schemaPath: "urn:factory:common:Id:1/pattern",
                    keyword: "pattern",
                    params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                    message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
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
                  instancePath: instancePath + "/connectors/" + i1 + "/connectorInstanceId",
                  schemaPath: "urn:factory:common:Id:1/type",
                  keyword: "type",
                  params: { type: "string" },
                  message: "must be string",
                };
                if (vErrors === null) {
                  vErrors = [err42];
                } else {
                  vErrors.push(err42);
                }
                errors++;
              }
            }
            if (data8.enrollmentGeneration !== undefined) {
              let data15 = data8.enrollmentGeneration;
              if (!(typeof data15 == "number" && !(data15 % 1) && !isNaN(data15) && isFinite(data15))) {
                const err43 = {
                  instancePath: instancePath + "/connectors/" + i1 + "/enrollmentGeneration",
                  schemaPath: "#/properties/connectors/items/properties/enrollmentGeneration/type",
                  keyword: "type",
                  params: { type: "integer" },
                  message: "must be integer",
                };
                if (vErrors === null) {
                  vErrors = [err43];
                } else {
                  vErrors.push(err43);
                }
                errors++;
              }
              if (typeof data15 == "number" && isFinite(data15)) {
                if (data15 > 9007199254740991 || isNaN(data15)) {
                  const err44 = {
                    instancePath: instancePath + "/connectors/" + i1 + "/enrollmentGeneration",
                    schemaPath: "#/properties/connectors/items/properties/enrollmentGeneration/maximum",
                    keyword: "maximum",
                    params: { comparison: "<=", limit: 9007199254740991 },
                    message: "must be <= 9007199254740991",
                  };
                  if (vErrors === null) {
                    vErrors = [err44];
                  } else {
                    vErrors.push(err44);
                  }
                  errors++;
                }
                if (data15 < 1 || isNaN(data15)) {
                  const err45 = {
                    instancePath: instancePath + "/connectors/" + i1 + "/enrollmentGeneration",
                    schemaPath: "#/properties/connectors/items/properties/enrollmentGeneration/minimum",
                    keyword: "minimum",
                    params: { comparison: ">=", limit: 1 },
                    message: "must be >= 1",
                  };
                  if (vErrors === null) {
                    vErrors = [err45];
                  } else {
                    vErrors.push(err45);
                  }
                  errors++;
                }
              }
            }
            if (data8.configDigest !== undefined) {
              let data16 = data8.configDigest;
              if (typeof data16 === "string") {
                if (!pattern24.test(data16)) {
                  const err46 = {
                    instancePath: instancePath + "/connectors/" + i1 + "/configDigest",
                    schemaPath: "urn:factory:common:Digest:1/pattern",
                    keyword: "pattern",
                    params: { pattern: "^sha256:[0-9a-f]{64}$" },
                    message: 'must match pattern "' + "^sha256:[0-9a-f]{64}$" + '"',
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
                  instancePath: instancePath + "/connectors/" + i1 + "/configDigest",
                  schemaPath: "urn:factory:common:Digest:1/type",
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
          } else {
            const err48 = {
              instancePath: instancePath + "/connectors/" + i1,
              schemaPath: "#/properties/connectors/items/type",
              keyword: "type",
              params: { type: "object" },
              message: "must be object",
            };
            if (vErrors === null) {
              vErrors = [err48];
            } else {
              vErrors.push(err48);
            }
            errors++;
          }
        }
      } else {
        const err49 = {
          instancePath: instancePath + "/connectors",
          schemaPath: "#/properties/connectors/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err49];
        } else {
          vErrors.push(err49);
        }
        errors++;
      }
    }
    if (data.profileImports !== undefined) {
      let data17 = data.profileImports;
      if (Array.isArray(data17)) {
        const len3 = data17.length;
        for (let i4 = 0; i4 < len3; i4++) {
          let data18 = data17[i4];
          if (data18 && typeof data18 == "object" && !Array.isArray(data18)) {
            if (data18.profileId === undefined) {
              const err50 = {
                instancePath: instancePath + "/profileImports/" + i4,
                schemaPath: "#/properties/profileImports/items/required",
                keyword: "required",
                params: { missingProperty: "profileId" },
                message: "must have required property '" + "profileId" + "'",
              };
              if (vErrors === null) {
                vErrors = [err50];
              } else {
                vErrors.push(err50);
              }
              errors++;
            }
            if (data18.sourceRevision === undefined) {
              const err51 = {
                instancePath: instancePath + "/profileImports/" + i4,
                schemaPath: "#/properties/profileImports/items/required",
                keyword: "required",
                params: { missingProperty: "sourceRevision" },
                message: "must have required property '" + "sourceRevision" + "'",
              };
              if (vErrors === null) {
                vErrors = [err51];
              } else {
                vErrors.push(err51);
              }
              errors++;
            }
            for (const key3 in data18) {
              if (!(key3 === "profileId" || key3 === "sourceRevision")) {
                const err52 = {
                  instancePath: instancePath + "/profileImports/" + i4,
                  schemaPath: "#/properties/profileImports/items/additionalProperties",
                  keyword: "additionalProperties",
                  params: { additionalProperty: key3 },
                  message: "must NOT have additional properties",
                };
                if (vErrors === null) {
                  vErrors = [err52];
                } else {
                  vErrors.push(err52);
                }
                errors++;
              }
            }
            if (data18.profileId !== undefined) {
              let data19 = data18.profileId;
              if (typeof data19 === "string") {
                if (!pattern5.test(data19)) {
                  const err53 = {
                    instancePath: instancePath + "/profileImports/" + i4 + "/profileId",
                    schemaPath: "urn:factory:common:Id:1/pattern",
                    keyword: "pattern",
                    params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                    message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                  };
                  if (vErrors === null) {
                    vErrors = [err53];
                  } else {
                    vErrors.push(err53);
                  }
                  errors++;
                }
              } else {
                const err54 = {
                  instancePath: instancePath + "/profileImports/" + i4 + "/profileId",
                  schemaPath: "urn:factory:common:Id:1/type",
                  keyword: "type",
                  params: { type: "string" },
                  message: "must be string",
                };
                if (vErrors === null) {
                  vErrors = [err54];
                } else {
                  vErrors.push(err54);
                }
                errors++;
              }
            }
            if (data18.sourceRevision !== undefined) {
              let data20 = data18.sourceRevision;
              if (!(typeof data20 == "number" && !(data20 % 1) && !isNaN(data20) && isFinite(data20))) {
                const err55 = {
                  instancePath: instancePath + "/profileImports/" + i4 + "/sourceRevision",
                  schemaPath: "#/properties/profileImports/items/properties/sourceRevision/type",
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
                if (data20 > 9007199254740991 || isNaN(data20)) {
                  const err56 = {
                    instancePath: instancePath + "/profileImports/" + i4 + "/sourceRevision",
                    schemaPath: "#/properties/profileImports/items/properties/sourceRevision/maximum",
                    keyword: "maximum",
                    params: { comparison: "<=", limit: 9007199254740991 },
                    message: "must be <= 9007199254740991",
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
                    instancePath: instancePath + "/profileImports/" + i4 + "/sourceRevision",
                    schemaPath: "#/properties/profileImports/items/properties/sourceRevision/minimum",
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
              instancePath: instancePath + "/profileImports/" + i4,
              schemaPath: "#/properties/profileImports/items/type",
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
        }
      } else {
        const err59 = {
          instancePath: instancePath + "/profileImports",
          schemaPath: "#/properties/profileImports/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err59];
        } else {
          vErrors.push(err59);
        }
        errors++;
      }
    }
  } else {
    const err60 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "object" },
      message: "must be object",
    };
    if (vErrors === null) {
      vErrors = [err60];
    } else {
      vErrors.push(err60);
    }
    errors++;
  }
  validate27.errors = vErrors;
  return errors === 0;
}
validate27.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
function validate26(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:configuration:ConfigurationPreview:1" */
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
    if (data.configuration === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "configuration" },
        message: "must have required property '" + "configuration" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.configDigest === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "configDigest" },
        message: "must have required property '" + "configDigest" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.diff === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "diff" },
        message: "must have required property '" + "diff" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "configuration" || key0 === "configDigest" || key0 === "diff")) {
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
    if (data.configuration !== undefined) {
      if (
        !validate27(data.configuration, {
          instancePath: instancePath + "/configuration",
          parentData: data,
          parentDataProperty: "configuration",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate27.errors : vErrors.concat(validate27.errors);
        errors = vErrors.length;
      }
    }
    if (data.configDigest !== undefined) {
      let data1 = data.configDigest;
      if (typeof data1 === "string") {
        if (!pattern24.test(data1)) {
          const err4 = {
            instancePath: instancePath + "/configDigest",
            schemaPath: "urn:factory:common:Digest:1/pattern",
            keyword: "pattern",
            params: { pattern: "^sha256:[0-9a-f]{64}$" },
            message: 'must match pattern "' + "^sha256:[0-9a-f]{64}$" + '"',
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
          instancePath: instancePath + "/configDigest",
          schemaPath: "urn:factory:common:Digest:1/type",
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
    if (data.diff !== undefined) {
      let data2 = data.diff;
      if (Array.isArray(data2)) {
        const len0 = data2.length;
        for (let i0 = 0; i0 < len0; i0++) {
          let data3 = data2[i0];
          if (data3 && typeof data3 == "object" && !Array.isArray(data3)) {
            if (data3.kind === undefined) {
              const err6 = {
                instancePath: instancePath + "/diff/" + i0,
                schemaPath: "#/properties/diff/items/required",
                keyword: "required",
                params: { missingProperty: "kind" },
                message: "must have required property '" + "kind" + "'",
              };
              if (vErrors === null) {
                vErrors = [err6];
              } else {
                vErrors.push(err6);
              }
              errors++;
            }
            if (data3.id === undefined) {
              const err7 = {
                instancePath: instancePath + "/diff/" + i0,
                schemaPath: "#/properties/diff/items/required",
                keyword: "required",
                params: { missingProperty: "id" },
                message: "must have required property '" + "id" + "'",
              };
              if (vErrors === null) {
                vErrors = [err7];
              } else {
                vErrors.push(err7);
              }
              errors++;
            }
            if (data3.change === undefined) {
              const err8 = {
                instancePath: instancePath + "/diff/" + i0,
                schemaPath: "#/properties/diff/items/required",
                keyword: "required",
                params: { missingProperty: "change" },
                message: "must have required property '" + "change" + "'",
              };
              if (vErrors === null) {
                vErrors = [err8];
              } else {
                vErrors.push(err8);
              }
              errors++;
            }
            for (const key1 in data3) {
              if (!(key1 === "kind" || key1 === "id" || key1 === "change")) {
                const err9 = {
                  instancePath: instancePath + "/diff/" + i0,
                  schemaPath: "#/properties/diff/items/additionalProperties",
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
            if (data3.kind !== undefined) {
              let data4 = data3.kind;
              if (typeof data4 !== "string") {
                const err10 = {
                  instancePath: instancePath + "/diff/" + i0 + "/kind",
                  schemaPath: "#/properties/diff/items/properties/kind/type",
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
              if (!(data4 === "repo" || data4 === "enrollment" || data4 === "profile")) {
                const err11 = {
                  instancePath: instancePath + "/diff/" + i0 + "/kind",
                  schemaPath: "#/properties/diff/items/properties/kind/enum",
                  keyword: "enum",
                  params: { allowedValues: schema45.properties.diff.items.properties.kind.enum },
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
            if (data3.id !== undefined) {
              let data5 = data3.id;
              if (typeof data5 === "string") {
                if (!pattern5.test(data5)) {
                  const err12 = {
                    instancePath: instancePath + "/diff/" + i0 + "/id",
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
                  instancePath: instancePath + "/diff/" + i0 + "/id",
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
            if (data3.change !== undefined) {
              let data6 = data3.change;
              if (typeof data6 !== "string") {
                const err14 = {
                  instancePath: instancePath + "/diff/" + i0 + "/change",
                  schemaPath: "#/properties/diff/items/properties/change/type",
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
              if (!(data6 === "added" || data6 === "changed" || data6 === "removed")) {
                const err15 = {
                  instancePath: instancePath + "/diff/" + i0 + "/change",
                  schemaPath: "#/properties/diff/items/properties/change/enum",
                  keyword: "enum",
                  params: { allowedValues: schema45.properties.diff.items.properties.change.enum },
                  message: "must be equal to one of the allowed values",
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
              instancePath: instancePath + "/diff/" + i0,
              schemaPath: "#/properties/diff/items/type",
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
        }
        let i1 = data2.length;
        let j0;
        if (i1 > 1) {
          outer0: for (; i1--; ) {
            for (j0 = i1; j0--; ) {
              if (func0(data2[i1], data2[j0])) {
                const err17 = {
                  instancePath: instancePath + "/diff",
                  schemaPath: "#/properties/diff/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i1, j: j0 },
                  message: "must NOT have duplicate items (items ## " + j0 + " and " + i1 + " are identical)",
                };
                if (vErrors === null) {
                  vErrors = [err17];
                } else {
                  vErrors.push(err17);
                }
                errors++;
                break outer0;
              }
            }
          }
        }
      } else {
        const err18 = {
          instancePath: instancePath + "/diff",
          schemaPath: "#/properties/diff/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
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
  validate26.errors = vErrors;
  return errors === 0;
}
validate26.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateEnrollmentPrepare = validate29;
const schema58 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:configuration:EnrollmentPrepare:1",
  title: "EnrollmentPrepare",
  $comment: "lifecycle: draft.",
  description: "Prepare a candidate using one registered connector and a closed non-secret configuration.",
  type: "object",
  additionalProperties: false,
  required: ["port", "connector", "slot", "requiredCapabilities", "config"],
  properties: {
    port: { type: "string", enum: ["code-host", "work-source", "secret-store"] },
    connector: { type: "string", enum: ["connector-github", "connector-linear", "connector-secrets-file"] },
    slot: { $ref: "urn:factory:common:Id:1" },
    requiredCapabilities: {
      type: "array",
      uniqueItems: true,
      "x-factory-set": true,
      items: { $ref: "urn:factory:common:Id:1" },
    },
    config: {
      type: "object",
      discriminator: { propertyName: "variant" },
      oneOf: [
        {
          type: "object",
          additionalProperties: false,
          required: ["variant", "owner", "repository", "baseRef", "appId", "installationId", "mergeMethod"],
          properties: {
            variant: { const: "connector-github" },
            owner: { type: "string", pattern: "^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$" },
            repository: { $ref: "urn:factory:common:Id:1" },
            baseRef: {
              type: "string",
              pattern:
                "^(?!refs/)(?!.*\\.\\.)(?!.*\\.lock(?:/|$))[A-Za-z0-9_](?:[A-Za-z0-9._-]*[A-Za-z0-9_-])?(?:/[A-Za-z0-9_](?:[A-Za-z0-9._-]*[A-Za-z0-9_-])?)*$",
            },
            appId: { type: "string", pattern: "^[1-9][0-9]{0,15}$" },
            installationId: { type: "string", pattern: "^[1-9][0-9]{0,15}$" },
            apiOrigin: { const: "https://api.github.com" },
            mergeMethod: { type: "string", enum: ["merge", "squash", "rebase"] },
            pocBranchPrefix: { type: "string", pattern: "^poc/[a-z0-9_-]{1,63}$" },
            pocGuardCheckName: { $ref: "urn:factory:common:Id:1" },
          },
        },
        {
          type: "object",
          additionalProperties: false,
          required: ["variant", "organizationId", "clientId", "allowedTeamIds"],
          properties: {
            variant: { const: "connector-linear" },
            organizationId: { $ref: "urn:factory:common:Id:1" },
            clientId: { $ref: "urn:factory:common:Id:1" },
            allowedTeamIds: {
              type: "array",
              minItems: 1,
              uniqueItems: true,
              "x-factory-set": true,
              items: { $ref: "urn:factory:common:Id:1" },
            },
            pollingFallback: { type: "boolean" },
          },
        },
        {
          type: "object",
          additionalProperties: false,
          required: ["variant", "storeId"],
          properties: { variant: { const: "connector-secrets-file" }, storeId: { $ref: "urn:factory:common:Id:1" } },
        },
      ],
    },
  },
};
const pattern30 = new RegExp("^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$", "u");
const pattern33 = new RegExp("^[1-9][0-9]{0,15}$", "u");
const pattern35 = new RegExp("^poc/[a-z0-9_-]{1,63}$", "u");
const func9 = Object.prototype.hasOwnProperty;
function validate29(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:configuration:EnrollmentPrepare:1" */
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
    if (data.port === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "port" },
        message: "must have required property '" + "port" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.connector === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "connector" },
        message: "must have required property '" + "connector" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.slot === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "slot" },
        message: "must have required property '" + "slot" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.requiredCapabilities === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "requiredCapabilities" },
        message: "must have required property '" + "requiredCapabilities" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.config === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "config" },
        message: "must have required property '" + "config" + "'",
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
          key0 === "port" ||
          key0 === "connector" ||
          key0 === "slot" ||
          key0 === "requiredCapabilities" ||
          key0 === "config"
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
    if (data.port !== undefined) {
      let data0 = data.port;
      if (typeof data0 !== "string") {
        const err6 = {
          instancePath: instancePath + "/port",
          schemaPath: "#/properties/port/type",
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
      if (!(data0 === "code-host" || data0 === "work-source" || data0 === "secret-store")) {
        const err7 = {
          instancePath: instancePath + "/port",
          schemaPath: "#/properties/port/enum",
          keyword: "enum",
          params: { allowedValues: schema58.properties.port.enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err7];
        } else {
          vErrors.push(err7);
        }
        errors++;
      }
    }
    if (data.connector !== undefined) {
      let data1 = data.connector;
      if (typeof data1 !== "string") {
        const err8 = {
          instancePath: instancePath + "/connector",
          schemaPath: "#/properties/connector/type",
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
      if (!(data1 === "connector-github" || data1 === "connector-linear" || data1 === "connector-secrets-file")) {
        const err9 = {
          instancePath: instancePath + "/connector",
          schemaPath: "#/properties/connector/enum",
          keyword: "enum",
          params: { allowedValues: schema58.properties.connector.enum },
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
    if (data.slot !== undefined) {
      let data2 = data.slot;
      if (typeof data2 === "string") {
        if (!pattern5.test(data2)) {
          const err10 = {
            instancePath: instancePath + "/slot",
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
          instancePath: instancePath + "/slot",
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
    if (data.requiredCapabilities !== undefined) {
      let data3 = data.requiredCapabilities;
      if (Array.isArray(data3)) {
        const len0 = data3.length;
        for (let i0 = 0; i0 < len0; i0++) {
          let data4 = data3[i0];
          if (typeof data4 === "string") {
            if (!pattern5.test(data4)) {
              const err12 = {
                instancePath: instancePath + "/requiredCapabilities/" + i0,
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
              instancePath: instancePath + "/requiredCapabilities/" + i0,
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
                  instancePath: instancePath + "/requiredCapabilities",
                  schemaPath: "#/properties/requiredCapabilities/uniqueItems",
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
          instancePath: instancePath + "/requiredCapabilities",
          schemaPath: "#/properties/requiredCapabilities/type",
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
    if (data.config !== undefined) {
      let data5 = data.config;
      if (data5 && typeof data5 == "object" && !Array.isArray(data5)) {
        const tag0 = data5.variant;
        if (typeof tag0 == "string") {
          if (tag0 === "connector-github") {
            if (data5 && typeof data5 == "object" && !Array.isArray(data5)) {
              if (data5.variant === undefined) {
                const err16 = {
                  instancePath: instancePath + "/config",
                  schemaPath: "#/properties/config/oneOf/0/required",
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
              if (data5.owner === undefined) {
                const err17 = {
                  instancePath: instancePath + "/config",
                  schemaPath: "#/properties/config/oneOf/0/required",
                  keyword: "required",
                  params: { missingProperty: "owner" },
                  message: "must have required property '" + "owner" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err17];
                } else {
                  vErrors.push(err17);
                }
                errors++;
              }
              if (data5.repository === undefined) {
                const err18 = {
                  instancePath: instancePath + "/config",
                  schemaPath: "#/properties/config/oneOf/0/required",
                  keyword: "required",
                  params: { missingProperty: "repository" },
                  message: "must have required property '" + "repository" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err18];
                } else {
                  vErrors.push(err18);
                }
                errors++;
              }
              if (data5.baseRef === undefined) {
                const err19 = {
                  instancePath: instancePath + "/config",
                  schemaPath: "#/properties/config/oneOf/0/required",
                  keyword: "required",
                  params: { missingProperty: "baseRef" },
                  message: "must have required property '" + "baseRef" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err19];
                } else {
                  vErrors.push(err19);
                }
                errors++;
              }
              if (data5.appId === undefined) {
                const err20 = {
                  instancePath: instancePath + "/config",
                  schemaPath: "#/properties/config/oneOf/0/required",
                  keyword: "required",
                  params: { missingProperty: "appId" },
                  message: "must have required property '" + "appId" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err20];
                } else {
                  vErrors.push(err20);
                }
                errors++;
              }
              if (data5.installationId === undefined) {
                const err21 = {
                  instancePath: instancePath + "/config",
                  schemaPath: "#/properties/config/oneOf/0/required",
                  keyword: "required",
                  params: { missingProperty: "installationId" },
                  message: "must have required property '" + "installationId" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err21];
                } else {
                  vErrors.push(err21);
                }
                errors++;
              }
              if (data5.mergeMethod === undefined) {
                const err22 = {
                  instancePath: instancePath + "/config",
                  schemaPath: "#/properties/config/oneOf/0/required",
                  keyword: "required",
                  params: { missingProperty: "mergeMethod" },
                  message: "must have required property '" + "mergeMethod" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err22];
                } else {
                  vErrors.push(err22);
                }
                errors++;
              }
              for (const key1 in data5) {
                if (!func9.call(schema58.properties.config.oneOf[0].properties, key1)) {
                  const err23 = {
                    instancePath: instancePath + "/config",
                    schemaPath: "#/properties/config/oneOf/0/additionalProperties",
                    keyword: "additionalProperties",
                    params: { additionalProperty: key1 },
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
              if (data5.variant !== undefined) {
                if ("connector-github" !== data5.variant) {
                  const err24 = {
                    instancePath: instancePath + "/config/variant",
                    schemaPath: "#/properties/config/oneOf/0/properties/variant/const",
                    keyword: "const",
                    params: { allowedValue: "connector-github" },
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
              if (data5.owner !== undefined) {
                let data7 = data5.owner;
                if (typeof data7 === "string") {
                  if (!pattern30.test(data7)) {
                    const err25 = {
                      instancePath: instancePath + "/config/owner",
                      schemaPath: "#/properties/config/oneOf/0/properties/owner/pattern",
                      keyword: "pattern",
                      params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$" },
                      message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$" + '"',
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
                    instancePath: instancePath + "/config/owner",
                    schemaPath: "#/properties/config/oneOf/0/properties/owner/type",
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
              if (data5.repository !== undefined) {
                let data8 = data5.repository;
                if (typeof data8 === "string") {
                  if (!pattern5.test(data8)) {
                    const err27 = {
                      instancePath: instancePath + "/config/repository",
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
                    instancePath: instancePath + "/config/repository",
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
              if (data5.baseRef !== undefined) {
                let data9 = data5.baseRef;
                if (typeof data9 === "string") {
                  if (!pattern12.test(data9)) {
                    const err29 = {
                      instancePath: instancePath + "/config/baseRef",
                      schemaPath: "#/properties/config/oneOf/0/properties/baseRef/pattern",
                      keyword: "pattern",
                      params: {
                        pattern:
                          "^(?!refs/)(?!.*\\.\\.)(?!.*\\.lock(?:/|$))[A-Za-z0-9_](?:[A-Za-z0-9._-]*[A-Za-z0-9_-])?(?:/[A-Za-z0-9_](?:[A-Za-z0-9._-]*[A-Za-z0-9_-])?)*$",
                      },
                      message:
                        'must match pattern "' +
                        "^(?!refs/)(?!.*\\.\\.)(?!.*\\.lock(?:/|$))[A-Za-z0-9_](?:[A-Za-z0-9._-]*[A-Za-z0-9_-])?(?:/[A-Za-z0-9_](?:[A-Za-z0-9._-]*[A-Za-z0-9_-])?)*$" +
                        '"',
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
                    instancePath: instancePath + "/config/baseRef",
                    schemaPath: "#/properties/config/oneOf/0/properties/baseRef/type",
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
              }
              if (data5.appId !== undefined) {
                let data10 = data5.appId;
                if (typeof data10 === "string") {
                  if (!pattern33.test(data10)) {
                    const err31 = {
                      instancePath: instancePath + "/config/appId",
                      schemaPath: "#/properties/config/oneOf/0/properties/appId/pattern",
                      keyword: "pattern",
                      params: { pattern: "^[1-9][0-9]{0,15}$" },
                      message: 'must match pattern "' + "^[1-9][0-9]{0,15}$" + '"',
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
                    instancePath: instancePath + "/config/appId",
                    schemaPath: "#/properties/config/oneOf/0/properties/appId/type",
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
              if (data5.installationId !== undefined) {
                let data11 = data5.installationId;
                if (typeof data11 === "string") {
                  if (!pattern33.test(data11)) {
                    const err33 = {
                      instancePath: instancePath + "/config/installationId",
                      schemaPath: "#/properties/config/oneOf/0/properties/installationId/pattern",
                      keyword: "pattern",
                      params: { pattern: "^[1-9][0-9]{0,15}$" },
                      message: 'must match pattern "' + "^[1-9][0-9]{0,15}$" + '"',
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
                    instancePath: instancePath + "/config/installationId",
                    schemaPath: "#/properties/config/oneOf/0/properties/installationId/type",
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
              if (data5.apiOrigin !== undefined) {
                if ("https://api.github.com" !== data5.apiOrigin) {
                  const err35 = {
                    instancePath: instancePath + "/config/apiOrigin",
                    schemaPath: "#/properties/config/oneOf/0/properties/apiOrigin/const",
                    keyword: "const",
                    params: { allowedValue: "https://api.github.com" },
                    message: "must be equal to constant",
                  };
                  if (vErrors === null) {
                    vErrors = [err35];
                  } else {
                    vErrors.push(err35);
                  }
                  errors++;
                }
              }
              if (data5.mergeMethod !== undefined) {
                let data13 = data5.mergeMethod;
                if (typeof data13 !== "string") {
                  const err36 = {
                    instancePath: instancePath + "/config/mergeMethod",
                    schemaPath: "#/properties/config/oneOf/0/properties/mergeMethod/type",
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
                if (!(data13 === "merge" || data13 === "squash" || data13 === "rebase")) {
                  const err37 = {
                    instancePath: instancePath + "/config/mergeMethod",
                    schemaPath: "#/properties/config/oneOf/0/properties/mergeMethod/enum",
                    keyword: "enum",
                    params: { allowedValues: schema58.properties.config.oneOf[0].properties.mergeMethod.enum },
                    message: "must be equal to one of the allowed values",
                  };
                  if (vErrors === null) {
                    vErrors = [err37];
                  } else {
                    vErrors.push(err37);
                  }
                  errors++;
                }
              }
              if (data5.pocBranchPrefix !== undefined) {
                let data14 = data5.pocBranchPrefix;
                if (typeof data14 === "string") {
                  if (!pattern35.test(data14)) {
                    const err38 = {
                      instancePath: instancePath + "/config/pocBranchPrefix",
                      schemaPath: "#/properties/config/oneOf/0/properties/pocBranchPrefix/pattern",
                      keyword: "pattern",
                      params: { pattern: "^poc/[a-z0-9_-]{1,63}$" },
                      message: 'must match pattern "' + "^poc/[a-z0-9_-]{1,63}$" + '"',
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
                    instancePath: instancePath + "/config/pocBranchPrefix",
                    schemaPath: "#/properties/config/oneOf/0/properties/pocBranchPrefix/type",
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
              if (data5.pocGuardCheckName !== undefined) {
                let data15 = data5.pocGuardCheckName;
                if (typeof data15 === "string") {
                  if (!pattern5.test(data15)) {
                    const err40 = {
                      instancePath: instancePath + "/config/pocGuardCheckName",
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
                    instancePath: instancePath + "/config/pocGuardCheckName",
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
                instancePath: instancePath + "/config",
                schemaPath: "#/properties/config/oneOf/0/type",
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
            var props0 = true;
          } else if (tag0 === "connector-linear") {
            if (data5 && typeof data5 == "object" && !Array.isArray(data5)) {
              if (data5.variant === undefined) {
                const err43 = {
                  instancePath: instancePath + "/config",
                  schemaPath: "#/properties/config/oneOf/1/required",
                  keyword: "required",
                  params: { missingProperty: "variant" },
                  message: "must have required property '" + "variant" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err43];
                } else {
                  vErrors.push(err43);
                }
                errors++;
              }
              if (data5.organizationId === undefined) {
                const err44 = {
                  instancePath: instancePath + "/config",
                  schemaPath: "#/properties/config/oneOf/1/required",
                  keyword: "required",
                  params: { missingProperty: "organizationId" },
                  message: "must have required property '" + "organizationId" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err44];
                } else {
                  vErrors.push(err44);
                }
                errors++;
              }
              if (data5.clientId === undefined) {
                const err45 = {
                  instancePath: instancePath + "/config",
                  schemaPath: "#/properties/config/oneOf/1/required",
                  keyword: "required",
                  params: { missingProperty: "clientId" },
                  message: "must have required property '" + "clientId" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err45];
                } else {
                  vErrors.push(err45);
                }
                errors++;
              }
              if (data5.allowedTeamIds === undefined) {
                const err46 = {
                  instancePath: instancePath + "/config",
                  schemaPath: "#/properties/config/oneOf/1/required",
                  keyword: "required",
                  params: { missingProperty: "allowedTeamIds" },
                  message: "must have required property '" + "allowedTeamIds" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err46];
                } else {
                  vErrors.push(err46);
                }
                errors++;
              }
              for (const key2 in data5) {
                if (
                  !(
                    key2 === "variant" ||
                    key2 === "organizationId" ||
                    key2 === "clientId" ||
                    key2 === "allowedTeamIds" ||
                    key2 === "pollingFallback"
                  )
                ) {
                  const err47 = {
                    instancePath: instancePath + "/config",
                    schemaPath: "#/properties/config/oneOf/1/additionalProperties",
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
              if (data5.variant !== undefined) {
                if ("connector-linear" !== data5.variant) {
                  const err48 = {
                    instancePath: instancePath + "/config/variant",
                    schemaPath: "#/properties/config/oneOf/1/properties/variant/const",
                    keyword: "const",
                    params: { allowedValue: "connector-linear" },
                    message: "must be equal to constant",
                  };
                  if (vErrors === null) {
                    vErrors = [err48];
                  } else {
                    vErrors.push(err48);
                  }
                  errors++;
                }
              }
              if (data5.organizationId !== undefined) {
                let data17 = data5.organizationId;
                if (typeof data17 === "string") {
                  if (!pattern5.test(data17)) {
                    const err49 = {
                      instancePath: instancePath + "/config/organizationId",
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
                    instancePath: instancePath + "/config/organizationId",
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
              if (data5.clientId !== undefined) {
                let data18 = data5.clientId;
                if (typeof data18 === "string") {
                  if (!pattern5.test(data18)) {
                    const err51 = {
                      instancePath: instancePath + "/config/clientId",
                      schemaPath: "urn:factory:common:Id:1/pattern",
                      keyword: "pattern",
                      params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                      message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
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
                    instancePath: instancePath + "/config/clientId",
                    schemaPath: "urn:factory:common:Id:1/type",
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
              if (data5.allowedTeamIds !== undefined) {
                let data19 = data5.allowedTeamIds;
                if (Array.isArray(data19)) {
                  if (data19.length < 1) {
                    const err53 = {
                      instancePath: instancePath + "/config/allowedTeamIds",
                      schemaPath: "#/properties/config/oneOf/1/properties/allowedTeamIds/minItems",
                      keyword: "minItems",
                      params: { limit: 1 },
                      message: "must NOT have fewer than 1 items",
                    };
                    if (vErrors === null) {
                      vErrors = [err53];
                    } else {
                      vErrors.push(err53);
                    }
                    errors++;
                  }
                  const len1 = data19.length;
                  for (let i2 = 0; i2 < len1; i2++) {
                    let data20 = data19[i2];
                    if (typeof data20 === "string") {
                      if (!pattern5.test(data20)) {
                        const err54 = {
                          instancePath: instancePath + "/config/allowedTeamIds/" + i2,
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
                        instancePath: instancePath + "/config/allowedTeamIds/" + i2,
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
                  let i3 = data19.length;
                  let j1;
                  if (i3 > 1) {
                    outer1: for (; i3--; ) {
                      for (j1 = i3; j1--; ) {
                        if (func0(data19[i3], data19[j1])) {
                          const err56 = {
                            instancePath: instancePath + "/config/allowedTeamIds",
                            schemaPath: "#/properties/config/oneOf/1/properties/allowedTeamIds/uniqueItems",
                            keyword: "uniqueItems",
                            params: { i: i3, j: j1 },
                            message: "must NOT have duplicate items (items ## " + j1 + " and " + i3 + " are identical)",
                          };
                          if (vErrors === null) {
                            vErrors = [err56];
                          } else {
                            vErrors.push(err56);
                          }
                          errors++;
                          break outer1;
                        }
                      }
                    }
                  }
                } else {
                  const err57 = {
                    instancePath: instancePath + "/config/allowedTeamIds",
                    schemaPath: "#/properties/config/oneOf/1/properties/allowedTeamIds/type",
                    keyword: "type",
                    params: { type: "array" },
                    message: "must be array",
                  };
                  if (vErrors === null) {
                    vErrors = [err57];
                  } else {
                    vErrors.push(err57);
                  }
                  errors++;
                }
              }
              if (data5.pollingFallback !== undefined) {
                if (typeof data5.pollingFallback !== "boolean") {
                  const err58 = {
                    instancePath: instancePath + "/config/pollingFallback",
                    schemaPath: "#/properties/config/oneOf/1/properties/pollingFallback/type",
                    keyword: "type",
                    params: { type: "boolean" },
                    message: "must be boolean",
                  };
                  if (vErrors === null) {
                    vErrors = [err58];
                  } else {
                    vErrors.push(err58);
                  }
                  errors++;
                }
              }
            } else {
              const err59 = {
                instancePath: instancePath + "/config",
                schemaPath: "#/properties/config/oneOf/1/type",
                keyword: "type",
                params: { type: "object" },
                message: "must be object",
              };
              if (vErrors === null) {
                vErrors = [err59];
              } else {
                vErrors.push(err59);
              }
              errors++;
            }
            if (props0 !== true) {
              props0 = true;
            }
          } else if (tag0 === "connector-secrets-file") {
            if (data5 && typeof data5 == "object" && !Array.isArray(data5)) {
              if (data5.variant === undefined) {
                const err60 = {
                  instancePath: instancePath + "/config",
                  schemaPath: "#/properties/config/oneOf/2/required",
                  keyword: "required",
                  params: { missingProperty: "variant" },
                  message: "must have required property '" + "variant" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err60];
                } else {
                  vErrors.push(err60);
                }
                errors++;
              }
              if (data5.storeId === undefined) {
                const err61 = {
                  instancePath: instancePath + "/config",
                  schemaPath: "#/properties/config/oneOf/2/required",
                  keyword: "required",
                  params: { missingProperty: "storeId" },
                  message: "must have required property '" + "storeId" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err61];
                } else {
                  vErrors.push(err61);
                }
                errors++;
              }
              for (const key3 in data5) {
                if (!(key3 === "variant" || key3 === "storeId")) {
                  const err62 = {
                    instancePath: instancePath + "/config",
                    schemaPath: "#/properties/config/oneOf/2/additionalProperties",
                    keyword: "additionalProperties",
                    params: { additionalProperty: key3 },
                    message: "must NOT have additional properties",
                  };
                  if (vErrors === null) {
                    vErrors = [err62];
                  } else {
                    vErrors.push(err62);
                  }
                  errors++;
                }
              }
              if (data5.variant !== undefined) {
                if ("connector-secrets-file" !== data5.variant) {
                  const err63 = {
                    instancePath: instancePath + "/config/variant",
                    schemaPath: "#/properties/config/oneOf/2/properties/variant/const",
                    keyword: "const",
                    params: { allowedValue: "connector-secrets-file" },
                    message: "must be equal to constant",
                  };
                  if (vErrors === null) {
                    vErrors = [err63];
                  } else {
                    vErrors.push(err63);
                  }
                  errors++;
                }
              }
              if (data5.storeId !== undefined) {
                let data23 = data5.storeId;
                if (typeof data23 === "string") {
                  if (!pattern5.test(data23)) {
                    const err64 = {
                      instancePath: instancePath + "/config/storeId",
                      schemaPath: "urn:factory:common:Id:1/pattern",
                      keyword: "pattern",
                      params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                      message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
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
                    instancePath: instancePath + "/config/storeId",
                    schemaPath: "urn:factory:common:Id:1/type",
                    keyword: "type",
                    params: { type: "string" },
                    message: "must be string",
                  };
                  if (vErrors === null) {
                    vErrors = [err65];
                  } else {
                    vErrors.push(err65);
                  }
                  errors++;
                }
              }
            } else {
              const err66 = {
                instancePath: instancePath + "/config",
                schemaPath: "#/properties/config/oneOf/2/type",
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
            if (props0 !== true) {
              props0 = true;
            }
          } else {
            const err67 = {
              instancePath: instancePath + "/config",
              schemaPath: "#/properties/config/discriminator",
              keyword: "discriminator",
              params: { error: "mapping", tag: "variant", tagValue: tag0 },
              message: 'value of tag "variant" must be in oneOf',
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
            instancePath: instancePath + "/config",
            schemaPath: "#/properties/config/discriminator",
            keyword: "discriminator",
            params: { error: "tag", tag: "variant", tagValue: tag0 },
            message: 'tag "variant" must be string',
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
          instancePath: instancePath + "/config",
          schemaPath: "#/properties/config/type",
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
    }
  } else {
    const err70 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "object" },
      message: "must be object",
    };
    if (vErrors === null) {
      vErrors = [err70];
    } else {
      vErrors.push(err70);
    }
    errors++;
  }
  validate29.errors = vErrors;
  return errors === 0;
}
validate29.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateNewVersion = validate23;
export const validateOwnChange = validate30;
const schema67 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:configuration:OwnChange:1",
  title: "OwnChange",
  $comment: "lifecycle: draft.",
  description: "What came of a change to the owner's own layer.",
  type: "object",
  additionalProperties: false,
  required: ["requestId", "answer"],
  properties: {
    requestId: { type: "string", format: "uuid" },
    answer: {
      type: "object",
      discriminator: { propertyName: "variant" },
      oneOf: [
        {
          type: "object",
          additionalProperties: false,
          required: ["variant", "commit"],
          properties: { variant: { const: "changed" }, commit: { type: "string", pattern: "^[0-9a-f]{40,64}$" } },
        },
        {
          type: "object",
          additionalProperties: false,
          required: ["variant"],
          properties: { variant: { const: "unchanged" } },
        },
        {
          type: "object",
          additionalProperties: false,
          required: ["variant", "reason"],
          properties: {
            variant: { const: "refused" },
            reason: { type: "string", description: "The sentence of the own layer." },
          },
        },
      ],
    },
  },
};
function validate30(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:configuration:OwnChange:1" */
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
    if (data.requestId === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "requestId" },
        message: "must have required property '" + "requestId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.answer === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "answer" },
        message: "must have required property '" + "answer" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "requestId" || key0 === "answer")) {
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
    if (data.requestId !== undefined) {
      let data0 = data.requestId;
      if (typeof data0 === "string") {
        if (!formats0(data0)) {
          const err3 = {
            instancePath: instancePath + "/requestId",
            schemaPath: "#/properties/requestId/format",
            keyword: "format",
            params: { format: "uuid" },
            message: 'must match format "' + "uuid" + '"',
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
          instancePath: instancePath + "/requestId",
          schemaPath: "#/properties/requestId/type",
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
    if (data.answer !== undefined) {
      let data1 = data.answer;
      if (data1 && typeof data1 == "object" && !Array.isArray(data1)) {
        const tag0 = data1.variant;
        if (typeof tag0 == "string") {
          if (tag0 === "changed") {
            if (data1 && typeof data1 == "object" && !Array.isArray(data1)) {
              if (data1.variant === undefined) {
                const err5 = {
                  instancePath: instancePath + "/answer",
                  schemaPath: "#/properties/answer/oneOf/0/required",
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
              if (data1.commit === undefined) {
                const err6 = {
                  instancePath: instancePath + "/answer",
                  schemaPath: "#/properties/answer/oneOf/0/required",
                  keyword: "required",
                  params: { missingProperty: "commit" },
                  message: "must have required property '" + "commit" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err6];
                } else {
                  vErrors.push(err6);
                }
                errors++;
              }
              for (const key1 in data1) {
                if (!(key1 === "variant" || key1 === "commit")) {
                  const err7 = {
                    instancePath: instancePath + "/answer",
                    schemaPath: "#/properties/answer/oneOf/0/additionalProperties",
                    keyword: "additionalProperties",
                    params: { additionalProperty: key1 },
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
              if (data1.variant !== undefined) {
                if ("changed" !== data1.variant) {
                  const err8 = {
                    instancePath: instancePath + "/answer/variant",
                    schemaPath: "#/properties/answer/oneOf/0/properties/variant/const",
                    keyword: "const",
                    params: { allowedValue: "changed" },
                    message: "must be equal to constant",
                  };
                  if (vErrors === null) {
                    vErrors = [err8];
                  } else {
                    vErrors.push(err8);
                  }
                  errors++;
                }
              }
              if (data1.commit !== undefined) {
                let data3 = data1.commit;
                if (typeof data3 === "string") {
                  if (!pattern4.test(data3)) {
                    const err9 = {
                      instancePath: instancePath + "/answer/commit",
                      schemaPath: "#/properties/answer/oneOf/0/properties/commit/pattern",
                      keyword: "pattern",
                      params: { pattern: "^[0-9a-f]{40,64}$" },
                      message: 'must match pattern "' + "^[0-9a-f]{40,64}$" + '"',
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
                    instancePath: instancePath + "/answer/commit",
                    schemaPath: "#/properties/answer/oneOf/0/properties/commit/type",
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
                instancePath: instancePath + "/answer",
                schemaPath: "#/properties/answer/oneOf/0/type",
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
          } else if (tag0 === "unchanged") {
            if (data1 && typeof data1 == "object" && !Array.isArray(data1)) {
              if (data1.variant === undefined) {
                const err12 = {
                  instancePath: instancePath + "/answer",
                  schemaPath: "#/properties/answer/oneOf/1/required",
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
              for (const key2 in data1) {
                if (!(key2 === "variant")) {
                  const err13 = {
                    instancePath: instancePath + "/answer",
                    schemaPath: "#/properties/answer/oneOf/1/additionalProperties",
                    keyword: "additionalProperties",
                    params: { additionalProperty: key2 },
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
              if (data1.variant !== undefined) {
                if ("unchanged" !== data1.variant) {
                  const err14 = {
                    instancePath: instancePath + "/answer/variant",
                    schemaPath: "#/properties/answer/oneOf/1/properties/variant/const",
                    keyword: "const",
                    params: { allowedValue: "unchanged" },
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
            } else {
              const err15 = {
                instancePath: instancePath + "/answer",
                schemaPath: "#/properties/answer/oneOf/1/type",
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
          } else if (tag0 === "refused") {
            if (data1 && typeof data1 == "object" && !Array.isArray(data1)) {
              if (data1.variant === undefined) {
                const err16 = {
                  instancePath: instancePath + "/answer",
                  schemaPath: "#/properties/answer/oneOf/2/required",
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
              if (data1.reason === undefined) {
                const err17 = {
                  instancePath: instancePath + "/answer",
                  schemaPath: "#/properties/answer/oneOf/2/required",
                  keyword: "required",
                  params: { missingProperty: "reason" },
                  message: "must have required property '" + "reason" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err17];
                } else {
                  vErrors.push(err17);
                }
                errors++;
              }
              for (const key3 in data1) {
                if (!(key3 === "variant" || key3 === "reason")) {
                  const err18 = {
                    instancePath: instancePath + "/answer",
                    schemaPath: "#/properties/answer/oneOf/2/additionalProperties",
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
              if (data1.variant !== undefined) {
                if ("refused" !== data1.variant) {
                  const err19 = {
                    instancePath: instancePath + "/answer/variant",
                    schemaPath: "#/properties/answer/oneOf/2/properties/variant/const",
                    keyword: "const",
                    params: { allowedValue: "refused" },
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
              if (data1.reason !== undefined) {
                if (typeof data1.reason !== "string") {
                  const err20 = {
                    instancePath: instancePath + "/answer/reason",
                    schemaPath: "#/properties/answer/oneOf/2/properties/reason/type",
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
            } else {
              const err21 = {
                instancePath: instancePath + "/answer",
                schemaPath: "#/properties/answer/oneOf/2/type",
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
              instancePath: instancePath + "/answer",
              schemaPath: "#/properties/answer/discriminator",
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
            instancePath: instancePath + "/answer",
            schemaPath: "#/properties/answer/discriminator",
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
          instancePath: instancePath + "/answer",
          schemaPath: "#/properties/answer/type",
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
  validate30.errors = vErrors;
  return errors === 0;
}
validate30.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateOwnList = validate31;
const schema68 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:configuration:OwnList:1",
  title: "OwnList",
  $comment: "lifecycle: draft.",
  description: "The entries of the owner's own layer, each with its last change.",
  type: "object",
  additionalProperties: false,
  required: ["answer"],
  properties: {
    answer: {
      type: "object",
      discriminator: { propertyName: "variant" },
      oneOf: [
        {
          type: "object",
          additionalProperties: false,
          required: ["variant", "entries"],
          properties: {
            variant: { const: "listed" },
            entries: {
              type: "array",
              items: {
                type: "object",
                additionalProperties: false,
                required: ["kind", "name", "state", "commit", "time", "why"],
                properties: {
                  kind: {
                    type: "string",
                    "x-factory-open": true,
                    "x-extensible-enum": ["instruction", "skill", "work-type", "tool", "connector"],
                  },
                  name: { type: "string" },
                  state: {
                    description: "An entry that is waiting does nothing until the owner has said yes to it.",
                    type: "string",
                    "x-factory-open": true,
                    "x-extensible-enum": ["on", "waiting"],
                  },
                  commit: { type: "string", pattern: "^[0-9a-f]{40,64}$" },
                  time: { $ref: "urn:factory:common:Instant:1" },
                  why: { type: "string" },
                },
              },
            },
          },
        },
        {
          type: "object",
          additionalProperties: false,
          required: ["variant", "reason"],
          properties: {
            variant: { const: "refused" },
            reason: { type: "string", description: "The sentence of the own layer." },
          },
        },
      ],
    },
  },
};
const schema69 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:Instant:1",
  title: "Instant",
  description:
    "A UTC instant in its one spelling, exactly what Date.prototype.toISOString produces. The wire form is this string, not the kernel Instant (epoch milliseconds).",
  type: "string",
  format: "date-time",
  pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$",
};
const pattern43 = new RegExp("^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$", "u");
const formats8 = req0["date-time"];
function validate31(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:configuration:OwnList:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate31.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (data && typeof data == "object" && !Array.isArray(data)) {
    if (data.answer === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "answer" },
        message: "must have required property '" + "answer" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "answer")) {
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
    if (data.answer !== undefined) {
      let data0 = data.answer;
      if (data0 && typeof data0 == "object" && !Array.isArray(data0)) {
        const tag0 = data0.variant;
        if (typeof tag0 == "string") {
          if (tag0 === "listed") {
            if (data0 && typeof data0 == "object" && !Array.isArray(data0)) {
              if (data0.variant === undefined) {
                const err2 = {
                  instancePath: instancePath + "/answer",
                  schemaPath: "#/properties/answer/oneOf/0/required",
                  keyword: "required",
                  params: { missingProperty: "variant" },
                  message: "must have required property '" + "variant" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err2];
                } else {
                  vErrors.push(err2);
                }
                errors++;
              }
              if (data0.entries === undefined) {
                const err3 = {
                  instancePath: instancePath + "/answer",
                  schemaPath: "#/properties/answer/oneOf/0/required",
                  keyword: "required",
                  params: { missingProperty: "entries" },
                  message: "must have required property '" + "entries" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err3];
                } else {
                  vErrors.push(err3);
                }
                errors++;
              }
              for (const key1 in data0) {
                if (!(key1 === "variant" || key1 === "entries")) {
                  const err4 = {
                    instancePath: instancePath + "/answer",
                    schemaPath: "#/properties/answer/oneOf/0/additionalProperties",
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
              if (data0.variant !== undefined) {
                if ("listed" !== data0.variant) {
                  const err5 = {
                    instancePath: instancePath + "/answer/variant",
                    schemaPath: "#/properties/answer/oneOf/0/properties/variant/const",
                    keyword: "const",
                    params: { allowedValue: "listed" },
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
              if (data0.entries !== undefined) {
                let data2 = data0.entries;
                if (Array.isArray(data2)) {
                  const len0 = data2.length;
                  for (let i0 = 0; i0 < len0; i0++) {
                    let data3 = data2[i0];
                    if (data3 && typeof data3 == "object" && !Array.isArray(data3)) {
                      if (data3.kind === undefined) {
                        const err6 = {
                          instancePath: instancePath + "/answer/entries/" + i0,
                          schemaPath: "#/properties/answer/oneOf/0/properties/entries/items/required",
                          keyword: "required",
                          params: { missingProperty: "kind" },
                          message: "must have required property '" + "kind" + "'",
                        };
                        if (vErrors === null) {
                          vErrors = [err6];
                        } else {
                          vErrors.push(err6);
                        }
                        errors++;
                      }
                      if (data3.name === undefined) {
                        const err7 = {
                          instancePath: instancePath + "/answer/entries/" + i0,
                          schemaPath: "#/properties/answer/oneOf/0/properties/entries/items/required",
                          keyword: "required",
                          params: { missingProperty: "name" },
                          message: "must have required property '" + "name" + "'",
                        };
                        if (vErrors === null) {
                          vErrors = [err7];
                        } else {
                          vErrors.push(err7);
                        }
                        errors++;
                      }
                      if (data3.state === undefined) {
                        const err8 = {
                          instancePath: instancePath + "/answer/entries/" + i0,
                          schemaPath: "#/properties/answer/oneOf/0/properties/entries/items/required",
                          keyword: "required",
                          params: { missingProperty: "state" },
                          message: "must have required property '" + "state" + "'",
                        };
                        if (vErrors === null) {
                          vErrors = [err8];
                        } else {
                          vErrors.push(err8);
                        }
                        errors++;
                      }
                      if (data3.commit === undefined) {
                        const err9 = {
                          instancePath: instancePath + "/answer/entries/" + i0,
                          schemaPath: "#/properties/answer/oneOf/0/properties/entries/items/required",
                          keyword: "required",
                          params: { missingProperty: "commit" },
                          message: "must have required property '" + "commit" + "'",
                        };
                        if (vErrors === null) {
                          vErrors = [err9];
                        } else {
                          vErrors.push(err9);
                        }
                        errors++;
                      }
                      if (data3.time === undefined) {
                        const err10 = {
                          instancePath: instancePath + "/answer/entries/" + i0,
                          schemaPath: "#/properties/answer/oneOf/0/properties/entries/items/required",
                          keyword: "required",
                          params: { missingProperty: "time" },
                          message: "must have required property '" + "time" + "'",
                        };
                        if (vErrors === null) {
                          vErrors = [err10];
                        } else {
                          vErrors.push(err10);
                        }
                        errors++;
                      }
                      if (data3.why === undefined) {
                        const err11 = {
                          instancePath: instancePath + "/answer/entries/" + i0,
                          schemaPath: "#/properties/answer/oneOf/0/properties/entries/items/required",
                          keyword: "required",
                          params: { missingProperty: "why" },
                          message: "must have required property '" + "why" + "'",
                        };
                        if (vErrors === null) {
                          vErrors = [err11];
                        } else {
                          vErrors.push(err11);
                        }
                        errors++;
                      }
                      for (const key2 in data3) {
                        if (
                          !(
                            key2 === "kind" ||
                            key2 === "name" ||
                            key2 === "state" ||
                            key2 === "commit" ||
                            key2 === "time" ||
                            key2 === "why"
                          )
                        ) {
                          const err12 = {
                            instancePath: instancePath + "/answer/entries/" + i0,
                            schemaPath: "#/properties/answer/oneOf/0/properties/entries/items/additionalProperties",
                            keyword: "additionalProperties",
                            params: { additionalProperty: key2 },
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
                      if (data3.kind !== undefined) {
                        if (typeof data3.kind !== "string") {
                          const err13 = {
                            instancePath: instancePath + "/answer/entries/" + i0 + "/kind",
                            schemaPath: "#/properties/answer/oneOf/0/properties/entries/items/properties/kind/type",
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
                      if (data3.name !== undefined) {
                        if (typeof data3.name !== "string") {
                          const err14 = {
                            instancePath: instancePath + "/answer/entries/" + i0 + "/name",
                            schemaPath: "#/properties/answer/oneOf/0/properties/entries/items/properties/name/type",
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
                      if (data3.state !== undefined) {
                        if (typeof data3.state !== "string") {
                          const err15 = {
                            instancePath: instancePath + "/answer/entries/" + i0 + "/state",
                            schemaPath: "#/properties/answer/oneOf/0/properties/entries/items/properties/state/type",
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
                      if (data3.commit !== undefined) {
                        let data7 = data3.commit;
                        if (typeof data7 === "string") {
                          if (!pattern4.test(data7)) {
                            const err16 = {
                              instancePath: instancePath + "/answer/entries/" + i0 + "/commit",
                              schemaPath:
                                "#/properties/answer/oneOf/0/properties/entries/items/properties/commit/pattern",
                              keyword: "pattern",
                              params: { pattern: "^[0-9a-f]{40,64}$" },
                              message: 'must match pattern "' + "^[0-9a-f]{40,64}$" + '"',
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
                            instancePath: instancePath + "/answer/entries/" + i0 + "/commit",
                            schemaPath: "#/properties/answer/oneOf/0/properties/entries/items/properties/commit/type",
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
                      if (data3.time !== undefined) {
                        let data8 = data3.time;
                        if (typeof data8 === "string") {
                          if (!pattern43.test(data8)) {
                            const err18 = {
                              instancePath: instancePath + "/answer/entries/" + i0 + "/time",
                              schemaPath: "urn:factory:common:Instant:1/pattern",
                              keyword: "pattern",
                              params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
                              message:
                                'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
                            };
                            if (vErrors === null) {
                              vErrors = [err18];
                            } else {
                              vErrors.push(err18);
                            }
                            errors++;
                          }
                          if (!formats8(data8)) {
                            const err19 = {
                              instancePath: instancePath + "/answer/entries/" + i0 + "/time",
                              schemaPath: "urn:factory:common:Instant:1/format",
                              keyword: "format",
                              params: { format: "date-time" },
                              message: 'must match format "' + "date-time" + '"',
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
                            instancePath: instancePath + "/answer/entries/" + i0 + "/time",
                            schemaPath: "urn:factory:common:Instant:1/type",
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
                      if (data3.why !== undefined) {
                        if (typeof data3.why !== "string") {
                          const err21 = {
                            instancePath: instancePath + "/answer/entries/" + i0 + "/why",
                            schemaPath: "#/properties/answer/oneOf/0/properties/entries/items/properties/why/type",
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
                    } else {
                      const err22 = {
                        instancePath: instancePath + "/answer/entries/" + i0,
                        schemaPath: "#/properties/answer/oneOf/0/properties/entries/items/type",
                        keyword: "type",
                        params: { type: "object" },
                        message: "must be object",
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
                    instancePath: instancePath + "/answer/entries",
                    schemaPath: "#/properties/answer/oneOf/0/properties/entries/type",
                    keyword: "type",
                    params: { type: "array" },
                    message: "must be array",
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
                instancePath: instancePath + "/answer",
                schemaPath: "#/properties/answer/oneOf/0/type",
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
            var props0 = true;
          } else if (tag0 === "refused") {
            if (data0 && typeof data0 == "object" && !Array.isArray(data0)) {
              if (data0.variant === undefined) {
                const err25 = {
                  instancePath: instancePath + "/answer",
                  schemaPath: "#/properties/answer/oneOf/1/required",
                  keyword: "required",
                  params: { missingProperty: "variant" },
                  message: "must have required property '" + "variant" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err25];
                } else {
                  vErrors.push(err25);
                }
                errors++;
              }
              if (data0.reason === undefined) {
                const err26 = {
                  instancePath: instancePath + "/answer",
                  schemaPath: "#/properties/answer/oneOf/1/required",
                  keyword: "required",
                  params: { missingProperty: "reason" },
                  message: "must have required property '" + "reason" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err26];
                } else {
                  vErrors.push(err26);
                }
                errors++;
              }
              for (const key3 in data0) {
                if (!(key3 === "variant" || key3 === "reason")) {
                  const err27 = {
                    instancePath: instancePath + "/answer",
                    schemaPath: "#/properties/answer/oneOf/1/additionalProperties",
                    keyword: "additionalProperties",
                    params: { additionalProperty: key3 },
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
              if (data0.variant !== undefined) {
                if ("refused" !== data0.variant) {
                  const err28 = {
                    instancePath: instancePath + "/answer/variant",
                    schemaPath: "#/properties/answer/oneOf/1/properties/variant/const",
                    keyword: "const",
                    params: { allowedValue: "refused" },
                    message: "must be equal to constant",
                  };
                  if (vErrors === null) {
                    vErrors = [err28];
                  } else {
                    vErrors.push(err28);
                  }
                  errors++;
                }
              }
              if (data0.reason !== undefined) {
                if (typeof data0.reason !== "string") {
                  const err29 = {
                    instancePath: instancePath + "/answer/reason",
                    schemaPath: "#/properties/answer/oneOf/1/properties/reason/type",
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
            } else {
              const err30 = {
                instancePath: instancePath + "/answer",
                schemaPath: "#/properties/answer/oneOf/1/type",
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
              instancePath: instancePath + "/answer",
              schemaPath: "#/properties/answer/discriminator",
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
            instancePath: instancePath + "/answer",
            schemaPath: "#/properties/answer/discriminator",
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
          instancePath: instancePath + "/answer",
          schemaPath: "#/properties/answer/type",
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
      instancePath,
      schemaPath: "#/type",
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
  validate31.errors = vErrors;
  return errors === 0;
}
validate31.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateProjectConfiguration = validate27;
export const validateUndoOwnInput = validate32;
const schema70 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:configuration:UndoOwnInput:1",
  title: "UndoOwnInput",
  $comment: "lifecycle: draft.",
  description: "Take back one change of the owner's own layer with a new change.",
  type: "object",
  additionalProperties: false,
  required: ["requestId", "commit"],
  properties: {
    requestId: { type: "string", format: "uuid", description: "The answer repeats it." },
    commit: { type: "string", maxLength: 64 },
  },
};
function validate32(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:configuration:UndoOwnInput:1" */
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
    if (data.requestId === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "requestId" },
        message: "must have required property '" + "requestId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.commit === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "commit" },
        message: "must have required property '" + "commit" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "requestId" || key0 === "commit")) {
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
    if (data.requestId !== undefined) {
      let data0 = data.requestId;
      if (typeof data0 === "string") {
        if (!formats0(data0)) {
          const err3 = {
            instancePath: instancePath + "/requestId",
            schemaPath: "#/properties/requestId/format",
            keyword: "format",
            params: { format: "uuid" },
            message: 'must match format "' + "uuid" + '"',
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
          instancePath: instancePath + "/requestId",
          schemaPath: "#/properties/requestId/type",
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
    if (data.commit !== undefined) {
      let data1 = data.commit;
      if (typeof data1 === "string") {
        if (func1(data1) > 64) {
          const err5 = {
            instancePath: instancePath + "/commit",
            schemaPath: "#/properties/commit/maxLength",
            keyword: "maxLength",
            params: { limit: 64 },
            message: "must NOT have more than 64 characters",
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
          instancePath: instancePath + "/commit",
          schemaPath: "#/properties/commit/type",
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
  validate32.errors = vErrors;
  return errors === 0;
}
validate32.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
