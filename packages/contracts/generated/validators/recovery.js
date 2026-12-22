import * as req0__ns from "../../src/formats.ts";

const req0 = req0__ns.default ?? req0__ns;
("use strict");
export const validateDivergenceReport = validate20;
const schema31 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:recovery:DivergenceReport:1",
  title: "DivergenceReport",
  $comment:
    "lifecycle: draft. The design names this shape without fields; the owning feature sets the final fields before it moves to published.",
  description:
    "The result of recovery.checkDivergence.v1: the scope is consistent, or flagged with at least one divergence, each naming its check and subject. A report never changes control state.",
  type: "object",
  discriminator: { propertyName: "variant" },
  oneOf: [
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "scope", "checkedAt"],
      properties: {
        variant: { const: "consistent" },
        scope: { $ref: "urn:factory:recovery:ReconciliationScope:1" },
        checkedAt: { $ref: "urn:factory:common:Instant:1" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "scope", "checkedAt", "divergences"],
      properties: {
        variant: { const: "flagged" },
        scope: { $ref: "urn:factory:recovery:ReconciliationScope:1" },
        checkedAt: { $ref: "urn:factory:common:Instant:1" },
        divergences: {
          type: "array",
          minItems: 1,
          items: {
            type: "object",
            additionalProperties: false,
            required: ["divergenceId", "check", "subjectId"],
            properties: {
              divergenceId: { $ref: "urn:factory:common:Id:1" },
              check: { type: "string", pattern: "^[a-z][a-z0-9_]{0,63}$" },
              subjectId: { $ref: "urn:factory:common:Id:1" },
            },
          },
        },
      },
    },
  ],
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
const schema37 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:Id:1",
  title: "Id",
  description:
    "An opaque identifier with no kernel brand. ASCII only, so a digest never depends on Unicode normalization.",
  type: "string",
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
};
const schema32 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:recovery:ReconciliationScope:1",
  title: "ReconciliationScope",
  $comment:
    "lifecycle: draft. The design names this shape without fields; the owning feature sets the final fields before it moves to published.",
  description:
    "The input of recovery.checkDivergence.v1: one reconciliation pass over a project, or over one item of it.",
  type: "object",
  additionalProperties: false,
  required: ["projectId"],
  properties: {
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    itemId: { $ref: "urn:factory:common:ItemId:1" },
  },
};
const schema33 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:ProjectId:1",
  title: "ProjectId",
  description:
    "The project an object belongs to (kernel ProjectId). Every project record and every nested reference carries it.",
  type: "string",
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
  "x-factory-brand": "ProjectId",
};
const schema34 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:ItemId:1",
  title: "ItemId",
  description: "A work item (kernel ItemId).",
  type: "string",
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
  "x-factory-brand": "ItemId",
};
const pattern4 = new RegExp("^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$", "u");
function validate21(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:recovery:ReconciliationScope:1" */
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
    for (const key0 in data) {
      if (!(key0 === "projectId" || key0 === "itemId")) {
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
  validate21.errors = vErrors;
  return errors === 0;
}
validate21.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
const formats0 = req0["date-time"];
const pattern6 = new RegExp("^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$", "u");
const pattern9 = new RegExp("^[a-z][a-z0-9_]{0,63}$", "u");
function validate20(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:recovery:DivergenceReport:1" */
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
      if (tag0 === "consistent") {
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
          if (data.checkedAt === undefined) {
            const err2 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "checkedAt" },
              message: "must have required property '" + "checkedAt" + "'",
            };
            if (vErrors === null) {
              vErrors = [err2];
            } else {
              vErrors.push(err2);
            }
            errors++;
          }
          for (const key0 in data) {
            if (!(key0 === "variant" || key0 === "scope" || key0 === "checkedAt")) {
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
            if ("consistent" !== data.variant) {
              const err4 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/0/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "consistent" },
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
          if (data.scope !== undefined) {
            if (
              !validate21(data.scope, {
                instancePath: instancePath + "/scope",
                parentData: data,
                parentDataProperty: "scope",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate21.errors : vErrors.concat(validate21.errors);
              errors = vErrors.length;
            }
          }
          if (data.checkedAt !== undefined) {
            let data2 = data.checkedAt;
            if (typeof data2 === "string") {
              if (!pattern6.test(data2)) {
                const err5 = {
                  instancePath: instancePath + "/checkedAt",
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
              if (!formats0(data2)) {
                const err6 = {
                  instancePath: instancePath + "/checkedAt",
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
                instancePath: instancePath + "/checkedAt",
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
      } else if (tag0 === "flagged") {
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
          if (data.scope === undefined) {
            const err10 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "scope" },
              message: "must have required property '" + "scope" + "'",
            };
            if (vErrors === null) {
              vErrors = [err10];
            } else {
              vErrors.push(err10);
            }
            errors++;
          }
          if (data.checkedAt === undefined) {
            const err11 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "checkedAt" },
              message: "must have required property '" + "checkedAt" + "'",
            };
            if (vErrors === null) {
              vErrors = [err11];
            } else {
              vErrors.push(err11);
            }
            errors++;
          }
          if (data.divergences === undefined) {
            const err12 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "divergences" },
              message: "must have required property '" + "divergences" + "'",
            };
            if (vErrors === null) {
              vErrors = [err12];
            } else {
              vErrors.push(err12);
            }
            errors++;
          }
          for (const key1 in data) {
            if (!(key1 === "variant" || key1 === "scope" || key1 === "checkedAt" || key1 === "divergences")) {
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
            if ("flagged" !== data.variant) {
              const err14 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/1/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "flagged" },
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
          if (data.scope !== undefined) {
            if (
              !validate21(data.scope, {
                instancePath: instancePath + "/scope",
                parentData: data,
                parentDataProperty: "scope",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate21.errors : vErrors.concat(validate21.errors);
              errors = vErrors.length;
            }
          }
          if (data.checkedAt !== undefined) {
            let data5 = data.checkedAt;
            if (typeof data5 === "string") {
              if (!pattern6.test(data5)) {
                const err15 = {
                  instancePath: instancePath + "/checkedAt",
                  schemaPath: "urn:factory:common:Instant:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
                  message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err15];
                } else {
                  vErrors.push(err15);
                }
                errors++;
              }
              if (!formats0(data5)) {
                const err16 = {
                  instancePath: instancePath + "/checkedAt",
                  schemaPath: "urn:factory:common:Instant:1/format",
                  keyword: "format",
                  params: { format: "date-time" },
                  message: 'must match format "' + "date-time" + '"',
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
                instancePath: instancePath + "/checkedAt",
                schemaPath: "urn:factory:common:Instant:1/type",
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
          if (data.divergences !== undefined) {
            let data6 = data.divergences;
            if (Array.isArray(data6)) {
              if (data6.length < 1) {
                const err18 = {
                  instancePath: instancePath + "/divergences",
                  schemaPath: "#/oneOf/1/properties/divergences/minItems",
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
                let data7 = data6[i0];
                if (data7 && typeof data7 == "object" && !Array.isArray(data7)) {
                  if (data7.divergenceId === undefined) {
                    const err19 = {
                      instancePath: instancePath + "/divergences/" + i0,
                      schemaPath: "#/oneOf/1/properties/divergences/items/required",
                      keyword: "required",
                      params: { missingProperty: "divergenceId" },
                      message: "must have required property '" + "divergenceId" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err19];
                    } else {
                      vErrors.push(err19);
                    }
                    errors++;
                  }
                  if (data7.check === undefined) {
                    const err20 = {
                      instancePath: instancePath + "/divergences/" + i0,
                      schemaPath: "#/oneOf/1/properties/divergences/items/required",
                      keyword: "required",
                      params: { missingProperty: "check" },
                      message: "must have required property '" + "check" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err20];
                    } else {
                      vErrors.push(err20);
                    }
                    errors++;
                  }
                  if (data7.subjectId === undefined) {
                    const err21 = {
                      instancePath: instancePath + "/divergences/" + i0,
                      schemaPath: "#/oneOf/1/properties/divergences/items/required",
                      keyword: "required",
                      params: { missingProperty: "subjectId" },
                      message: "must have required property '" + "subjectId" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err21];
                    } else {
                      vErrors.push(err21);
                    }
                    errors++;
                  }
                  for (const key2 in data7) {
                    if (!(key2 === "divergenceId" || key2 === "check" || key2 === "subjectId")) {
                      const err22 = {
                        instancePath: instancePath + "/divergences/" + i0,
                        schemaPath: "#/oneOf/1/properties/divergences/items/additionalProperties",
                        keyword: "additionalProperties",
                        params: { additionalProperty: key2 },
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
                  if (data7.divergenceId !== undefined) {
                    let data8 = data7.divergenceId;
                    if (typeof data8 === "string") {
                      if (!pattern4.test(data8)) {
                        const err23 = {
                          instancePath: instancePath + "/divergences/" + i0 + "/divergenceId",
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
                        instancePath: instancePath + "/divergences/" + i0 + "/divergenceId",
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
                  if (data7.check !== undefined) {
                    let data9 = data7.check;
                    if (typeof data9 === "string") {
                      if (!pattern9.test(data9)) {
                        const err25 = {
                          instancePath: instancePath + "/divergences/" + i0 + "/check",
                          schemaPath: "#/oneOf/1/properties/divergences/items/properties/check/pattern",
                          keyword: "pattern",
                          params: { pattern: "^[a-z][a-z0-9_]{0,63}$" },
                          message: 'must match pattern "' + "^[a-z][a-z0-9_]{0,63}$" + '"',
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
                        instancePath: instancePath + "/divergences/" + i0 + "/check",
                        schemaPath: "#/oneOf/1/properties/divergences/items/properties/check/type",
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
                  if (data7.subjectId !== undefined) {
                    let data10 = data7.subjectId;
                    if (typeof data10 === "string") {
                      if (!pattern4.test(data10)) {
                        const err27 = {
                          instancePath: instancePath + "/divergences/" + i0 + "/subjectId",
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
                        instancePath: instancePath + "/divergences/" + i0 + "/subjectId",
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
                    instancePath: instancePath + "/divergences/" + i0,
                    schemaPath: "#/oneOf/1/properties/divergences/items/type",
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
              }
            } else {
              const err30 = {
                instancePath: instancePath + "/divergences",
                schemaPath: "#/oneOf/1/properties/divergences/type",
                keyword: "type",
                params: { type: "array" },
                message: "must be array",
              };
              if (vErrors === null) {
                vErrors = [err30];
              } else {
                vErrors.push(err30);
              }
              errors++;
            }
          }
        } else {
          const err31 = {
            instancePath,
            schemaPath: "#/oneOf/1/type",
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
        if (props0 !== true) {
          props0 = true;
        }
      } else {
        const err32 = {
          instancePath,
          schemaPath: "#/discriminator",
          keyword: "discriminator",
          params: { error: "mapping", tag: "variant", tagValue: tag0 },
          message: 'value of tag "variant" must be in oneOf',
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
        schemaPath: "#/discriminator",
        keyword: "discriminator",
        params: { error: "tag", tag: "variant", tagValue: tag0 },
        message: 'tag "variant" must be string',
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
  validate20.errors = vErrors;
  evaluated0.props = props0;
  return errors === 0;
}
validate20.evaluated = { dynamicProps: true, dynamicItems: false };
export const validateIngestionDisposition = validate24;
const schema39 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:recovery:IngestionDisposition:1",
  title: "IngestionDisposition",
  $comment:
    "lifecycle: draft. The design names this shape without fields; the owning feature sets the final fields before it moves to published.",
  description:
    "The result of recovery.ingestJournal.v1: each journal entry committed, in conflict, or rejected by a named rule (such as attempt_superseded); incomplete while ingestion cannot finish, so the turn commit waits.",
  type: "object",
  additionalProperties: false,
  required: ["projectId", "status", "entries"],
  properties: {
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    runId: { $ref: "urn:factory:common:RunId:1" },
    status: { type: "string", enum: ["complete", "incomplete"] },
    entries: {
      type: "array",
      items: {
        type: "object",
        discriminator: { propertyName: "variant" },
        oneOf: [
          {
            type: "object",
            additionalProperties: false,
            required: ["variant", "evidenceId", "digest"],
            properties: {
              variant: { const: "committed" },
              evidenceId: { $ref: "urn:factory:common:Id:1" },
              digest: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "canonical" },
            },
          },
          {
            type: "object",
            additionalProperties: false,
            required: ["variant", "evidenceId", "digest"],
            properties: {
              variant: { const: "conflict" },
              evidenceId: { $ref: "urn:factory:common:Id:1" },
              digest: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "canonical" },
            },
          },
          {
            type: "object",
            additionalProperties: false,
            required: ["variant", "evidenceId", "digest", "rule"],
            properties: {
              variant: { const: "rejected" },
              evidenceId: { $ref: "urn:factory:common:Id:1" },
              digest: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "canonical" },
              rule: { type: "string", pattern: "^[a-z][a-z0-9_]{0,63}$" },
            },
          },
        ],
      },
    },
  },
};
const schema41 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:RunId:1",
  title: "RunId",
  description: "One run of an assignment (kernel RunId).",
  type: "string",
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
  "x-factory-brand": "RunId",
};
const schema43 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:Digest:1",
  title: "Digest",
  description:
    'A SHA-256 digest: "sha256:" and 64 lowercase hex digits, over the RFC 8785 canonical JSON of a value or over raw bytes. A field that holds one says which with x-factory-digest.',
  type: "string",
  pattern: "^sha256:[0-9a-f]{64}$",
};
const pattern14 = new RegExp("^sha256:[0-9a-f]{64}$", "u");
function validate24(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:recovery:IngestionDisposition:1" */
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
    if (data.status === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "status" },
        message: "must have required property '" + "status" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.entries === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "entries" },
        message: "must have required property '" + "entries" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "projectId" || key0 === "runId" || key0 === "status" || key0 === "entries")) {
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
    if (data.runId !== undefined) {
      let data1 = data.runId;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
          const err6 = {
            instancePath: instancePath + "/runId",
            schemaPath: "urn:factory:common:RunId:1/pattern",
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
          instancePath: instancePath + "/runId",
          schemaPath: "urn:factory:common:RunId:1/type",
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
    if (data.status !== undefined) {
      let data2 = data.status;
      if (typeof data2 !== "string") {
        const err8 = {
          instancePath: instancePath + "/status",
          schemaPath: "#/properties/status/type",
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
      if (!(data2 === "complete" || data2 === "incomplete")) {
        const err9 = {
          instancePath: instancePath + "/status",
          schemaPath: "#/properties/status/enum",
          keyword: "enum",
          params: { allowedValues: schema39.properties.status.enum },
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
    if (data.entries !== undefined) {
      let data3 = data.entries;
      if (Array.isArray(data3)) {
        const len0 = data3.length;
        for (let i0 = 0; i0 < len0; i0++) {
          let data4 = data3[i0];
          if (data4 && typeof data4 == "object" && !Array.isArray(data4)) {
            const tag0 = data4.variant;
            if (typeof tag0 == "string") {
              if (tag0 === "committed") {
                if (data4 && typeof data4 == "object" && !Array.isArray(data4)) {
                  if (data4.variant === undefined) {
                    const err10 = {
                      instancePath: instancePath + "/entries/" + i0,
                      schemaPath: "#/properties/entries/items/oneOf/0/required",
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
                  if (data4.evidenceId === undefined) {
                    const err11 = {
                      instancePath: instancePath + "/entries/" + i0,
                      schemaPath: "#/properties/entries/items/oneOf/0/required",
                      keyword: "required",
                      params: { missingProperty: "evidenceId" },
                      message: "must have required property '" + "evidenceId" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err11];
                    } else {
                      vErrors.push(err11);
                    }
                    errors++;
                  }
                  if (data4.digest === undefined) {
                    const err12 = {
                      instancePath: instancePath + "/entries/" + i0,
                      schemaPath: "#/properties/entries/items/oneOf/0/required",
                      keyword: "required",
                      params: { missingProperty: "digest" },
                      message: "must have required property '" + "digest" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err12];
                    } else {
                      vErrors.push(err12);
                    }
                    errors++;
                  }
                  for (const key1 in data4) {
                    if (!(key1 === "variant" || key1 === "evidenceId" || key1 === "digest")) {
                      const err13 = {
                        instancePath: instancePath + "/entries/" + i0,
                        schemaPath: "#/properties/entries/items/oneOf/0/additionalProperties",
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
                  if (data4.variant !== undefined) {
                    if ("committed" !== data4.variant) {
                      const err14 = {
                        instancePath: instancePath + "/entries/" + i0 + "/variant",
                        schemaPath: "#/properties/entries/items/oneOf/0/properties/variant/const",
                        keyword: "const",
                        params: { allowedValue: "committed" },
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
                  if (data4.evidenceId !== undefined) {
                    let data6 = data4.evidenceId;
                    if (typeof data6 === "string") {
                      if (!pattern4.test(data6)) {
                        const err15 = {
                          instancePath: instancePath + "/entries/" + i0 + "/evidenceId",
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
                        instancePath: instancePath + "/entries/" + i0 + "/evidenceId",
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
                  if (data4.digest !== undefined) {
                    let data7 = data4.digest;
                    if (typeof data7 === "string") {
                      if (!pattern14.test(data7)) {
                        const err17 = {
                          instancePath: instancePath + "/entries/" + i0 + "/digest",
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
                        instancePath: instancePath + "/entries/" + i0 + "/digest",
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
                } else {
                  const err19 = {
                    instancePath: instancePath + "/entries/" + i0,
                    schemaPath: "#/properties/entries/items/oneOf/0/type",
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
                var props0 = true;
              } else if (tag0 === "conflict") {
                if (data4 && typeof data4 == "object" && !Array.isArray(data4)) {
                  if (data4.variant === undefined) {
                    const err20 = {
                      instancePath: instancePath + "/entries/" + i0,
                      schemaPath: "#/properties/entries/items/oneOf/1/required",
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
                  if (data4.evidenceId === undefined) {
                    const err21 = {
                      instancePath: instancePath + "/entries/" + i0,
                      schemaPath: "#/properties/entries/items/oneOf/1/required",
                      keyword: "required",
                      params: { missingProperty: "evidenceId" },
                      message: "must have required property '" + "evidenceId" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err21];
                    } else {
                      vErrors.push(err21);
                    }
                    errors++;
                  }
                  if (data4.digest === undefined) {
                    const err22 = {
                      instancePath: instancePath + "/entries/" + i0,
                      schemaPath: "#/properties/entries/items/oneOf/1/required",
                      keyword: "required",
                      params: { missingProperty: "digest" },
                      message: "must have required property '" + "digest" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err22];
                    } else {
                      vErrors.push(err22);
                    }
                    errors++;
                  }
                  for (const key2 in data4) {
                    if (!(key2 === "variant" || key2 === "evidenceId" || key2 === "digest")) {
                      const err23 = {
                        instancePath: instancePath + "/entries/" + i0,
                        schemaPath: "#/properties/entries/items/oneOf/1/additionalProperties",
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
                  if (data4.variant !== undefined) {
                    if ("conflict" !== data4.variant) {
                      const err24 = {
                        instancePath: instancePath + "/entries/" + i0 + "/variant",
                        schemaPath: "#/properties/entries/items/oneOf/1/properties/variant/const",
                        keyword: "const",
                        params: { allowedValue: "conflict" },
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
                  if (data4.evidenceId !== undefined) {
                    let data9 = data4.evidenceId;
                    if (typeof data9 === "string") {
                      if (!pattern4.test(data9)) {
                        const err25 = {
                          instancePath: instancePath + "/entries/" + i0 + "/evidenceId",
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
                        instancePath: instancePath + "/entries/" + i0 + "/evidenceId",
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
                  if (data4.digest !== undefined) {
                    let data10 = data4.digest;
                    if (typeof data10 === "string") {
                      if (!pattern14.test(data10)) {
                        const err27 = {
                          instancePath: instancePath + "/entries/" + i0 + "/digest",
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
                        instancePath: instancePath + "/entries/" + i0 + "/digest",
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
                    instancePath: instancePath + "/entries/" + i0,
                    schemaPath: "#/properties/entries/items/oneOf/1/type",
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
              } else if (tag0 === "rejected") {
                if (data4 && typeof data4 == "object" && !Array.isArray(data4)) {
                  if (data4.variant === undefined) {
                    const err30 = {
                      instancePath: instancePath + "/entries/" + i0,
                      schemaPath: "#/properties/entries/items/oneOf/2/required",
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
                  if (data4.evidenceId === undefined) {
                    const err31 = {
                      instancePath: instancePath + "/entries/" + i0,
                      schemaPath: "#/properties/entries/items/oneOf/2/required",
                      keyword: "required",
                      params: { missingProperty: "evidenceId" },
                      message: "must have required property '" + "evidenceId" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err31];
                    } else {
                      vErrors.push(err31);
                    }
                    errors++;
                  }
                  if (data4.digest === undefined) {
                    const err32 = {
                      instancePath: instancePath + "/entries/" + i0,
                      schemaPath: "#/properties/entries/items/oneOf/2/required",
                      keyword: "required",
                      params: { missingProperty: "digest" },
                      message: "must have required property '" + "digest" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err32];
                    } else {
                      vErrors.push(err32);
                    }
                    errors++;
                  }
                  if (data4.rule === undefined) {
                    const err33 = {
                      instancePath: instancePath + "/entries/" + i0,
                      schemaPath: "#/properties/entries/items/oneOf/2/required",
                      keyword: "required",
                      params: { missingProperty: "rule" },
                      message: "must have required property '" + "rule" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err33];
                    } else {
                      vErrors.push(err33);
                    }
                    errors++;
                  }
                  for (const key3 in data4) {
                    if (!(key3 === "variant" || key3 === "evidenceId" || key3 === "digest" || key3 === "rule")) {
                      const err34 = {
                        instancePath: instancePath + "/entries/" + i0,
                        schemaPath: "#/properties/entries/items/oneOf/2/additionalProperties",
                        keyword: "additionalProperties",
                        params: { additionalProperty: key3 },
                        message: "must NOT have additional properties",
                      };
                      if (vErrors === null) {
                        vErrors = [err34];
                      } else {
                        vErrors.push(err34);
                      }
                      errors++;
                    }
                  }
                  if (data4.variant !== undefined) {
                    if ("rejected" !== data4.variant) {
                      const err35 = {
                        instancePath: instancePath + "/entries/" + i0 + "/variant",
                        schemaPath: "#/properties/entries/items/oneOf/2/properties/variant/const",
                        keyword: "const",
                        params: { allowedValue: "rejected" },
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
                  if (data4.evidenceId !== undefined) {
                    let data12 = data4.evidenceId;
                    if (typeof data12 === "string") {
                      if (!pattern4.test(data12)) {
                        const err36 = {
                          instancePath: instancePath + "/entries/" + i0 + "/evidenceId",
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
                        instancePath: instancePath + "/entries/" + i0 + "/evidenceId",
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
                  if (data4.digest !== undefined) {
                    let data13 = data4.digest;
                    if (typeof data13 === "string") {
                      if (!pattern14.test(data13)) {
                        const err38 = {
                          instancePath: instancePath + "/entries/" + i0 + "/digest",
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
                        instancePath: instancePath + "/entries/" + i0 + "/digest",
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
                  if (data4.rule !== undefined) {
                    let data14 = data4.rule;
                    if (typeof data14 === "string") {
                      if (!pattern9.test(data14)) {
                        const err40 = {
                          instancePath: instancePath + "/entries/" + i0 + "/rule",
                          schemaPath: "#/properties/entries/items/oneOf/2/properties/rule/pattern",
                          keyword: "pattern",
                          params: { pattern: "^[a-z][a-z0-9_]{0,63}$" },
                          message: 'must match pattern "' + "^[a-z][a-z0-9_]{0,63}$" + '"',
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
                        instancePath: instancePath + "/entries/" + i0 + "/rule",
                        schemaPath: "#/properties/entries/items/oneOf/2/properties/rule/type",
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
                    instancePath: instancePath + "/entries/" + i0,
                    schemaPath: "#/properties/entries/items/oneOf/2/type",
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
                if (props0 !== true) {
                  props0 = true;
                }
              } else {
                const err43 = {
                  instancePath: instancePath + "/entries/" + i0,
                  schemaPath: "#/properties/entries/items/discriminator",
                  keyword: "discriminator",
                  params: { error: "mapping", tag: "variant", tagValue: tag0 },
                  message: 'value of tag "variant" must be in oneOf',
                };
                if (vErrors === null) {
                  vErrors = [err43];
                } else {
                  vErrors.push(err43);
                }
                errors++;
              }
            } else {
              const err44 = {
                instancePath: instancePath + "/entries/" + i0,
                schemaPath: "#/properties/entries/items/discriminator",
                keyword: "discriminator",
                params: { error: "tag", tag: "variant", tagValue: tag0 },
                message: 'tag "variant" must be string',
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
              instancePath: instancePath + "/entries/" + i0,
              schemaPath: "#/properties/entries/items/type",
              keyword: "type",
              params: { type: "object" },
              message: "must be object",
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
          instancePath: instancePath + "/entries",
          schemaPath: "#/properties/entries/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err46];
        } else {
          vErrors.push(err46);
        }
        errors++;
      }
    }
  } else {
    const err47 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "object" },
      message: "must be object",
    };
    if (vErrors === null) {
      vErrors = [err47];
    } else {
      vErrors.push(err47);
    }
    errors++;
  }
  validate24.errors = vErrors;
  return errors === 0;
}
validate24.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateReconciliationScope = validate21;
