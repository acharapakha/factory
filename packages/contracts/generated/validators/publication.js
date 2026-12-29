import * as req0__ns from "ajv/dist/runtime/equal.js";

const req0 = typeof req0__ns.default === "function" ? req0__ns : (req0__ns.default ?? req0__ns);
("use strict");
export const validatePublication = validate20;
const schema31 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:publication:Publication:1",
  title: "Publication",
  description:
    "The publication of a reviewed plan revision to a work-source target. Each node and relationship maps under its stable external identity (project, target, plan, logical ID), which survives revisions; the mapping's target and plan are the publication's and no two logical IDs share an external object (rule publication-mapping-bound in src/rules-work.ts). A node is verified only when its mapping records the verified digest (rule publication-readiness).",
  type: "object",
  additionalProperties: false,
  required: [
    "publicationId",
    "planId",
    "reviewedRevision",
    "targetRef",
    "operationId",
    "nodeMappings",
    "edgeMappings",
    "readinessByNode",
  ],
  properties: {
    publicationId: { $ref: "urn:factory:common:Id:1" },
    planId: { $ref: "urn:factory:common:Id:1" },
    reviewedRevision: { $ref: "urn:factory:common:Id:1" },
    targetRef: { $ref: "urn:factory:common:Id:1" },
    operationId: { $ref: "urn:factory:common:Id:1" },
    nodeMappings: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["projectId", "targetRef", "planId", "nodeId", "externalId"],
        properties: {
          projectId: { $ref: "urn:factory:common:ProjectId:1" },
          targetRef: { $ref: "urn:factory:common:Id:1" },
          planId: { $ref: "urn:factory:common:Id:1" },
          nodeId: { $ref: "urn:factory:common:Id:1" },
          externalId: { $ref: "urn:factory:common:Id:1" },
          verifiedDigest: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "canonical" },
        },
      },
    },
    edgeMappings: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["projectId", "targetRef", "planId", "edgeId", "externalId"],
        properties: {
          projectId: { $ref: "urn:factory:common:ProjectId:1" },
          targetRef: { $ref: "urn:factory:common:Id:1" },
          planId: { $ref: "urn:factory:common:Id:1" },
          edgeId: { $ref: "urn:factory:common:Id:1" },
          externalId: { $ref: "urn:factory:common:Id:1" },
        },
      },
    },
    reconciliationEvidenceRef: { $ref: "urn:factory:common:Id:1" },
    readinessByNode: {
      description:
        "Per node: unverified until the remote graph matches the reviewed graph; intake admits a node only when verified.",
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["nodeId", "readiness"],
        properties: {
          nodeId: { $ref: "urn:factory:common:Id:1" },
          readiness: { type: "string", enum: ["unverified", "verified"] },
        },
      },
    },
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
const schema37 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:ProjectId:1",
  title: "ProjectId",
  description:
    "The project an object belongs to (kernel ProjectId). Every project record and every nested reference carries it.",
  type: "string",
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
  "x-factory-brand": "ProjectId",
};
const schema42 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:Digest:1",
  title: "Digest",
  description:
    'A SHA-256 digest: "sha256:" and 64 lowercase hex digits, over the RFC 8785 canonical JSON of a value or over raw bytes. A field that holds one says which with x-factory-digest.',
  type: "string",
  pattern: "^sha256:[0-9a-f]{64}$",
};
const func1 = Object.prototype.hasOwnProperty;
const pattern4 = new RegExp("^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$", "u");
const pattern14 = new RegExp("^sha256:[0-9a-f]{64}$", "u");
function validate20(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:publication:Publication:1" */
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
    if (data.publicationId === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "publicationId" },
        message: "must have required property '" + "publicationId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.planId === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "planId" },
        message: "must have required property '" + "planId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.reviewedRevision === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "reviewedRevision" },
        message: "must have required property '" + "reviewedRevision" + "'",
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
    if (data.operationId === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "operationId" },
        message: "must have required property '" + "operationId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.nodeMappings === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "nodeMappings" },
        message: "must have required property '" + "nodeMappings" + "'",
      };
      if (vErrors === null) {
        vErrors = [err5];
      } else {
        vErrors.push(err5);
      }
      errors++;
    }
    if (data.edgeMappings === undefined) {
      const err6 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "edgeMappings" },
        message: "must have required property '" + "edgeMappings" + "'",
      };
      if (vErrors === null) {
        vErrors = [err6];
      } else {
        vErrors.push(err6);
      }
      errors++;
    }
    if (data.readinessByNode === undefined) {
      const err7 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "readinessByNode" },
        message: "must have required property '" + "readinessByNode" + "'",
      };
      if (vErrors === null) {
        vErrors = [err7];
      } else {
        vErrors.push(err7);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!func1.call(schema31.properties, key0)) {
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
    if (data.publicationId !== undefined) {
      let data0 = data.publicationId;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
          const err9 = {
            instancePath: instancePath + "/publicationId",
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
          instancePath: instancePath + "/publicationId",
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
    if (data.planId !== undefined) {
      let data1 = data.planId;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
          const err11 = {
            instancePath: instancePath + "/planId",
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
          instancePath: instancePath + "/planId",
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
    if (data.reviewedRevision !== undefined) {
      let data2 = data.reviewedRevision;
      if (typeof data2 === "string") {
        if (!pattern4.test(data2)) {
          const err13 = {
            instancePath: instancePath + "/reviewedRevision",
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
          instancePath: instancePath + "/reviewedRevision",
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
    if (data.targetRef !== undefined) {
      let data3 = data.targetRef;
      if (typeof data3 === "string") {
        if (!pattern4.test(data3)) {
          const err15 = {
            instancePath: instancePath + "/targetRef",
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
          instancePath: instancePath + "/targetRef",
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
    if (data.operationId !== undefined) {
      let data4 = data.operationId;
      if (typeof data4 === "string") {
        if (!pattern4.test(data4)) {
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
    if (data.nodeMappings !== undefined) {
      let data5 = data.nodeMappings;
      if (Array.isArray(data5)) {
        const len0 = data5.length;
        for (let i0 = 0; i0 < len0; i0++) {
          let data6 = data5[i0];
          if (data6 && typeof data6 == "object" && !Array.isArray(data6)) {
            if (data6.projectId === undefined) {
              const err19 = {
                instancePath: instancePath + "/nodeMappings/" + i0,
                schemaPath: "#/properties/nodeMappings/items/required",
                keyword: "required",
                params: { missingProperty: "projectId" },
                message: "must have required property '" + "projectId" + "'",
              };
              if (vErrors === null) {
                vErrors = [err19];
              } else {
                vErrors.push(err19);
              }
              errors++;
            }
            if (data6.targetRef === undefined) {
              const err20 = {
                instancePath: instancePath + "/nodeMappings/" + i0,
                schemaPath: "#/properties/nodeMappings/items/required",
                keyword: "required",
                params: { missingProperty: "targetRef" },
                message: "must have required property '" + "targetRef" + "'",
              };
              if (vErrors === null) {
                vErrors = [err20];
              } else {
                vErrors.push(err20);
              }
              errors++;
            }
            if (data6.planId === undefined) {
              const err21 = {
                instancePath: instancePath + "/nodeMappings/" + i0,
                schemaPath: "#/properties/nodeMappings/items/required",
                keyword: "required",
                params: { missingProperty: "planId" },
                message: "must have required property '" + "planId" + "'",
              };
              if (vErrors === null) {
                vErrors = [err21];
              } else {
                vErrors.push(err21);
              }
              errors++;
            }
            if (data6.nodeId === undefined) {
              const err22 = {
                instancePath: instancePath + "/nodeMappings/" + i0,
                schemaPath: "#/properties/nodeMappings/items/required",
                keyword: "required",
                params: { missingProperty: "nodeId" },
                message: "must have required property '" + "nodeId" + "'",
              };
              if (vErrors === null) {
                vErrors = [err22];
              } else {
                vErrors.push(err22);
              }
              errors++;
            }
            if (data6.externalId === undefined) {
              const err23 = {
                instancePath: instancePath + "/nodeMappings/" + i0,
                schemaPath: "#/properties/nodeMappings/items/required",
                keyword: "required",
                params: { missingProperty: "externalId" },
                message: "must have required property '" + "externalId" + "'",
              };
              if (vErrors === null) {
                vErrors = [err23];
              } else {
                vErrors.push(err23);
              }
              errors++;
            }
            for (const key1 in data6) {
              if (
                !(
                  key1 === "projectId" ||
                  key1 === "targetRef" ||
                  key1 === "planId" ||
                  key1 === "nodeId" ||
                  key1 === "externalId" ||
                  key1 === "verifiedDigest"
                )
              ) {
                const err24 = {
                  instancePath: instancePath + "/nodeMappings/" + i0,
                  schemaPath: "#/properties/nodeMappings/items/additionalProperties",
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
            if (data6.projectId !== undefined) {
              let data7 = data6.projectId;
              if (typeof data7 === "string") {
                if (!pattern4.test(data7)) {
                  const err25 = {
                    instancePath: instancePath + "/nodeMappings/" + i0 + "/projectId",
                    schemaPath: "urn:factory:common:ProjectId:1/pattern",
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
                  instancePath: instancePath + "/nodeMappings/" + i0 + "/projectId",
                  schemaPath: "urn:factory:common:ProjectId:1/type",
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
            if (data6.targetRef !== undefined) {
              let data8 = data6.targetRef;
              if (typeof data8 === "string") {
                if (!pattern4.test(data8)) {
                  const err27 = {
                    instancePath: instancePath + "/nodeMappings/" + i0 + "/targetRef",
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
                  instancePath: instancePath + "/nodeMappings/" + i0 + "/targetRef",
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
            if (data6.planId !== undefined) {
              let data9 = data6.planId;
              if (typeof data9 === "string") {
                if (!pattern4.test(data9)) {
                  const err29 = {
                    instancePath: instancePath + "/nodeMappings/" + i0 + "/planId",
                    schemaPath: "urn:factory:common:Id:1/pattern",
                    keyword: "pattern",
                    params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                    message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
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
                  instancePath: instancePath + "/nodeMappings/" + i0 + "/planId",
                  schemaPath: "urn:factory:common:Id:1/type",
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
            if (data6.nodeId !== undefined) {
              let data10 = data6.nodeId;
              if (typeof data10 === "string") {
                if (!pattern4.test(data10)) {
                  const err31 = {
                    instancePath: instancePath + "/nodeMappings/" + i0 + "/nodeId",
                    schemaPath: "urn:factory:common:Id:1/pattern",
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
                  instancePath: instancePath + "/nodeMappings/" + i0 + "/nodeId",
                  schemaPath: "urn:factory:common:Id:1/type",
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
            if (data6.externalId !== undefined) {
              let data11 = data6.externalId;
              if (typeof data11 === "string") {
                if (!pattern4.test(data11)) {
                  const err33 = {
                    instancePath: instancePath + "/nodeMappings/" + i0 + "/externalId",
                    schemaPath: "urn:factory:common:Id:1/pattern",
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
                  instancePath: instancePath + "/nodeMappings/" + i0 + "/externalId",
                  schemaPath: "urn:factory:common:Id:1/type",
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
            if (data6.verifiedDigest !== undefined) {
              let data12 = data6.verifiedDigest;
              if (typeof data12 === "string") {
                if (!pattern14.test(data12)) {
                  const err35 = {
                    instancePath: instancePath + "/nodeMappings/" + i0 + "/verifiedDigest",
                    schemaPath: "urn:factory:common:Digest:1/pattern",
                    keyword: "pattern",
                    params: { pattern: "^sha256:[0-9a-f]{64}$" },
                    message: 'must match pattern "' + "^sha256:[0-9a-f]{64}$" + '"',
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
                  instancePath: instancePath + "/nodeMappings/" + i0 + "/verifiedDigest",
                  schemaPath: "urn:factory:common:Digest:1/type",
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
          } else {
            const err37 = {
              instancePath: instancePath + "/nodeMappings/" + i0,
              schemaPath: "#/properties/nodeMappings/items/type",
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
          instancePath: instancePath + "/nodeMappings",
          schemaPath: "#/properties/nodeMappings/type",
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
    if (data.edgeMappings !== undefined) {
      let data13 = data.edgeMappings;
      if (Array.isArray(data13)) {
        const len1 = data13.length;
        for (let i1 = 0; i1 < len1; i1++) {
          let data14 = data13[i1];
          if (data14 && typeof data14 == "object" && !Array.isArray(data14)) {
            if (data14.projectId === undefined) {
              const err39 = {
                instancePath: instancePath + "/edgeMappings/" + i1,
                schemaPath: "#/properties/edgeMappings/items/required",
                keyword: "required",
                params: { missingProperty: "projectId" },
                message: "must have required property '" + "projectId" + "'",
              };
              if (vErrors === null) {
                vErrors = [err39];
              } else {
                vErrors.push(err39);
              }
              errors++;
            }
            if (data14.targetRef === undefined) {
              const err40 = {
                instancePath: instancePath + "/edgeMappings/" + i1,
                schemaPath: "#/properties/edgeMappings/items/required",
                keyword: "required",
                params: { missingProperty: "targetRef" },
                message: "must have required property '" + "targetRef" + "'",
              };
              if (vErrors === null) {
                vErrors = [err40];
              } else {
                vErrors.push(err40);
              }
              errors++;
            }
            if (data14.planId === undefined) {
              const err41 = {
                instancePath: instancePath + "/edgeMappings/" + i1,
                schemaPath: "#/properties/edgeMappings/items/required",
                keyword: "required",
                params: { missingProperty: "planId" },
                message: "must have required property '" + "planId" + "'",
              };
              if (vErrors === null) {
                vErrors = [err41];
              } else {
                vErrors.push(err41);
              }
              errors++;
            }
            if (data14.edgeId === undefined) {
              const err42 = {
                instancePath: instancePath + "/edgeMappings/" + i1,
                schemaPath: "#/properties/edgeMappings/items/required",
                keyword: "required",
                params: { missingProperty: "edgeId" },
                message: "must have required property '" + "edgeId" + "'",
              };
              if (vErrors === null) {
                vErrors = [err42];
              } else {
                vErrors.push(err42);
              }
              errors++;
            }
            if (data14.externalId === undefined) {
              const err43 = {
                instancePath: instancePath + "/edgeMappings/" + i1,
                schemaPath: "#/properties/edgeMappings/items/required",
                keyword: "required",
                params: { missingProperty: "externalId" },
                message: "must have required property '" + "externalId" + "'",
              };
              if (vErrors === null) {
                vErrors = [err43];
              } else {
                vErrors.push(err43);
              }
              errors++;
            }
            for (const key2 in data14) {
              if (
                !(
                  key2 === "projectId" ||
                  key2 === "targetRef" ||
                  key2 === "planId" ||
                  key2 === "edgeId" ||
                  key2 === "externalId"
                )
              ) {
                const err44 = {
                  instancePath: instancePath + "/edgeMappings/" + i1,
                  schemaPath: "#/properties/edgeMappings/items/additionalProperties",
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
            if (data14.projectId !== undefined) {
              let data15 = data14.projectId;
              if (typeof data15 === "string") {
                if (!pattern4.test(data15)) {
                  const err45 = {
                    instancePath: instancePath + "/edgeMappings/" + i1 + "/projectId",
                    schemaPath: "urn:factory:common:ProjectId:1/pattern",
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
                  instancePath: instancePath + "/edgeMappings/" + i1 + "/projectId",
                  schemaPath: "urn:factory:common:ProjectId:1/type",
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
            if (data14.targetRef !== undefined) {
              let data16 = data14.targetRef;
              if (typeof data16 === "string") {
                if (!pattern4.test(data16)) {
                  const err47 = {
                    instancePath: instancePath + "/edgeMappings/" + i1 + "/targetRef",
                    schemaPath: "urn:factory:common:Id:1/pattern",
                    keyword: "pattern",
                    params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                    message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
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
                  instancePath: instancePath + "/edgeMappings/" + i1 + "/targetRef",
                  schemaPath: "urn:factory:common:Id:1/type",
                  keyword: "type",
                  params: { type: "string" },
                  message: "must be string",
                };
                if (vErrors === null) {
                  vErrors = [err48];
                } else {
                  vErrors.push(err48);
                }
                errors++;
              }
            }
            if (data14.planId !== undefined) {
              let data17 = data14.planId;
              if (typeof data17 === "string") {
                if (!pattern4.test(data17)) {
                  const err49 = {
                    instancePath: instancePath + "/edgeMappings/" + i1 + "/planId",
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
                  instancePath: instancePath + "/edgeMappings/" + i1 + "/planId",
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
            if (data14.edgeId !== undefined) {
              let data18 = data14.edgeId;
              if (typeof data18 === "string") {
                if (!pattern4.test(data18)) {
                  const err51 = {
                    instancePath: instancePath + "/edgeMappings/" + i1 + "/edgeId",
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
                  instancePath: instancePath + "/edgeMappings/" + i1 + "/edgeId",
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
            if (data14.externalId !== undefined) {
              let data19 = data14.externalId;
              if (typeof data19 === "string") {
                if (!pattern4.test(data19)) {
                  const err53 = {
                    instancePath: instancePath + "/edgeMappings/" + i1 + "/externalId",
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
                  instancePath: instancePath + "/edgeMappings/" + i1 + "/externalId",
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
          } else {
            const err55 = {
              instancePath: instancePath + "/edgeMappings/" + i1,
              schemaPath: "#/properties/edgeMappings/items/type",
              keyword: "type",
              params: { type: "object" },
              message: "must be object",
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
          instancePath: instancePath + "/edgeMappings",
          schemaPath: "#/properties/edgeMappings/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err56];
        } else {
          vErrors.push(err56);
        }
        errors++;
      }
    }
    if (data.reconciliationEvidenceRef !== undefined) {
      let data20 = data.reconciliationEvidenceRef;
      if (typeof data20 === "string") {
        if (!pattern4.test(data20)) {
          const err57 = {
            instancePath: instancePath + "/reconciliationEvidenceRef",
            schemaPath: "urn:factory:common:Id:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
            message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err57];
          } else {
            vErrors.push(err57);
          }
          errors++;
        }
      } else {
        const err58 = {
          instancePath: instancePath + "/reconciliationEvidenceRef",
          schemaPath: "urn:factory:common:Id:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err58];
        } else {
          vErrors.push(err58);
        }
        errors++;
      }
    }
    if (data.readinessByNode !== undefined) {
      let data21 = data.readinessByNode;
      if (Array.isArray(data21)) {
        const len2 = data21.length;
        for (let i2 = 0; i2 < len2; i2++) {
          let data22 = data21[i2];
          if (data22 && typeof data22 == "object" && !Array.isArray(data22)) {
            if (data22.nodeId === undefined) {
              const err59 = {
                instancePath: instancePath + "/readinessByNode/" + i2,
                schemaPath: "#/properties/readinessByNode/items/required",
                keyword: "required",
                params: { missingProperty: "nodeId" },
                message: "must have required property '" + "nodeId" + "'",
              };
              if (vErrors === null) {
                vErrors = [err59];
              } else {
                vErrors.push(err59);
              }
              errors++;
            }
            if (data22.readiness === undefined) {
              const err60 = {
                instancePath: instancePath + "/readinessByNode/" + i2,
                schemaPath: "#/properties/readinessByNode/items/required",
                keyword: "required",
                params: { missingProperty: "readiness" },
                message: "must have required property '" + "readiness" + "'",
              };
              if (vErrors === null) {
                vErrors = [err60];
              } else {
                vErrors.push(err60);
              }
              errors++;
            }
            for (const key3 in data22) {
              if (!(key3 === "nodeId" || key3 === "readiness")) {
                const err61 = {
                  instancePath: instancePath + "/readinessByNode/" + i2,
                  schemaPath: "#/properties/readinessByNode/items/additionalProperties",
                  keyword: "additionalProperties",
                  params: { additionalProperty: key3 },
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
            if (data22.nodeId !== undefined) {
              let data23 = data22.nodeId;
              if (typeof data23 === "string") {
                if (!pattern4.test(data23)) {
                  const err62 = {
                    instancePath: instancePath + "/readinessByNode/" + i2 + "/nodeId",
                    schemaPath: "urn:factory:common:Id:1/pattern",
                    keyword: "pattern",
                    params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                    message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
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
                  instancePath: instancePath + "/readinessByNode/" + i2 + "/nodeId",
                  schemaPath: "urn:factory:common:Id:1/type",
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
            if (data22.readiness !== undefined) {
              let data24 = data22.readiness;
              if (typeof data24 !== "string") {
                const err64 = {
                  instancePath: instancePath + "/readinessByNode/" + i2 + "/readiness",
                  schemaPath: "#/properties/readinessByNode/items/properties/readiness/type",
                  keyword: "type",
                  params: { type: "string" },
                  message: "must be string",
                };
                if (vErrors === null) {
                  vErrors = [err64];
                } else {
                  vErrors.push(err64);
                }
                errors++;
              }
              if (!(data24 === "unverified" || data24 === "verified")) {
                const err65 = {
                  instancePath: instancePath + "/readinessByNode/" + i2 + "/readiness",
                  schemaPath: "#/properties/readinessByNode/items/properties/readiness/enum",
                  keyword: "enum",
                  params: { allowedValues: schema31.properties.readinessByNode.items.properties.readiness.enum },
                  message: "must be equal to one of the allowed values",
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
              instancePath: instancePath + "/readinessByNode/" + i2,
              schemaPath: "#/properties/readinessByNode/items/type",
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
          instancePath: instancePath + "/readinessByNode",
          schemaPath: "#/properties/readinessByNode/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err67];
        } else {
          vErrors.push(err67);
        }
        errors++;
      }
    }
  } else {
    const err68 = {
      instancePath,
      schemaPath: "#/type",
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
  validate20.errors = vErrors;
  return errors === 0;
}
validate20.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validatePublicationDisposition = validate21;
const schema50 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:publication:PublicationDisposition:1",
  title: "PublicationDisposition",
  $comment:
    "lifecycle: draft. The design names this shape without fields; the owning feature sets the final fields before it moves to published.",
  description:
    "The result of publication.readBack.v1: the created graph matches the plan exactly, or it does not, with the conflicting nodes and the evidence the owner reconciles.",
  type: "object",
  discriminator: { propertyName: "variant" },
  oneOf: [
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "publicationId"],
      properties: { variant: { const: "verified" }, publicationId: { $ref: "urn:factory:common:Id:1" } },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "publicationId", "conflictNodeIds", "reconciliationEvidenceRef"],
      properties: {
        variant: { const: "mismatch" },
        publicationId: { $ref: "urn:factory:common:Id:1" },
        conflictNodeIds: {
          type: "array",
          minItems: 1,
          items: { $ref: "urn:factory:common:Id:1" },
          uniqueItems: true,
          "x-factory-set": true,
        },
        reconciliationEvidenceRef: { $ref: "urn:factory:common:Id:1" },
      },
    },
  ],
};
const func0 = req0.default;
function validate21(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:publication:PublicationDisposition:1" */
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
      if (tag0 === "verified") {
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
          if (data.publicationId === undefined) {
            const err1 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "publicationId" },
              message: "must have required property '" + "publicationId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err1];
            } else {
              vErrors.push(err1);
            }
            errors++;
          }
          for (const key0 in data) {
            if (!(key0 === "variant" || key0 === "publicationId")) {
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
            if ("verified" !== data.variant) {
              const err3 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/0/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "verified" },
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
          if (data.publicationId !== undefined) {
            let data1 = data.publicationId;
            if (typeof data1 === "string") {
              if (!pattern4.test(data1)) {
                const err4 = {
                  instancePath: instancePath + "/publicationId",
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
                instancePath: instancePath + "/publicationId",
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
      } else if (tag0 === "mismatch") {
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
          if (data.publicationId === undefined) {
            const err8 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "publicationId" },
              message: "must have required property '" + "publicationId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err8];
            } else {
              vErrors.push(err8);
            }
            errors++;
          }
          if (data.conflictNodeIds === undefined) {
            const err9 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "conflictNodeIds" },
              message: "must have required property '" + "conflictNodeIds" + "'",
            };
            if (vErrors === null) {
              vErrors = [err9];
            } else {
              vErrors.push(err9);
            }
            errors++;
          }
          if (data.reconciliationEvidenceRef === undefined) {
            const err10 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "reconciliationEvidenceRef" },
              message: "must have required property '" + "reconciliationEvidenceRef" + "'",
            };
            if (vErrors === null) {
              vErrors = [err10];
            } else {
              vErrors.push(err10);
            }
            errors++;
          }
          for (const key1 in data) {
            if (
              !(
                key1 === "variant" ||
                key1 === "publicationId" ||
                key1 === "conflictNodeIds" ||
                key1 === "reconciliationEvidenceRef"
              )
            ) {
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
            if ("mismatch" !== data.variant) {
              const err12 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/1/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "mismatch" },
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
          if (data.publicationId !== undefined) {
            let data3 = data.publicationId;
            if (typeof data3 === "string") {
              if (!pattern4.test(data3)) {
                const err13 = {
                  instancePath: instancePath + "/publicationId",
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
                instancePath: instancePath + "/publicationId",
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
          if (data.conflictNodeIds !== undefined) {
            let data4 = data.conflictNodeIds;
            if (Array.isArray(data4)) {
              if (data4.length < 1) {
                const err15 = {
                  instancePath: instancePath + "/conflictNodeIds",
                  schemaPath: "#/oneOf/1/properties/conflictNodeIds/minItems",
                  keyword: "minItems",
                  params: { limit: 1 },
                  message: "must NOT have fewer than 1 items",
                };
                if (vErrors === null) {
                  vErrors = [err15];
                } else {
                  vErrors.push(err15);
                }
                errors++;
              }
              const len0 = data4.length;
              for (let i0 = 0; i0 < len0; i0++) {
                let data5 = data4[i0];
                if (typeof data5 === "string") {
                  if (!pattern4.test(data5)) {
                    const err16 = {
                      instancePath: instancePath + "/conflictNodeIds/" + i0,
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
                    instancePath: instancePath + "/conflictNodeIds/" + i0,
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
              let i1 = data4.length;
              let j0;
              if (i1 > 1) {
                outer0: for (; i1--; ) {
                  for (j0 = i1; j0--; ) {
                    if (func0(data4[i1], data4[j0])) {
                      const err18 = {
                        instancePath: instancePath + "/conflictNodeIds",
                        schemaPath: "#/oneOf/1/properties/conflictNodeIds/uniqueItems",
                        keyword: "uniqueItems",
                        params: { i: i1, j: j0 },
                        message: "must NOT have duplicate items (items ## " + j0 + " and " + i1 + " are identical)",
                      };
                      if (vErrors === null) {
                        vErrors = [err18];
                      } else {
                        vErrors.push(err18);
                      }
                      errors++;
                      break outer0;
                    }
                  }
                }
              }
            } else {
              const err19 = {
                instancePath: instancePath + "/conflictNodeIds",
                schemaPath: "#/oneOf/1/properties/conflictNodeIds/type",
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
          if (data.reconciliationEvidenceRef !== undefined) {
            let data6 = data.reconciliationEvidenceRef;
            if (typeof data6 === "string") {
              if (!pattern4.test(data6)) {
                const err20 = {
                  instancePath: instancePath + "/reconciliationEvidenceRef",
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
                instancePath: instancePath + "/reconciliationEvidenceRef",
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
        } else {
          const err22 = {
            instancePath,
            schemaPath: "#/oneOf/1/type",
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
        if (props0 !== true) {
          props0 = true;
        }
      } else {
        const err23 = {
          instancePath,
          schemaPath: "#/discriminator",
          keyword: "discriminator",
          params: { error: "mapping", tag: "variant", tagValue: tag0 },
          message: 'value of tag "variant" must be in oneOf',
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
        schemaPath: "#/discriminator",
        keyword: "discriminator",
        params: { error: "tag", tag: "variant", tagValue: tag0 },
        message: 'tag "variant" must be string',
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
  evaluated0.props = props0;
  return errors === 0;
}
validate21.evaluated = { dynamicProps: true, dynamicItems: false };
export const validatePublicationRef = validate22;
const schema55 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:publication:PublicationRef:1",
  title: "PublicationRef",
  $comment:
    "lifecycle: draft. The design names this shape without fields; the owning feature sets the final fields before it moves to published.",
  description:
    "The input of publication.readBack.v1: the publication to read back, and the reviewed revision it must match.",
  type: "object",
  additionalProperties: false,
  required: ["publicationId", "reviewedRevision"],
  properties: {
    publicationId: { $ref: "urn:factory:common:Id:1" },
    reviewedRevision: { $ref: "urn:factory:common:Id:1" },
  },
};
function validate22(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:publication:PublicationRef:1" */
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
    if (data.publicationId === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "publicationId" },
        message: "must have required property '" + "publicationId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.reviewedRevision === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "reviewedRevision" },
        message: "must have required property '" + "reviewedRevision" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "publicationId" || key0 === "reviewedRevision")) {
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
    if (data.publicationId !== undefined) {
      let data0 = data.publicationId;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
          const err3 = {
            instancePath: instancePath + "/publicationId",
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
          instancePath: instancePath + "/publicationId",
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
    if (data.reviewedRevision !== undefined) {
      let data1 = data.reviewedRevision;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
          const err5 = {
            instancePath: instancePath + "/reviewedRevision",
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
          instancePath: instancePath + "/reviewedRevision",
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
  validate22.errors = vErrors;
  return errors === 0;
}
validate22.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validatePublicationStepPlan = validate23;
const schema58 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:publication:PublicationStepPlan:1",
  title: "PublicationStepPlan",
  $comment:
    "lifecycle: draft. The design names this shape without fields; the owning feature sets the final fields before it moves to published.",
  description:
    "The result of publication.plan.v1: the recorded step plan that publication advances under its stable identity. A relation step names its edge; an issue or barrier step names its node.",
  type: "object",
  additionalProperties: false,
  required: ["publicationId", "operationKey", "steps"],
  properties: {
    publicationId: { $ref: "urn:factory:common:Id:1" },
    operationKey: { $ref: "urn:factory:common:Id:1" },
    steps: {
      type: "array",
      minItems: 1,
      items: {
        type: "object",
        discriminator: { propertyName: "variant" },
        oneOf: [
          {
            type: "object",
            additionalProperties: false,
            required: ["variant", "stepKey", "nodeId", "dependsOn"],
            properties: {
              variant: { const: "issue" },
              stepKey: { $ref: "urn:factory:common:Id:1" },
              nodeId: { $ref: "urn:factory:common:Id:1" },
              dependsOn: {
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
            required: ["variant", "stepKey", "edgeId", "dependsOn"],
            properties: {
              variant: { const: "relation" },
              stepKey: { $ref: "urn:factory:common:Id:1" },
              edgeId: { $ref: "urn:factory:common:Id:1" },
              dependsOn: {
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
            required: ["variant", "stepKey", "dependsOn"],
            properties: {
              variant: { const: "read_back" },
              stepKey: { $ref: "urn:factory:common:Id:1" },
              dependsOn: {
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
            required: ["variant", "stepKey", "nodeId", "dependsOn"],
            properties: {
              variant: { const: "open_barrier" },
              stepKey: { $ref: "urn:factory:common:Id:1" },
              nodeId: { $ref: "urn:factory:common:Id:1" },
              dependsOn: {
                type: "array",
                items: { $ref: "urn:factory:common:Id:1" },
                uniqueItems: true,
                "x-factory-set": true,
              },
            },
          },
        ],
      },
    },
  },
};
function validate23(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:publication:PublicationStepPlan:1" */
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
    if (data.publicationId === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "publicationId" },
        message: "must have required property '" + "publicationId" + "'",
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
    if (data.steps === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "steps" },
        message: "must have required property '" + "steps" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "publicationId" || key0 === "operationKey" || key0 === "steps")) {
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
    if (data.publicationId !== undefined) {
      let data0 = data.publicationId;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
          const err4 = {
            instancePath: instancePath + "/publicationId",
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
          instancePath: instancePath + "/publicationId",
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
    if (data.operationKey !== undefined) {
      let data1 = data.operationKey;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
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
    if (data.steps !== undefined) {
      let data2 = data.steps;
      if (Array.isArray(data2)) {
        if (data2.length < 1) {
          const err8 = {
            instancePath: instancePath + "/steps",
            schemaPath: "#/properties/steps/minItems",
            keyword: "minItems",
            params: { limit: 1 },
            message: "must NOT have fewer than 1 items",
          };
          if (vErrors === null) {
            vErrors = [err8];
          } else {
            vErrors.push(err8);
          }
          errors++;
        }
        const len0 = data2.length;
        for (let i0 = 0; i0 < len0; i0++) {
          let data3 = data2[i0];
          if (data3 && typeof data3 == "object" && !Array.isArray(data3)) {
            const tag0 = data3.variant;
            if (typeof tag0 == "string") {
              if (tag0 === "issue") {
                if (data3 && typeof data3 == "object" && !Array.isArray(data3)) {
                  if (data3.variant === undefined) {
                    const err9 = {
                      instancePath: instancePath + "/steps/" + i0,
                      schemaPath: "#/properties/steps/items/oneOf/0/required",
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
                  if (data3.stepKey === undefined) {
                    const err10 = {
                      instancePath: instancePath + "/steps/" + i0,
                      schemaPath: "#/properties/steps/items/oneOf/0/required",
                      keyword: "required",
                      params: { missingProperty: "stepKey" },
                      message: "must have required property '" + "stepKey" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err10];
                    } else {
                      vErrors.push(err10);
                    }
                    errors++;
                  }
                  if (data3.nodeId === undefined) {
                    const err11 = {
                      instancePath: instancePath + "/steps/" + i0,
                      schemaPath: "#/properties/steps/items/oneOf/0/required",
                      keyword: "required",
                      params: { missingProperty: "nodeId" },
                      message: "must have required property '" + "nodeId" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err11];
                    } else {
                      vErrors.push(err11);
                    }
                    errors++;
                  }
                  if (data3.dependsOn === undefined) {
                    const err12 = {
                      instancePath: instancePath + "/steps/" + i0,
                      schemaPath: "#/properties/steps/items/oneOf/0/required",
                      keyword: "required",
                      params: { missingProperty: "dependsOn" },
                      message: "must have required property '" + "dependsOn" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err12];
                    } else {
                      vErrors.push(err12);
                    }
                    errors++;
                  }
                  for (const key1 in data3) {
                    if (!(key1 === "variant" || key1 === "stepKey" || key1 === "nodeId" || key1 === "dependsOn")) {
                      const err13 = {
                        instancePath: instancePath + "/steps/" + i0,
                        schemaPath: "#/properties/steps/items/oneOf/0/additionalProperties",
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
                  if (data3.variant !== undefined) {
                    if ("issue" !== data3.variant) {
                      const err14 = {
                        instancePath: instancePath + "/steps/" + i0 + "/variant",
                        schemaPath: "#/properties/steps/items/oneOf/0/properties/variant/const",
                        keyword: "const",
                        params: { allowedValue: "issue" },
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
                  if (data3.stepKey !== undefined) {
                    let data5 = data3.stepKey;
                    if (typeof data5 === "string") {
                      if (!pattern4.test(data5)) {
                        const err15 = {
                          instancePath: instancePath + "/steps/" + i0 + "/stepKey",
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
                        instancePath: instancePath + "/steps/" + i0 + "/stepKey",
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
                  if (data3.nodeId !== undefined) {
                    let data6 = data3.nodeId;
                    if (typeof data6 === "string") {
                      if (!pattern4.test(data6)) {
                        const err17 = {
                          instancePath: instancePath + "/steps/" + i0 + "/nodeId",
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
                        instancePath: instancePath + "/steps/" + i0 + "/nodeId",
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
                  if (data3.dependsOn !== undefined) {
                    let data7 = data3.dependsOn;
                    if (Array.isArray(data7)) {
                      const len1 = data7.length;
                      for (let i1 = 0; i1 < len1; i1++) {
                        let data8 = data7[i1];
                        if (typeof data8 === "string") {
                          if (!pattern4.test(data8)) {
                            const err19 = {
                              instancePath: instancePath + "/steps/" + i0 + "/dependsOn/" + i1,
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
                            instancePath: instancePath + "/steps/" + i0 + "/dependsOn/" + i1,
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
                      let i2 = data7.length;
                      let j0;
                      if (i2 > 1) {
                        outer0: for (; i2--; ) {
                          for (j0 = i2; j0--; ) {
                            if (func0(data7[i2], data7[j0])) {
                              const err21 = {
                                instancePath: instancePath + "/steps/" + i0 + "/dependsOn",
                                schemaPath: "#/properties/steps/items/oneOf/0/properties/dependsOn/uniqueItems",
                                keyword: "uniqueItems",
                                params: { i: i2, j: j0 },
                                message:
                                  "must NOT have duplicate items (items ## " + j0 + " and " + i2 + " are identical)",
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
                        instancePath: instancePath + "/steps/" + i0 + "/dependsOn",
                        schemaPath: "#/properties/steps/items/oneOf/0/properties/dependsOn/type",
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
                } else {
                  const err23 = {
                    instancePath: instancePath + "/steps/" + i0,
                    schemaPath: "#/properties/steps/items/oneOf/0/type",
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
                var props0 = true;
              } else if (tag0 === "relation") {
                if (data3 && typeof data3 == "object" && !Array.isArray(data3)) {
                  if (data3.variant === undefined) {
                    const err24 = {
                      instancePath: instancePath + "/steps/" + i0,
                      schemaPath: "#/properties/steps/items/oneOf/1/required",
                      keyword: "required",
                      params: { missingProperty: "variant" },
                      message: "must have required property '" + "variant" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err24];
                    } else {
                      vErrors.push(err24);
                    }
                    errors++;
                  }
                  if (data3.stepKey === undefined) {
                    const err25 = {
                      instancePath: instancePath + "/steps/" + i0,
                      schemaPath: "#/properties/steps/items/oneOf/1/required",
                      keyword: "required",
                      params: { missingProperty: "stepKey" },
                      message: "must have required property '" + "stepKey" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err25];
                    } else {
                      vErrors.push(err25);
                    }
                    errors++;
                  }
                  if (data3.edgeId === undefined) {
                    const err26 = {
                      instancePath: instancePath + "/steps/" + i0,
                      schemaPath: "#/properties/steps/items/oneOf/1/required",
                      keyword: "required",
                      params: { missingProperty: "edgeId" },
                      message: "must have required property '" + "edgeId" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err26];
                    } else {
                      vErrors.push(err26);
                    }
                    errors++;
                  }
                  if (data3.dependsOn === undefined) {
                    const err27 = {
                      instancePath: instancePath + "/steps/" + i0,
                      schemaPath: "#/properties/steps/items/oneOf/1/required",
                      keyword: "required",
                      params: { missingProperty: "dependsOn" },
                      message: "must have required property '" + "dependsOn" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err27];
                    } else {
                      vErrors.push(err27);
                    }
                    errors++;
                  }
                  for (const key2 in data3) {
                    if (!(key2 === "variant" || key2 === "stepKey" || key2 === "edgeId" || key2 === "dependsOn")) {
                      const err28 = {
                        instancePath: instancePath + "/steps/" + i0,
                        schemaPath: "#/properties/steps/items/oneOf/1/additionalProperties",
                        keyword: "additionalProperties",
                        params: { additionalProperty: key2 },
                        message: "must NOT have additional properties",
                      };
                      if (vErrors === null) {
                        vErrors = [err28];
                      } else {
                        vErrors.push(err28);
                      }
                      errors++;
                    }
                  }
                  if (data3.variant !== undefined) {
                    if ("relation" !== data3.variant) {
                      const err29 = {
                        instancePath: instancePath + "/steps/" + i0 + "/variant",
                        schemaPath: "#/properties/steps/items/oneOf/1/properties/variant/const",
                        keyword: "const",
                        params: { allowedValue: "relation" },
                        message: "must be equal to constant",
                      };
                      if (vErrors === null) {
                        vErrors = [err29];
                      } else {
                        vErrors.push(err29);
                      }
                      errors++;
                    }
                  }
                  if (data3.stepKey !== undefined) {
                    let data10 = data3.stepKey;
                    if (typeof data10 === "string") {
                      if (!pattern4.test(data10)) {
                        const err30 = {
                          instancePath: instancePath + "/steps/" + i0 + "/stepKey",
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
                        instancePath: instancePath + "/steps/" + i0 + "/stepKey",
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
                  if (data3.edgeId !== undefined) {
                    let data11 = data3.edgeId;
                    if (typeof data11 === "string") {
                      if (!pattern4.test(data11)) {
                        const err32 = {
                          instancePath: instancePath + "/steps/" + i0 + "/edgeId",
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
                        instancePath: instancePath + "/steps/" + i0 + "/edgeId",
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
                  if (data3.dependsOn !== undefined) {
                    let data12 = data3.dependsOn;
                    if (Array.isArray(data12)) {
                      const len2 = data12.length;
                      for (let i3 = 0; i3 < len2; i3++) {
                        let data13 = data12[i3];
                        if (typeof data13 === "string") {
                          if (!pattern4.test(data13)) {
                            const err34 = {
                              instancePath: instancePath + "/steps/" + i0 + "/dependsOn/" + i3,
                              schemaPath: "urn:factory:common:Id:1/pattern",
                              keyword: "pattern",
                              params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                              message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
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
                            instancePath: instancePath + "/steps/" + i0 + "/dependsOn/" + i3,
                            schemaPath: "urn:factory:common:Id:1/type",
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
                      let i4 = data12.length;
                      let j1;
                      if (i4 > 1) {
                        outer1: for (; i4--; ) {
                          for (j1 = i4; j1--; ) {
                            if (func0(data12[i4], data12[j1])) {
                              const err36 = {
                                instancePath: instancePath + "/steps/" + i0 + "/dependsOn",
                                schemaPath: "#/properties/steps/items/oneOf/1/properties/dependsOn/uniqueItems",
                                keyword: "uniqueItems",
                                params: { i: i4, j: j1 },
                                message:
                                  "must NOT have duplicate items (items ## " + j1 + " and " + i4 + " are identical)",
                              };
                              if (vErrors === null) {
                                vErrors = [err36];
                              } else {
                                vErrors.push(err36);
                              }
                              errors++;
                              break outer1;
                            }
                          }
                        }
                      }
                    } else {
                      const err37 = {
                        instancePath: instancePath + "/steps/" + i0 + "/dependsOn",
                        schemaPath: "#/properties/steps/items/oneOf/1/properties/dependsOn/type",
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
                } else {
                  const err38 = {
                    instancePath: instancePath + "/steps/" + i0,
                    schemaPath: "#/properties/steps/items/oneOf/1/type",
                    keyword: "type",
                    params: { type: "object" },
                    message: "must be object",
                  };
                  if (vErrors === null) {
                    vErrors = [err38];
                  } else {
                    vErrors.push(err38);
                  }
                  errors++;
                }
                if (props0 !== true) {
                  props0 = true;
                }
              } else if (tag0 === "read_back") {
                if (data3 && typeof data3 == "object" && !Array.isArray(data3)) {
                  if (data3.variant === undefined) {
                    const err39 = {
                      instancePath: instancePath + "/steps/" + i0,
                      schemaPath: "#/properties/steps/items/oneOf/2/required",
                      keyword: "required",
                      params: { missingProperty: "variant" },
                      message: "must have required property '" + "variant" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err39];
                    } else {
                      vErrors.push(err39);
                    }
                    errors++;
                  }
                  if (data3.stepKey === undefined) {
                    const err40 = {
                      instancePath: instancePath + "/steps/" + i0,
                      schemaPath: "#/properties/steps/items/oneOf/2/required",
                      keyword: "required",
                      params: { missingProperty: "stepKey" },
                      message: "must have required property '" + "stepKey" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err40];
                    } else {
                      vErrors.push(err40);
                    }
                    errors++;
                  }
                  if (data3.dependsOn === undefined) {
                    const err41 = {
                      instancePath: instancePath + "/steps/" + i0,
                      schemaPath: "#/properties/steps/items/oneOf/2/required",
                      keyword: "required",
                      params: { missingProperty: "dependsOn" },
                      message: "must have required property '" + "dependsOn" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err41];
                    } else {
                      vErrors.push(err41);
                    }
                    errors++;
                  }
                  for (const key3 in data3) {
                    if (!(key3 === "variant" || key3 === "stepKey" || key3 === "dependsOn")) {
                      const err42 = {
                        instancePath: instancePath + "/steps/" + i0,
                        schemaPath: "#/properties/steps/items/oneOf/2/additionalProperties",
                        keyword: "additionalProperties",
                        params: { additionalProperty: key3 },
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
                  if (data3.variant !== undefined) {
                    if ("read_back" !== data3.variant) {
                      const err43 = {
                        instancePath: instancePath + "/steps/" + i0 + "/variant",
                        schemaPath: "#/properties/steps/items/oneOf/2/properties/variant/const",
                        keyword: "const",
                        params: { allowedValue: "read_back" },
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
                  if (data3.stepKey !== undefined) {
                    let data15 = data3.stepKey;
                    if (typeof data15 === "string") {
                      if (!pattern4.test(data15)) {
                        const err44 = {
                          instancePath: instancePath + "/steps/" + i0 + "/stepKey",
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
                        instancePath: instancePath + "/steps/" + i0 + "/stepKey",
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
                  if (data3.dependsOn !== undefined) {
                    let data16 = data3.dependsOn;
                    if (Array.isArray(data16)) {
                      const len3 = data16.length;
                      for (let i5 = 0; i5 < len3; i5++) {
                        let data17 = data16[i5];
                        if (typeof data17 === "string") {
                          if (!pattern4.test(data17)) {
                            const err46 = {
                              instancePath: instancePath + "/steps/" + i0 + "/dependsOn/" + i5,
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
                            instancePath: instancePath + "/steps/" + i0 + "/dependsOn/" + i5,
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
                      let i6 = data16.length;
                      let j2;
                      if (i6 > 1) {
                        outer2: for (; i6--; ) {
                          for (j2 = i6; j2--; ) {
                            if (func0(data16[i6], data16[j2])) {
                              const err48 = {
                                instancePath: instancePath + "/steps/" + i0 + "/dependsOn",
                                schemaPath: "#/properties/steps/items/oneOf/2/properties/dependsOn/uniqueItems",
                                keyword: "uniqueItems",
                                params: { i: i6, j: j2 },
                                message:
                                  "must NOT have duplicate items (items ## " + j2 + " and " + i6 + " are identical)",
                              };
                              if (vErrors === null) {
                                vErrors = [err48];
                              } else {
                                vErrors.push(err48);
                              }
                              errors++;
                              break outer2;
                            }
                          }
                        }
                      }
                    } else {
                      const err49 = {
                        instancePath: instancePath + "/steps/" + i0 + "/dependsOn",
                        schemaPath: "#/properties/steps/items/oneOf/2/properties/dependsOn/type",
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
                } else {
                  const err50 = {
                    instancePath: instancePath + "/steps/" + i0,
                    schemaPath: "#/properties/steps/items/oneOf/2/type",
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
                if (props0 !== true) {
                  props0 = true;
                }
              } else if (tag0 === "open_barrier") {
                if (data3 && typeof data3 == "object" && !Array.isArray(data3)) {
                  if (data3.variant === undefined) {
                    const err51 = {
                      instancePath: instancePath + "/steps/" + i0,
                      schemaPath: "#/properties/steps/items/oneOf/3/required",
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
                  if (data3.stepKey === undefined) {
                    const err52 = {
                      instancePath: instancePath + "/steps/" + i0,
                      schemaPath: "#/properties/steps/items/oneOf/3/required",
                      keyword: "required",
                      params: { missingProperty: "stepKey" },
                      message: "must have required property '" + "stepKey" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err52];
                    } else {
                      vErrors.push(err52);
                    }
                    errors++;
                  }
                  if (data3.nodeId === undefined) {
                    const err53 = {
                      instancePath: instancePath + "/steps/" + i0,
                      schemaPath: "#/properties/steps/items/oneOf/3/required",
                      keyword: "required",
                      params: { missingProperty: "nodeId" },
                      message: "must have required property '" + "nodeId" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err53];
                    } else {
                      vErrors.push(err53);
                    }
                    errors++;
                  }
                  if (data3.dependsOn === undefined) {
                    const err54 = {
                      instancePath: instancePath + "/steps/" + i0,
                      schemaPath: "#/properties/steps/items/oneOf/3/required",
                      keyword: "required",
                      params: { missingProperty: "dependsOn" },
                      message: "must have required property '" + "dependsOn" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err54];
                    } else {
                      vErrors.push(err54);
                    }
                    errors++;
                  }
                  for (const key4 in data3) {
                    if (!(key4 === "variant" || key4 === "stepKey" || key4 === "nodeId" || key4 === "dependsOn")) {
                      const err55 = {
                        instancePath: instancePath + "/steps/" + i0,
                        schemaPath: "#/properties/steps/items/oneOf/3/additionalProperties",
                        keyword: "additionalProperties",
                        params: { additionalProperty: key4 },
                        message: "must NOT have additional properties",
                      };
                      if (vErrors === null) {
                        vErrors = [err55];
                      } else {
                        vErrors.push(err55);
                      }
                      errors++;
                    }
                  }
                  if (data3.variant !== undefined) {
                    if ("open_barrier" !== data3.variant) {
                      const err56 = {
                        instancePath: instancePath + "/steps/" + i0 + "/variant",
                        schemaPath: "#/properties/steps/items/oneOf/3/properties/variant/const",
                        keyword: "const",
                        params: { allowedValue: "open_barrier" },
                        message: "must be equal to constant",
                      };
                      if (vErrors === null) {
                        vErrors = [err56];
                      } else {
                        vErrors.push(err56);
                      }
                      errors++;
                    }
                  }
                  if (data3.stepKey !== undefined) {
                    let data19 = data3.stepKey;
                    if (typeof data19 === "string") {
                      if (!pattern4.test(data19)) {
                        const err57 = {
                          instancePath: instancePath + "/steps/" + i0 + "/stepKey",
                          schemaPath: "urn:factory:common:Id:1/pattern",
                          keyword: "pattern",
                          params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                          message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                        };
                        if (vErrors === null) {
                          vErrors = [err57];
                        } else {
                          vErrors.push(err57);
                        }
                        errors++;
                      }
                    } else {
                      const err58 = {
                        instancePath: instancePath + "/steps/" + i0 + "/stepKey",
                        schemaPath: "urn:factory:common:Id:1/type",
                        keyword: "type",
                        params: { type: "string" },
                        message: "must be string",
                      };
                      if (vErrors === null) {
                        vErrors = [err58];
                      } else {
                        vErrors.push(err58);
                      }
                      errors++;
                    }
                  }
                  if (data3.nodeId !== undefined) {
                    let data20 = data3.nodeId;
                    if (typeof data20 === "string") {
                      if (!pattern4.test(data20)) {
                        const err59 = {
                          instancePath: instancePath + "/steps/" + i0 + "/nodeId",
                          schemaPath: "urn:factory:common:Id:1/pattern",
                          keyword: "pattern",
                          params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                          message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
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
                        instancePath: instancePath + "/steps/" + i0 + "/nodeId",
                        schemaPath: "urn:factory:common:Id:1/type",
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
                  if (data3.dependsOn !== undefined) {
                    let data21 = data3.dependsOn;
                    if (Array.isArray(data21)) {
                      const len4 = data21.length;
                      for (let i7 = 0; i7 < len4; i7++) {
                        let data22 = data21[i7];
                        if (typeof data22 === "string") {
                          if (!pattern4.test(data22)) {
                            const err61 = {
                              instancePath: instancePath + "/steps/" + i0 + "/dependsOn/" + i7,
                              schemaPath: "urn:factory:common:Id:1/pattern",
                              keyword: "pattern",
                              params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                              message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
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
                            instancePath: instancePath + "/steps/" + i0 + "/dependsOn/" + i7,
                            schemaPath: "urn:factory:common:Id:1/type",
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
                      let i8 = data21.length;
                      let j3;
                      if (i8 > 1) {
                        outer3: for (; i8--; ) {
                          for (j3 = i8; j3--; ) {
                            if (func0(data21[i8], data21[j3])) {
                              const err63 = {
                                instancePath: instancePath + "/steps/" + i0 + "/dependsOn",
                                schemaPath: "#/properties/steps/items/oneOf/3/properties/dependsOn/uniqueItems",
                                keyword: "uniqueItems",
                                params: { i: i8, j: j3 },
                                message:
                                  "must NOT have duplicate items (items ## " + j3 + " and " + i8 + " are identical)",
                              };
                              if (vErrors === null) {
                                vErrors = [err63];
                              } else {
                                vErrors.push(err63);
                              }
                              errors++;
                              break outer3;
                            }
                          }
                        }
                      }
                    } else {
                      const err64 = {
                        instancePath: instancePath + "/steps/" + i0 + "/dependsOn",
                        schemaPath: "#/properties/steps/items/oneOf/3/properties/dependsOn/type",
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
                } else {
                  const err65 = {
                    instancePath: instancePath + "/steps/" + i0,
                    schemaPath: "#/properties/steps/items/oneOf/3/type",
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
                  instancePath: instancePath + "/steps/" + i0,
                  schemaPath: "#/properties/steps/items/discriminator",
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
                instancePath: instancePath + "/steps/" + i0,
                schemaPath: "#/properties/steps/items/discriminator",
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
              instancePath: instancePath + "/steps/" + i0,
              schemaPath: "#/properties/steps/items/type",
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
      } else {
        const err69 = {
          instancePath: instancePath + "/steps",
          schemaPath: "#/properties/steps/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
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
  validate23.errors = vErrors;
  return errors === 0;
}
validate23.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateReviewedPlan = validate24;
const schema72 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:publication:ReviewedPlan:1",
  title: "ReviewedPlan",
  description:
    "An owner-reviewed plan revision: its nodes and relationships, bound by digest. Node and edge IDs are logical and stable across revisions; each edge joins two distinct nodes of the plan and the graph is acyclic (rule plan-graph in src/rules-work.ts). A lineage grant is bound to this revision and names only its nodes (rule lineage-grant-bound).",
  type: "object",
  additionalProperties: false,
  required: ["planId", "revision", "digest", "ownerReviewRef", "targetRef", "milestones", "nodes", "edges"],
  properties: {
    planId: { $ref: "urn:factory:common:Id:1" },
    revision: { $ref: "urn:factory:common:Id:1" },
    digest: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "canonical" },
    ownerReviewRef: { $ref: "urn:factory:common:Id:1" },
    targetRef: { $ref: "urn:factory:common:Id:1" },
    milestones: { type: "array", items: { $ref: "urn:factory:common:Id:1" }, uniqueItems: true },
    nodes: {
      type: "array",
      minItems: 1,
      items: {
        type: "object",
        additionalProperties: false,
        required: [
          "nodeId",
          "acceptanceCriteriaRef",
          "requirementRefs",
          "adrRefs",
          "knowledgeRefs",
          "size",
          "resourceRefs",
          "payloadDigest",
        ],
        properties: {
          nodeId: { $ref: "urn:factory:common:Id:1" },
          acceptanceCriteriaRef: { $ref: "urn:factory:common:Id:1" },
          requirementRefs: {
            type: "array",
            items: { $ref: "urn:factory:common:Id:1" },
            uniqueItems: true,
            "x-factory-set": true,
          },
          adrRefs: {
            type: "array",
            items: { $ref: "urn:factory:common:Id:1" },
            uniqueItems: true,
            "x-factory-set": true,
          },
          knowledgeRefs: {
            type: "array",
            items: { $ref: "urn:factory:common:Id:1" },
            uniqueItems: true,
            "x-factory-set": true,
          },
          size: { type: "string", pattern: "^[a-z][a-z0-9_]{0,63}$" },
          resourceRefs: {
            type: "array",
            items: { $ref: "urn:factory:common:Id:1" },
            uniqueItems: true,
            "x-factory-set": true,
          },
          payloadDigest: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "canonical" },
        },
      },
    },
    edges: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["edgeId", "fromNodeId", "toNodeId", "kind"],
        properties: {
          edgeId: { $ref: "urn:factory:common:Id:1" },
          fromNodeId: { $ref: "urn:factory:common:Id:1" },
          toNodeId: { $ref: "urn:factory:common:Id:1" },
          kind: { type: "string", pattern: "^[a-z][a-z0-9_]{0,63}$" },
        },
      },
    },
    lineageGrant: { $ref: "urn:factory:work:LineageGrant:1" },
  },
};
const pattern52 = new RegExp("^[a-z][a-z0-9_]{0,63}$", "u");
const schema89 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:work:LineageGrant:1",
  title: "LineageGrant",
  description:
    "A bounded lineage extension, approved with a plan review: it covers only the reviewed children named here, up to maximumDepth, and never resets ancestry or counts or authorizes grandchildren. In a reviewed plan it is bound to the plan's revision and nodes (rule lineage-grant-bound in src/rules-work.ts).",
  type: "object",
  additionalProperties: false,
  required: ["planRevision", "permittedChildren", "maximumDepth", "citationRef"],
  properties: {
    planRevision: { $ref: "urn:factory:common:Id:1" },
    permittedChildren: {
      type: "array",
      minItems: 1,
      items: { $ref: "urn:factory:common:Id:1" },
      uniqueItems: true,
      "x-factory-set": true,
    },
    maximumDepth: { type: "integer", minimum: 1, maximum: 9007199254740991 },
    citationRef: { $ref: "urn:factory:common:Id:1" },
  },
};
function validate25(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:work:LineageGrant:1" */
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
    if (data.planRevision === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "planRevision" },
        message: "must have required property '" + "planRevision" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.permittedChildren === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "permittedChildren" },
        message: "must have required property '" + "permittedChildren" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.maximumDepth === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "maximumDepth" },
        message: "must have required property '" + "maximumDepth" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.citationRef === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "citationRef" },
        message: "must have required property '" + "citationRef" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    for (const key0 in data) {
      if (
        !(key0 === "planRevision" || key0 === "permittedChildren" || key0 === "maximumDepth" || key0 === "citationRef")
      ) {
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
    if (data.planRevision !== undefined) {
      let data0 = data.planRevision;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
          const err5 = {
            instancePath: instancePath + "/planRevision",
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
          instancePath: instancePath + "/planRevision",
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
    if (data.permittedChildren !== undefined) {
      let data1 = data.permittedChildren;
      if (Array.isArray(data1)) {
        if (data1.length < 1) {
          const err7 = {
            instancePath: instancePath + "/permittedChildren",
            schemaPath: "#/properties/permittedChildren/minItems",
            keyword: "minItems",
            params: { limit: 1 },
            message: "must NOT have fewer than 1 items",
          };
          if (vErrors === null) {
            vErrors = [err7];
          } else {
            vErrors.push(err7);
          }
          errors++;
        }
        const len0 = data1.length;
        for (let i0 = 0; i0 < len0; i0++) {
          let data2 = data1[i0];
          if (typeof data2 === "string") {
            if (!pattern4.test(data2)) {
              const err8 = {
                instancePath: instancePath + "/permittedChildren/" + i0,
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
              instancePath: instancePath + "/permittedChildren/" + i0,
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
        let i1 = data1.length;
        let j0;
        if (i1 > 1) {
          outer0: for (; i1--; ) {
            for (j0 = i1; j0--; ) {
              if (func0(data1[i1], data1[j0])) {
                const err10 = {
                  instancePath: instancePath + "/permittedChildren",
                  schemaPath: "#/properties/permittedChildren/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i1, j: j0 },
                  message: "must NOT have duplicate items (items ## " + j0 + " and " + i1 + " are identical)",
                };
                if (vErrors === null) {
                  vErrors = [err10];
                } else {
                  vErrors.push(err10);
                }
                errors++;
                break outer0;
              }
            }
          }
        }
      } else {
        const err11 = {
          instancePath: instancePath + "/permittedChildren",
          schemaPath: "#/properties/permittedChildren/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err11];
        } else {
          vErrors.push(err11);
        }
        errors++;
      }
    }
    if (data.maximumDepth !== undefined) {
      let data3 = data.maximumDepth;
      if (!(typeof data3 == "number" && !(data3 % 1) && !isNaN(data3) && isFinite(data3))) {
        const err12 = {
          instancePath: instancePath + "/maximumDepth",
          schemaPath: "#/properties/maximumDepth/type",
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
            instancePath: instancePath + "/maximumDepth",
            schemaPath: "#/properties/maximumDepth/maximum",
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
        if (data3 < 1 || isNaN(data3)) {
          const err14 = {
            instancePath: instancePath + "/maximumDepth",
            schemaPath: "#/properties/maximumDepth/minimum",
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
    if (data.citationRef !== undefined) {
      let data4 = data.citationRef;
      if (typeof data4 === "string") {
        if (!pattern4.test(data4)) {
          const err15 = {
            instancePath: instancePath + "/citationRef",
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
          instancePath: instancePath + "/citationRef",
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
  validate25.errors = vErrors;
  return errors === 0;
}
validate25.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
function validate24(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:publication:ReviewedPlan:1" */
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
    if (data.planId === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "planId" },
        message: "must have required property '" + "planId" + "'",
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
        schemaPath: "#/required",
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
    if (data.digest === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "digest" },
        message: "must have required property '" + "digest" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.ownerReviewRef === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "ownerReviewRef" },
        message: "must have required property '" + "ownerReviewRef" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.targetRef === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "targetRef" },
        message: "must have required property '" + "targetRef" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.milestones === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "milestones" },
        message: "must have required property '" + "milestones" + "'",
      };
      if (vErrors === null) {
        vErrors = [err5];
      } else {
        vErrors.push(err5);
      }
      errors++;
    }
    if (data.nodes === undefined) {
      const err6 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "nodes" },
        message: "must have required property '" + "nodes" + "'",
      };
      if (vErrors === null) {
        vErrors = [err6];
      } else {
        vErrors.push(err6);
      }
      errors++;
    }
    if (data.edges === undefined) {
      const err7 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "edges" },
        message: "must have required property '" + "edges" + "'",
      };
      if (vErrors === null) {
        vErrors = [err7];
      } else {
        vErrors.push(err7);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!func1.call(schema72.properties, key0)) {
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
    if (data.planId !== undefined) {
      let data0 = data.planId;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
          const err9 = {
            instancePath: instancePath + "/planId",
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
          instancePath: instancePath + "/planId",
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
    if (data.revision !== undefined) {
      let data1 = data.revision;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
          const err11 = {
            instancePath: instancePath + "/revision",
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
          instancePath: instancePath + "/revision",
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
    if (data.digest !== undefined) {
      let data2 = data.digest;
      if (typeof data2 === "string") {
        if (!pattern14.test(data2)) {
          const err13 = {
            instancePath: instancePath + "/digest",
            schemaPath: "urn:factory:common:Digest:1/pattern",
            keyword: "pattern",
            params: { pattern: "^sha256:[0-9a-f]{64}$" },
            message: 'must match pattern "' + "^sha256:[0-9a-f]{64}$" + '"',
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
          instancePath: instancePath + "/digest",
          schemaPath: "urn:factory:common:Digest:1/type",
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
    if (data.ownerReviewRef !== undefined) {
      let data3 = data.ownerReviewRef;
      if (typeof data3 === "string") {
        if (!pattern4.test(data3)) {
          const err15 = {
            instancePath: instancePath + "/ownerReviewRef",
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
          instancePath: instancePath + "/ownerReviewRef",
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
      let data4 = data.targetRef;
      if (typeof data4 === "string") {
        if (!pattern4.test(data4)) {
          const err17 = {
            instancePath: instancePath + "/targetRef",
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
          instancePath: instancePath + "/targetRef",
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
    if (data.milestones !== undefined) {
      let data5 = data.milestones;
      if (Array.isArray(data5)) {
        const len0 = data5.length;
        for (let i0 = 0; i0 < len0; i0++) {
          let data6 = data5[i0];
          if (typeof data6 === "string") {
            if (!pattern4.test(data6)) {
              const err19 = {
                instancePath: instancePath + "/milestones/" + i0,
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
              instancePath: instancePath + "/milestones/" + i0,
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
        let i1 = data5.length;
        let j0;
        if (i1 > 1) {
          outer0: for (; i1--; ) {
            for (j0 = i1; j0--; ) {
              if (func0(data5[i1], data5[j0])) {
                const err21 = {
                  instancePath: instancePath + "/milestones",
                  schemaPath: "#/properties/milestones/uniqueItems",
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
          instancePath: instancePath + "/milestones",
          schemaPath: "#/properties/milestones/type",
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
    if (data.nodes !== undefined) {
      let data7 = data.nodes;
      if (Array.isArray(data7)) {
        if (data7.length < 1) {
          const err23 = {
            instancePath: instancePath + "/nodes",
            schemaPath: "#/properties/nodes/minItems",
            keyword: "minItems",
            params: { limit: 1 },
            message: "must NOT have fewer than 1 items",
          };
          if (vErrors === null) {
            vErrors = [err23];
          } else {
            vErrors.push(err23);
          }
          errors++;
        }
        const len1 = data7.length;
        for (let i2 = 0; i2 < len1; i2++) {
          let data8 = data7[i2];
          if (data8 && typeof data8 == "object" && !Array.isArray(data8)) {
            if (data8.nodeId === undefined) {
              const err24 = {
                instancePath: instancePath + "/nodes/" + i2,
                schemaPath: "#/properties/nodes/items/required",
                keyword: "required",
                params: { missingProperty: "nodeId" },
                message: "must have required property '" + "nodeId" + "'",
              };
              if (vErrors === null) {
                vErrors = [err24];
              } else {
                vErrors.push(err24);
              }
              errors++;
            }
            if (data8.acceptanceCriteriaRef === undefined) {
              const err25 = {
                instancePath: instancePath + "/nodes/" + i2,
                schemaPath: "#/properties/nodes/items/required",
                keyword: "required",
                params: { missingProperty: "acceptanceCriteriaRef" },
                message: "must have required property '" + "acceptanceCriteriaRef" + "'",
              };
              if (vErrors === null) {
                vErrors = [err25];
              } else {
                vErrors.push(err25);
              }
              errors++;
            }
            if (data8.requirementRefs === undefined) {
              const err26 = {
                instancePath: instancePath + "/nodes/" + i2,
                schemaPath: "#/properties/nodes/items/required",
                keyword: "required",
                params: { missingProperty: "requirementRefs" },
                message: "must have required property '" + "requirementRefs" + "'",
              };
              if (vErrors === null) {
                vErrors = [err26];
              } else {
                vErrors.push(err26);
              }
              errors++;
            }
            if (data8.adrRefs === undefined) {
              const err27 = {
                instancePath: instancePath + "/nodes/" + i2,
                schemaPath: "#/properties/nodes/items/required",
                keyword: "required",
                params: { missingProperty: "adrRefs" },
                message: "must have required property '" + "adrRefs" + "'",
              };
              if (vErrors === null) {
                vErrors = [err27];
              } else {
                vErrors.push(err27);
              }
              errors++;
            }
            if (data8.knowledgeRefs === undefined) {
              const err28 = {
                instancePath: instancePath + "/nodes/" + i2,
                schemaPath: "#/properties/nodes/items/required",
                keyword: "required",
                params: { missingProperty: "knowledgeRefs" },
                message: "must have required property '" + "knowledgeRefs" + "'",
              };
              if (vErrors === null) {
                vErrors = [err28];
              } else {
                vErrors.push(err28);
              }
              errors++;
            }
            if (data8.size === undefined) {
              const err29 = {
                instancePath: instancePath + "/nodes/" + i2,
                schemaPath: "#/properties/nodes/items/required",
                keyword: "required",
                params: { missingProperty: "size" },
                message: "must have required property '" + "size" + "'",
              };
              if (vErrors === null) {
                vErrors = [err29];
              } else {
                vErrors.push(err29);
              }
              errors++;
            }
            if (data8.resourceRefs === undefined) {
              const err30 = {
                instancePath: instancePath + "/nodes/" + i2,
                schemaPath: "#/properties/nodes/items/required",
                keyword: "required",
                params: { missingProperty: "resourceRefs" },
                message: "must have required property '" + "resourceRefs" + "'",
              };
              if (vErrors === null) {
                vErrors = [err30];
              } else {
                vErrors.push(err30);
              }
              errors++;
            }
            if (data8.payloadDigest === undefined) {
              const err31 = {
                instancePath: instancePath + "/nodes/" + i2,
                schemaPath: "#/properties/nodes/items/required",
                keyword: "required",
                params: { missingProperty: "payloadDigest" },
                message: "must have required property '" + "payloadDigest" + "'",
              };
              if (vErrors === null) {
                vErrors = [err31];
              } else {
                vErrors.push(err31);
              }
              errors++;
            }
            for (const key1 in data8) {
              if (
                !(
                  key1 === "nodeId" ||
                  key1 === "acceptanceCriteriaRef" ||
                  key1 === "requirementRefs" ||
                  key1 === "adrRefs" ||
                  key1 === "knowledgeRefs" ||
                  key1 === "size" ||
                  key1 === "resourceRefs" ||
                  key1 === "payloadDigest"
                )
              ) {
                const err32 = {
                  instancePath: instancePath + "/nodes/" + i2,
                  schemaPath: "#/properties/nodes/items/additionalProperties",
                  keyword: "additionalProperties",
                  params: { additionalProperty: key1 },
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
            if (data8.nodeId !== undefined) {
              let data9 = data8.nodeId;
              if (typeof data9 === "string") {
                if (!pattern4.test(data9)) {
                  const err33 = {
                    instancePath: instancePath + "/nodes/" + i2 + "/nodeId",
                    schemaPath: "urn:factory:common:Id:1/pattern",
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
                  instancePath: instancePath + "/nodes/" + i2 + "/nodeId",
                  schemaPath: "urn:factory:common:Id:1/type",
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
            if (data8.acceptanceCriteriaRef !== undefined) {
              let data10 = data8.acceptanceCriteriaRef;
              if (typeof data10 === "string") {
                if (!pattern4.test(data10)) {
                  const err35 = {
                    instancePath: instancePath + "/nodes/" + i2 + "/acceptanceCriteriaRef",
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
                  instancePath: instancePath + "/nodes/" + i2 + "/acceptanceCriteriaRef",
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
            if (data8.requirementRefs !== undefined) {
              let data11 = data8.requirementRefs;
              if (Array.isArray(data11)) {
                const len2 = data11.length;
                for (let i3 = 0; i3 < len2; i3++) {
                  let data12 = data11[i3];
                  if (typeof data12 === "string") {
                    if (!pattern4.test(data12)) {
                      const err37 = {
                        instancePath: instancePath + "/nodes/" + i2 + "/requirementRefs/" + i3,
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
                      instancePath: instancePath + "/nodes/" + i2 + "/requirementRefs/" + i3,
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
                let i4 = data11.length;
                let j1;
                if (i4 > 1) {
                  outer1: for (; i4--; ) {
                    for (j1 = i4; j1--; ) {
                      if (func0(data11[i4], data11[j1])) {
                        const err39 = {
                          instancePath: instancePath + "/nodes/" + i2 + "/requirementRefs",
                          schemaPath: "#/properties/nodes/items/properties/requirementRefs/uniqueItems",
                          keyword: "uniqueItems",
                          params: { i: i4, j: j1 },
                          message: "must NOT have duplicate items (items ## " + j1 + " and " + i4 + " are identical)",
                        };
                        if (vErrors === null) {
                          vErrors = [err39];
                        } else {
                          vErrors.push(err39);
                        }
                        errors++;
                        break outer1;
                      }
                    }
                  }
                }
              } else {
                const err40 = {
                  instancePath: instancePath + "/nodes/" + i2 + "/requirementRefs",
                  schemaPath: "#/properties/nodes/items/properties/requirementRefs/type",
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
            if (data8.adrRefs !== undefined) {
              let data13 = data8.adrRefs;
              if (Array.isArray(data13)) {
                const len3 = data13.length;
                for (let i5 = 0; i5 < len3; i5++) {
                  let data14 = data13[i5];
                  if (typeof data14 === "string") {
                    if (!pattern4.test(data14)) {
                      const err41 = {
                        instancePath: instancePath + "/nodes/" + i2 + "/adrRefs/" + i5,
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
                      instancePath: instancePath + "/nodes/" + i2 + "/adrRefs/" + i5,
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
                let i6 = data13.length;
                let j2;
                if (i6 > 1) {
                  outer2: for (; i6--; ) {
                    for (j2 = i6; j2--; ) {
                      if (func0(data13[i6], data13[j2])) {
                        const err43 = {
                          instancePath: instancePath + "/nodes/" + i2 + "/adrRefs",
                          schemaPath: "#/properties/nodes/items/properties/adrRefs/uniqueItems",
                          keyword: "uniqueItems",
                          params: { i: i6, j: j2 },
                          message: "must NOT have duplicate items (items ## " + j2 + " and " + i6 + " are identical)",
                        };
                        if (vErrors === null) {
                          vErrors = [err43];
                        } else {
                          vErrors.push(err43);
                        }
                        errors++;
                        break outer2;
                      }
                    }
                  }
                }
              } else {
                const err44 = {
                  instancePath: instancePath + "/nodes/" + i2 + "/adrRefs",
                  schemaPath: "#/properties/nodes/items/properties/adrRefs/type",
                  keyword: "type",
                  params: { type: "array" },
                  message: "must be array",
                };
                if (vErrors === null) {
                  vErrors = [err44];
                } else {
                  vErrors.push(err44);
                }
                errors++;
              }
            }
            if (data8.knowledgeRefs !== undefined) {
              let data15 = data8.knowledgeRefs;
              if (Array.isArray(data15)) {
                const len4 = data15.length;
                for (let i7 = 0; i7 < len4; i7++) {
                  let data16 = data15[i7];
                  if (typeof data16 === "string") {
                    if (!pattern4.test(data16)) {
                      const err45 = {
                        instancePath: instancePath + "/nodes/" + i2 + "/knowledgeRefs/" + i7,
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
                      instancePath: instancePath + "/nodes/" + i2 + "/knowledgeRefs/" + i7,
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
                let i8 = data15.length;
                let j3;
                if (i8 > 1) {
                  outer3: for (; i8--; ) {
                    for (j3 = i8; j3--; ) {
                      if (func0(data15[i8], data15[j3])) {
                        const err47 = {
                          instancePath: instancePath + "/nodes/" + i2 + "/knowledgeRefs",
                          schemaPath: "#/properties/nodes/items/properties/knowledgeRefs/uniqueItems",
                          keyword: "uniqueItems",
                          params: { i: i8, j: j3 },
                          message: "must NOT have duplicate items (items ## " + j3 + " and " + i8 + " are identical)",
                        };
                        if (vErrors === null) {
                          vErrors = [err47];
                        } else {
                          vErrors.push(err47);
                        }
                        errors++;
                        break outer3;
                      }
                    }
                  }
                }
              } else {
                const err48 = {
                  instancePath: instancePath + "/nodes/" + i2 + "/knowledgeRefs",
                  schemaPath: "#/properties/nodes/items/properties/knowledgeRefs/type",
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
            if (data8.size !== undefined) {
              let data17 = data8.size;
              if (typeof data17 === "string") {
                if (!pattern52.test(data17)) {
                  const err49 = {
                    instancePath: instancePath + "/nodes/" + i2 + "/size",
                    schemaPath: "#/properties/nodes/items/properties/size/pattern",
                    keyword: "pattern",
                    params: { pattern: "^[a-z][a-z0-9_]{0,63}$" },
                    message: 'must match pattern "' + "^[a-z][a-z0-9_]{0,63}$" + '"',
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
                  instancePath: instancePath + "/nodes/" + i2 + "/size",
                  schemaPath: "#/properties/nodes/items/properties/size/type",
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
            if (data8.resourceRefs !== undefined) {
              let data18 = data8.resourceRefs;
              if (Array.isArray(data18)) {
                const len5 = data18.length;
                for (let i9 = 0; i9 < len5; i9++) {
                  let data19 = data18[i9];
                  if (typeof data19 === "string") {
                    if (!pattern4.test(data19)) {
                      const err51 = {
                        instancePath: instancePath + "/nodes/" + i2 + "/resourceRefs/" + i9,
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
                      instancePath: instancePath + "/nodes/" + i2 + "/resourceRefs/" + i9,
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
                let i10 = data18.length;
                let j4;
                if (i10 > 1) {
                  outer4: for (; i10--; ) {
                    for (j4 = i10; j4--; ) {
                      if (func0(data18[i10], data18[j4])) {
                        const err53 = {
                          instancePath: instancePath + "/nodes/" + i2 + "/resourceRefs",
                          schemaPath: "#/properties/nodes/items/properties/resourceRefs/uniqueItems",
                          keyword: "uniqueItems",
                          params: { i: i10, j: j4 },
                          message: "must NOT have duplicate items (items ## " + j4 + " and " + i10 + " are identical)",
                        };
                        if (vErrors === null) {
                          vErrors = [err53];
                        } else {
                          vErrors.push(err53);
                        }
                        errors++;
                        break outer4;
                      }
                    }
                  }
                }
              } else {
                const err54 = {
                  instancePath: instancePath + "/nodes/" + i2 + "/resourceRefs",
                  schemaPath: "#/properties/nodes/items/properties/resourceRefs/type",
                  keyword: "type",
                  params: { type: "array" },
                  message: "must be array",
                };
                if (vErrors === null) {
                  vErrors = [err54];
                } else {
                  vErrors.push(err54);
                }
                errors++;
              }
            }
            if (data8.payloadDigest !== undefined) {
              let data20 = data8.payloadDigest;
              if (typeof data20 === "string") {
                if (!pattern14.test(data20)) {
                  const err55 = {
                    instancePath: instancePath + "/nodes/" + i2 + "/payloadDigest",
                    schemaPath: "urn:factory:common:Digest:1/pattern",
                    keyword: "pattern",
                    params: { pattern: "^sha256:[0-9a-f]{64}$" },
                    message: 'must match pattern "' + "^sha256:[0-9a-f]{64}$" + '"',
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
                  instancePath: instancePath + "/nodes/" + i2 + "/payloadDigest",
                  schemaPath: "urn:factory:common:Digest:1/type",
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
          } else {
            const err57 = {
              instancePath: instancePath + "/nodes/" + i2,
              schemaPath: "#/properties/nodes/items/type",
              keyword: "type",
              params: { type: "object" },
              message: "must be object",
            };
            if (vErrors === null) {
              vErrors = [err57];
            } else {
              vErrors.push(err57);
            }
            errors++;
          }
        }
      } else {
        const err58 = {
          instancePath: instancePath + "/nodes",
          schemaPath: "#/properties/nodes/type",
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
    if (data.edges !== undefined) {
      let data21 = data.edges;
      if (Array.isArray(data21)) {
        const len6 = data21.length;
        for (let i11 = 0; i11 < len6; i11++) {
          let data22 = data21[i11];
          if (data22 && typeof data22 == "object" && !Array.isArray(data22)) {
            if (data22.edgeId === undefined) {
              const err59 = {
                instancePath: instancePath + "/edges/" + i11,
                schemaPath: "#/properties/edges/items/required",
                keyword: "required",
                params: { missingProperty: "edgeId" },
                message: "must have required property '" + "edgeId" + "'",
              };
              if (vErrors === null) {
                vErrors = [err59];
              } else {
                vErrors.push(err59);
              }
              errors++;
            }
            if (data22.fromNodeId === undefined) {
              const err60 = {
                instancePath: instancePath + "/edges/" + i11,
                schemaPath: "#/properties/edges/items/required",
                keyword: "required",
                params: { missingProperty: "fromNodeId" },
                message: "must have required property '" + "fromNodeId" + "'",
              };
              if (vErrors === null) {
                vErrors = [err60];
              } else {
                vErrors.push(err60);
              }
              errors++;
            }
            if (data22.toNodeId === undefined) {
              const err61 = {
                instancePath: instancePath + "/edges/" + i11,
                schemaPath: "#/properties/edges/items/required",
                keyword: "required",
                params: { missingProperty: "toNodeId" },
                message: "must have required property '" + "toNodeId" + "'",
              };
              if (vErrors === null) {
                vErrors = [err61];
              } else {
                vErrors.push(err61);
              }
              errors++;
            }
            if (data22.kind === undefined) {
              const err62 = {
                instancePath: instancePath + "/edges/" + i11,
                schemaPath: "#/properties/edges/items/required",
                keyword: "required",
                params: { missingProperty: "kind" },
                message: "must have required property '" + "kind" + "'",
              };
              if (vErrors === null) {
                vErrors = [err62];
              } else {
                vErrors.push(err62);
              }
              errors++;
            }
            for (const key2 in data22) {
              if (!(key2 === "edgeId" || key2 === "fromNodeId" || key2 === "toNodeId" || key2 === "kind")) {
                const err63 = {
                  instancePath: instancePath + "/edges/" + i11,
                  schemaPath: "#/properties/edges/items/additionalProperties",
                  keyword: "additionalProperties",
                  params: { additionalProperty: key2 },
                  message: "must NOT have additional properties",
                };
                if (vErrors === null) {
                  vErrors = [err63];
                } else {
                  vErrors.push(err63);
                }
                errors++;
              }
            }
            if (data22.edgeId !== undefined) {
              let data23 = data22.edgeId;
              if (typeof data23 === "string") {
                if (!pattern4.test(data23)) {
                  const err64 = {
                    instancePath: instancePath + "/edges/" + i11 + "/edgeId",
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
                  instancePath: instancePath + "/edges/" + i11 + "/edgeId",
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
            if (data22.fromNodeId !== undefined) {
              let data24 = data22.fromNodeId;
              if (typeof data24 === "string") {
                if (!pattern4.test(data24)) {
                  const err66 = {
                    instancePath: instancePath + "/edges/" + i11 + "/fromNodeId",
                    schemaPath: "urn:factory:common:Id:1/pattern",
                    keyword: "pattern",
                    params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                    message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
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
                  instancePath: instancePath + "/edges/" + i11 + "/fromNodeId",
                  schemaPath: "urn:factory:common:Id:1/type",
                  keyword: "type",
                  params: { type: "string" },
                  message: "must be string",
                };
                if (vErrors === null) {
                  vErrors = [err67];
                } else {
                  vErrors.push(err67);
                }
                errors++;
              }
            }
            if (data22.toNodeId !== undefined) {
              let data25 = data22.toNodeId;
              if (typeof data25 === "string") {
                if (!pattern4.test(data25)) {
                  const err68 = {
                    instancePath: instancePath + "/edges/" + i11 + "/toNodeId",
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
                  instancePath: instancePath + "/edges/" + i11 + "/toNodeId",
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
            if (data22.kind !== undefined) {
              let data26 = data22.kind;
              if (typeof data26 === "string") {
                if (!pattern52.test(data26)) {
                  const err70 = {
                    instancePath: instancePath + "/edges/" + i11 + "/kind",
                    schemaPath: "#/properties/edges/items/properties/kind/pattern",
                    keyword: "pattern",
                    params: { pattern: "^[a-z][a-z0-9_]{0,63}$" },
                    message: 'must match pattern "' + "^[a-z][a-z0-9_]{0,63}$" + '"',
                  };
                  if (vErrors === null) {
                    vErrors = [err70];
                  } else {
                    vErrors.push(err70);
                  }
                  errors++;
                }
              } else {
                const err71 = {
                  instancePath: instancePath + "/edges/" + i11 + "/kind",
                  schemaPath: "#/properties/edges/items/properties/kind/type",
                  keyword: "type",
                  params: { type: "string" },
                  message: "must be string",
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
              instancePath: instancePath + "/edges/" + i11,
              schemaPath: "#/properties/edges/items/type",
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
          instancePath: instancePath + "/edges",
          schemaPath: "#/properties/edges/type",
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
    if (data.lineageGrant !== undefined) {
      if (
        !validate25(data.lineageGrant, {
          instancePath: instancePath + "/lineageGrant",
          parentData: data,
          parentDataProperty: "lineageGrant",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate25.errors : vErrors.concat(validate25.errors);
        errors = vErrors.length;
      }
    }
  } else {
    const err74 = {
      instancePath,
      schemaPath: "#/type",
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
  validate24.errors = vErrors;
  return errors === 0;
}
validate24.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateReviewedPlanRef = validate27;
const schema93 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:publication:ReviewedPlanRef:1",
  title: "ReviewedPlanRef",
  $comment:
    "lifecycle: draft. The design names this shape without fields; the owning feature sets the final fields before it moves to published.",
  description: "The input of publication.plan.v1: one reviewed plan revision, bound by its digest.",
  type: "object",
  additionalProperties: false,
  required: ["planId", "revision", "digest"],
  properties: {
    planId: { $ref: "urn:factory:common:Id:1" },
    revision: { $ref: "urn:factory:common:Id:1" },
    digest: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "canonical" },
  },
};
function validate27(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:publication:ReviewedPlanRef:1" */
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
    if (data.planId === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "planId" },
        message: "must have required property '" + "planId" + "'",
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
        schemaPath: "#/required",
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
    if (data.digest === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "digest" },
        message: "must have required property '" + "digest" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "planId" || key0 === "revision" || key0 === "digest")) {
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
    if (data.planId !== undefined) {
      let data0 = data.planId;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
          const err4 = {
            instancePath: instancePath + "/planId",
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
          instancePath: instancePath + "/planId",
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
    if (data.revision !== undefined) {
      let data1 = data.revision;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
          const err6 = {
            instancePath: instancePath + "/revision",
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
          instancePath: instancePath + "/revision",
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
    if (data.digest !== undefined) {
      let data2 = data.digest;
      if (typeof data2 === "string") {
        if (!pattern14.test(data2)) {
          const err8 = {
            instancePath: instancePath + "/digest",
            schemaPath: "urn:factory:common:Digest:1/pattern",
            keyword: "pattern",
            params: { pattern: "^sha256:[0-9a-f]{64}$" },
            message: 'must match pattern "' + "^sha256:[0-9a-f]{64}$" + '"',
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
          instancePath: instancePath + "/digest",
          schemaPath: "urn:factory:common:Digest:1/type",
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
  validate27.errors = vErrors;
  return errors === 0;
}
validate27.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
