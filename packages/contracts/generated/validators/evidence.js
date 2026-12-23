import * as req0__ns from "ajv/dist/runtime/ucs2length.js";

const req0 = req0__ns.default ?? req0__ns;

import * as req1__ns from "../../src/formats.ts";

const req1 = req1__ns.default ?? req1__ns;

import * as req2__ns from "ajv/dist/runtime/equal.js";

const req2 = req2__ns.default ?? req2__ns;
("use strict");
export const validateCitation = validate20;
const schema31 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:evidence:Citation:1",
  title: "Citation",
  description:
    "An immutable verbatim text record captured before interpretation: an owner message from an authenticated owner channel (owner_verbatim), or third-party and pasted text (quoted_third_party). textDigest is the SHA-256 digest of the UTF-8 bytes of text, which carries no NUL character.",
  type: "object",
  additionalProperties: false,
  required: [
    "citationId",
    "projectId",
    "kind",
    "channel",
    "text",
    "textDigest",
    "receivedAt",
    "actor",
    "labels",
    "provenanceRef",
  ],
  properties: {
    citationId: { $ref: "urn:factory:common:Id:1" },
    projectId: {
      description: "The project the citation belongs to, or the reserved _instance tenant for machine-scope citations.",
      type: "string",
      pattern: "^(_instance|[A-Za-z0-9][A-Za-z0-9._:~-]{0,127})$",
    },
    kind: { type: "string", enum: ["owner_verbatim", "quoted_third_party"] },
    channel: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
    text: { type: "string", minLength: 1, pattern: "^[^\\u0000]+$" },
    textDigest: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "bytes" },
    itemId: { $ref: "urn:factory:common:ItemId:1" },
    commandId: { $ref: "urn:factory:common:CommandId:1" },
    quotedIn: { $ref: "urn:factory:common:Id:1" },
    receivedAt: { $ref: "urn:factory:common:Instant:1" },
    actor: { $ref: "urn:factory:common:ActorRef:1" },
    labels: { $ref: "urn:factory:common:Labels:1" },
    provenanceRef: { $ref: "urn:factory:common:Id:1" },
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
const schema34 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:ItemId:1",
  title: "ItemId",
  description: "A work item (kernel ItemId).",
  type: "string",
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
  "x-factory-brand": "ItemId",
};
const schema35 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:CommandId:1",
  title: "CommandId",
  description: "A command's identity (kernel CommandId).",
  type: "string",
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
  "x-factory-brand": "CommandId",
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
const func1 = Object.prototype.hasOwnProperty;
const func2 = req0.default;
const pattern4 = new RegExp("^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$", "u");
const pattern5 = new RegExp("^(_instance|[A-Za-z0-9][A-Za-z0-9._:~-]{0,127})$", "u");
const pattern6 = new RegExp("^[a-z][a-z0-9_-]{0,63}$", "u");
const pattern7 = new RegExp("^[^\\u0000]+$", "u");
const pattern8 = new RegExp("^sha256:[0-9a-f]{64}$", "u");
const pattern12 = new RegExp("^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$", "u");
const formats0 = req1["date-time"];
const schema38 = {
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
function validate21(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:common:ActorRef:1" */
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
          params: { allowedValues: schema38.properties.kind.enum },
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
  validate21.errors = vErrors;
  return errors === 0;
}
validate21.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
const schema43 = {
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
const func0 = req2.default;
function validate23(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:common:Labels:1" */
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
  validate23.errors = vErrors;
  return errors === 0;
}
validate23.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
function validate20(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:evidence:Citation:1" */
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
    if (data.citationId === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "citationId" },
        message: "must have required property '" + "citationId" + "'",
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
    if (data.channel === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "channel" },
        message: "must have required property '" + "channel" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.text === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "text" },
        message: "must have required property '" + "text" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.textDigest === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "textDigest" },
        message: "must have required property '" + "textDigest" + "'",
      };
      if (vErrors === null) {
        vErrors = [err5];
      } else {
        vErrors.push(err5);
      }
      errors++;
    }
    if (data.receivedAt === undefined) {
      const err6 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "receivedAt" },
        message: "must have required property '" + "receivedAt" + "'",
      };
      if (vErrors === null) {
        vErrors = [err6];
      } else {
        vErrors.push(err6);
      }
      errors++;
    }
    if (data.actor === undefined) {
      const err7 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "actor" },
        message: "must have required property '" + "actor" + "'",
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
    if (data.provenanceRef === undefined) {
      const err9 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "provenanceRef" },
        message: "must have required property '" + "provenanceRef" + "'",
      };
      if (vErrors === null) {
        vErrors = [err9];
      } else {
        vErrors.push(err9);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!func1.call(schema31.properties, key0)) {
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
    if (data.citationId !== undefined) {
      let data0 = data.citationId;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
          const err11 = {
            instancePath: instancePath + "/citationId",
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
          instancePath: instancePath + "/citationId",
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
    if (data.projectId !== undefined) {
      let data1 = data.projectId;
      if (typeof data1 === "string") {
        if (!pattern5.test(data1)) {
          const err13 = {
            instancePath: instancePath + "/projectId",
            schemaPath: "#/properties/projectId/pattern",
            keyword: "pattern",
            params: { pattern: "^(_instance|[A-Za-z0-9][A-Za-z0-9._:~-]{0,127})$" },
            message: 'must match pattern "' + "^(_instance|[A-Za-z0-9][A-Za-z0-9._:~-]{0,127})$" + '"',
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
          instancePath: instancePath + "/projectId",
          schemaPath: "#/properties/projectId/type",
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
    if (data.kind !== undefined) {
      let data2 = data.kind;
      if (typeof data2 !== "string") {
        const err15 = {
          instancePath: instancePath + "/kind",
          schemaPath: "#/properties/kind/type",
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
      if (!(data2 === "owner_verbatim" || data2 === "quoted_third_party")) {
        const err16 = {
          instancePath: instancePath + "/kind",
          schemaPath: "#/properties/kind/enum",
          keyword: "enum",
          params: { allowedValues: schema31.properties.kind.enum },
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
    if (data.channel !== undefined) {
      let data3 = data.channel;
      if (typeof data3 === "string") {
        if (!pattern6.test(data3)) {
          const err17 = {
            instancePath: instancePath + "/channel",
            schemaPath: "#/properties/channel/pattern",
            keyword: "pattern",
            params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
            message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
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
          instancePath: instancePath + "/channel",
          schemaPath: "#/properties/channel/type",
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
    if (data.text !== undefined) {
      let data4 = data.text;
      if (typeof data4 === "string") {
        if (func2(data4) < 1) {
          const err19 = {
            instancePath: instancePath + "/text",
            schemaPath: "#/properties/text/minLength",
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
        if (!pattern7.test(data4)) {
          const err20 = {
            instancePath: instancePath + "/text",
            schemaPath: "#/properties/text/pattern",
            keyword: "pattern",
            params: { pattern: "^[^\\u0000]+$" },
            message: 'must match pattern "' + "^[^\\u0000]+$" + '"',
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
          instancePath: instancePath + "/text",
          schemaPath: "#/properties/text/type",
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
    if (data.textDigest !== undefined) {
      let data5 = data.textDigest;
      if (typeof data5 === "string") {
        if (!pattern8.test(data5)) {
          const err22 = {
            instancePath: instancePath + "/textDigest",
            schemaPath: "urn:factory:common:Digest:1/pattern",
            keyword: "pattern",
            params: { pattern: "^sha256:[0-9a-f]{64}$" },
            message: 'must match pattern "' + "^sha256:[0-9a-f]{64}$" + '"',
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
          instancePath: instancePath + "/textDigest",
          schemaPath: "urn:factory:common:Digest:1/type",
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
    if (data.itemId !== undefined) {
      let data6 = data.itemId;
      if (typeof data6 === "string") {
        if (!pattern4.test(data6)) {
          const err24 = {
            instancePath: instancePath + "/itemId",
            schemaPath: "urn:factory:common:ItemId:1/pattern",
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
          instancePath: instancePath + "/itemId",
          schemaPath: "urn:factory:common:ItemId:1/type",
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
    if (data.commandId !== undefined) {
      let data7 = data.commandId;
      if (typeof data7 === "string") {
        if (!pattern4.test(data7)) {
          const err26 = {
            instancePath: instancePath + "/commandId",
            schemaPath: "urn:factory:common:CommandId:1/pattern",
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
          instancePath: instancePath + "/commandId",
          schemaPath: "urn:factory:common:CommandId:1/type",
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
    if (data.quotedIn !== undefined) {
      let data8 = data.quotedIn;
      if (typeof data8 === "string") {
        if (!pattern4.test(data8)) {
          const err28 = {
            instancePath: instancePath + "/quotedIn",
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
          instancePath: instancePath + "/quotedIn",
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
    if (data.receivedAt !== undefined) {
      let data9 = data.receivedAt;
      if (typeof data9 === "string") {
        if (!pattern12.test(data9)) {
          const err30 = {
            instancePath: instancePath + "/receivedAt",
            schemaPath: "urn:factory:common:Instant:1/pattern",
            keyword: "pattern",
            params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
            message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err30];
          } else {
            vErrors.push(err30);
          }
          errors++;
        }
        if (!formats0(data9)) {
          const err31 = {
            instancePath: instancePath + "/receivedAt",
            schemaPath: "urn:factory:common:Instant:1/format",
            keyword: "format",
            params: { format: "date-time" },
            message: 'must match format "' + "date-time" + '"',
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
          instancePath: instancePath + "/receivedAt",
          schemaPath: "urn:factory:common:Instant:1/type",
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
    if (data.actor !== undefined) {
      if (
        !validate21(data.actor, {
          instancePath: instancePath + "/actor",
          parentData: data,
          parentDataProperty: "actor",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate21.errors : vErrors.concat(validate21.errors);
        errors = vErrors.length;
      }
    }
    if (data.labels !== undefined) {
      if (
        !validate23(data.labels, {
          instancePath: instancePath + "/labels",
          parentData: data,
          parentDataProperty: "labels",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate23.errors : vErrors.concat(validate23.errors);
        errors = vErrors.length;
      }
    }
    if (data.provenanceRef !== undefined) {
      let data12 = data.provenanceRef;
      if (typeof data12 === "string") {
        if (!pattern4.test(data12)) {
          const err33 = {
            instancePath: instancePath + "/provenanceRef",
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
          instancePath: instancePath + "/provenanceRef",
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
  validate20.errors = vErrors;
  return errors === 0;
}
validate20.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateEntryStanding = validate25;
const schema47 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:evidence:EntryStanding:1",
  title: "EntryStanding",
  description:
    "The derived standing of a recorded non-fact ledger entry after folding its birth basis and later follow-ups.",
  type: "string",
  enum: [
    "unverified",
    "reported",
    "verified",
    "user_confirmed",
    "pending",
    "accepted",
    "rejected",
    "refuted",
    "superseded",
  ],
};
function validate25(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:evidence:EntryStanding:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate25.evaluated;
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
      data === "unverified" ||
      data === "reported" ||
      data === "verified" ||
      data === "user_confirmed" ||
      data === "pending" ||
      data === "accepted" ||
      data === "rejected" ||
      data === "refuted" ||
      data === "superseded"
    )
  ) {
    const err1 = {
      instancePath,
      schemaPath: "#/enum",
      keyword: "enum",
      params: { allowedValues: schema47.enum },
      message: "must be equal to one of the allowed values",
    };
    if (vErrors === null) {
      vErrors = [err1];
    } else {
      vErrors.push(err1);
    }
    errors++;
  }
  validate25.errors = vErrors;
  return errors === 0;
}
validate25.evaluated = { dynamicProps: false, dynamicItems: false };
export const validateEvidenceAcceptance = validate26;
const schema48 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:evidence:EvidenceAcceptance:1",
  title: "EvidenceAcceptance",
  description:
    "The answer to submitting an observation, one of the evidence submission machine's answer states. Only committed satisfies a transition that needs durable evidence. buffered is provisional until ingest admits it; unavailable is never silently treated as complete; conflict (changed bytes under the same identity) goes to reconciliation. rejected arises only later, at ingest, so it is not an answer.",
  type: "object",
  discriminator: { propertyName: "variant" },
  oneOf: [
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "evidenceId", "committedAt", "factRef"],
      properties: {
        variant: { const: "committed" },
        evidenceId: { $ref: "urn:factory:common:Id:1" },
        committedAt: { $ref: "urn:factory:common:Instant:1" },
        factRef: { $ref: "urn:factory:common:Id:1" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "evidenceId", "journalReceiptRef"],
      properties: {
        variant: { const: "buffered" },
        evidenceId: { $ref: "urn:factory:common:Id:1" },
        journalReceiptRef: { $ref: "urn:factory:common:Id:1" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "evidenceId", "reasonCode"],
      properties: {
        variant: { const: "unavailable" },
        evidenceId: { $ref: "urn:factory:common:Id:1" },
        reasonCode: { type: "string", enum: ["journal_full", "journal_failing"] },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "evidenceId", "reconciliationRef"],
      properties: {
        variant: { const: "conflict" },
        evidenceId: { $ref: "urn:factory:common:Id:1" },
        reconciliationRef: { $ref: "urn:factory:common:Id:1" },
      },
    },
  ],
};
function validate26(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:evidence:EvidenceAcceptance:1" */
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
    const tag0 = data.variant;
    if (typeof tag0 == "string") {
      if (tag0 === "committed") {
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
          if (data.evidenceId === undefined) {
            const err1 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "evidenceId" },
              message: "must have required property '" + "evidenceId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err1];
            } else {
              vErrors.push(err1);
            }
            errors++;
          }
          if (data.committedAt === undefined) {
            const err2 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "committedAt" },
              message: "must have required property '" + "committedAt" + "'",
            };
            if (vErrors === null) {
              vErrors = [err2];
            } else {
              vErrors.push(err2);
            }
            errors++;
          }
          if (data.factRef === undefined) {
            const err3 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "factRef" },
              message: "must have required property '" + "factRef" + "'",
            };
            if (vErrors === null) {
              vErrors = [err3];
            } else {
              vErrors.push(err3);
            }
            errors++;
          }
          for (const key0 in data) {
            if (!(key0 === "variant" || key0 === "evidenceId" || key0 === "committedAt" || key0 === "factRef")) {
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
            if ("committed" !== data.variant) {
              const err5 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/0/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "committed" },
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
          if (data.evidenceId !== undefined) {
            let data1 = data.evidenceId;
            if (typeof data1 === "string") {
              if (!pattern4.test(data1)) {
                const err6 = {
                  instancePath: instancePath + "/evidenceId",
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
                instancePath: instancePath + "/evidenceId",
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
          if (data.committedAt !== undefined) {
            let data2 = data.committedAt;
            if (typeof data2 === "string") {
              if (!pattern12.test(data2)) {
                const err8 = {
                  instancePath: instancePath + "/committedAt",
                  schemaPath: "urn:factory:common:Instant:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
                  message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err8];
                } else {
                  vErrors.push(err8);
                }
                errors++;
              }
              if (!formats0(data2)) {
                const err9 = {
                  instancePath: instancePath + "/committedAt",
                  schemaPath: "urn:factory:common:Instant:1/format",
                  keyword: "format",
                  params: { format: "date-time" },
                  message: 'must match format "' + "date-time" + '"',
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
                instancePath: instancePath + "/committedAt",
                schemaPath: "urn:factory:common:Instant:1/type",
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
          if (data.factRef !== undefined) {
            let data3 = data.factRef;
            if (typeof data3 === "string") {
              if (!pattern4.test(data3)) {
                const err11 = {
                  instancePath: instancePath + "/factRef",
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
                instancePath: instancePath + "/factRef",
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
      } else if (tag0 === "buffered") {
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
          if (data.evidenceId === undefined) {
            const err15 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "evidenceId" },
              message: "must have required property '" + "evidenceId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err15];
            } else {
              vErrors.push(err15);
            }
            errors++;
          }
          if (data.journalReceiptRef === undefined) {
            const err16 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "journalReceiptRef" },
              message: "must have required property '" + "journalReceiptRef" + "'",
            };
            if (vErrors === null) {
              vErrors = [err16];
            } else {
              vErrors.push(err16);
            }
            errors++;
          }
          for (const key1 in data) {
            if (!(key1 === "variant" || key1 === "evidenceId" || key1 === "journalReceiptRef")) {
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
            if ("buffered" !== data.variant) {
              const err18 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/1/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "buffered" },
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
          if (data.evidenceId !== undefined) {
            let data5 = data.evidenceId;
            if (typeof data5 === "string") {
              if (!pattern4.test(data5)) {
                const err19 = {
                  instancePath: instancePath + "/evidenceId",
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
                instancePath: instancePath + "/evidenceId",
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
          if (data.journalReceiptRef !== undefined) {
            let data6 = data.journalReceiptRef;
            if (typeof data6 === "string") {
              if (!pattern4.test(data6)) {
                const err21 = {
                  instancePath: instancePath + "/journalReceiptRef",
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
                instancePath: instancePath + "/journalReceiptRef",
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
            schemaPath: "#/oneOf/1/type",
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
      } else if (tag0 === "unavailable") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.variant === undefined) {
            const err24 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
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
          if (data.evidenceId === undefined) {
            const err25 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "evidenceId" },
              message: "must have required property '" + "evidenceId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err25];
            } else {
              vErrors.push(err25);
            }
            errors++;
          }
          if (data.reasonCode === undefined) {
            const err26 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "reasonCode" },
              message: "must have required property '" + "reasonCode" + "'",
            };
            if (vErrors === null) {
              vErrors = [err26];
            } else {
              vErrors.push(err26);
            }
            errors++;
          }
          for (const key2 in data) {
            if (!(key2 === "variant" || key2 === "evidenceId" || key2 === "reasonCode")) {
              const err27 = {
                instancePath,
                schemaPath: "#/oneOf/2/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key2 },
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
          if (data.variant !== undefined) {
            if ("unavailable" !== data.variant) {
              const err28 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/2/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "unavailable" },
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
          if (data.evidenceId !== undefined) {
            let data8 = data.evidenceId;
            if (typeof data8 === "string") {
              if (!pattern4.test(data8)) {
                const err29 = {
                  instancePath: instancePath + "/evidenceId",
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
                instancePath: instancePath + "/evidenceId",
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
          if (data.reasonCode !== undefined) {
            let data9 = data.reasonCode;
            if (typeof data9 !== "string") {
              const err31 = {
                instancePath: instancePath + "/reasonCode",
                schemaPath: "#/oneOf/2/properties/reasonCode/type",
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
            if (!(data9 === "journal_full" || data9 === "journal_failing")) {
              const err32 = {
                instancePath: instancePath + "/reasonCode",
                schemaPath: "#/oneOf/2/properties/reasonCode/enum",
                keyword: "enum",
                params: { allowedValues: schema48.oneOf[2].properties.reasonCode.enum },
                message: "must be equal to one of the allowed values",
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
            instancePath,
            schemaPath: "#/oneOf/2/type",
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
        if (props0 !== true) {
          props0 = true;
        }
      } else if (tag0 === "conflict") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.variant === undefined) {
            const err34 = {
              instancePath,
              schemaPath: "#/oneOf/3/required",
              keyword: "required",
              params: { missingProperty: "variant" },
              message: "must have required property '" + "variant" + "'",
            };
            if (vErrors === null) {
              vErrors = [err34];
            } else {
              vErrors.push(err34);
            }
            errors++;
          }
          if (data.evidenceId === undefined) {
            const err35 = {
              instancePath,
              schemaPath: "#/oneOf/3/required",
              keyword: "required",
              params: { missingProperty: "evidenceId" },
              message: "must have required property '" + "evidenceId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err35];
            } else {
              vErrors.push(err35);
            }
            errors++;
          }
          if (data.reconciliationRef === undefined) {
            const err36 = {
              instancePath,
              schemaPath: "#/oneOf/3/required",
              keyword: "required",
              params: { missingProperty: "reconciliationRef" },
              message: "must have required property '" + "reconciliationRef" + "'",
            };
            if (vErrors === null) {
              vErrors = [err36];
            } else {
              vErrors.push(err36);
            }
            errors++;
          }
          for (const key3 in data) {
            if (!(key3 === "variant" || key3 === "evidenceId" || key3 === "reconciliationRef")) {
              const err37 = {
                instancePath,
                schemaPath: "#/oneOf/3/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key3 },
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
          if (data.variant !== undefined) {
            if ("conflict" !== data.variant) {
              const err38 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/3/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "conflict" },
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
          if (data.evidenceId !== undefined) {
            let data11 = data.evidenceId;
            if (typeof data11 === "string") {
              if (!pattern4.test(data11)) {
                const err39 = {
                  instancePath: instancePath + "/evidenceId",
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
                instancePath: instancePath + "/evidenceId",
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
          if (data.reconciliationRef !== undefined) {
            let data12 = data.reconciliationRef;
            if (typeof data12 === "string") {
              if (!pattern4.test(data12)) {
                const err41 = {
                  instancePath: instancePath + "/reconciliationRef",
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
                instancePath: instancePath + "/reconciliationRef",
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
        } else {
          const err43 = {
            instancePath,
            schemaPath: "#/oneOf/3/type",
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
        if (props0 !== true) {
          props0 = true;
        }
      } else {
        const err44 = {
          instancePath,
          schemaPath: "#/discriminator",
          keyword: "discriminator",
          params: { error: "mapping", tag: "variant", tagValue: tag0 },
          message: 'value of tag "variant" must be in oneOf',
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
        instancePath,
        schemaPath: "#/discriminator",
        keyword: "discriminator",
        params: { error: "tag", tag: "variant", tagValue: tag0 },
        message: 'tag "variant" must be string',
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
      instancePath,
      schemaPath: "#/type",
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
  validate26.errors = vErrors;
  evaluated0.props = props0;
  return errors === 0;
}
validate26.evaluated = { dynamicProps: true, dynamicItems: false };
export const validateEvidenceBasis = validate27;
const schema57 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:evidence:EvidenceBasis:1",
  title: "EvidenceBasis",
  description:
    "The basis a stored ledger entry was recorded on: unverified (naming what would verify it), reported (backed by supporting evidence items), verified (naming an observed check in the project), or owner (naming an authenticated owner_verbatim citation).",
  type: "object",
  discriminator: { propertyName: "variant" },
  oneOf: [
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "verifyBy"],
      properties: {
        variant: { const: "unverified" },
        verifyBy: { type: "string", minLength: 1, maxLength: 4000, pattern: "\\S" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant"],
      properties: { variant: { const: "reported" } },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "checkId"],
      properties: { variant: { const: "verified" }, checkId: { $ref: "urn:factory:common:Id:1" } },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "citationId"],
      properties: { variant: { const: "owner" }, citationId: { $ref: "urn:factory:common:Id:1" } },
    },
  ],
};
const pattern28 = new RegExp("\\S", "u");
function validate27(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:evidence:EvidenceBasis:1" */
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
      if (tag0 === "unverified") {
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
          if (data.verifyBy === undefined) {
            const err1 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "verifyBy" },
              message: "must have required property '" + "verifyBy" + "'",
            };
            if (vErrors === null) {
              vErrors = [err1];
            } else {
              vErrors.push(err1);
            }
            errors++;
          }
          for (const key0 in data) {
            if (!(key0 === "variant" || key0 === "verifyBy")) {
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
            if ("unverified" !== data.variant) {
              const err3 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/0/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "unverified" },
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
          if (data.verifyBy !== undefined) {
            let data1 = data.verifyBy;
            if (typeof data1 === "string") {
              if (func2(data1) > 4000) {
                const err4 = {
                  instancePath: instancePath + "/verifyBy",
                  schemaPath: "#/oneOf/0/properties/verifyBy/maxLength",
                  keyword: "maxLength",
                  params: { limit: 4000 },
                  message: "must NOT have more than 4000 characters",
                };
                if (vErrors === null) {
                  vErrors = [err4];
                } else {
                  vErrors.push(err4);
                }
                errors++;
              }
              if (func2(data1) < 1) {
                const err5 = {
                  instancePath: instancePath + "/verifyBy",
                  schemaPath: "#/oneOf/0/properties/verifyBy/minLength",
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
              if (!pattern28.test(data1)) {
                const err6 = {
                  instancePath: instancePath + "/verifyBy",
                  schemaPath: "#/oneOf/0/properties/verifyBy/pattern",
                  keyword: "pattern",
                  params: { pattern: "\\S" },
                  message: 'must match pattern "' + "\\S" + '"',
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
                instancePath: instancePath + "/verifyBy",
                schemaPath: "#/oneOf/0/properties/verifyBy/type",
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
      } else if (tag0 === "reported") {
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
          for (const key1 in data) {
            if (!(key1 === "variant")) {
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
            if ("reported" !== data.variant) {
              const err11 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/1/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "reported" },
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
      } else if (tag0 === "verified") {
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
          if (data.checkId === undefined) {
            const err14 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "checkId" },
              message: "must have required property '" + "checkId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err14];
            } else {
              vErrors.push(err14);
            }
            errors++;
          }
          for (const key2 in data) {
            if (!(key2 === "variant" || key2 === "checkId")) {
              const err15 = {
                instancePath,
                schemaPath: "#/oneOf/2/additionalProperties",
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
          if (data.variant !== undefined) {
            if ("verified" !== data.variant) {
              const err16 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/2/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "verified" },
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
          if (data.checkId !== undefined) {
            let data4 = data.checkId;
            if (typeof data4 === "string") {
              if (!pattern4.test(data4)) {
                const err17 = {
                  instancePath: instancePath + "/checkId",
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
                instancePath: instancePath + "/checkId",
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
            schemaPath: "#/oneOf/2/type",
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
      } else if (tag0 === "owner") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.variant === undefined) {
            const err20 = {
              instancePath,
              schemaPath: "#/oneOf/3/required",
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
          if (data.citationId === undefined) {
            const err21 = {
              instancePath,
              schemaPath: "#/oneOf/3/required",
              keyword: "required",
              params: { missingProperty: "citationId" },
              message: "must have required property '" + "citationId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err21];
            } else {
              vErrors.push(err21);
            }
            errors++;
          }
          for (const key3 in data) {
            if (!(key3 === "variant" || key3 === "citationId")) {
              const err22 = {
                instancePath,
                schemaPath: "#/oneOf/3/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key3 },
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
            if ("owner" !== data.variant) {
              const err23 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/3/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "owner" },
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
          if (data.citationId !== undefined) {
            let data6 = data.citationId;
            if (typeof data6 === "string") {
              if (!pattern4.test(data6)) {
                const err24 = {
                  instancePath: instancePath + "/citationId",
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
                instancePath: instancePath + "/citationId",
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
            schemaPath: "#/oneOf/3/type",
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
  validate27.errors = vErrors;
  evaluated0.props = props0;
  return errors === 0;
}
validate27.evaluated = { dynamicProps: true, dynamicItems: false };
export const validateEvidenceBody = validate28;
const schema60 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:evidence:EvidenceBody:1",
  title: "EvidenceBody",
  description:
    "The body of a ledger observation: a trusted machine fact, or a claim, decision, suggestion, interpretation or correction with its supporting evidence items and basis. Every reference inside it carries its project and labels, which the enclosing Content envelope retains (rule content-labels-retained).",
  type: "object",
  discriminator: { propertyName: "variant" },
  oneOf: [
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "statement", "evidence", "factType", "subjectId"],
      properties: {
        variant: { const: "fact" },
        statement: { type: "string", minLength: 1, maxLength: 4000 },
        factType: { type: "string", pattern: "^[a-z][a-z0-9_.]{0,63}$" },
        subjectId: { $ref: "urn:factory:common:Id:1" },
        outcome: { type: "string", enum: ["passed", "failed"] },
        data: {
          type: "object",
          additionalProperties: false,
          required: ["schemaId", "value"],
          properties: {
            schemaId: {
              type: "string",
              pattern: "^urn:factory:[a-z][a-z0-9-]{0,63}:[A-Z][A-Za-z0-9]{0,63}:[1-9][0-9]{0,8}$",
            },
            value: {
              type: "object",
              "x-factory-map": { key: "^[\\s\\S]+$" },
              additionalProperties: false,
              patternProperties: { "^[\\s\\S]+$": {} },
            },
          },
        },
        evidence: { type: "array", maxItems: 20, items: { $ref: "urn:factory:evidence:EvidenceItem:1" } },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "statement", "evidence", "basis"],
      properties: {
        variant: { const: "claim" },
        statement: { type: "string", minLength: 1, maxLength: 4000 },
        basis: { $ref: "urn:factory:evidence:EvidenceBasis:1" },
        follows: { $ref: "urn:factory:evidence:EvidenceFollows:1" },
        evidence: { type: "array", maxItems: 20, items: { $ref: "urn:factory:evidence:EvidenceItem:1" } },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "statement", "evidence", "basis", "rationale"],
      properties: {
        variant: { const: "decision" },
        statement: { type: "string", minLength: 1, maxLength: 4000 },
        basis: { $ref: "urn:factory:evidence:EvidenceBasis:1" },
        rationale: { type: "string", minLength: 1, maxLength: 4000 },
        alternatives: { type: "array", maxItems: 20, items: { type: "string", minLength: 1, maxLength: 4000 } },
        follows: { $ref: "urn:factory:evidence:EvidenceFollows:1" },
        evidence: { type: "array", maxItems: 20, items: { $ref: "urn:factory:evidence:EvidenceItem:1" } },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "statement", "evidence", "reason"],
      properties: {
        variant: { const: "suggestion" },
        statement: { type: "string", minLength: 1, maxLength: 4000 },
        reason: { type: "string", minLength: 1, maxLength: 4000 },
        follows: { $ref: "urn:factory:evidence:EvidenceFollows:1" },
        evidence: { type: "array", maxItems: 20, items: { $ref: "urn:factory:evidence:EvidenceItem:1" } },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "statement", "evidence", "basis", "citationId", "quote"],
      properties: {
        variant: { const: "interpretation" },
        statement: { type: "string", minLength: 1, maxLength: 4000 },
        basis: { $ref: "urn:factory:evidence:EvidenceBasis:1" },
        citationId: { $ref: "urn:factory:common:Id:1" },
        quote: { type: "string", minLength: 1, maxLength: 2000 },
        follows: { $ref: "urn:factory:evidence:EvidenceFollows:1" },
        evidence: { type: "array", maxItems: 20, items: { $ref: "urn:factory:evidence:EvidenceItem:1" } },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "statement", "evidence", "basis", "reason", "follows"],
      properties: {
        variant: { const: "correction" },
        statement: { type: "string", minLength: 1, maxLength: 4000 },
        basis: { $ref: "urn:factory:evidence:EvidenceBasis:1" },
        reason: { type: "string", minLength: 1, maxLength: 4000 },
        follows: {
          type: "object",
          additionalProperties: false,
          required: ["entryId", "relation"],
          properties: {
            entryId: { $ref: "urn:factory:common:Id:1" },
            relation: { type: "string", enum: ["refutes", "replaces"] },
          },
        },
        evidence: { type: "array", maxItems: 20, items: { $ref: "urn:factory:evidence:EvidenceItem:1" } },
      },
    },
  ],
};
const pattern31 = new RegExp("^[a-z][a-z0-9_.]{0,63}$", "u");
const pattern33 = new RegExp("^urn:factory:[a-z][a-z0-9-]{0,63}:[A-Z][A-Za-z0-9]{0,63}:[1-9][0-9]{0,8}$", "u");
const pattern34 = new RegExp("^[\\s\\S]+$", "u");
const schema62 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:evidence:EvidenceItem:1",
  title: "EvidenceItem",
  description:
    "One piece of supporting evidence attached to a stored ledger entry: a citation, a retrieved URL, a pinned file line range, a command excerpt, a test outcome, or a stored project object reference.",
  type: "object",
  discriminator: { propertyName: "variant" },
  oneOf: [
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "citationId"],
      properties: {
        variant: { const: "citation" },
        citationId: { $ref: "urn:factory:common:Id:1" },
        quote: { type: "string", minLength: 1, maxLength: 2000 },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "url", "retrievedAt"],
      properties: {
        variant: { const: "url" },
        url: { type: "string", format: "uri", maxLength: 2048 },
        retrievedAt: { $ref: "urn:factory:common:Instant:1" },
        quote: { type: "string", minLength: 1, maxLength: 2000 },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "repo", "commit", "path", "startLine", "endLine"],
      properties: {
        variant: { const: "file" },
        repo: { type: "string", minLength: 1, maxLength: 512 },
        commit: { type: "string", minLength: 1, maxLength: 128 },
        path: { type: "string", minLength: 1, maxLength: 1024 },
        startLine: { type: "integer", minimum: 1, maximum: 9007199254740991 },
        endLine: { type: "integer", minimum: 1, maximum: 9007199254740991 },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "command", "exitCode", "excerpt"],
      properties: {
        variant: { const: "command" },
        command: { type: "string", minLength: 1, maxLength: 4000 },
        exitCode: { type: "integer", minimum: -2147483648, maximum: 2147483647 },
        excerpt: { type: "string", maxLength: 4000 },
        output: { $ref: "urn:factory:common:Ref:1" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "name", "outcome"],
      properties: {
        variant: { const: "test" },
        name: { type: "string", minLength: 1, maxLength: 1024 },
        outcome: { type: "string", enum: ["passed", "failed"] },
        report: { $ref: "urn:factory:common:Ref:1" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "ref"],
      properties: { variant: { const: "object" }, ref: { $ref: "urn:factory:common:Ref:1" } },
    },
  ],
};
const formats4 = req1.uri;
const schema65 = {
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
const schema66 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:ProjectId:1",
  title: "ProjectId",
  description:
    "The project an object belongs to (kernel ProjectId). Every project record and every nested reference carries it.",
  type: "string",
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
  "x-factory-brand": "ProjectId",
};
const pattern38 = new RegExp("^[a-z][a-z0-9_]{0,63}$", "u");
const pattern42 = new RegExp("^urn:factory:[a-z][a-z0-9-]*:[A-Z][A-Za-z0-9]*:[1-9][0-9]*$", "u");
function validate30(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:common:Ref:1" */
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
      if (!func1.call(schema65.properties, key0)) {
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
        if (!pattern38.test(data1)) {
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
        if (!pattern8.test(data4)) {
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
        if (!pattern42.test(data5)) {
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
        !validate23(data.labels, {
          instancePath: instancePath + "/labels",
          parentData: data,
          parentDataProperty: "labels",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate23.errors : vErrors.concat(validate23.errors);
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
  validate30.errors = vErrors;
  return errors === 0;
}
validate30.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
function validate29(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:evidence:EvidenceItem:1" */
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
    const tag0 = data.variant;
    if (typeof tag0 == "string") {
      if (tag0 === "citation") {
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
          if (data.citationId === undefined) {
            const err1 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "citationId" },
              message: "must have required property '" + "citationId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err1];
            } else {
              vErrors.push(err1);
            }
            errors++;
          }
          for (const key0 in data) {
            if (!(key0 === "variant" || key0 === "citationId" || key0 === "quote")) {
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
            if ("citation" !== data.variant) {
              const err3 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/0/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "citation" },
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
          if (data.citationId !== undefined) {
            let data1 = data.citationId;
            if (typeof data1 === "string") {
              if (!pattern4.test(data1)) {
                const err4 = {
                  instancePath: instancePath + "/citationId",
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
                instancePath: instancePath + "/citationId",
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
          if (data.quote !== undefined) {
            let data2 = data.quote;
            if (typeof data2 === "string") {
              if (func2(data2) > 2000) {
                const err6 = {
                  instancePath: instancePath + "/quote",
                  schemaPath: "#/oneOf/0/properties/quote/maxLength",
                  keyword: "maxLength",
                  params: { limit: 2000 },
                  message: "must NOT have more than 2000 characters",
                };
                if (vErrors === null) {
                  vErrors = [err6];
                } else {
                  vErrors.push(err6);
                }
                errors++;
              }
              if (func2(data2) < 1) {
                const err7 = {
                  instancePath: instancePath + "/quote",
                  schemaPath: "#/oneOf/0/properties/quote/minLength",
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
                instancePath: instancePath + "/quote",
                schemaPath: "#/oneOf/0/properties/quote/type",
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
      } else if (tag0 === "url") {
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
          if (data.url === undefined) {
            const err11 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "url" },
              message: "must have required property '" + "url" + "'",
            };
            if (vErrors === null) {
              vErrors = [err11];
            } else {
              vErrors.push(err11);
            }
            errors++;
          }
          if (data.retrievedAt === undefined) {
            const err12 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "retrievedAt" },
              message: "must have required property '" + "retrievedAt" + "'",
            };
            if (vErrors === null) {
              vErrors = [err12];
            } else {
              vErrors.push(err12);
            }
            errors++;
          }
          for (const key1 in data) {
            if (!(key1 === "variant" || key1 === "url" || key1 === "retrievedAt" || key1 === "quote")) {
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
            if ("url" !== data.variant) {
              const err14 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/1/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "url" },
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
          if (data.url !== undefined) {
            let data4 = data.url;
            if (typeof data4 === "string") {
              if (func2(data4) > 2048) {
                const err15 = {
                  instancePath: instancePath + "/url",
                  schemaPath: "#/oneOf/1/properties/url/maxLength",
                  keyword: "maxLength",
                  params: { limit: 2048 },
                  message: "must NOT have more than 2048 characters",
                };
                if (vErrors === null) {
                  vErrors = [err15];
                } else {
                  vErrors.push(err15);
                }
                errors++;
              }
              if (!formats4(data4)) {
                const err16 = {
                  instancePath: instancePath + "/url",
                  schemaPath: "#/oneOf/1/properties/url/format",
                  keyword: "format",
                  params: { format: "uri" },
                  message: 'must match format "' + "uri" + '"',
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
                instancePath: instancePath + "/url",
                schemaPath: "#/oneOf/1/properties/url/type",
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
          if (data.retrievedAt !== undefined) {
            let data5 = data.retrievedAt;
            if (typeof data5 === "string") {
              if (!pattern12.test(data5)) {
                const err18 = {
                  instancePath: instancePath + "/retrievedAt",
                  schemaPath: "urn:factory:common:Instant:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
                  message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err18];
                } else {
                  vErrors.push(err18);
                }
                errors++;
              }
              if (!formats0(data5)) {
                const err19 = {
                  instancePath: instancePath + "/retrievedAt",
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
                instancePath: instancePath + "/retrievedAt",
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
          if (data.quote !== undefined) {
            let data6 = data.quote;
            if (typeof data6 === "string") {
              if (func2(data6) > 2000) {
                const err21 = {
                  instancePath: instancePath + "/quote",
                  schemaPath: "#/oneOf/1/properties/quote/maxLength",
                  keyword: "maxLength",
                  params: { limit: 2000 },
                  message: "must NOT have more than 2000 characters",
                };
                if (vErrors === null) {
                  vErrors = [err21];
                } else {
                  vErrors.push(err21);
                }
                errors++;
              }
              if (func2(data6) < 1) {
                const err22 = {
                  instancePath: instancePath + "/quote",
                  schemaPath: "#/oneOf/1/properties/quote/minLength",
                  keyword: "minLength",
                  params: { limit: 1 },
                  message: "must NOT have fewer than 1 characters",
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
                instancePath: instancePath + "/quote",
                schemaPath: "#/oneOf/1/properties/quote/type",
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
      } else if (tag0 === "file") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.variant === undefined) {
            const err25 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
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
          if (data.repo === undefined) {
            const err26 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "repo" },
              message: "must have required property '" + "repo" + "'",
            };
            if (vErrors === null) {
              vErrors = [err26];
            } else {
              vErrors.push(err26);
            }
            errors++;
          }
          if (data.commit === undefined) {
            const err27 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "commit" },
              message: "must have required property '" + "commit" + "'",
            };
            if (vErrors === null) {
              vErrors = [err27];
            } else {
              vErrors.push(err27);
            }
            errors++;
          }
          if (data.path === undefined) {
            const err28 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "path" },
              message: "must have required property '" + "path" + "'",
            };
            if (vErrors === null) {
              vErrors = [err28];
            } else {
              vErrors.push(err28);
            }
            errors++;
          }
          if (data.startLine === undefined) {
            const err29 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "startLine" },
              message: "must have required property '" + "startLine" + "'",
            };
            if (vErrors === null) {
              vErrors = [err29];
            } else {
              vErrors.push(err29);
            }
            errors++;
          }
          if (data.endLine === undefined) {
            const err30 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "endLine" },
              message: "must have required property '" + "endLine" + "'",
            };
            if (vErrors === null) {
              vErrors = [err30];
            } else {
              vErrors.push(err30);
            }
            errors++;
          }
          for (const key2 in data) {
            if (
              !(
                key2 === "variant" ||
                key2 === "repo" ||
                key2 === "commit" ||
                key2 === "path" ||
                key2 === "startLine" ||
                key2 === "endLine"
              )
            ) {
              const err31 = {
                instancePath,
                schemaPath: "#/oneOf/2/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key2 },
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
          if (data.variant !== undefined) {
            if ("file" !== data.variant) {
              const err32 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/2/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "file" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err32];
              } else {
                vErrors.push(err32);
              }
              errors++;
            }
          }
          if (data.repo !== undefined) {
            let data8 = data.repo;
            if (typeof data8 === "string") {
              if (func2(data8) > 512) {
                const err33 = {
                  instancePath: instancePath + "/repo",
                  schemaPath: "#/oneOf/2/properties/repo/maxLength",
                  keyword: "maxLength",
                  params: { limit: 512 },
                  message: "must NOT have more than 512 characters",
                };
                if (vErrors === null) {
                  vErrors = [err33];
                } else {
                  vErrors.push(err33);
                }
                errors++;
              }
              if (func2(data8) < 1) {
                const err34 = {
                  instancePath: instancePath + "/repo",
                  schemaPath: "#/oneOf/2/properties/repo/minLength",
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
                instancePath: instancePath + "/repo",
                schemaPath: "#/oneOf/2/properties/repo/type",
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
          if (data.commit !== undefined) {
            let data9 = data.commit;
            if (typeof data9 === "string") {
              if (func2(data9) > 128) {
                const err36 = {
                  instancePath: instancePath + "/commit",
                  schemaPath: "#/oneOf/2/properties/commit/maxLength",
                  keyword: "maxLength",
                  params: { limit: 128 },
                  message: "must NOT have more than 128 characters",
                };
                if (vErrors === null) {
                  vErrors = [err36];
                } else {
                  vErrors.push(err36);
                }
                errors++;
              }
              if (func2(data9) < 1) {
                const err37 = {
                  instancePath: instancePath + "/commit",
                  schemaPath: "#/oneOf/2/properties/commit/minLength",
                  keyword: "minLength",
                  params: { limit: 1 },
                  message: "must NOT have fewer than 1 characters",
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
                instancePath: instancePath + "/commit",
                schemaPath: "#/oneOf/2/properties/commit/type",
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
          if (data.path !== undefined) {
            let data10 = data.path;
            if (typeof data10 === "string") {
              if (func2(data10) > 1024) {
                const err39 = {
                  instancePath: instancePath + "/path",
                  schemaPath: "#/oneOf/2/properties/path/maxLength",
                  keyword: "maxLength",
                  params: { limit: 1024 },
                  message: "must NOT have more than 1024 characters",
                };
                if (vErrors === null) {
                  vErrors = [err39];
                } else {
                  vErrors.push(err39);
                }
                errors++;
              }
              if (func2(data10) < 1) {
                const err40 = {
                  instancePath: instancePath + "/path",
                  schemaPath: "#/oneOf/2/properties/path/minLength",
                  keyword: "minLength",
                  params: { limit: 1 },
                  message: "must NOT have fewer than 1 characters",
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
                instancePath: instancePath + "/path",
                schemaPath: "#/oneOf/2/properties/path/type",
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
          if (data.startLine !== undefined) {
            let data11 = data.startLine;
            if (!(typeof data11 == "number" && !(data11 % 1) && !isNaN(data11) && isFinite(data11))) {
              const err42 = {
                instancePath: instancePath + "/startLine",
                schemaPath: "#/oneOf/2/properties/startLine/type",
                keyword: "type",
                params: { type: "integer" },
                message: "must be integer",
              };
              if (vErrors === null) {
                vErrors = [err42];
              } else {
                vErrors.push(err42);
              }
              errors++;
            }
            if (typeof data11 == "number" && isFinite(data11)) {
              if (data11 > 9007199254740991 || isNaN(data11)) {
                const err43 = {
                  instancePath: instancePath + "/startLine",
                  schemaPath: "#/oneOf/2/properties/startLine/maximum",
                  keyword: "maximum",
                  params: { comparison: "<=", limit: 9007199254740991 },
                  message: "must be <= 9007199254740991",
                };
                if (vErrors === null) {
                  vErrors = [err43];
                } else {
                  vErrors.push(err43);
                }
                errors++;
              }
              if (data11 < 1 || isNaN(data11)) {
                const err44 = {
                  instancePath: instancePath + "/startLine",
                  schemaPath: "#/oneOf/2/properties/startLine/minimum",
                  keyword: "minimum",
                  params: { comparison: ">=", limit: 1 },
                  message: "must be >= 1",
                };
                if (vErrors === null) {
                  vErrors = [err44];
                } else {
                  vErrors.push(err44);
                }
                errors++;
              }
            }
          }
          if (data.endLine !== undefined) {
            let data12 = data.endLine;
            if (!(typeof data12 == "number" && !(data12 % 1) && !isNaN(data12) && isFinite(data12))) {
              const err45 = {
                instancePath: instancePath + "/endLine",
                schemaPath: "#/oneOf/2/properties/endLine/type",
                keyword: "type",
                params: { type: "integer" },
                message: "must be integer",
              };
              if (vErrors === null) {
                vErrors = [err45];
              } else {
                vErrors.push(err45);
              }
              errors++;
            }
            if (typeof data12 == "number" && isFinite(data12)) {
              if (data12 > 9007199254740991 || isNaN(data12)) {
                const err46 = {
                  instancePath: instancePath + "/endLine",
                  schemaPath: "#/oneOf/2/properties/endLine/maximum",
                  keyword: "maximum",
                  params: { comparison: "<=", limit: 9007199254740991 },
                  message: "must be <= 9007199254740991",
                };
                if (vErrors === null) {
                  vErrors = [err46];
                } else {
                  vErrors.push(err46);
                }
                errors++;
              }
              if (data12 < 1 || isNaN(data12)) {
                const err47 = {
                  instancePath: instancePath + "/endLine",
                  schemaPath: "#/oneOf/2/properties/endLine/minimum",
                  keyword: "minimum",
                  params: { comparison: ">=", limit: 1 },
                  message: "must be >= 1",
                };
                if (vErrors === null) {
                  vErrors = [err47];
                } else {
                  vErrors.push(err47);
                }
                errors++;
              }
            }
          }
        } else {
          const err48 = {
            instancePath,
            schemaPath: "#/oneOf/2/type",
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
        if (props0 !== true) {
          props0 = true;
        }
      } else if (tag0 === "command") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.variant === undefined) {
            const err49 = {
              instancePath,
              schemaPath: "#/oneOf/3/required",
              keyword: "required",
              params: { missingProperty: "variant" },
              message: "must have required property '" + "variant" + "'",
            };
            if (vErrors === null) {
              vErrors = [err49];
            } else {
              vErrors.push(err49);
            }
            errors++;
          }
          if (data.command === undefined) {
            const err50 = {
              instancePath,
              schemaPath: "#/oneOf/3/required",
              keyword: "required",
              params: { missingProperty: "command" },
              message: "must have required property '" + "command" + "'",
            };
            if (vErrors === null) {
              vErrors = [err50];
            } else {
              vErrors.push(err50);
            }
            errors++;
          }
          if (data.exitCode === undefined) {
            const err51 = {
              instancePath,
              schemaPath: "#/oneOf/3/required",
              keyword: "required",
              params: { missingProperty: "exitCode" },
              message: "must have required property '" + "exitCode" + "'",
            };
            if (vErrors === null) {
              vErrors = [err51];
            } else {
              vErrors.push(err51);
            }
            errors++;
          }
          if (data.excerpt === undefined) {
            const err52 = {
              instancePath,
              schemaPath: "#/oneOf/3/required",
              keyword: "required",
              params: { missingProperty: "excerpt" },
              message: "must have required property '" + "excerpt" + "'",
            };
            if (vErrors === null) {
              vErrors = [err52];
            } else {
              vErrors.push(err52);
            }
            errors++;
          }
          for (const key3 in data) {
            if (
              !(
                key3 === "variant" ||
                key3 === "command" ||
                key3 === "exitCode" ||
                key3 === "excerpt" ||
                key3 === "output"
              )
            ) {
              const err53 = {
                instancePath,
                schemaPath: "#/oneOf/3/additionalProperties",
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
          if (data.variant !== undefined) {
            if ("command" !== data.variant) {
              const err54 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/3/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "command" },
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
          if (data.command !== undefined) {
            let data14 = data.command;
            if (typeof data14 === "string") {
              if (func2(data14) > 4000) {
                const err55 = {
                  instancePath: instancePath + "/command",
                  schemaPath: "#/oneOf/3/properties/command/maxLength",
                  keyword: "maxLength",
                  params: { limit: 4000 },
                  message: "must NOT have more than 4000 characters",
                };
                if (vErrors === null) {
                  vErrors = [err55];
                } else {
                  vErrors.push(err55);
                }
                errors++;
              }
              if (func2(data14) < 1) {
                const err56 = {
                  instancePath: instancePath + "/command",
                  schemaPath: "#/oneOf/3/properties/command/minLength",
                  keyword: "minLength",
                  params: { limit: 1 },
                  message: "must NOT have fewer than 1 characters",
                };
                if (vErrors === null) {
                  vErrors = [err56];
                } else {
                  vErrors.push(err56);
                }
                errors++;
              }
            } else {
              const err57 = {
                instancePath: instancePath + "/command",
                schemaPath: "#/oneOf/3/properties/command/type",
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
          }
          if (data.exitCode !== undefined) {
            let data15 = data.exitCode;
            if (!(typeof data15 == "number" && !(data15 % 1) && !isNaN(data15) && isFinite(data15))) {
              const err58 = {
                instancePath: instancePath + "/exitCode",
                schemaPath: "#/oneOf/3/properties/exitCode/type",
                keyword: "type",
                params: { type: "integer" },
                message: "must be integer",
              };
              if (vErrors === null) {
                vErrors = [err58];
              } else {
                vErrors.push(err58);
              }
              errors++;
            }
            if (typeof data15 == "number" && isFinite(data15)) {
              if (data15 > 2147483647 || isNaN(data15)) {
                const err59 = {
                  instancePath: instancePath + "/exitCode",
                  schemaPath: "#/oneOf/3/properties/exitCode/maximum",
                  keyword: "maximum",
                  params: { comparison: "<=", limit: 2147483647 },
                  message: "must be <= 2147483647",
                };
                if (vErrors === null) {
                  vErrors = [err59];
                } else {
                  vErrors.push(err59);
                }
                errors++;
              }
              if (data15 < -2147483648 || isNaN(data15)) {
                const err60 = {
                  instancePath: instancePath + "/exitCode",
                  schemaPath: "#/oneOf/3/properties/exitCode/minimum",
                  keyword: "minimum",
                  params: { comparison: ">=", limit: -2147483648 },
                  message: "must be >= -2147483648",
                };
                if (vErrors === null) {
                  vErrors = [err60];
                } else {
                  vErrors.push(err60);
                }
                errors++;
              }
            }
          }
          if (data.excerpt !== undefined) {
            let data16 = data.excerpt;
            if (typeof data16 === "string") {
              if (func2(data16) > 4000) {
                const err61 = {
                  instancePath: instancePath + "/excerpt",
                  schemaPath: "#/oneOf/3/properties/excerpt/maxLength",
                  keyword: "maxLength",
                  params: { limit: 4000 },
                  message: "must NOT have more than 4000 characters",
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
                instancePath: instancePath + "/excerpt",
                schemaPath: "#/oneOf/3/properties/excerpt/type",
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
          if (data.output !== undefined) {
            if (
              !validate30(data.output, {
                instancePath: instancePath + "/output",
                parentData: data,
                parentDataProperty: "output",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate30.errors : vErrors.concat(validate30.errors);
              errors = vErrors.length;
            }
          }
        } else {
          const err63 = {
            instancePath,
            schemaPath: "#/oneOf/3/type",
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
      } else if (tag0 === "test") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.variant === undefined) {
            const err64 = {
              instancePath,
              schemaPath: "#/oneOf/4/required",
              keyword: "required",
              params: { missingProperty: "variant" },
              message: "must have required property '" + "variant" + "'",
            };
            if (vErrors === null) {
              vErrors = [err64];
            } else {
              vErrors.push(err64);
            }
            errors++;
          }
          if (data.name === undefined) {
            const err65 = {
              instancePath,
              schemaPath: "#/oneOf/4/required",
              keyword: "required",
              params: { missingProperty: "name" },
              message: "must have required property '" + "name" + "'",
            };
            if (vErrors === null) {
              vErrors = [err65];
            } else {
              vErrors.push(err65);
            }
            errors++;
          }
          if (data.outcome === undefined) {
            const err66 = {
              instancePath,
              schemaPath: "#/oneOf/4/required",
              keyword: "required",
              params: { missingProperty: "outcome" },
              message: "must have required property '" + "outcome" + "'",
            };
            if (vErrors === null) {
              vErrors = [err66];
            } else {
              vErrors.push(err66);
            }
            errors++;
          }
          for (const key4 in data) {
            if (!(key4 === "variant" || key4 === "name" || key4 === "outcome" || key4 === "report")) {
              const err67 = {
                instancePath,
                schemaPath: "#/oneOf/4/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key4 },
                message: "must NOT have additional properties",
              };
              if (vErrors === null) {
                vErrors = [err67];
              } else {
                vErrors.push(err67);
              }
              errors++;
            }
          }
          if (data.variant !== undefined) {
            if ("test" !== data.variant) {
              const err68 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/4/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "test" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err68];
              } else {
                vErrors.push(err68);
              }
              errors++;
            }
          }
          if (data.name !== undefined) {
            let data19 = data.name;
            if (typeof data19 === "string") {
              if (func2(data19) > 1024) {
                const err69 = {
                  instancePath: instancePath + "/name",
                  schemaPath: "#/oneOf/4/properties/name/maxLength",
                  keyword: "maxLength",
                  params: { limit: 1024 },
                  message: "must NOT have more than 1024 characters",
                };
                if (vErrors === null) {
                  vErrors = [err69];
                } else {
                  vErrors.push(err69);
                }
                errors++;
              }
              if (func2(data19) < 1) {
                const err70 = {
                  instancePath: instancePath + "/name",
                  schemaPath: "#/oneOf/4/properties/name/minLength",
                  keyword: "minLength",
                  params: { limit: 1 },
                  message: "must NOT have fewer than 1 characters",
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
                instancePath: instancePath + "/name",
                schemaPath: "#/oneOf/4/properties/name/type",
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
          if (data.outcome !== undefined) {
            let data20 = data.outcome;
            if (typeof data20 !== "string") {
              const err72 = {
                instancePath: instancePath + "/outcome",
                schemaPath: "#/oneOf/4/properties/outcome/type",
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
            if (!(data20 === "passed" || data20 === "failed")) {
              const err73 = {
                instancePath: instancePath + "/outcome",
                schemaPath: "#/oneOf/4/properties/outcome/enum",
                keyword: "enum",
                params: { allowedValues: schema62.oneOf[4].properties.outcome.enum },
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
          if (data.report !== undefined) {
            if (
              !validate30(data.report, {
                instancePath: instancePath + "/report",
                parentData: data,
                parentDataProperty: "report",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate30.errors : vErrors.concat(validate30.errors);
              errors = vErrors.length;
            }
          }
        } else {
          const err74 = {
            instancePath,
            schemaPath: "#/oneOf/4/type",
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
        if (props0 !== true) {
          props0 = true;
        }
      } else if (tag0 === "object") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.variant === undefined) {
            const err75 = {
              instancePath,
              schemaPath: "#/oneOf/5/required",
              keyword: "required",
              params: { missingProperty: "variant" },
              message: "must have required property '" + "variant" + "'",
            };
            if (vErrors === null) {
              vErrors = [err75];
            } else {
              vErrors.push(err75);
            }
            errors++;
          }
          if (data.ref === undefined) {
            const err76 = {
              instancePath,
              schemaPath: "#/oneOf/5/required",
              keyword: "required",
              params: { missingProperty: "ref" },
              message: "must have required property '" + "ref" + "'",
            };
            if (vErrors === null) {
              vErrors = [err76];
            } else {
              vErrors.push(err76);
            }
            errors++;
          }
          for (const key5 in data) {
            if (!(key5 === "variant" || key5 === "ref")) {
              const err77 = {
                instancePath,
                schemaPath: "#/oneOf/5/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key5 },
                message: "must NOT have additional properties",
              };
              if (vErrors === null) {
                vErrors = [err77];
              } else {
                vErrors.push(err77);
              }
              errors++;
            }
          }
          if (data.variant !== undefined) {
            if ("object" !== data.variant) {
              const err78 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/5/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "object" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err78];
              } else {
                vErrors.push(err78);
              }
              errors++;
            }
          }
          if (data.ref !== undefined) {
            if (
              !validate30(data.ref, {
                instancePath: instancePath + "/ref",
                parentData: data,
                parentDataProperty: "ref",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate30.errors : vErrors.concat(validate30.errors);
              errors = vErrors.length;
            }
          }
        } else {
          const err79 = {
            instancePath,
            schemaPath: "#/oneOf/5/type",
            keyword: "type",
            params: { type: "object" },
            message: "must be object",
          };
          if (vErrors === null) {
            vErrors = [err79];
          } else {
            vErrors.push(err79);
          }
          errors++;
        }
        if (props0 !== true) {
          props0 = true;
        }
      } else {
        const err80 = {
          instancePath,
          schemaPath: "#/discriminator",
          keyword: "discriminator",
          params: { error: "mapping", tag: "variant", tagValue: tag0 },
          message: 'value of tag "variant" must be in oneOf',
        };
        if (vErrors === null) {
          vErrors = [err80];
        } else {
          vErrors.push(err80);
        }
        errors++;
      }
    } else {
      const err81 = {
        instancePath,
        schemaPath: "#/discriminator",
        keyword: "discriminator",
        params: { error: "tag", tag: "variant", tagValue: tag0 },
        message: 'tag "variant" must be string',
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
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "object" },
      message: "must be object",
    };
    if (vErrors === null) {
      vErrors = [err82];
    } else {
      vErrors.push(err82);
    }
    errors++;
  }
  validate29.errors = vErrors;
  evaluated0.props = props0;
  return errors === 0;
}
validate29.evaluated = { dynamicProps: true, dynamicItems: false };
const schema72 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:evidence:EvidenceFollows:1",
  title: "EvidenceFollows",
  description: "A link from a follow-up ledger entry to the earlier entry it confirms, refutes or replaces.",
  type: "object",
  additionalProperties: false,
  required: ["entryId", "relation"],
  properties: {
    entryId: { $ref: "urn:factory:common:Id:1" },
    relation: { type: "string", enum: ["confirms", "refutes", "replaces"] },
  },
};
function validate37(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:evidence:EvidenceFollows:1" */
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
    if (data.entryId === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "entryId" },
        message: "must have required property '" + "entryId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.relation === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "relation" },
        message: "must have required property '" + "relation" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "entryId" || key0 === "relation")) {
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
    if (data.entryId !== undefined) {
      let data0 = data.entryId;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
          const err3 = {
            instancePath: instancePath + "/entryId",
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
          instancePath: instancePath + "/entryId",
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
    if (data.relation !== undefined) {
      let data1 = data.relation;
      if (typeof data1 !== "string") {
        const err5 = {
          instancePath: instancePath + "/relation",
          schemaPath: "#/properties/relation/type",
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
      if (!(data1 === "confirms" || data1 === "refutes" || data1 === "replaces")) {
        const err6 = {
          instancePath: instancePath + "/relation",
          schemaPath: "#/properties/relation/enum",
          keyword: "enum",
          params: { allowedValues: schema72.properties.relation.enum },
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
  validate37.errors = vErrors;
  return errors === 0;
}
validate37.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
function validate28(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:evidence:EvidenceBody:1" */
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
    const tag0 = data.variant;
    if (typeof tag0 == "string") {
      if (tag0 === "fact") {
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
          if (data.statement === undefined) {
            const err1 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "statement" },
              message: "must have required property '" + "statement" + "'",
            };
            if (vErrors === null) {
              vErrors = [err1];
            } else {
              vErrors.push(err1);
            }
            errors++;
          }
          if (data.evidence === undefined) {
            const err2 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "evidence" },
              message: "must have required property '" + "evidence" + "'",
            };
            if (vErrors === null) {
              vErrors = [err2];
            } else {
              vErrors.push(err2);
            }
            errors++;
          }
          if (data.factType === undefined) {
            const err3 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "factType" },
              message: "must have required property '" + "factType" + "'",
            };
            if (vErrors === null) {
              vErrors = [err3];
            } else {
              vErrors.push(err3);
            }
            errors++;
          }
          if (data.subjectId === undefined) {
            const err4 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "subjectId" },
              message: "must have required property '" + "subjectId" + "'",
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
                key0 === "statement" ||
                key0 === "factType" ||
                key0 === "subjectId" ||
                key0 === "outcome" ||
                key0 === "data" ||
                key0 === "evidence"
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
            if ("fact" !== data.variant) {
              const err6 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/0/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "fact" },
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
          if (data.statement !== undefined) {
            let data1 = data.statement;
            if (typeof data1 === "string") {
              if (func2(data1) > 4000) {
                const err7 = {
                  instancePath: instancePath + "/statement",
                  schemaPath: "#/oneOf/0/properties/statement/maxLength",
                  keyword: "maxLength",
                  params: { limit: 4000 },
                  message: "must NOT have more than 4000 characters",
                };
                if (vErrors === null) {
                  vErrors = [err7];
                } else {
                  vErrors.push(err7);
                }
                errors++;
              }
              if (func2(data1) < 1) {
                const err8 = {
                  instancePath: instancePath + "/statement",
                  schemaPath: "#/oneOf/0/properties/statement/minLength",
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
                instancePath: instancePath + "/statement",
                schemaPath: "#/oneOf/0/properties/statement/type",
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
          if (data.factType !== undefined) {
            let data2 = data.factType;
            if (typeof data2 === "string") {
              if (!pattern31.test(data2)) {
                const err10 = {
                  instancePath: instancePath + "/factType",
                  schemaPath: "#/oneOf/0/properties/factType/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[a-z][a-z0-9_.]{0,63}$" },
                  message: 'must match pattern "' + "^[a-z][a-z0-9_.]{0,63}$" + '"',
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
                instancePath: instancePath + "/factType",
                schemaPath: "#/oneOf/0/properties/factType/type",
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
          if (data.subjectId !== undefined) {
            let data3 = data.subjectId;
            if (typeof data3 === "string") {
              if (!pattern4.test(data3)) {
                const err12 = {
                  instancePath: instancePath + "/subjectId",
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
                instancePath: instancePath + "/subjectId",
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
          if (data.outcome !== undefined) {
            let data4 = data.outcome;
            if (typeof data4 !== "string") {
              const err14 = {
                instancePath: instancePath + "/outcome",
                schemaPath: "#/oneOf/0/properties/outcome/type",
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
            if (!(data4 === "passed" || data4 === "failed")) {
              const err15 = {
                instancePath: instancePath + "/outcome",
                schemaPath: "#/oneOf/0/properties/outcome/enum",
                keyword: "enum",
                params: { allowedValues: schema60.oneOf[0].properties.outcome.enum },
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
          if (data.data !== undefined) {
            let data5 = data.data;
            if (data5 && typeof data5 == "object" && !Array.isArray(data5)) {
              if (data5.schemaId === undefined) {
                const err16 = {
                  instancePath: instancePath + "/data",
                  schemaPath: "#/oneOf/0/properties/data/required",
                  keyword: "required",
                  params: { missingProperty: "schemaId" },
                  message: "must have required property '" + "schemaId" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err16];
                } else {
                  vErrors.push(err16);
                }
                errors++;
              }
              if (data5.value === undefined) {
                const err17 = {
                  instancePath: instancePath + "/data",
                  schemaPath: "#/oneOf/0/properties/data/required",
                  keyword: "required",
                  params: { missingProperty: "value" },
                  message: "must have required property '" + "value" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err17];
                } else {
                  vErrors.push(err17);
                }
                errors++;
              }
              for (const key1 in data5) {
                if (!(key1 === "schemaId" || key1 === "value")) {
                  const err18 = {
                    instancePath: instancePath + "/data",
                    schemaPath: "#/oneOf/0/properties/data/additionalProperties",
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
              if (data5.schemaId !== undefined) {
                let data6 = data5.schemaId;
                if (typeof data6 === "string") {
                  if (!pattern33.test(data6)) {
                    const err19 = {
                      instancePath: instancePath + "/data/schemaId",
                      schemaPath: "#/oneOf/0/properties/data/properties/schemaId/pattern",
                      keyword: "pattern",
                      params: { pattern: "^urn:factory:[a-z][a-z0-9-]{0,63}:[A-Z][A-Za-z0-9]{0,63}:[1-9][0-9]{0,8}$" },
                      message:
                        'must match pattern "' +
                        "^urn:factory:[a-z][a-z0-9-]{0,63}:[A-Z][A-Za-z0-9]{0,63}:[1-9][0-9]{0,8}$" +
                        '"',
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
                    instancePath: instancePath + "/data/schemaId",
                    schemaPath: "#/oneOf/0/properties/data/properties/schemaId/type",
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
              if (data5.value !== undefined) {
                let data7 = data5.value;
                if (data7 && typeof data7 == "object" && !Array.isArray(data7)) {
                  for (const key2 in data7) {
                    if (!pattern34.test(key2)) {
                      const err21 = {
                        instancePath: instancePath + "/data/value",
                        schemaPath: "#/oneOf/0/properties/data/properties/value/additionalProperties",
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
                } else {
                  const err22 = {
                    instancePath: instancePath + "/data/value",
                    schemaPath: "#/oneOf/0/properties/data/properties/value/type",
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
                instancePath: instancePath + "/data",
                schemaPath: "#/oneOf/0/properties/data/type",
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
          }
          if (data.evidence !== undefined) {
            let data8 = data.evidence;
            if (Array.isArray(data8)) {
              if (data8.length > 20) {
                const err24 = {
                  instancePath: instancePath + "/evidence",
                  schemaPath: "#/oneOf/0/properties/evidence/maxItems",
                  keyword: "maxItems",
                  params: { limit: 20 },
                  message: "must NOT have more than 20 items",
                };
                if (vErrors === null) {
                  vErrors = [err24];
                } else {
                  vErrors.push(err24);
                }
                errors++;
              }
              const len0 = data8.length;
              for (let i0 = 0; i0 < len0; i0++) {
                if (
                  !validate29(data8[i0], {
                    instancePath: instancePath + "/evidence/" + i0,
                    parentData: data8,
                    parentDataProperty: i0,
                    rootData,
                    dynamicAnchors,
                  })
                ) {
                  vErrors = vErrors === null ? validate29.errors : vErrors.concat(validate29.errors);
                  errors = vErrors.length;
                }
              }
            } else {
              const err25 = {
                instancePath: instancePath + "/evidence",
                schemaPath: "#/oneOf/0/properties/evidence/type",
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
        } else {
          const err26 = {
            instancePath,
            schemaPath: "#/oneOf/0/type",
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
        var props1 = true;
      } else if (tag0 === "claim") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.variant === undefined) {
            const err27 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "variant" },
              message: "must have required property '" + "variant" + "'",
            };
            if (vErrors === null) {
              vErrors = [err27];
            } else {
              vErrors.push(err27);
            }
            errors++;
          }
          if (data.statement === undefined) {
            const err28 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "statement" },
              message: "must have required property '" + "statement" + "'",
            };
            if (vErrors === null) {
              vErrors = [err28];
            } else {
              vErrors.push(err28);
            }
            errors++;
          }
          if (data.evidence === undefined) {
            const err29 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "evidence" },
              message: "must have required property '" + "evidence" + "'",
            };
            if (vErrors === null) {
              vErrors = [err29];
            } else {
              vErrors.push(err29);
            }
            errors++;
          }
          if (data.basis === undefined) {
            const err30 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "basis" },
              message: "must have required property '" + "basis" + "'",
            };
            if (vErrors === null) {
              vErrors = [err30];
            } else {
              vErrors.push(err30);
            }
            errors++;
          }
          for (const key3 in data) {
            if (
              !(
                key3 === "variant" ||
                key3 === "statement" ||
                key3 === "basis" ||
                key3 === "follows" ||
                key3 === "evidence"
              )
            ) {
              const err31 = {
                instancePath,
                schemaPath: "#/oneOf/1/additionalProperties",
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
          if (data.variant !== undefined) {
            if ("claim" !== data.variant) {
              const err32 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/1/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "claim" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err32];
              } else {
                vErrors.push(err32);
              }
              errors++;
            }
          }
          if (data.statement !== undefined) {
            let data11 = data.statement;
            if (typeof data11 === "string") {
              if (func2(data11) > 4000) {
                const err33 = {
                  instancePath: instancePath + "/statement",
                  schemaPath: "#/oneOf/1/properties/statement/maxLength",
                  keyword: "maxLength",
                  params: { limit: 4000 },
                  message: "must NOT have more than 4000 characters",
                };
                if (vErrors === null) {
                  vErrors = [err33];
                } else {
                  vErrors.push(err33);
                }
                errors++;
              }
              if (func2(data11) < 1) {
                const err34 = {
                  instancePath: instancePath + "/statement",
                  schemaPath: "#/oneOf/1/properties/statement/minLength",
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
                instancePath: instancePath + "/statement",
                schemaPath: "#/oneOf/1/properties/statement/type",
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
          if (data.basis !== undefined) {
            if (
              !validate27(data.basis, {
                instancePath: instancePath + "/basis",
                parentData: data,
                parentDataProperty: "basis",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate27.errors : vErrors.concat(validate27.errors);
              errors = vErrors.length;
            }
          }
          if (data.follows !== undefined) {
            if (
              !validate37(data.follows, {
                instancePath: instancePath + "/follows",
                parentData: data,
                parentDataProperty: "follows",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate37.errors : vErrors.concat(validate37.errors);
              errors = vErrors.length;
            }
          }
          if (data.evidence !== undefined) {
            let data14 = data.evidence;
            if (Array.isArray(data14)) {
              if (data14.length > 20) {
                const err36 = {
                  instancePath: instancePath + "/evidence",
                  schemaPath: "#/oneOf/1/properties/evidence/maxItems",
                  keyword: "maxItems",
                  params: { limit: 20 },
                  message: "must NOT have more than 20 items",
                };
                if (vErrors === null) {
                  vErrors = [err36];
                } else {
                  vErrors.push(err36);
                }
                errors++;
              }
              const len1 = data14.length;
              for (let i1 = 0; i1 < len1; i1++) {
                if (
                  !validate29(data14[i1], {
                    instancePath: instancePath + "/evidence/" + i1,
                    parentData: data14,
                    parentDataProperty: i1,
                    rootData,
                    dynamicAnchors,
                  })
                ) {
                  vErrors = vErrors === null ? validate29.errors : vErrors.concat(validate29.errors);
                  errors = vErrors.length;
                }
              }
            } else {
              const err37 = {
                instancePath: instancePath + "/evidence",
                schemaPath: "#/oneOf/1/properties/evidence/type",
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
            instancePath,
            schemaPath: "#/oneOf/1/type",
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
        if (props1 !== true) {
          props1 = true;
        }
      } else if (tag0 === "decision") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.variant === undefined) {
            const err39 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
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
          if (data.statement === undefined) {
            const err40 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "statement" },
              message: "must have required property '" + "statement" + "'",
            };
            if (vErrors === null) {
              vErrors = [err40];
            } else {
              vErrors.push(err40);
            }
            errors++;
          }
          if (data.evidence === undefined) {
            const err41 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "evidence" },
              message: "must have required property '" + "evidence" + "'",
            };
            if (vErrors === null) {
              vErrors = [err41];
            } else {
              vErrors.push(err41);
            }
            errors++;
          }
          if (data.basis === undefined) {
            const err42 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "basis" },
              message: "must have required property '" + "basis" + "'",
            };
            if (vErrors === null) {
              vErrors = [err42];
            } else {
              vErrors.push(err42);
            }
            errors++;
          }
          if (data.rationale === undefined) {
            const err43 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "rationale" },
              message: "must have required property '" + "rationale" + "'",
            };
            if (vErrors === null) {
              vErrors = [err43];
            } else {
              vErrors.push(err43);
            }
            errors++;
          }
          for (const key4 in data) {
            if (
              !(
                key4 === "variant" ||
                key4 === "statement" ||
                key4 === "basis" ||
                key4 === "rationale" ||
                key4 === "alternatives" ||
                key4 === "follows" ||
                key4 === "evidence"
              )
            ) {
              const err44 = {
                instancePath,
                schemaPath: "#/oneOf/2/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key4 },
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
            if ("decision" !== data.variant) {
              const err45 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/2/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "decision" },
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
          if (data.statement !== undefined) {
            let data17 = data.statement;
            if (typeof data17 === "string") {
              if (func2(data17) > 4000) {
                const err46 = {
                  instancePath: instancePath + "/statement",
                  schemaPath: "#/oneOf/2/properties/statement/maxLength",
                  keyword: "maxLength",
                  params: { limit: 4000 },
                  message: "must NOT have more than 4000 characters",
                };
                if (vErrors === null) {
                  vErrors = [err46];
                } else {
                  vErrors.push(err46);
                }
                errors++;
              }
              if (func2(data17) < 1) {
                const err47 = {
                  instancePath: instancePath + "/statement",
                  schemaPath: "#/oneOf/2/properties/statement/minLength",
                  keyword: "minLength",
                  params: { limit: 1 },
                  message: "must NOT have fewer than 1 characters",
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
                instancePath: instancePath + "/statement",
                schemaPath: "#/oneOf/2/properties/statement/type",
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
          if (data.basis !== undefined) {
            if (
              !validate27(data.basis, {
                instancePath: instancePath + "/basis",
                parentData: data,
                parentDataProperty: "basis",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate27.errors : vErrors.concat(validate27.errors);
              errors = vErrors.length;
            }
          }
          if (data.rationale !== undefined) {
            let data19 = data.rationale;
            if (typeof data19 === "string") {
              if (func2(data19) > 4000) {
                const err49 = {
                  instancePath: instancePath + "/rationale",
                  schemaPath: "#/oneOf/2/properties/rationale/maxLength",
                  keyword: "maxLength",
                  params: { limit: 4000 },
                  message: "must NOT have more than 4000 characters",
                };
                if (vErrors === null) {
                  vErrors = [err49];
                } else {
                  vErrors.push(err49);
                }
                errors++;
              }
              if (func2(data19) < 1) {
                const err50 = {
                  instancePath: instancePath + "/rationale",
                  schemaPath: "#/oneOf/2/properties/rationale/minLength",
                  keyword: "minLength",
                  params: { limit: 1 },
                  message: "must NOT have fewer than 1 characters",
                };
                if (vErrors === null) {
                  vErrors = [err50];
                } else {
                  vErrors.push(err50);
                }
                errors++;
              }
            } else {
              const err51 = {
                instancePath: instancePath + "/rationale",
                schemaPath: "#/oneOf/2/properties/rationale/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err51];
              } else {
                vErrors.push(err51);
              }
              errors++;
            }
          }
          if (data.alternatives !== undefined) {
            let data20 = data.alternatives;
            if (Array.isArray(data20)) {
              if (data20.length > 20) {
                const err52 = {
                  instancePath: instancePath + "/alternatives",
                  schemaPath: "#/oneOf/2/properties/alternatives/maxItems",
                  keyword: "maxItems",
                  params: { limit: 20 },
                  message: "must NOT have more than 20 items",
                };
                if (vErrors === null) {
                  vErrors = [err52];
                } else {
                  vErrors.push(err52);
                }
                errors++;
              }
              const len2 = data20.length;
              for (let i2 = 0; i2 < len2; i2++) {
                let data21 = data20[i2];
                if (typeof data21 === "string") {
                  if (func2(data21) > 4000) {
                    const err53 = {
                      instancePath: instancePath + "/alternatives/" + i2,
                      schemaPath: "#/oneOf/2/properties/alternatives/items/maxLength",
                      keyword: "maxLength",
                      params: { limit: 4000 },
                      message: "must NOT have more than 4000 characters",
                    };
                    if (vErrors === null) {
                      vErrors = [err53];
                    } else {
                      vErrors.push(err53);
                    }
                    errors++;
                  }
                  if (func2(data21) < 1) {
                    const err54 = {
                      instancePath: instancePath + "/alternatives/" + i2,
                      schemaPath: "#/oneOf/2/properties/alternatives/items/minLength",
                      keyword: "minLength",
                      params: { limit: 1 },
                      message: "must NOT have fewer than 1 characters",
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
                    instancePath: instancePath + "/alternatives/" + i2,
                    schemaPath: "#/oneOf/2/properties/alternatives/items/type",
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
                instancePath: instancePath + "/alternatives",
                schemaPath: "#/oneOf/2/properties/alternatives/type",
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
          if (data.follows !== undefined) {
            if (
              !validate37(data.follows, {
                instancePath: instancePath + "/follows",
                parentData: data,
                parentDataProperty: "follows",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate37.errors : vErrors.concat(validate37.errors);
              errors = vErrors.length;
            }
          }
          if (data.evidence !== undefined) {
            let data23 = data.evidence;
            if (Array.isArray(data23)) {
              if (data23.length > 20) {
                const err57 = {
                  instancePath: instancePath + "/evidence",
                  schemaPath: "#/oneOf/2/properties/evidence/maxItems",
                  keyword: "maxItems",
                  params: { limit: 20 },
                  message: "must NOT have more than 20 items",
                };
                if (vErrors === null) {
                  vErrors = [err57];
                } else {
                  vErrors.push(err57);
                }
                errors++;
              }
              const len3 = data23.length;
              for (let i3 = 0; i3 < len3; i3++) {
                if (
                  !validate29(data23[i3], {
                    instancePath: instancePath + "/evidence/" + i3,
                    parentData: data23,
                    parentDataProperty: i3,
                    rootData,
                    dynamicAnchors,
                  })
                ) {
                  vErrors = vErrors === null ? validate29.errors : vErrors.concat(validate29.errors);
                  errors = vErrors.length;
                }
              }
            } else {
              const err58 = {
                instancePath: instancePath + "/evidence",
                schemaPath: "#/oneOf/2/properties/evidence/type",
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
        } else {
          const err59 = {
            instancePath,
            schemaPath: "#/oneOf/2/type",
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
        if (props1 !== true) {
          props1 = true;
        }
      } else if (tag0 === "suggestion") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.variant === undefined) {
            const err60 = {
              instancePath,
              schemaPath: "#/oneOf/3/required",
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
          if (data.statement === undefined) {
            const err61 = {
              instancePath,
              schemaPath: "#/oneOf/3/required",
              keyword: "required",
              params: { missingProperty: "statement" },
              message: "must have required property '" + "statement" + "'",
            };
            if (vErrors === null) {
              vErrors = [err61];
            } else {
              vErrors.push(err61);
            }
            errors++;
          }
          if (data.evidence === undefined) {
            const err62 = {
              instancePath,
              schemaPath: "#/oneOf/3/required",
              keyword: "required",
              params: { missingProperty: "evidence" },
              message: "must have required property '" + "evidence" + "'",
            };
            if (vErrors === null) {
              vErrors = [err62];
            } else {
              vErrors.push(err62);
            }
            errors++;
          }
          if (data.reason === undefined) {
            const err63 = {
              instancePath,
              schemaPath: "#/oneOf/3/required",
              keyword: "required",
              params: { missingProperty: "reason" },
              message: "must have required property '" + "reason" + "'",
            };
            if (vErrors === null) {
              vErrors = [err63];
            } else {
              vErrors.push(err63);
            }
            errors++;
          }
          for (const key5 in data) {
            if (
              !(
                key5 === "variant" ||
                key5 === "statement" ||
                key5 === "reason" ||
                key5 === "follows" ||
                key5 === "evidence"
              )
            ) {
              const err64 = {
                instancePath,
                schemaPath: "#/oneOf/3/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key5 },
                message: "must NOT have additional properties",
              };
              if (vErrors === null) {
                vErrors = [err64];
              } else {
                vErrors.push(err64);
              }
              errors++;
            }
          }
          if (data.variant !== undefined) {
            if ("suggestion" !== data.variant) {
              const err65 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/3/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "suggestion" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err65];
              } else {
                vErrors.push(err65);
              }
              errors++;
            }
          }
          if (data.statement !== undefined) {
            let data26 = data.statement;
            if (typeof data26 === "string") {
              if (func2(data26) > 4000) {
                const err66 = {
                  instancePath: instancePath + "/statement",
                  schemaPath: "#/oneOf/3/properties/statement/maxLength",
                  keyword: "maxLength",
                  params: { limit: 4000 },
                  message: "must NOT have more than 4000 characters",
                };
                if (vErrors === null) {
                  vErrors = [err66];
                } else {
                  vErrors.push(err66);
                }
                errors++;
              }
              if (func2(data26) < 1) {
                const err67 = {
                  instancePath: instancePath + "/statement",
                  schemaPath: "#/oneOf/3/properties/statement/minLength",
                  keyword: "minLength",
                  params: { limit: 1 },
                  message: "must NOT have fewer than 1 characters",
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
                instancePath: instancePath + "/statement",
                schemaPath: "#/oneOf/3/properties/statement/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err68];
              } else {
                vErrors.push(err68);
              }
              errors++;
            }
          }
          if (data.reason !== undefined) {
            let data27 = data.reason;
            if (typeof data27 === "string") {
              if (func2(data27) > 4000) {
                const err69 = {
                  instancePath: instancePath + "/reason",
                  schemaPath: "#/oneOf/3/properties/reason/maxLength",
                  keyword: "maxLength",
                  params: { limit: 4000 },
                  message: "must NOT have more than 4000 characters",
                };
                if (vErrors === null) {
                  vErrors = [err69];
                } else {
                  vErrors.push(err69);
                }
                errors++;
              }
              if (func2(data27) < 1) {
                const err70 = {
                  instancePath: instancePath + "/reason",
                  schemaPath: "#/oneOf/3/properties/reason/minLength",
                  keyword: "minLength",
                  params: { limit: 1 },
                  message: "must NOT have fewer than 1 characters",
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
                instancePath: instancePath + "/reason",
                schemaPath: "#/oneOf/3/properties/reason/type",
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
          if (data.follows !== undefined) {
            if (
              !validate37(data.follows, {
                instancePath: instancePath + "/follows",
                parentData: data,
                parentDataProperty: "follows",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate37.errors : vErrors.concat(validate37.errors);
              errors = vErrors.length;
            }
          }
          if (data.evidence !== undefined) {
            let data29 = data.evidence;
            if (Array.isArray(data29)) {
              if (data29.length > 20) {
                const err72 = {
                  instancePath: instancePath + "/evidence",
                  schemaPath: "#/oneOf/3/properties/evidence/maxItems",
                  keyword: "maxItems",
                  params: { limit: 20 },
                  message: "must NOT have more than 20 items",
                };
                if (vErrors === null) {
                  vErrors = [err72];
                } else {
                  vErrors.push(err72);
                }
                errors++;
              }
              const len4 = data29.length;
              for (let i4 = 0; i4 < len4; i4++) {
                if (
                  !validate29(data29[i4], {
                    instancePath: instancePath + "/evidence/" + i4,
                    parentData: data29,
                    parentDataProperty: i4,
                    rootData,
                    dynamicAnchors,
                  })
                ) {
                  vErrors = vErrors === null ? validate29.errors : vErrors.concat(validate29.errors);
                  errors = vErrors.length;
                }
              }
            } else {
              const err73 = {
                instancePath: instancePath + "/evidence",
                schemaPath: "#/oneOf/3/properties/evidence/type",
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
        } else {
          const err74 = {
            instancePath,
            schemaPath: "#/oneOf/3/type",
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
      } else if (tag0 === "interpretation") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.variant === undefined) {
            const err75 = {
              instancePath,
              schemaPath: "#/oneOf/4/required",
              keyword: "required",
              params: { missingProperty: "variant" },
              message: "must have required property '" + "variant" + "'",
            };
            if (vErrors === null) {
              vErrors = [err75];
            } else {
              vErrors.push(err75);
            }
            errors++;
          }
          if (data.statement === undefined) {
            const err76 = {
              instancePath,
              schemaPath: "#/oneOf/4/required",
              keyword: "required",
              params: { missingProperty: "statement" },
              message: "must have required property '" + "statement" + "'",
            };
            if (vErrors === null) {
              vErrors = [err76];
            } else {
              vErrors.push(err76);
            }
            errors++;
          }
          if (data.evidence === undefined) {
            const err77 = {
              instancePath,
              schemaPath: "#/oneOf/4/required",
              keyword: "required",
              params: { missingProperty: "evidence" },
              message: "must have required property '" + "evidence" + "'",
            };
            if (vErrors === null) {
              vErrors = [err77];
            } else {
              vErrors.push(err77);
            }
            errors++;
          }
          if (data.basis === undefined) {
            const err78 = {
              instancePath,
              schemaPath: "#/oneOf/4/required",
              keyword: "required",
              params: { missingProperty: "basis" },
              message: "must have required property '" + "basis" + "'",
            };
            if (vErrors === null) {
              vErrors = [err78];
            } else {
              vErrors.push(err78);
            }
            errors++;
          }
          if (data.citationId === undefined) {
            const err79 = {
              instancePath,
              schemaPath: "#/oneOf/4/required",
              keyword: "required",
              params: { missingProperty: "citationId" },
              message: "must have required property '" + "citationId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err79];
            } else {
              vErrors.push(err79);
            }
            errors++;
          }
          if (data.quote === undefined) {
            const err80 = {
              instancePath,
              schemaPath: "#/oneOf/4/required",
              keyword: "required",
              params: { missingProperty: "quote" },
              message: "must have required property '" + "quote" + "'",
            };
            if (vErrors === null) {
              vErrors = [err80];
            } else {
              vErrors.push(err80);
            }
            errors++;
          }
          for (const key6 in data) {
            if (
              !(
                key6 === "variant" ||
                key6 === "statement" ||
                key6 === "basis" ||
                key6 === "citationId" ||
                key6 === "quote" ||
                key6 === "follows" ||
                key6 === "evidence"
              )
            ) {
              const err81 = {
                instancePath,
                schemaPath: "#/oneOf/4/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key6 },
                message: "must NOT have additional properties",
              };
              if (vErrors === null) {
                vErrors = [err81];
              } else {
                vErrors.push(err81);
              }
              errors++;
            }
          }
          if (data.variant !== undefined) {
            if ("interpretation" !== data.variant) {
              const err82 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/4/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "interpretation" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err82];
              } else {
                vErrors.push(err82);
              }
              errors++;
            }
          }
          if (data.statement !== undefined) {
            let data32 = data.statement;
            if (typeof data32 === "string") {
              if (func2(data32) > 4000) {
                const err83 = {
                  instancePath: instancePath + "/statement",
                  schemaPath: "#/oneOf/4/properties/statement/maxLength",
                  keyword: "maxLength",
                  params: { limit: 4000 },
                  message: "must NOT have more than 4000 characters",
                };
                if (vErrors === null) {
                  vErrors = [err83];
                } else {
                  vErrors.push(err83);
                }
                errors++;
              }
              if (func2(data32) < 1) {
                const err84 = {
                  instancePath: instancePath + "/statement",
                  schemaPath: "#/oneOf/4/properties/statement/minLength",
                  keyword: "minLength",
                  params: { limit: 1 },
                  message: "must NOT have fewer than 1 characters",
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
                instancePath: instancePath + "/statement",
                schemaPath: "#/oneOf/4/properties/statement/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err85];
              } else {
                vErrors.push(err85);
              }
              errors++;
            }
          }
          if (data.basis !== undefined) {
            if (
              !validate27(data.basis, {
                instancePath: instancePath + "/basis",
                parentData: data,
                parentDataProperty: "basis",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate27.errors : vErrors.concat(validate27.errors);
              errors = vErrors.length;
            }
          }
          if (data.citationId !== undefined) {
            let data34 = data.citationId;
            if (typeof data34 === "string") {
              if (!pattern4.test(data34)) {
                const err86 = {
                  instancePath: instancePath + "/citationId",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err86];
                } else {
                  vErrors.push(err86);
                }
                errors++;
              }
            } else {
              const err87 = {
                instancePath: instancePath + "/citationId",
                schemaPath: "urn:factory:common:Id:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err87];
              } else {
                vErrors.push(err87);
              }
              errors++;
            }
          }
          if (data.quote !== undefined) {
            let data35 = data.quote;
            if (typeof data35 === "string") {
              if (func2(data35) > 2000) {
                const err88 = {
                  instancePath: instancePath + "/quote",
                  schemaPath: "#/oneOf/4/properties/quote/maxLength",
                  keyword: "maxLength",
                  params: { limit: 2000 },
                  message: "must NOT have more than 2000 characters",
                };
                if (vErrors === null) {
                  vErrors = [err88];
                } else {
                  vErrors.push(err88);
                }
                errors++;
              }
              if (func2(data35) < 1) {
                const err89 = {
                  instancePath: instancePath + "/quote",
                  schemaPath: "#/oneOf/4/properties/quote/minLength",
                  keyword: "minLength",
                  params: { limit: 1 },
                  message: "must NOT have fewer than 1 characters",
                };
                if (vErrors === null) {
                  vErrors = [err89];
                } else {
                  vErrors.push(err89);
                }
                errors++;
              }
            } else {
              const err90 = {
                instancePath: instancePath + "/quote",
                schemaPath: "#/oneOf/4/properties/quote/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err90];
              } else {
                vErrors.push(err90);
              }
              errors++;
            }
          }
          if (data.follows !== undefined) {
            if (
              !validate37(data.follows, {
                instancePath: instancePath + "/follows",
                parentData: data,
                parentDataProperty: "follows",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate37.errors : vErrors.concat(validate37.errors);
              errors = vErrors.length;
            }
          }
          if (data.evidence !== undefined) {
            let data37 = data.evidence;
            if (Array.isArray(data37)) {
              if (data37.length > 20) {
                const err91 = {
                  instancePath: instancePath + "/evidence",
                  schemaPath: "#/oneOf/4/properties/evidence/maxItems",
                  keyword: "maxItems",
                  params: { limit: 20 },
                  message: "must NOT have more than 20 items",
                };
                if (vErrors === null) {
                  vErrors = [err91];
                } else {
                  vErrors.push(err91);
                }
                errors++;
              }
              const len5 = data37.length;
              for (let i5 = 0; i5 < len5; i5++) {
                if (
                  !validate29(data37[i5], {
                    instancePath: instancePath + "/evidence/" + i5,
                    parentData: data37,
                    parentDataProperty: i5,
                    rootData,
                    dynamicAnchors,
                  })
                ) {
                  vErrors = vErrors === null ? validate29.errors : vErrors.concat(validate29.errors);
                  errors = vErrors.length;
                }
              }
            } else {
              const err92 = {
                instancePath: instancePath + "/evidence",
                schemaPath: "#/oneOf/4/properties/evidence/type",
                keyword: "type",
                params: { type: "array" },
                message: "must be array",
              };
              if (vErrors === null) {
                vErrors = [err92];
              } else {
                vErrors.push(err92);
              }
              errors++;
            }
          }
        } else {
          const err93 = {
            instancePath,
            schemaPath: "#/oneOf/4/type",
            keyword: "type",
            params: { type: "object" },
            message: "must be object",
          };
          if (vErrors === null) {
            vErrors = [err93];
          } else {
            vErrors.push(err93);
          }
          errors++;
        }
        if (props1 !== true) {
          props1 = true;
        }
      } else if (tag0 === "correction") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.variant === undefined) {
            const err94 = {
              instancePath,
              schemaPath: "#/oneOf/5/required",
              keyword: "required",
              params: { missingProperty: "variant" },
              message: "must have required property '" + "variant" + "'",
            };
            if (vErrors === null) {
              vErrors = [err94];
            } else {
              vErrors.push(err94);
            }
            errors++;
          }
          if (data.statement === undefined) {
            const err95 = {
              instancePath,
              schemaPath: "#/oneOf/5/required",
              keyword: "required",
              params: { missingProperty: "statement" },
              message: "must have required property '" + "statement" + "'",
            };
            if (vErrors === null) {
              vErrors = [err95];
            } else {
              vErrors.push(err95);
            }
            errors++;
          }
          if (data.evidence === undefined) {
            const err96 = {
              instancePath,
              schemaPath: "#/oneOf/5/required",
              keyword: "required",
              params: { missingProperty: "evidence" },
              message: "must have required property '" + "evidence" + "'",
            };
            if (vErrors === null) {
              vErrors = [err96];
            } else {
              vErrors.push(err96);
            }
            errors++;
          }
          if (data.basis === undefined) {
            const err97 = {
              instancePath,
              schemaPath: "#/oneOf/5/required",
              keyword: "required",
              params: { missingProperty: "basis" },
              message: "must have required property '" + "basis" + "'",
            };
            if (vErrors === null) {
              vErrors = [err97];
            } else {
              vErrors.push(err97);
            }
            errors++;
          }
          if (data.reason === undefined) {
            const err98 = {
              instancePath,
              schemaPath: "#/oneOf/5/required",
              keyword: "required",
              params: { missingProperty: "reason" },
              message: "must have required property '" + "reason" + "'",
            };
            if (vErrors === null) {
              vErrors = [err98];
            } else {
              vErrors.push(err98);
            }
            errors++;
          }
          if (data.follows === undefined) {
            const err99 = {
              instancePath,
              schemaPath: "#/oneOf/5/required",
              keyword: "required",
              params: { missingProperty: "follows" },
              message: "must have required property '" + "follows" + "'",
            };
            if (vErrors === null) {
              vErrors = [err99];
            } else {
              vErrors.push(err99);
            }
            errors++;
          }
          for (const key7 in data) {
            if (
              !(
                key7 === "variant" ||
                key7 === "statement" ||
                key7 === "basis" ||
                key7 === "reason" ||
                key7 === "follows" ||
                key7 === "evidence"
              )
            ) {
              const err100 = {
                instancePath,
                schemaPath: "#/oneOf/5/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key7 },
                message: "must NOT have additional properties",
              };
              if (vErrors === null) {
                vErrors = [err100];
              } else {
                vErrors.push(err100);
              }
              errors++;
            }
          }
          if (data.variant !== undefined) {
            if ("correction" !== data.variant) {
              const err101 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/5/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "correction" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err101];
              } else {
                vErrors.push(err101);
              }
              errors++;
            }
          }
          if (data.statement !== undefined) {
            let data40 = data.statement;
            if (typeof data40 === "string") {
              if (func2(data40) > 4000) {
                const err102 = {
                  instancePath: instancePath + "/statement",
                  schemaPath: "#/oneOf/5/properties/statement/maxLength",
                  keyword: "maxLength",
                  params: { limit: 4000 },
                  message: "must NOT have more than 4000 characters",
                };
                if (vErrors === null) {
                  vErrors = [err102];
                } else {
                  vErrors.push(err102);
                }
                errors++;
              }
              if (func2(data40) < 1) {
                const err103 = {
                  instancePath: instancePath + "/statement",
                  schemaPath: "#/oneOf/5/properties/statement/minLength",
                  keyword: "minLength",
                  params: { limit: 1 },
                  message: "must NOT have fewer than 1 characters",
                };
                if (vErrors === null) {
                  vErrors = [err103];
                } else {
                  vErrors.push(err103);
                }
                errors++;
              }
            } else {
              const err104 = {
                instancePath: instancePath + "/statement",
                schemaPath: "#/oneOf/5/properties/statement/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err104];
              } else {
                vErrors.push(err104);
              }
              errors++;
            }
          }
          if (data.basis !== undefined) {
            if (
              !validate27(data.basis, {
                instancePath: instancePath + "/basis",
                parentData: data,
                parentDataProperty: "basis",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate27.errors : vErrors.concat(validate27.errors);
              errors = vErrors.length;
            }
          }
          if (data.reason !== undefined) {
            let data42 = data.reason;
            if (typeof data42 === "string") {
              if (func2(data42) > 4000) {
                const err105 = {
                  instancePath: instancePath + "/reason",
                  schemaPath: "#/oneOf/5/properties/reason/maxLength",
                  keyword: "maxLength",
                  params: { limit: 4000 },
                  message: "must NOT have more than 4000 characters",
                };
                if (vErrors === null) {
                  vErrors = [err105];
                } else {
                  vErrors.push(err105);
                }
                errors++;
              }
              if (func2(data42) < 1) {
                const err106 = {
                  instancePath: instancePath + "/reason",
                  schemaPath: "#/oneOf/5/properties/reason/minLength",
                  keyword: "minLength",
                  params: { limit: 1 },
                  message: "must NOT have fewer than 1 characters",
                };
                if (vErrors === null) {
                  vErrors = [err106];
                } else {
                  vErrors.push(err106);
                }
                errors++;
              }
            } else {
              const err107 = {
                instancePath: instancePath + "/reason",
                schemaPath: "#/oneOf/5/properties/reason/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err107];
              } else {
                vErrors.push(err107);
              }
              errors++;
            }
          }
          if (data.follows !== undefined) {
            let data43 = data.follows;
            if (data43 && typeof data43 == "object" && !Array.isArray(data43)) {
              if (data43.entryId === undefined) {
                const err108 = {
                  instancePath: instancePath + "/follows",
                  schemaPath: "#/oneOf/5/properties/follows/required",
                  keyword: "required",
                  params: { missingProperty: "entryId" },
                  message: "must have required property '" + "entryId" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err108];
                } else {
                  vErrors.push(err108);
                }
                errors++;
              }
              if (data43.relation === undefined) {
                const err109 = {
                  instancePath: instancePath + "/follows",
                  schemaPath: "#/oneOf/5/properties/follows/required",
                  keyword: "required",
                  params: { missingProperty: "relation" },
                  message: "must have required property '" + "relation" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err109];
                } else {
                  vErrors.push(err109);
                }
                errors++;
              }
              for (const key8 in data43) {
                if (!(key8 === "entryId" || key8 === "relation")) {
                  const err110 = {
                    instancePath: instancePath + "/follows",
                    schemaPath: "#/oneOf/5/properties/follows/additionalProperties",
                    keyword: "additionalProperties",
                    params: { additionalProperty: key8 },
                    message: "must NOT have additional properties",
                  };
                  if (vErrors === null) {
                    vErrors = [err110];
                  } else {
                    vErrors.push(err110);
                  }
                  errors++;
                }
              }
              if (data43.entryId !== undefined) {
                let data44 = data43.entryId;
                if (typeof data44 === "string") {
                  if (!pattern4.test(data44)) {
                    const err111 = {
                      instancePath: instancePath + "/follows/entryId",
                      schemaPath: "urn:factory:common:Id:1/pattern",
                      keyword: "pattern",
                      params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                      message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                    };
                    if (vErrors === null) {
                      vErrors = [err111];
                    } else {
                      vErrors.push(err111);
                    }
                    errors++;
                  }
                } else {
                  const err112 = {
                    instancePath: instancePath + "/follows/entryId",
                    schemaPath: "urn:factory:common:Id:1/type",
                    keyword: "type",
                    params: { type: "string" },
                    message: "must be string",
                  };
                  if (vErrors === null) {
                    vErrors = [err112];
                  } else {
                    vErrors.push(err112);
                  }
                  errors++;
                }
              }
              if (data43.relation !== undefined) {
                let data45 = data43.relation;
                if (typeof data45 !== "string") {
                  const err113 = {
                    instancePath: instancePath + "/follows/relation",
                    schemaPath: "#/oneOf/5/properties/follows/properties/relation/type",
                    keyword: "type",
                    params: { type: "string" },
                    message: "must be string",
                  };
                  if (vErrors === null) {
                    vErrors = [err113];
                  } else {
                    vErrors.push(err113);
                  }
                  errors++;
                }
                if (!(data45 === "refutes" || data45 === "replaces")) {
                  const err114 = {
                    instancePath: instancePath + "/follows/relation",
                    schemaPath: "#/oneOf/5/properties/follows/properties/relation/enum",
                    keyword: "enum",
                    params: { allowedValues: schema60.oneOf[5].properties.follows.properties.relation.enum },
                    message: "must be equal to one of the allowed values",
                  };
                  if (vErrors === null) {
                    vErrors = [err114];
                  } else {
                    vErrors.push(err114);
                  }
                  errors++;
                }
              }
            } else {
              const err115 = {
                instancePath: instancePath + "/follows",
                schemaPath: "#/oneOf/5/properties/follows/type",
                keyword: "type",
                params: { type: "object" },
                message: "must be object",
              };
              if (vErrors === null) {
                vErrors = [err115];
              } else {
                vErrors.push(err115);
              }
              errors++;
            }
          }
          if (data.evidence !== undefined) {
            let data46 = data.evidence;
            if (Array.isArray(data46)) {
              if (data46.length > 20) {
                const err116 = {
                  instancePath: instancePath + "/evidence",
                  schemaPath: "#/oneOf/5/properties/evidence/maxItems",
                  keyword: "maxItems",
                  params: { limit: 20 },
                  message: "must NOT have more than 20 items",
                };
                if (vErrors === null) {
                  vErrors = [err116];
                } else {
                  vErrors.push(err116);
                }
                errors++;
              }
              const len6 = data46.length;
              for (let i6 = 0; i6 < len6; i6++) {
                if (
                  !validate29(data46[i6], {
                    instancePath: instancePath + "/evidence/" + i6,
                    parentData: data46,
                    parentDataProperty: i6,
                    rootData,
                    dynamicAnchors,
                  })
                ) {
                  vErrors = vErrors === null ? validate29.errors : vErrors.concat(validate29.errors);
                  errors = vErrors.length;
                }
              }
            } else {
              const err117 = {
                instancePath: instancePath + "/evidence",
                schemaPath: "#/oneOf/5/properties/evidence/type",
                keyword: "type",
                params: { type: "array" },
                message: "must be array",
              };
              if (vErrors === null) {
                vErrors = [err117];
              } else {
                vErrors.push(err117);
              }
              errors++;
            }
          }
        } else {
          const err118 = {
            instancePath,
            schemaPath: "#/oneOf/5/type",
            keyword: "type",
            params: { type: "object" },
            message: "must be object",
          };
          if (vErrors === null) {
            vErrors = [err118];
          } else {
            vErrors.push(err118);
          }
          errors++;
        }
        if (props1 !== true) {
          props1 = true;
        }
      } else {
        const err119 = {
          instancePath,
          schemaPath: "#/discriminator",
          keyword: "discriminator",
          params: { error: "mapping", tag: "variant", tagValue: tag0 },
          message: 'value of tag "variant" must be in oneOf',
        };
        if (vErrors === null) {
          vErrors = [err119];
        } else {
          vErrors.push(err119);
        }
        errors++;
      }
    } else {
      const err120 = {
        instancePath,
        schemaPath: "#/discriminator",
        keyword: "discriminator",
        params: { error: "tag", tag: "variant", tagValue: tag0 },
        message: 'tag "variant" must be string',
      };
      if (vErrors === null) {
        vErrors = [err120];
      } else {
        vErrors.push(err120);
      }
      errors++;
    }
  } else {
    const err121 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "object" },
      message: "must be object",
    };
    if (vErrors === null) {
      vErrors = [err121];
    } else {
      vErrors.push(err121);
    }
    errors++;
  }
  validate28.errors = vErrors;
  evaluated0.props = props1;
  return errors === 0;
}
validate28.evaluated = { dynamicProps: true, dynamicItems: false };
export const validateEvidenceFollows = validate37;
export const validateEvidenceItem = validate29;
export const validateLedgerEntryView = validate50;
const schema76 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:evidence:LedgerEntryView:1",
  title: "LedgerEntryView",
  description:
    "A ledger entry as read, with its derived standing, dispute flag and follow-up trail. Machine fact entries have no standing; every other entry kind carries one (rule entry-standing). Entries in followUps are in ledger order, which the producer of the page guarantees; a check that is not on the page was proven when the entry was written; a follow-up with disputed true flagged a dispute without changing standing.",
  type: "object",
  additionalProperties: false,
  required: ["ref", "body", "producer", "observedAt", "committedAt", "disputed", "followUps", "labels"],
  properties: {
    ref: { $ref: "urn:factory:common:Ref:1" },
    body: { $ref: "urn:factory:evidence:EvidenceBody:1" },
    producer: { $ref: "urn:factory:common:ActorRef:1" },
    observedAt: { $ref: "urn:factory:common:Instant:1" },
    committedAt: { $ref: "urn:factory:common:Instant:1" },
    machineScope: {
      description: "True only for a machine-scope decision. Absent means project scope.",
      type: "boolean",
    },
    standing: { $ref: "urn:factory:evidence:EntryStanding:1" },
    disputed: { type: "boolean" },
    followUps: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["entryId", "relation", "authority", "effective", "producer", "observedAt"],
        properties: {
          entryId: { $ref: "urn:factory:common:Id:1" },
          relation: { type: "string", enum: ["confirms", "refutes", "replaces"] },
          authority: { type: "string", enum: ["owner", "trusted", "agent"] },
          machineScope: {
            description: "True only when the follow-up itself is a machine-scope decision.",
            type: "boolean",
          },
          effective: { type: "boolean" },
          disputed: { type: "boolean" },
          producer: { $ref: "urn:factory:common:ActorRef:1" },
          observedAt: { $ref: "urn:factory:common:Instant:1" },
          citationId: { $ref: "urn:factory:common:Id:1" },
          checkId: { $ref: "urn:factory:common:Id:1" },
        },
      },
    },
    labels: { $ref: "urn:factory:common:Labels:1" },
  },
};
function validate50(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:evidence:LedgerEntryView:1" */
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
    if (data.ref === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "ref" },
        message: "must have required property '" + "ref" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.body === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "body" },
        message: "must have required property '" + "body" + "'",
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
    if (data.observedAt === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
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
    if (data.committedAt === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "committedAt" },
        message: "must have required property '" + "committedAt" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.disputed === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "disputed" },
        message: "must have required property '" + "disputed" + "'",
      };
      if (vErrors === null) {
        vErrors = [err5];
      } else {
        vErrors.push(err5);
      }
      errors++;
    }
    if (data.followUps === undefined) {
      const err6 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "followUps" },
        message: "must have required property '" + "followUps" + "'",
      };
      if (vErrors === null) {
        vErrors = [err6];
      } else {
        vErrors.push(err6);
      }
      errors++;
    }
    if (data.labels === undefined) {
      const err7 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "labels" },
        message: "must have required property '" + "labels" + "'",
      };
      if (vErrors === null) {
        vErrors = [err7];
      } else {
        vErrors.push(err7);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!func1.call(schema76.properties, key0)) {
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
    if (data.ref !== undefined) {
      if (
        !validate30(data.ref, {
          instancePath: instancePath + "/ref",
          parentData: data,
          parentDataProperty: "ref",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate30.errors : vErrors.concat(validate30.errors);
        errors = vErrors.length;
      }
    }
    if (data.body !== undefined) {
      if (
        !validate28(data.body, {
          instancePath: instancePath + "/body",
          parentData: data,
          parentDataProperty: "body",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate28.errors : vErrors.concat(validate28.errors);
        errors = vErrors.length;
      }
    }
    if (data.producer !== undefined) {
      if (
        !validate21(data.producer, {
          instancePath: instancePath + "/producer",
          parentData: data,
          parentDataProperty: "producer",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate21.errors : vErrors.concat(validate21.errors);
        errors = vErrors.length;
      }
    }
    if (data.observedAt !== undefined) {
      let data3 = data.observedAt;
      if (typeof data3 === "string") {
        if (!pattern12.test(data3)) {
          const err9 = {
            instancePath: instancePath + "/observedAt",
            schemaPath: "urn:factory:common:Instant:1/pattern",
            keyword: "pattern",
            params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
            message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err9];
          } else {
            vErrors.push(err9);
          }
          errors++;
        }
        if (!formats0(data3)) {
          const err10 = {
            instancePath: instancePath + "/observedAt",
            schemaPath: "urn:factory:common:Instant:1/format",
            keyword: "format",
            params: { format: "date-time" },
            message: 'must match format "' + "date-time" + '"',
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
          instancePath: instancePath + "/observedAt",
          schemaPath: "urn:factory:common:Instant:1/type",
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
    if (data.committedAt !== undefined) {
      let data4 = data.committedAt;
      if (typeof data4 === "string") {
        if (!pattern12.test(data4)) {
          const err12 = {
            instancePath: instancePath + "/committedAt",
            schemaPath: "urn:factory:common:Instant:1/pattern",
            keyword: "pattern",
            params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
            message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err12];
          } else {
            vErrors.push(err12);
          }
          errors++;
        }
        if (!formats0(data4)) {
          const err13 = {
            instancePath: instancePath + "/committedAt",
            schemaPath: "urn:factory:common:Instant:1/format",
            keyword: "format",
            params: { format: "date-time" },
            message: 'must match format "' + "date-time" + '"',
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
          instancePath: instancePath + "/committedAt",
          schemaPath: "urn:factory:common:Instant:1/type",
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
    if (data.machineScope !== undefined) {
      if (typeof data.machineScope !== "boolean") {
        const err15 = {
          instancePath: instancePath + "/machineScope",
          schemaPath: "#/properties/machineScope/type",
          keyword: "type",
          params: { type: "boolean" },
          message: "must be boolean",
        };
        if (vErrors === null) {
          vErrors = [err15];
        } else {
          vErrors.push(err15);
        }
        errors++;
      }
    }
    if (data.standing !== undefined) {
      let data6 = data.standing;
      if (typeof data6 !== "string") {
        const err16 = {
          instancePath: instancePath + "/standing",
          schemaPath: "urn:factory:evidence:EntryStanding:1/type",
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
          data6 === "unverified" ||
          data6 === "reported" ||
          data6 === "verified" ||
          data6 === "user_confirmed" ||
          data6 === "pending" ||
          data6 === "accepted" ||
          data6 === "rejected" ||
          data6 === "refuted" ||
          data6 === "superseded"
        )
      ) {
        const err17 = {
          instancePath: instancePath + "/standing",
          schemaPath: "urn:factory:evidence:EntryStanding:1/enum",
          keyword: "enum",
          params: { allowedValues: schema47.enum },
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
    if (data.disputed !== undefined) {
      if (typeof data.disputed !== "boolean") {
        const err18 = {
          instancePath: instancePath + "/disputed",
          schemaPath: "#/properties/disputed/type",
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
    if (data.followUps !== undefined) {
      let data8 = data.followUps;
      if (Array.isArray(data8)) {
        const len0 = data8.length;
        for (let i0 = 0; i0 < len0; i0++) {
          let data9 = data8[i0];
          if (data9 && typeof data9 == "object" && !Array.isArray(data9)) {
            if (data9.entryId === undefined) {
              const err19 = {
                instancePath: instancePath + "/followUps/" + i0,
                schemaPath: "#/properties/followUps/items/required",
                keyword: "required",
                params: { missingProperty: "entryId" },
                message: "must have required property '" + "entryId" + "'",
              };
              if (vErrors === null) {
                vErrors = [err19];
              } else {
                vErrors.push(err19);
              }
              errors++;
            }
            if (data9.relation === undefined) {
              const err20 = {
                instancePath: instancePath + "/followUps/" + i0,
                schemaPath: "#/properties/followUps/items/required",
                keyword: "required",
                params: { missingProperty: "relation" },
                message: "must have required property '" + "relation" + "'",
              };
              if (vErrors === null) {
                vErrors = [err20];
              } else {
                vErrors.push(err20);
              }
              errors++;
            }
            if (data9.authority === undefined) {
              const err21 = {
                instancePath: instancePath + "/followUps/" + i0,
                schemaPath: "#/properties/followUps/items/required",
                keyword: "required",
                params: { missingProperty: "authority" },
                message: "must have required property '" + "authority" + "'",
              };
              if (vErrors === null) {
                vErrors = [err21];
              } else {
                vErrors.push(err21);
              }
              errors++;
            }
            if (data9.effective === undefined) {
              const err22 = {
                instancePath: instancePath + "/followUps/" + i0,
                schemaPath: "#/properties/followUps/items/required",
                keyword: "required",
                params: { missingProperty: "effective" },
                message: "must have required property '" + "effective" + "'",
              };
              if (vErrors === null) {
                vErrors = [err22];
              } else {
                vErrors.push(err22);
              }
              errors++;
            }
            if (data9.producer === undefined) {
              const err23 = {
                instancePath: instancePath + "/followUps/" + i0,
                schemaPath: "#/properties/followUps/items/required",
                keyword: "required",
                params: { missingProperty: "producer" },
                message: "must have required property '" + "producer" + "'",
              };
              if (vErrors === null) {
                vErrors = [err23];
              } else {
                vErrors.push(err23);
              }
              errors++;
            }
            if (data9.observedAt === undefined) {
              const err24 = {
                instancePath: instancePath + "/followUps/" + i0,
                schemaPath: "#/properties/followUps/items/required",
                keyword: "required",
                params: { missingProperty: "observedAt" },
                message: "must have required property '" + "observedAt" + "'",
              };
              if (vErrors === null) {
                vErrors = [err24];
              } else {
                vErrors.push(err24);
              }
              errors++;
            }
            for (const key1 in data9) {
              if (!func1.call(schema76.properties.followUps.items.properties, key1)) {
                const err25 = {
                  instancePath: instancePath + "/followUps/" + i0,
                  schemaPath: "#/properties/followUps/items/additionalProperties",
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
            if (data9.entryId !== undefined) {
              let data10 = data9.entryId;
              if (typeof data10 === "string") {
                if (!pattern4.test(data10)) {
                  const err26 = {
                    instancePath: instancePath + "/followUps/" + i0 + "/entryId",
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
                  instancePath: instancePath + "/followUps/" + i0 + "/entryId",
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
            if (data9.relation !== undefined) {
              let data11 = data9.relation;
              if (typeof data11 !== "string") {
                const err28 = {
                  instancePath: instancePath + "/followUps/" + i0 + "/relation",
                  schemaPath: "#/properties/followUps/items/properties/relation/type",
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
              if (!(data11 === "confirms" || data11 === "refutes" || data11 === "replaces")) {
                const err29 = {
                  instancePath: instancePath + "/followUps/" + i0 + "/relation",
                  schemaPath: "#/properties/followUps/items/properties/relation/enum",
                  keyword: "enum",
                  params: { allowedValues: schema76.properties.followUps.items.properties.relation.enum },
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
            if (data9.authority !== undefined) {
              let data12 = data9.authority;
              if (typeof data12 !== "string") {
                const err30 = {
                  instancePath: instancePath + "/followUps/" + i0 + "/authority",
                  schemaPath: "#/properties/followUps/items/properties/authority/type",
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
              if (!(data12 === "owner" || data12 === "trusted" || data12 === "agent")) {
                const err31 = {
                  instancePath: instancePath + "/followUps/" + i0 + "/authority",
                  schemaPath: "#/properties/followUps/items/properties/authority/enum",
                  keyword: "enum",
                  params: { allowedValues: schema76.properties.followUps.items.properties.authority.enum },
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
            if (data9.machineScope !== undefined) {
              if (typeof data9.machineScope !== "boolean") {
                const err32 = {
                  instancePath: instancePath + "/followUps/" + i0 + "/machineScope",
                  schemaPath: "#/properties/followUps/items/properties/machineScope/type",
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
            if (data9.effective !== undefined) {
              if (typeof data9.effective !== "boolean") {
                const err33 = {
                  instancePath: instancePath + "/followUps/" + i0 + "/effective",
                  schemaPath: "#/properties/followUps/items/properties/effective/type",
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
            if (data9.disputed !== undefined) {
              if (typeof data9.disputed !== "boolean") {
                const err34 = {
                  instancePath: instancePath + "/followUps/" + i0 + "/disputed",
                  schemaPath: "#/properties/followUps/items/properties/disputed/type",
                  keyword: "type",
                  params: { type: "boolean" },
                  message: "must be boolean",
                };
                if (vErrors === null) {
                  vErrors = [err34];
                } else {
                  vErrors.push(err34);
                }
                errors++;
              }
            }
            if (data9.producer !== undefined) {
              if (
                !validate21(data9.producer, {
                  instancePath: instancePath + "/followUps/" + i0 + "/producer",
                  parentData: data9,
                  parentDataProperty: "producer",
                  rootData,
                  dynamicAnchors,
                })
              ) {
                vErrors = vErrors === null ? validate21.errors : vErrors.concat(validate21.errors);
                errors = vErrors.length;
              }
            }
            if (data9.observedAt !== undefined) {
              let data17 = data9.observedAt;
              if (typeof data17 === "string") {
                if (!pattern12.test(data17)) {
                  const err35 = {
                    instancePath: instancePath + "/followUps/" + i0 + "/observedAt",
                    schemaPath: "urn:factory:common:Instant:1/pattern",
                    keyword: "pattern",
                    params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
                    message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
                  };
                  if (vErrors === null) {
                    vErrors = [err35];
                  } else {
                    vErrors.push(err35);
                  }
                  errors++;
                }
                if (!formats0(data17)) {
                  const err36 = {
                    instancePath: instancePath + "/followUps/" + i0 + "/observedAt",
                    schemaPath: "urn:factory:common:Instant:1/format",
                    keyword: "format",
                    params: { format: "date-time" },
                    message: 'must match format "' + "date-time" + '"',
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
                  instancePath: instancePath + "/followUps/" + i0 + "/observedAt",
                  schemaPath: "urn:factory:common:Instant:1/type",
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
            if (data9.citationId !== undefined) {
              let data18 = data9.citationId;
              if (typeof data18 === "string") {
                if (!pattern4.test(data18)) {
                  const err38 = {
                    instancePath: instancePath + "/followUps/" + i0 + "/citationId",
                    schemaPath: "urn:factory:common:Id:1/pattern",
                    keyword: "pattern",
                    params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                    message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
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
                  instancePath: instancePath + "/followUps/" + i0 + "/citationId",
                  schemaPath: "urn:factory:common:Id:1/type",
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
            if (data9.checkId !== undefined) {
              let data19 = data9.checkId;
              if (typeof data19 === "string") {
                if (!pattern4.test(data19)) {
                  const err40 = {
                    instancePath: instancePath + "/followUps/" + i0 + "/checkId",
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
                  instancePath: instancePath + "/followUps/" + i0 + "/checkId",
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
              instancePath: instancePath + "/followUps/" + i0,
              schemaPath: "#/properties/followUps/items/type",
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
          instancePath: instancePath + "/followUps",
          schemaPath: "#/properties/followUps/type",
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
    if (data.labels !== undefined) {
      if (
        !validate23(data.labels, {
          instancePath: instancePath + "/labels",
          parentData: data,
          parentDataProperty: "labels",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate23.errors : vErrors.concat(validate23.errors);
        errors = vErrors.length;
      }
    }
  } else {
    const err44 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "object" },
      message: "must be object",
    };
    if (vErrors === null) {
      vErrors = [err44];
    } else {
      vErrors.push(err44);
    }
    errors++;
  }
  validate50.errors = vErrors;
  return errors === 0;
}
validate50.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateObservation = validate56;
const schema84 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:evidence:Observation:1",
  title: "Observation",
  description:
    "One piece of evidence. The trusted host or gateway allocates evidenceId before accepting it; producer, causation, observation time and labels are kept as they were across buffering, and ingestion compares the digest under that identity. Only the factory's trusted machine actors (service, instance, connector) may record an observed fact, and only for itself; a claim by any other actor, or relayed for one, stays reported (rule observation-origin). schemaId names the producing feature's observation schema.",
  type: "object",
  additionalProperties: false,
  required: [
    "projectId",
    "evidenceId",
    "producer",
    "causation",
    "observedAt",
    "schemaId",
    "digest",
    "classification",
    "content",
  ],
  properties: {
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    evidenceId: { $ref: "urn:factory:common:Id:1" },
    producer: { $ref: "urn:factory:common:ActorRef:1" },
    causation: { $ref: "urn:factory:common:Causation:1" },
    observedAt: { $ref: "urn:factory:common:Instant:1" },
    schemaId: { type: "string", pattern: "^urn:factory:[a-z][a-z0-9-]*:[A-Z][A-Za-z0-9]*:[1-9][0-9]*$" },
    digest: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "canonical" },
    classification: { type: "string", enum: ["observed", "reported"] },
    content: { $ref: "urn:factory:common:ContentOfEvidenceBody:1" },
  },
};
const schema87 = {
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
function validate58(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:common:Causation:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate58.evaluated;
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
  validate58.errors = vErrors;
  evaluated0.props = props0;
  return errors === 0;
}
validate58.evaluated = { dynamicProps: true, dynamicItems: false };
const schema99 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:ContentOfEvidenceBody:1",
  title: "ContentOfEvidenceBody",
  description:
    "The envelope of every contract that carries content: the value inline or by reference, with its labels, provenance and disclosure scope. A template: a field uses it as x-factory-generic { of: Content, arg: <id> }.",
  type: "object",
  additionalProperties: false,
  required: ["schemaId", "value", "labels", "provenanceRef", "disclosureScopeRef"],
  properties: {
    schemaId: {
      description: "The schema of the content, inline or referenced; each instance pins it to its argument.",
      const: "urn:factory:evidence:EvidenceBody:1",
    },
    value: {
      type: "object",
      discriminator: { propertyName: "variant" },
      oneOf: [
        {
          type: "object",
          additionalProperties: false,
          required: ["variant", "data"],
          properties: { variant: { const: "inline" }, data: { $ref: "urn:factory:evidence:EvidenceBody:1" } },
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
                schemaId: { const: "urn:factory:evidence:EvidenceBody:1" },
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
function validate60(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:common:ContentOfEvidenceBody:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate60.evaluated;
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
      if ("urn:factory:evidence:EvidenceBody:1" !== data.schemaId) {
        const err6 = {
          instancePath: instancePath + "/schemaId",
          schemaPath: "#/properties/schemaId/const",
          keyword: "const",
          params: { allowedValue: "urn:factory:evidence:EvidenceBody:1" },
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
                if (
                  !validate28(data1.data, {
                    instancePath: instancePath + "/value/data",
                    parentData: data1,
                    parentDataProperty: "data",
                    rootData,
                    dynamicAnchors,
                  })
                ) {
                  vErrors = vErrors === null ? validate28.errors : vErrors.concat(validate28.errors);
                  errors = vErrors.length;
                }
              }
            } else {
              const err11 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/properties/value/oneOf/0/type",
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
            var props1 = true;
          } else if (tag0 === "ref") {
            if (data1 && typeof data1 == "object" && !Array.isArray(data1)) {
              if (data1.variant === undefined) {
                const err12 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/properties/value/oneOf/1/required",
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
              if (data1.ref === undefined) {
                const err13 = {
                  instancePath: instancePath + "/value",
                  schemaPath: "#/properties/value/oneOf/1/required",
                  keyword: "required",
                  params: { missingProperty: "ref" },
                  message: "must have required property '" + "ref" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err13];
                } else {
                  vErrors.push(err13);
                }
                errors++;
              }
              for (const key2 in data1) {
                if (!(key2 === "variant" || key2 === "ref")) {
                  const err14 = {
                    instancePath: instancePath + "/value",
                    schemaPath: "#/properties/value/oneOf/1/additionalProperties",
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
              if (data1.variant !== undefined) {
                if ("ref" !== data1.variant) {
                  const err15 = {
                    instancePath: instancePath + "/value/variant",
                    schemaPath: "#/properties/value/oneOf/1/properties/variant/const",
                    keyword: "const",
                    params: { allowedValue: "ref" },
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
              if (data1.ref !== undefined) {
                let data5 = data1.ref;
                if (data5 && typeof data5 == "object" && !Array.isArray(data5)) {
                  if (data5.projectId === undefined) {
                    const err16 = {
                      instancePath: instancePath + "/value/ref",
                      schemaPath: "#/properties/value/oneOf/1/properties/ref/required",
                      keyword: "required",
                      params: { missingProperty: "projectId" },
                      message: "must have required property '" + "projectId" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err16];
                    } else {
                      vErrors.push(err16);
                    }
                    errors++;
                  }
                  if (data5.kind === undefined) {
                    const err17 = {
                      instancePath: instancePath + "/value/ref",
                      schemaPath: "#/properties/value/oneOf/1/properties/ref/required",
                      keyword: "required",
                      params: { missingProperty: "kind" },
                      message: "must have required property '" + "kind" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err17];
                    } else {
                      vErrors.push(err17);
                    }
                    errors++;
                  }
                  if (data5.id === undefined) {
                    const err18 = {
                      instancePath: instancePath + "/value/ref",
                      schemaPath: "#/properties/value/oneOf/1/properties/ref/required",
                      keyword: "required",
                      params: { missingProperty: "id" },
                      message: "must have required property '" + "id" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err18];
                    } else {
                      vErrors.push(err18);
                    }
                    errors++;
                  }
                  if (data5.schemaId === undefined) {
                    const err19 = {
                      instancePath: instancePath + "/value/ref",
                      schemaPath: "#/properties/value/oneOf/1/properties/ref/required",
                      keyword: "required",
                      params: { missingProperty: "schemaId" },
                      message: "must have required property '" + "schemaId" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err19];
                    } else {
                      vErrors.push(err19);
                    }
                    errors++;
                  }
                  if (data5.labels === undefined) {
                    const err20 = {
                      instancePath: instancePath + "/value/ref",
                      schemaPath: "#/properties/value/oneOf/1/properties/ref/required",
                      keyword: "required",
                      params: { missingProperty: "labels" },
                      message: "must have required property '" + "labels" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err20];
                    } else {
                      vErrors.push(err20);
                    }
                    errors++;
                  }
                  if (data5.provenanceRef === undefined) {
                    const err21 = {
                      instancePath: instancePath + "/value/ref",
                      schemaPath: "#/properties/value/oneOf/1/properties/ref/required",
                      keyword: "required",
                      params: { missingProperty: "provenanceRef" },
                      message: "must have required property '" + "provenanceRef" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err21];
                    } else {
                      vErrors.push(err21);
                    }
                    errors++;
                  }
                  for (const key3 in data5) {
                    if (!func1.call(schema99.properties.value.oneOf[1].properties.ref.properties, key3)) {
                      const err22 = {
                        instancePath: instancePath + "/value/ref",
                        schemaPath: "#/properties/value/oneOf/1/properties/ref/additionalProperties",
                        keyword: "additionalProperties",
                        params: { additionalProperty: key3 },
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
                  if (data5.projectId !== undefined) {
                    let data6 = data5.projectId;
                    if (typeof data6 === "string") {
                      if (!pattern4.test(data6)) {
                        const err23 = {
                          instancePath: instancePath + "/value/ref/projectId",
                          schemaPath: "urn:factory:common:ProjectId:1/pattern",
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
                        instancePath: instancePath + "/value/ref/projectId",
                        schemaPath: "urn:factory:common:ProjectId:1/type",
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
                  if (data5.kind !== undefined) {
                    let data7 = data5.kind;
                    if (typeof data7 === "string") {
                      if (!pattern38.test(data7)) {
                        const err25 = {
                          instancePath: instancePath + "/value/ref/kind",
                          schemaPath: "#/properties/value/oneOf/1/properties/ref/properties/kind/pattern",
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
                        instancePath: instancePath + "/value/ref/kind",
                        schemaPath: "#/properties/value/oneOf/1/properties/ref/properties/kind/type",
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
                  if (data5.id !== undefined) {
                    let data8 = data5.id;
                    if (typeof data8 === "string") {
                      if (!pattern4.test(data8)) {
                        const err27 = {
                          instancePath: instancePath + "/value/ref/id",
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
                        instancePath: instancePath + "/value/ref/id",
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
                  if (data5.revision !== undefined) {
                    let data9 = data5.revision;
                    if (typeof data9 === "string") {
                      if (!pattern4.test(data9)) {
                        const err29 = {
                          instancePath: instancePath + "/value/ref/revision",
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
                        instancePath: instancePath + "/value/ref/revision",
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
                  if (data5.digest !== undefined) {
                    let data10 = data5.digest;
                    if (typeof data10 === "string") {
                      if (!pattern8.test(data10)) {
                        const err31 = {
                          instancePath: instancePath + "/value/ref/digest",
                          schemaPath: "urn:factory:common:Digest:1/pattern",
                          keyword: "pattern",
                          params: { pattern: "^sha256:[0-9a-f]{64}$" },
                          message: 'must match pattern "' + "^sha256:[0-9a-f]{64}$" + '"',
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
                        instancePath: instancePath + "/value/ref/digest",
                        schemaPath: "urn:factory:common:Digest:1/type",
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
                  if (data5.schemaId !== undefined) {
                    if ("urn:factory:evidence:EvidenceBody:1" !== data5.schemaId) {
                      const err33 = {
                        instancePath: instancePath + "/value/ref/schemaId",
                        schemaPath: "#/properties/value/oneOf/1/properties/ref/properties/schemaId/const",
                        keyword: "const",
                        params: { allowedValue: "urn:factory:evidence:EvidenceBody:1" },
                        message: "must be equal to constant",
                      };
                      if (vErrors === null) {
                        vErrors = [err33];
                      } else {
                        vErrors.push(err33);
                      }
                      errors++;
                    }
                  }
                  if (data5.labels !== undefined) {
                    if (
                      !validate23(data5.labels, {
                        instancePath: instancePath + "/value/ref/labels",
                        parentData: data5,
                        parentDataProperty: "labels",
                        rootData,
                        dynamicAnchors,
                      })
                    ) {
                      vErrors = vErrors === null ? validate23.errors : vErrors.concat(validate23.errors);
                      errors = vErrors.length;
                    }
                  }
                  if (data5.provenanceRef !== undefined) {
                    let data13 = data5.provenanceRef;
                    if (typeof data13 === "string") {
                      if (!pattern4.test(data13)) {
                        const err34 = {
                          instancePath: instancePath + "/value/ref/provenanceRef",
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
                        instancePath: instancePath + "/value/ref/provenanceRef",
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
                  if (data5.released !== undefined) {
                    let data14 = data5.released;
                    if (typeof data14 === "string") {
                      if (!pattern4.test(data14)) {
                        const err36 = {
                          instancePath: instancePath + "/value/ref/released",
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
                        instancePath: instancePath + "/value/ref/released",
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
                } else {
                  const err38 = {
                    instancePath: instancePath + "/value/ref",
                    schemaPath: "#/properties/value/oneOf/1/properties/ref/type",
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
              }
            } else {
              const err39 = {
                instancePath: instancePath + "/value",
                schemaPath: "#/properties/value/oneOf/1/type",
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
            if (props1 !== true) {
              props1 = true;
            }
          } else {
            const err40 = {
              instancePath: instancePath + "/value",
              schemaPath: "#/properties/value/discriminator",
              keyword: "discriminator",
              params: { error: "mapping", tag: "variant", tagValue: tag0 },
              message: 'value of tag "variant" must be in oneOf',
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
            instancePath: instancePath + "/value",
            schemaPath: "#/properties/value/discriminator",
            keyword: "discriminator",
            params: { error: "tag", tag: "variant", tagValue: tag0 },
            message: 'tag "variant" must be string',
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
          schemaPath: "#/properties/value/type",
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
    if (data.labels !== undefined) {
      if (
        !validate23(data.labels, {
          instancePath: instancePath + "/labels",
          parentData: data,
          parentDataProperty: "labels",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate23.errors : vErrors.concat(validate23.errors);
        errors = vErrors.length;
      }
    }
    if (data.provenanceRef !== undefined) {
      let data16 = data.provenanceRef;
      if (typeof data16 === "string") {
        if (!pattern4.test(data16)) {
          const err43 = {
            instancePath: instancePath + "/provenanceRef",
            schemaPath: "urn:factory:common:Id:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
            message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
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
          instancePath: instancePath + "/provenanceRef",
          schemaPath: "urn:factory:common:Id:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err44];
        } else {
          vErrors.push(err44);
        }
        errors++;
      }
    }
    if (data.disclosureScopeRef !== undefined) {
      let data17 = data.disclosureScopeRef;
      if (typeof data17 === "string") {
        if (!pattern4.test(data17)) {
          const err45 = {
            instancePath: instancePath + "/disclosureScopeRef",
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
          instancePath: instancePath + "/disclosureScopeRef",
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
    if (data.released !== undefined) {
      let data18 = data.released;
      if (typeof data18 === "string") {
        if (!pattern4.test(data18)) {
          const err47 = {
            instancePath: instancePath + "/released",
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
          instancePath: instancePath + "/released",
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
  validate60.errors = vErrors;
  return errors === 0;
}
validate60.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
function validate56(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:evidence:Observation:1" */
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
    if (data.evidenceId === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "evidenceId" },
        message: "must have required property '" + "evidenceId" + "'",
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
    if (data.causation === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "causation" },
        message: "must have required property '" + "causation" + "'",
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
    if (data.schemaId === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "schemaId" },
        message: "must have required property '" + "schemaId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err5];
      } else {
        vErrors.push(err5);
      }
      errors++;
    }
    if (data.digest === undefined) {
      const err6 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "digest" },
        message: "must have required property '" + "digest" + "'",
      };
      if (vErrors === null) {
        vErrors = [err6];
      } else {
        vErrors.push(err6);
      }
      errors++;
    }
    if (data.classification === undefined) {
      const err7 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "classification" },
        message: "must have required property '" + "classification" + "'",
      };
      if (vErrors === null) {
        vErrors = [err7];
      } else {
        vErrors.push(err7);
      }
      errors++;
    }
    if (data.content === undefined) {
      const err8 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "content" },
        message: "must have required property '" + "content" + "'",
      };
      if (vErrors === null) {
        vErrors = [err8];
      } else {
        vErrors.push(err8);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!func1.call(schema84.properties, key0)) {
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
    if (data.projectId !== undefined) {
      let data0 = data.projectId;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
          const err10 = {
            instancePath: instancePath + "/projectId",
            schemaPath: "urn:factory:common:ProjectId:1/pattern",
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
          instancePath: instancePath + "/projectId",
          schemaPath: "urn:factory:common:ProjectId:1/type",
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
    if (data.evidenceId !== undefined) {
      let data1 = data.evidenceId;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
          const err12 = {
            instancePath: instancePath + "/evidenceId",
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
          instancePath: instancePath + "/evidenceId",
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
    if (data.producer !== undefined) {
      if (
        !validate21(data.producer, {
          instancePath: instancePath + "/producer",
          parentData: data,
          parentDataProperty: "producer",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate21.errors : vErrors.concat(validate21.errors);
        errors = vErrors.length;
      }
    }
    if (data.causation !== undefined) {
      if (
        !validate58(data.causation, {
          instancePath: instancePath + "/causation",
          parentData: data,
          parentDataProperty: "causation",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate58.errors : vErrors.concat(validate58.errors);
        errors = vErrors.length;
      }
    }
    if (data.observedAt !== undefined) {
      let data4 = data.observedAt;
      if (typeof data4 === "string") {
        if (!pattern12.test(data4)) {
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
        if (!formats0(data4)) {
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
    if (data.schemaId !== undefined) {
      let data5 = data.schemaId;
      if (typeof data5 === "string") {
        if (!pattern42.test(data5)) {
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
    if (data.digest !== undefined) {
      let data6 = data.digest;
      if (typeof data6 === "string") {
        if (!pattern8.test(data6)) {
          const err19 = {
            instancePath: instancePath + "/digest",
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
          instancePath: instancePath + "/digest",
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
    if (data.classification !== undefined) {
      let data7 = data.classification;
      if (typeof data7 !== "string") {
        const err21 = {
          instancePath: instancePath + "/classification",
          schemaPath: "#/properties/classification/type",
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
      if (!(data7 === "observed" || data7 === "reported")) {
        const err22 = {
          instancePath: instancePath + "/classification",
          schemaPath: "#/properties/classification/enum",
          keyword: "enum",
          params: { allowedValues: schema84.properties.classification.enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err22];
        } else {
          vErrors.push(err22);
        }
        errors++;
      }
    }
    if (data.content !== undefined) {
      if (
        !validate60(data.content, {
          instancePath: instancePath + "/content",
          parentData: data,
          parentDataProperty: "content",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate60.errors : vErrors.concat(validate60.errors);
        errors = vErrors.length;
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
  validate56.errors = vErrors;
  return errors === 0;
}
validate56.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateWorkContext = validate65;
const schema109 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:evidence:WorkContext:1",
  title: "WorkContext",
  description:
    "The briefing for an item at one revision and named depth (summary, decisions or full), as get_work_context returns it after the presentation check. Every reference carries its project and labels; labels is their join, so the briefing never reads cleaner than anything it points to or inlines (rule context-labels-retained), and its spend, when measured, is the spend of this item (rule context-item-bound). A reference or keyed row appears once per list (rule keys-distinct). Non-fact brief entries carry their derived standing, and user_confirmed or accepted entries name their confirming entry (rule entry-standing). An expired transcript records expiredAt, distinct from quarantined and redacted (rule transcript-expiry), and does not erase the decisions.",
  type: "object",
  additionalProperties: false,
  required: [
    "projectId",
    "itemRef",
    "asOfRevision",
    "depth",
    "status",
    "entries",
    "approvals",
    "omitted",
    "summaryRefs",
    "timelineRefs",
    "decisions",
    "artifactRefs",
    "sessionRefs",
    "pullRequestRefs",
    "checkIns",
    "adrRefs",
    "knowledgeRefs",
    "openThreads",
    "openSteers",
    "humanSteps",
    "linkedItems",
    "transcriptAvailability",
    "labels",
  ],
  properties: {
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    itemRef: { $ref: "urn:factory:common:ItemId:1" },
    asOfRevision: { $ref: "urn:factory:common:Id:1" },
    depth: { type: "string", enum: ["summary", "decisions", "full"] },
    status: { type: "string", pattern: "^[a-z][a-z0-9_]{0,63}$" },
    entries: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["ref", "kind", "statement", "disputed", "observedAt", "producer"],
        properties: {
          ref: { $ref: "urn:factory:common:Ref:1" },
          kind: { type: "string", enum: ["fact", "claim", "decision", "suggestion", "interpretation", "correction"] },
          statement: { type: "string", minLength: 1, maxLength: 4000 },
          standing: { $ref: "urn:factory:evidence:EntryStanding:1" },
          disputed: { type: "boolean" },
          observedAt: { $ref: "urn:factory:common:Instant:1" },
          producer: { $ref: "urn:factory:common:ActorRef:1" },
          rationale: { type: "string", minLength: 1, maxLength: 4000 },
          verifyBy: { type: "string", minLength: 1, maxLength: 4000, pattern: "\\S" },
          quote: { type: "string", minLength: 1, maxLength: 2000 },
          citationId: { $ref: "urn:factory:common:Id:1" },
          confirmedBy: {
            type: "object",
            additionalProperties: false,
            required: ["entryId", "actor", "at", "citationId"],
            properties: {
              entryId: { $ref: "urn:factory:common:Id:1" },
              actor: { $ref: "urn:factory:common:ActorRef:1" },
              at: { $ref: "urn:factory:common:Instant:1" },
              citationId: { $ref: "urn:factory:common:Id:1" },
              quote: { type: "string", minLength: 1, maxLength: 2000 },
            },
          },
        },
      },
    },
    approvals: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["ref", "state", "subject"],
        properties: {
          ref: { $ref: "urn:factory:common:Ref:1" },
          state: { type: "string", enum: ["pending", "approved", "denied", "expired", "voided", "consumed"] },
          subject: { type: "string", minLength: 1, maxLength: 1024 },
          actor: { $ref: "urn:factory:common:ActorRef:1" },
          decidedAt: { $ref: "urn:factory:common:Instant:1" },
          citationId: { $ref: "urn:factory:common:Id:1" },
        },
      },
    },
    latestSummary: {
      type: "object",
      additionalProperties: false,
      required: ["ref", "text", "origin", "role", "createdAt", "entriesSince"],
      properties: {
        ref: { $ref: "urn:factory:common:Ref:1" },
        text: { type: "string", minLength: 1, maxLength: 16000 },
        origin: { type: "string", enum: ["run_result", "outline"] },
        role: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
        createdAt: { $ref: "urn:factory:common:Instant:1" },
        entriesSince: { type: "integer", minimum: 0, maximum: 9007199254740991 },
      },
    },
    omitted: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["section", "count"],
        properties: {
          section: { type: "string", pattern: "^[a-z][A-Za-z0-9_]{0,63}$" },
          count: { type: "integer", minimum: 1, maximum: 9007199254740991 },
        },
      },
    },
    unavailable: {
      description:
        "The fields of this object that the server does not provide yet. Such a field is empty or absent because it is not known, not because there is nothing. A field not named here has what the depth includes.",
      type: "array",
      uniqueItems: true,
      "x-factory-set": true,
      items: { type: "string", pattern: "^[a-z][A-Za-z0-9_]{0,63}$" },
    },
    summaryRefs: {
      type: "array",
      uniqueItems: true,
      "x-factory-set": true,
      items: { $ref: "urn:factory:common:Ref:1" },
    },
    timelineRefs: { description: "In timeline order.", type: "array", items: { $ref: "urn:factory:common:Ref:1" } },
    decisions: { type: "array", uniqueItems: true, "x-factory-set": true, items: { $ref: "urn:factory:common:Ref:1" } },
    artifactRefs: {
      type: "array",
      uniqueItems: true,
      "x-factory-set": true,
      items: { $ref: "urn:factory:common:Ref:1" },
    },
    sessionRefs: {
      type: "array",
      uniqueItems: true,
      "x-factory-set": true,
      items: { $ref: "urn:factory:common:Ref:1" },
    },
    pullRequestRefs: {
      type: "array",
      uniqueItems: true,
      "x-factory-set": true,
      items: { $ref: "urn:factory:common:Ref:1" },
    },
    checkIns: { type: "array", uniqueItems: true, "x-factory-set": true, items: { $ref: "urn:factory:common:Ref:1" } },
    adrRefs: { type: "array", uniqueItems: true, "x-factory-set": true, items: { $ref: "urn:factory:common:Ref:1" } },
    knowledgeRefs: {
      type: "array",
      uniqueItems: true,
      "x-factory-set": true,
      items: { $ref: "urn:factory:common:Ref:1" },
    },
    openThreads: {
      type: "array",
      uniqueItems: true,
      "x-factory-set": true,
      items: { $ref: "urn:factory:common:Ref:1" },
    },
    openSteers: {
      type: "array",
      uniqueItems: true,
      "x-factory-set": true,
      items: { $ref: "urn:factory:common:Ref:1" },
    },
    humanSteps: {
      type: "array",
      uniqueItems: true,
      "x-factory-set": true,
      items: { $ref: "urn:factory:common:Ref:1" },
    },
    linkedItems: {
      type: "array",
      uniqueItems: true,
      "x-factory-set": true,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["itemId", "kind"],
        properties: {
          itemId: { $ref: "urn:factory:common:ItemId:1" },
          kind: { type: "string", enum: ["spawned", "blocks", "informs", "revisits", "relates"] },
        },
      },
    },
    spend: { $ref: "urn:factory:usage:SpendRollup:1" },
    transcriptAvailability: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["sessionId", "status"],
        properties: {
          sessionId: { $ref: "urn:factory:common:Id:1" },
          status: { type: "string", enum: ["available", "expired", "quarantined", "redacted"] },
          expiredAt: { $ref: "urn:factory:common:Instant:1" },
        },
      },
    },
    labels: { $ref: "urn:factory:common:Labels:1" },
  },
};
const pattern92 = new RegExp("^[a-z][A-Za-z0-9_]{0,63}$", "u");
const schema123 = {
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
const schema129 = {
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
const schema130 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:Money:1",
  title: "Money",
  description: "An exact decimal amount with its currency or unit; never a binary floating-point number.",
  type: "object",
  additionalProperties: false,
  required: ["amount", "currency"],
  properties: { amount: { type: "string", pattern: "^-?\\d+(\\.\\d+)?$" }, currency: { type: "string", minLength: 1 } },
};
const schema131 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:usage:MeasurementQuality:1",
  title: "MeasurementQuality",
  description:
    "The one shared measurement-quality enum. measured is a verified direct measurement; reported is a provider or harness assertion with no independent measurement; estimated is an inferred quantity. Quality, availability and freshness are independent.",
  type: "string",
  enum: ["measured", "reported", "estimated"],
};
const pattern100 = new RegExp("^-?\\d+(\\.\\d+)?$", "u");
function validate85(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:usage:SpendTotal:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate85.evaluated;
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
            if (!pattern100.test(data1)) {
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
            if (func2(data2) < 1) {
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
          params: { allowedValues: schema131.enum },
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
  validate85.errors = vErrors;
  return errors === 0;
}
validate85.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
const schema132 = {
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
function validate87(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:usage:UsageQuantity:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate87.evaluated;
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
        if (!pattern38.test(data0)) {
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
          params: { allowedValues: schema131.enum },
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
  validate87.errors = vErrors;
  return errors === 0;
}
validate87.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
function validate84(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:usage:SpendRollup:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate84.evaluated;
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
      if (!func1.call(schema123.properties, key0)) {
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
        if (!pattern4.test(data0)) {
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
        if (!pattern4.test(data1)) {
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
        if (!pattern4.test(data2)) {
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
          params: { allowedValues: schema123.properties.scope.enum },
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
            if (!pattern4.test(data5)) {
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
                if (!pattern4.test(data8)) {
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
                    !validate85(data9[i3], {
                      instancePath: instancePath + "/byItem/" + i2 + "/totalsByCurrency/" + i3,
                      parentData: data9,
                      parentDataProperty: i3,
                      rootData,
                      dynamicAnchors,
                    })
                  ) {
                    vErrors = vErrors === null ? validate85.errors : vErrors.concat(validate85.errors);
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
                    !validate87(data11[i4], {
                      instancePath: instancePath + "/byItem/" + i2 + "/quantitiesByUnit/" + i4,
                      parentData: data11,
                      parentDataProperty: i4,
                      rootData,
                      dynamicAnchors,
                    })
                  ) {
                    vErrors = vErrors === null ? validate87.errors : vErrors.concat(validate87.errors);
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
            !validate85(data13[i5], {
              instancePath: instancePath + "/totalsByCurrency/" + i5,
              parentData: data13,
              parentDataProperty: i5,
              rootData,
              dynamicAnchors,
            })
          ) {
            vErrors = vErrors === null ? validate85.errors : vErrors.concat(validate85.errors);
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
            !validate87(data15[i6], {
              instancePath: instancePath + "/quantitiesByUnit/" + i6,
              parentData: data15,
              parentDataProperty: i6,
              rootData,
              dynamicAnchors,
            })
          ) {
            vErrors = vErrors === null ? validate87.errors : vErrors.concat(validate87.errors);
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
                if (!pattern4.test(data19)) {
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
                if (!pattern4.test(data20)) {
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
                if (!pattern4.test(data23)) {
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
                if (!pattern4.test(data24)) {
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
          params: { allowedValues: schema123.properties.completeness.enum },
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
              params: { allowedValues: schema123.properties.gaps.items.enum },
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
            if (!pattern4.test(data29)) {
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
  validate84.errors = vErrors;
  return errors === 0;
}
validate84.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
function validate65(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:evidence:WorkContext:1" */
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
    if (data.itemRef === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "itemRef" },
        message: "must have required property '" + "itemRef" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.asOfRevision === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "asOfRevision" },
        message: "must have required property '" + "asOfRevision" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.depth === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "depth" },
        message: "must have required property '" + "depth" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.status === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "status" },
        message: "must have required property '" + "status" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.entries === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "entries" },
        message: "must have required property '" + "entries" + "'",
      };
      if (vErrors === null) {
        vErrors = [err5];
      } else {
        vErrors.push(err5);
      }
      errors++;
    }
    if (data.approvals === undefined) {
      const err6 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "approvals" },
        message: "must have required property '" + "approvals" + "'",
      };
      if (vErrors === null) {
        vErrors = [err6];
      } else {
        vErrors.push(err6);
      }
      errors++;
    }
    if (data.omitted === undefined) {
      const err7 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "omitted" },
        message: "must have required property '" + "omitted" + "'",
      };
      if (vErrors === null) {
        vErrors = [err7];
      } else {
        vErrors.push(err7);
      }
      errors++;
    }
    if (data.summaryRefs === undefined) {
      const err8 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "summaryRefs" },
        message: "must have required property '" + "summaryRefs" + "'",
      };
      if (vErrors === null) {
        vErrors = [err8];
      } else {
        vErrors.push(err8);
      }
      errors++;
    }
    if (data.timelineRefs === undefined) {
      const err9 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "timelineRefs" },
        message: "must have required property '" + "timelineRefs" + "'",
      };
      if (vErrors === null) {
        vErrors = [err9];
      } else {
        vErrors.push(err9);
      }
      errors++;
    }
    if (data.decisions === undefined) {
      const err10 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "decisions" },
        message: "must have required property '" + "decisions" + "'",
      };
      if (vErrors === null) {
        vErrors = [err10];
      } else {
        vErrors.push(err10);
      }
      errors++;
    }
    if (data.artifactRefs === undefined) {
      const err11 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "artifactRefs" },
        message: "must have required property '" + "artifactRefs" + "'",
      };
      if (vErrors === null) {
        vErrors = [err11];
      } else {
        vErrors.push(err11);
      }
      errors++;
    }
    if (data.sessionRefs === undefined) {
      const err12 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "sessionRefs" },
        message: "must have required property '" + "sessionRefs" + "'",
      };
      if (vErrors === null) {
        vErrors = [err12];
      } else {
        vErrors.push(err12);
      }
      errors++;
    }
    if (data.pullRequestRefs === undefined) {
      const err13 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "pullRequestRefs" },
        message: "must have required property '" + "pullRequestRefs" + "'",
      };
      if (vErrors === null) {
        vErrors = [err13];
      } else {
        vErrors.push(err13);
      }
      errors++;
    }
    if (data.checkIns === undefined) {
      const err14 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "checkIns" },
        message: "must have required property '" + "checkIns" + "'",
      };
      if (vErrors === null) {
        vErrors = [err14];
      } else {
        vErrors.push(err14);
      }
      errors++;
    }
    if (data.adrRefs === undefined) {
      const err15 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "adrRefs" },
        message: "must have required property '" + "adrRefs" + "'",
      };
      if (vErrors === null) {
        vErrors = [err15];
      } else {
        vErrors.push(err15);
      }
      errors++;
    }
    if (data.knowledgeRefs === undefined) {
      const err16 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "knowledgeRefs" },
        message: "must have required property '" + "knowledgeRefs" + "'",
      };
      if (vErrors === null) {
        vErrors = [err16];
      } else {
        vErrors.push(err16);
      }
      errors++;
    }
    if (data.openThreads === undefined) {
      const err17 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "openThreads" },
        message: "must have required property '" + "openThreads" + "'",
      };
      if (vErrors === null) {
        vErrors = [err17];
      } else {
        vErrors.push(err17);
      }
      errors++;
    }
    if (data.openSteers === undefined) {
      const err18 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "openSteers" },
        message: "must have required property '" + "openSteers" + "'",
      };
      if (vErrors === null) {
        vErrors = [err18];
      } else {
        vErrors.push(err18);
      }
      errors++;
    }
    if (data.humanSteps === undefined) {
      const err19 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "humanSteps" },
        message: "must have required property '" + "humanSteps" + "'",
      };
      if (vErrors === null) {
        vErrors = [err19];
      } else {
        vErrors.push(err19);
      }
      errors++;
    }
    if (data.linkedItems === undefined) {
      const err20 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "linkedItems" },
        message: "must have required property '" + "linkedItems" + "'",
      };
      if (vErrors === null) {
        vErrors = [err20];
      } else {
        vErrors.push(err20);
      }
      errors++;
    }
    if (data.transcriptAvailability === undefined) {
      const err21 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "transcriptAvailability" },
        message: "must have required property '" + "transcriptAvailability" + "'",
      };
      if (vErrors === null) {
        vErrors = [err21];
      } else {
        vErrors.push(err21);
      }
      errors++;
    }
    if (data.labels === undefined) {
      const err22 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "labels" },
        message: "must have required property '" + "labels" + "'",
      };
      if (vErrors === null) {
        vErrors = [err22];
      } else {
        vErrors.push(err22);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!func1.call(schema109.properties, key0)) {
        const err23 = {
          instancePath,
          schemaPath: "#/additionalProperties",
          keyword: "additionalProperties",
          params: { additionalProperty: key0 },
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
    if (data.projectId !== undefined) {
      let data0 = data.projectId;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
          const err24 = {
            instancePath: instancePath + "/projectId",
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
          instancePath: instancePath + "/projectId",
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
    if (data.itemRef !== undefined) {
      let data1 = data.itemRef;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
          const err26 = {
            instancePath: instancePath + "/itemRef",
            schemaPath: "urn:factory:common:ItemId:1/pattern",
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
          instancePath: instancePath + "/itemRef",
          schemaPath: "urn:factory:common:ItemId:1/type",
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
    if (data.asOfRevision !== undefined) {
      let data2 = data.asOfRevision;
      if (typeof data2 === "string") {
        if (!pattern4.test(data2)) {
          const err28 = {
            instancePath: instancePath + "/asOfRevision",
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
          instancePath: instancePath + "/asOfRevision",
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
    if (data.depth !== undefined) {
      let data3 = data.depth;
      if (typeof data3 !== "string") {
        const err30 = {
          instancePath: instancePath + "/depth",
          schemaPath: "#/properties/depth/type",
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
      if (!(data3 === "summary" || data3 === "decisions" || data3 === "full")) {
        const err31 = {
          instancePath: instancePath + "/depth",
          schemaPath: "#/properties/depth/enum",
          keyword: "enum",
          params: { allowedValues: schema109.properties.depth.enum },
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
    if (data.status !== undefined) {
      let data4 = data.status;
      if (typeof data4 === "string") {
        if (!pattern38.test(data4)) {
          const err32 = {
            instancePath: instancePath + "/status",
            schemaPath: "#/properties/status/pattern",
            keyword: "pattern",
            params: { pattern: "^[a-z][a-z0-9_]{0,63}$" },
            message: 'must match pattern "' + "^[a-z][a-z0-9_]{0,63}$" + '"',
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
          instancePath: instancePath + "/status",
          schemaPath: "#/properties/status/type",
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
    if (data.entries !== undefined) {
      let data5 = data.entries;
      if (Array.isArray(data5)) {
        const len0 = data5.length;
        for (let i0 = 0; i0 < len0; i0++) {
          let data6 = data5[i0];
          if (data6 && typeof data6 == "object" && !Array.isArray(data6)) {
            if (data6.ref === undefined) {
              const err34 = {
                instancePath: instancePath + "/entries/" + i0,
                schemaPath: "#/properties/entries/items/required",
                keyword: "required",
                params: { missingProperty: "ref" },
                message: "must have required property '" + "ref" + "'",
              };
              if (vErrors === null) {
                vErrors = [err34];
              } else {
                vErrors.push(err34);
              }
              errors++;
            }
            if (data6.kind === undefined) {
              const err35 = {
                instancePath: instancePath + "/entries/" + i0,
                schemaPath: "#/properties/entries/items/required",
                keyword: "required",
                params: { missingProperty: "kind" },
                message: "must have required property '" + "kind" + "'",
              };
              if (vErrors === null) {
                vErrors = [err35];
              } else {
                vErrors.push(err35);
              }
              errors++;
            }
            if (data6.statement === undefined) {
              const err36 = {
                instancePath: instancePath + "/entries/" + i0,
                schemaPath: "#/properties/entries/items/required",
                keyword: "required",
                params: { missingProperty: "statement" },
                message: "must have required property '" + "statement" + "'",
              };
              if (vErrors === null) {
                vErrors = [err36];
              } else {
                vErrors.push(err36);
              }
              errors++;
            }
            if (data6.disputed === undefined) {
              const err37 = {
                instancePath: instancePath + "/entries/" + i0,
                schemaPath: "#/properties/entries/items/required",
                keyword: "required",
                params: { missingProperty: "disputed" },
                message: "must have required property '" + "disputed" + "'",
              };
              if (vErrors === null) {
                vErrors = [err37];
              } else {
                vErrors.push(err37);
              }
              errors++;
            }
            if (data6.observedAt === undefined) {
              const err38 = {
                instancePath: instancePath + "/entries/" + i0,
                schemaPath: "#/properties/entries/items/required",
                keyword: "required",
                params: { missingProperty: "observedAt" },
                message: "must have required property '" + "observedAt" + "'",
              };
              if (vErrors === null) {
                vErrors = [err38];
              } else {
                vErrors.push(err38);
              }
              errors++;
            }
            if (data6.producer === undefined) {
              const err39 = {
                instancePath: instancePath + "/entries/" + i0,
                schemaPath: "#/properties/entries/items/required",
                keyword: "required",
                params: { missingProperty: "producer" },
                message: "must have required property '" + "producer" + "'",
              };
              if (vErrors === null) {
                vErrors = [err39];
              } else {
                vErrors.push(err39);
              }
              errors++;
            }
            for (const key1 in data6) {
              if (!func1.call(schema109.properties.entries.items.properties, key1)) {
                const err40 = {
                  instancePath: instancePath + "/entries/" + i0,
                  schemaPath: "#/properties/entries/items/additionalProperties",
                  keyword: "additionalProperties",
                  params: { additionalProperty: key1 },
                  message: "must NOT have additional properties",
                };
                if (vErrors === null) {
                  vErrors = [err40];
                } else {
                  vErrors.push(err40);
                }
                errors++;
              }
            }
            if (data6.ref !== undefined) {
              if (
                !validate30(data6.ref, {
                  instancePath: instancePath + "/entries/" + i0 + "/ref",
                  parentData: data6,
                  parentDataProperty: "ref",
                  rootData,
                  dynamicAnchors,
                })
              ) {
                vErrors = vErrors === null ? validate30.errors : vErrors.concat(validate30.errors);
                errors = vErrors.length;
              }
            }
            if (data6.kind !== undefined) {
              let data8 = data6.kind;
              if (typeof data8 !== "string") {
                const err41 = {
                  instancePath: instancePath + "/entries/" + i0 + "/kind",
                  schemaPath: "#/properties/entries/items/properties/kind/type",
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
                  data8 === "fact" ||
                  data8 === "claim" ||
                  data8 === "decision" ||
                  data8 === "suggestion" ||
                  data8 === "interpretation" ||
                  data8 === "correction"
                )
              ) {
                const err42 = {
                  instancePath: instancePath + "/entries/" + i0 + "/kind",
                  schemaPath: "#/properties/entries/items/properties/kind/enum",
                  keyword: "enum",
                  params: { allowedValues: schema109.properties.entries.items.properties.kind.enum },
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
            if (data6.statement !== undefined) {
              let data9 = data6.statement;
              if (typeof data9 === "string") {
                if (func2(data9) > 4000) {
                  const err43 = {
                    instancePath: instancePath + "/entries/" + i0 + "/statement",
                    schemaPath: "#/properties/entries/items/properties/statement/maxLength",
                    keyword: "maxLength",
                    params: { limit: 4000 },
                    message: "must NOT have more than 4000 characters",
                  };
                  if (vErrors === null) {
                    vErrors = [err43];
                  } else {
                    vErrors.push(err43);
                  }
                  errors++;
                }
                if (func2(data9) < 1) {
                  const err44 = {
                    instancePath: instancePath + "/entries/" + i0 + "/statement",
                    schemaPath: "#/properties/entries/items/properties/statement/minLength",
                    keyword: "minLength",
                    params: { limit: 1 },
                    message: "must NOT have fewer than 1 characters",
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
                  instancePath: instancePath + "/entries/" + i0 + "/statement",
                  schemaPath: "#/properties/entries/items/properties/statement/type",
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
            if (data6.standing !== undefined) {
              let data10 = data6.standing;
              if (typeof data10 !== "string") {
                const err46 = {
                  instancePath: instancePath + "/entries/" + i0 + "/standing",
                  schemaPath: "urn:factory:evidence:EntryStanding:1/type",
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
              if (
                !(
                  data10 === "unverified" ||
                  data10 === "reported" ||
                  data10 === "verified" ||
                  data10 === "user_confirmed" ||
                  data10 === "pending" ||
                  data10 === "accepted" ||
                  data10 === "rejected" ||
                  data10 === "refuted" ||
                  data10 === "superseded"
                )
              ) {
                const err47 = {
                  instancePath: instancePath + "/entries/" + i0 + "/standing",
                  schemaPath: "urn:factory:evidence:EntryStanding:1/enum",
                  keyword: "enum",
                  params: { allowedValues: schema47.enum },
                  message: "must be equal to one of the allowed values",
                };
                if (vErrors === null) {
                  vErrors = [err47];
                } else {
                  vErrors.push(err47);
                }
                errors++;
              }
            }
            if (data6.disputed !== undefined) {
              if (typeof data6.disputed !== "boolean") {
                const err48 = {
                  instancePath: instancePath + "/entries/" + i0 + "/disputed",
                  schemaPath: "#/properties/entries/items/properties/disputed/type",
                  keyword: "type",
                  params: { type: "boolean" },
                  message: "must be boolean",
                };
                if (vErrors === null) {
                  vErrors = [err48];
                } else {
                  vErrors.push(err48);
                }
                errors++;
              }
            }
            if (data6.observedAt !== undefined) {
              let data12 = data6.observedAt;
              if (typeof data12 === "string") {
                if (!pattern12.test(data12)) {
                  const err49 = {
                    instancePath: instancePath + "/entries/" + i0 + "/observedAt",
                    schemaPath: "urn:factory:common:Instant:1/pattern",
                    keyword: "pattern",
                    params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
                    message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
                  };
                  if (vErrors === null) {
                    vErrors = [err49];
                  } else {
                    vErrors.push(err49);
                  }
                  errors++;
                }
                if (!formats0(data12)) {
                  const err50 = {
                    instancePath: instancePath + "/entries/" + i0 + "/observedAt",
                    schemaPath: "urn:factory:common:Instant:1/format",
                    keyword: "format",
                    params: { format: "date-time" },
                    message: 'must match format "' + "date-time" + '"',
                  };
                  if (vErrors === null) {
                    vErrors = [err50];
                  } else {
                    vErrors.push(err50);
                  }
                  errors++;
                }
              } else {
                const err51 = {
                  instancePath: instancePath + "/entries/" + i0 + "/observedAt",
                  schemaPath: "urn:factory:common:Instant:1/type",
                  keyword: "type",
                  params: { type: "string" },
                  message: "must be string",
                };
                if (vErrors === null) {
                  vErrors = [err51];
                } else {
                  vErrors.push(err51);
                }
                errors++;
              }
            }
            if (data6.producer !== undefined) {
              if (
                !validate21(data6.producer, {
                  instancePath: instancePath + "/entries/" + i0 + "/producer",
                  parentData: data6,
                  parentDataProperty: "producer",
                  rootData,
                  dynamicAnchors,
                })
              ) {
                vErrors = vErrors === null ? validate21.errors : vErrors.concat(validate21.errors);
                errors = vErrors.length;
              }
            }
            if (data6.rationale !== undefined) {
              let data14 = data6.rationale;
              if (typeof data14 === "string") {
                if (func2(data14) > 4000) {
                  const err52 = {
                    instancePath: instancePath + "/entries/" + i0 + "/rationale",
                    schemaPath: "#/properties/entries/items/properties/rationale/maxLength",
                    keyword: "maxLength",
                    params: { limit: 4000 },
                    message: "must NOT have more than 4000 characters",
                  };
                  if (vErrors === null) {
                    vErrors = [err52];
                  } else {
                    vErrors.push(err52);
                  }
                  errors++;
                }
                if (func2(data14) < 1) {
                  const err53 = {
                    instancePath: instancePath + "/entries/" + i0 + "/rationale",
                    schemaPath: "#/properties/entries/items/properties/rationale/minLength",
                    keyword: "minLength",
                    params: { limit: 1 },
                    message: "must NOT have fewer than 1 characters",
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
                  instancePath: instancePath + "/entries/" + i0 + "/rationale",
                  schemaPath: "#/properties/entries/items/properties/rationale/type",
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
            if (data6.verifyBy !== undefined) {
              let data15 = data6.verifyBy;
              if (typeof data15 === "string") {
                if (func2(data15) > 4000) {
                  const err55 = {
                    instancePath: instancePath + "/entries/" + i0 + "/verifyBy",
                    schemaPath: "#/properties/entries/items/properties/verifyBy/maxLength",
                    keyword: "maxLength",
                    params: { limit: 4000 },
                    message: "must NOT have more than 4000 characters",
                  };
                  if (vErrors === null) {
                    vErrors = [err55];
                  } else {
                    vErrors.push(err55);
                  }
                  errors++;
                }
                if (func2(data15) < 1) {
                  const err56 = {
                    instancePath: instancePath + "/entries/" + i0 + "/verifyBy",
                    schemaPath: "#/properties/entries/items/properties/verifyBy/minLength",
                    keyword: "minLength",
                    params: { limit: 1 },
                    message: "must NOT have fewer than 1 characters",
                  };
                  if (vErrors === null) {
                    vErrors = [err56];
                  } else {
                    vErrors.push(err56);
                  }
                  errors++;
                }
                if (!pattern28.test(data15)) {
                  const err57 = {
                    instancePath: instancePath + "/entries/" + i0 + "/verifyBy",
                    schemaPath: "#/properties/entries/items/properties/verifyBy/pattern",
                    keyword: "pattern",
                    params: { pattern: "\\S" },
                    message: 'must match pattern "' + "\\S" + '"',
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
                  instancePath: instancePath + "/entries/" + i0 + "/verifyBy",
                  schemaPath: "#/properties/entries/items/properties/verifyBy/type",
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
            if (data6.quote !== undefined) {
              let data16 = data6.quote;
              if (typeof data16 === "string") {
                if (func2(data16) > 2000) {
                  const err59 = {
                    instancePath: instancePath + "/entries/" + i0 + "/quote",
                    schemaPath: "#/properties/entries/items/properties/quote/maxLength",
                    keyword: "maxLength",
                    params: { limit: 2000 },
                    message: "must NOT have more than 2000 characters",
                  };
                  if (vErrors === null) {
                    vErrors = [err59];
                  } else {
                    vErrors.push(err59);
                  }
                  errors++;
                }
                if (func2(data16) < 1) {
                  const err60 = {
                    instancePath: instancePath + "/entries/" + i0 + "/quote",
                    schemaPath: "#/properties/entries/items/properties/quote/minLength",
                    keyword: "minLength",
                    params: { limit: 1 },
                    message: "must NOT have fewer than 1 characters",
                  };
                  if (vErrors === null) {
                    vErrors = [err60];
                  } else {
                    vErrors.push(err60);
                  }
                  errors++;
                }
              } else {
                const err61 = {
                  instancePath: instancePath + "/entries/" + i0 + "/quote",
                  schemaPath: "#/properties/entries/items/properties/quote/type",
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
            }
            if (data6.citationId !== undefined) {
              let data17 = data6.citationId;
              if (typeof data17 === "string") {
                if (!pattern4.test(data17)) {
                  const err62 = {
                    instancePath: instancePath + "/entries/" + i0 + "/citationId",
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
                  instancePath: instancePath + "/entries/" + i0 + "/citationId",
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
            if (data6.confirmedBy !== undefined) {
              let data18 = data6.confirmedBy;
              if (data18 && typeof data18 == "object" && !Array.isArray(data18)) {
                if (data18.entryId === undefined) {
                  const err64 = {
                    instancePath: instancePath + "/entries/" + i0 + "/confirmedBy",
                    schemaPath: "#/properties/entries/items/properties/confirmedBy/required",
                    keyword: "required",
                    params: { missingProperty: "entryId" },
                    message: "must have required property '" + "entryId" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err64];
                  } else {
                    vErrors.push(err64);
                  }
                  errors++;
                }
                if (data18.actor === undefined) {
                  const err65 = {
                    instancePath: instancePath + "/entries/" + i0 + "/confirmedBy",
                    schemaPath: "#/properties/entries/items/properties/confirmedBy/required",
                    keyword: "required",
                    params: { missingProperty: "actor" },
                    message: "must have required property '" + "actor" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err65];
                  } else {
                    vErrors.push(err65);
                  }
                  errors++;
                }
                if (data18.at === undefined) {
                  const err66 = {
                    instancePath: instancePath + "/entries/" + i0 + "/confirmedBy",
                    schemaPath: "#/properties/entries/items/properties/confirmedBy/required",
                    keyword: "required",
                    params: { missingProperty: "at" },
                    message: "must have required property '" + "at" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err66];
                  } else {
                    vErrors.push(err66);
                  }
                  errors++;
                }
                if (data18.citationId === undefined) {
                  const err67 = {
                    instancePath: instancePath + "/entries/" + i0 + "/confirmedBy",
                    schemaPath: "#/properties/entries/items/properties/confirmedBy/required",
                    keyword: "required",
                    params: { missingProperty: "citationId" },
                    message: "must have required property '" + "citationId" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err67];
                  } else {
                    vErrors.push(err67);
                  }
                  errors++;
                }
                for (const key2 in data18) {
                  if (
                    !(
                      key2 === "entryId" ||
                      key2 === "actor" ||
                      key2 === "at" ||
                      key2 === "citationId" ||
                      key2 === "quote"
                    )
                  ) {
                    const err68 = {
                      instancePath: instancePath + "/entries/" + i0 + "/confirmedBy",
                      schemaPath: "#/properties/entries/items/properties/confirmedBy/additionalProperties",
                      keyword: "additionalProperties",
                      params: { additionalProperty: key2 },
                      message: "must NOT have additional properties",
                    };
                    if (vErrors === null) {
                      vErrors = [err68];
                    } else {
                      vErrors.push(err68);
                    }
                    errors++;
                  }
                }
                if (data18.entryId !== undefined) {
                  let data19 = data18.entryId;
                  if (typeof data19 === "string") {
                    if (!pattern4.test(data19)) {
                      const err69 = {
                        instancePath: instancePath + "/entries/" + i0 + "/confirmedBy/entryId",
                        schemaPath: "urn:factory:common:Id:1/pattern",
                        keyword: "pattern",
                        params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                        message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                      };
                      if (vErrors === null) {
                        vErrors = [err69];
                      } else {
                        vErrors.push(err69);
                      }
                      errors++;
                    }
                  } else {
                    const err70 = {
                      instancePath: instancePath + "/entries/" + i0 + "/confirmedBy/entryId",
                      schemaPath: "urn:factory:common:Id:1/type",
                      keyword: "type",
                      params: { type: "string" },
                      message: "must be string",
                    };
                    if (vErrors === null) {
                      vErrors = [err70];
                    } else {
                      vErrors.push(err70);
                    }
                    errors++;
                  }
                }
                if (data18.actor !== undefined) {
                  if (
                    !validate21(data18.actor, {
                      instancePath: instancePath + "/entries/" + i0 + "/confirmedBy/actor",
                      parentData: data18,
                      parentDataProperty: "actor",
                      rootData,
                      dynamicAnchors,
                    })
                  ) {
                    vErrors = vErrors === null ? validate21.errors : vErrors.concat(validate21.errors);
                    errors = vErrors.length;
                  }
                }
                if (data18.at !== undefined) {
                  let data21 = data18.at;
                  if (typeof data21 === "string") {
                    if (!pattern12.test(data21)) {
                      const err71 = {
                        instancePath: instancePath + "/entries/" + i0 + "/confirmedBy/at",
                        schemaPath: "urn:factory:common:Instant:1/pattern",
                        keyword: "pattern",
                        params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
                        message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
                      };
                      if (vErrors === null) {
                        vErrors = [err71];
                      } else {
                        vErrors.push(err71);
                      }
                      errors++;
                    }
                    if (!formats0(data21)) {
                      const err72 = {
                        instancePath: instancePath + "/entries/" + i0 + "/confirmedBy/at",
                        schemaPath: "urn:factory:common:Instant:1/format",
                        keyword: "format",
                        params: { format: "date-time" },
                        message: 'must match format "' + "date-time" + '"',
                      };
                      if (vErrors === null) {
                        vErrors = [err72];
                      } else {
                        vErrors.push(err72);
                      }
                      errors++;
                    }
                  } else {
                    const err73 = {
                      instancePath: instancePath + "/entries/" + i0 + "/confirmedBy/at",
                      schemaPath: "urn:factory:common:Instant:1/type",
                      keyword: "type",
                      params: { type: "string" },
                      message: "must be string",
                    };
                    if (vErrors === null) {
                      vErrors = [err73];
                    } else {
                      vErrors.push(err73);
                    }
                    errors++;
                  }
                }
                if (data18.citationId !== undefined) {
                  let data22 = data18.citationId;
                  if (typeof data22 === "string") {
                    if (!pattern4.test(data22)) {
                      const err74 = {
                        instancePath: instancePath + "/entries/" + i0 + "/confirmedBy/citationId",
                        schemaPath: "urn:factory:common:Id:1/pattern",
                        keyword: "pattern",
                        params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                        message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                      };
                      if (vErrors === null) {
                        vErrors = [err74];
                      } else {
                        vErrors.push(err74);
                      }
                      errors++;
                    }
                  } else {
                    const err75 = {
                      instancePath: instancePath + "/entries/" + i0 + "/confirmedBy/citationId",
                      schemaPath: "urn:factory:common:Id:1/type",
                      keyword: "type",
                      params: { type: "string" },
                      message: "must be string",
                    };
                    if (vErrors === null) {
                      vErrors = [err75];
                    } else {
                      vErrors.push(err75);
                    }
                    errors++;
                  }
                }
                if (data18.quote !== undefined) {
                  let data23 = data18.quote;
                  if (typeof data23 === "string") {
                    if (func2(data23) > 2000) {
                      const err76 = {
                        instancePath: instancePath + "/entries/" + i0 + "/confirmedBy/quote",
                        schemaPath: "#/properties/entries/items/properties/confirmedBy/properties/quote/maxLength",
                        keyword: "maxLength",
                        params: { limit: 2000 },
                        message: "must NOT have more than 2000 characters",
                      };
                      if (vErrors === null) {
                        vErrors = [err76];
                      } else {
                        vErrors.push(err76);
                      }
                      errors++;
                    }
                    if (func2(data23) < 1) {
                      const err77 = {
                        instancePath: instancePath + "/entries/" + i0 + "/confirmedBy/quote",
                        schemaPath: "#/properties/entries/items/properties/confirmedBy/properties/quote/minLength",
                        keyword: "minLength",
                        params: { limit: 1 },
                        message: "must NOT have fewer than 1 characters",
                      };
                      if (vErrors === null) {
                        vErrors = [err77];
                      } else {
                        vErrors.push(err77);
                      }
                      errors++;
                    }
                  } else {
                    const err78 = {
                      instancePath: instancePath + "/entries/" + i0 + "/confirmedBy/quote",
                      schemaPath: "#/properties/entries/items/properties/confirmedBy/properties/quote/type",
                      keyword: "type",
                      params: { type: "string" },
                      message: "must be string",
                    };
                    if (vErrors === null) {
                      vErrors = [err78];
                    } else {
                      vErrors.push(err78);
                    }
                    errors++;
                  }
                }
              } else {
                const err79 = {
                  instancePath: instancePath + "/entries/" + i0 + "/confirmedBy",
                  schemaPath: "#/properties/entries/items/properties/confirmedBy/type",
                  keyword: "type",
                  params: { type: "object" },
                  message: "must be object",
                };
                if (vErrors === null) {
                  vErrors = [err79];
                } else {
                  vErrors.push(err79);
                }
                errors++;
              }
            }
          } else {
            const err80 = {
              instancePath: instancePath + "/entries/" + i0,
              schemaPath: "#/properties/entries/items/type",
              keyword: "type",
              params: { type: "object" },
              message: "must be object",
            };
            if (vErrors === null) {
              vErrors = [err80];
            } else {
              vErrors.push(err80);
            }
            errors++;
          }
        }
      } else {
        const err81 = {
          instancePath: instancePath + "/entries",
          schemaPath: "#/properties/entries/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err81];
        } else {
          vErrors.push(err81);
        }
        errors++;
      }
    }
    if (data.approvals !== undefined) {
      let data24 = data.approvals;
      if (Array.isArray(data24)) {
        const len1 = data24.length;
        for (let i1 = 0; i1 < len1; i1++) {
          let data25 = data24[i1];
          if (data25 && typeof data25 == "object" && !Array.isArray(data25)) {
            if (data25.ref === undefined) {
              const err82 = {
                instancePath: instancePath + "/approvals/" + i1,
                schemaPath: "#/properties/approvals/items/required",
                keyword: "required",
                params: { missingProperty: "ref" },
                message: "must have required property '" + "ref" + "'",
              };
              if (vErrors === null) {
                vErrors = [err82];
              } else {
                vErrors.push(err82);
              }
              errors++;
            }
            if (data25.state === undefined) {
              const err83 = {
                instancePath: instancePath + "/approvals/" + i1,
                schemaPath: "#/properties/approvals/items/required",
                keyword: "required",
                params: { missingProperty: "state" },
                message: "must have required property '" + "state" + "'",
              };
              if (vErrors === null) {
                vErrors = [err83];
              } else {
                vErrors.push(err83);
              }
              errors++;
            }
            if (data25.subject === undefined) {
              const err84 = {
                instancePath: instancePath + "/approvals/" + i1,
                schemaPath: "#/properties/approvals/items/required",
                keyword: "required",
                params: { missingProperty: "subject" },
                message: "must have required property '" + "subject" + "'",
              };
              if (vErrors === null) {
                vErrors = [err84];
              } else {
                vErrors.push(err84);
              }
              errors++;
            }
            for (const key3 in data25) {
              if (
                !(
                  key3 === "ref" ||
                  key3 === "state" ||
                  key3 === "subject" ||
                  key3 === "actor" ||
                  key3 === "decidedAt" ||
                  key3 === "citationId"
                )
              ) {
                const err85 = {
                  instancePath: instancePath + "/approvals/" + i1,
                  schemaPath: "#/properties/approvals/items/additionalProperties",
                  keyword: "additionalProperties",
                  params: { additionalProperty: key3 },
                  message: "must NOT have additional properties",
                };
                if (vErrors === null) {
                  vErrors = [err85];
                } else {
                  vErrors.push(err85);
                }
                errors++;
              }
            }
            if (data25.ref !== undefined) {
              if (
                !validate30(data25.ref, {
                  instancePath: instancePath + "/approvals/" + i1 + "/ref",
                  parentData: data25,
                  parentDataProperty: "ref",
                  rootData,
                  dynamicAnchors,
                })
              ) {
                vErrors = vErrors === null ? validate30.errors : vErrors.concat(validate30.errors);
                errors = vErrors.length;
              }
            }
            if (data25.state !== undefined) {
              let data27 = data25.state;
              if (typeof data27 !== "string") {
                const err86 = {
                  instancePath: instancePath + "/approvals/" + i1 + "/state",
                  schemaPath: "#/properties/approvals/items/properties/state/type",
                  keyword: "type",
                  params: { type: "string" },
                  message: "must be string",
                };
                if (vErrors === null) {
                  vErrors = [err86];
                } else {
                  vErrors.push(err86);
                }
                errors++;
              }
              if (
                !(
                  data27 === "pending" ||
                  data27 === "approved" ||
                  data27 === "denied" ||
                  data27 === "expired" ||
                  data27 === "voided" ||
                  data27 === "consumed"
                )
              ) {
                const err87 = {
                  instancePath: instancePath + "/approvals/" + i1 + "/state",
                  schemaPath: "#/properties/approvals/items/properties/state/enum",
                  keyword: "enum",
                  params: { allowedValues: schema109.properties.approvals.items.properties.state.enum },
                  message: "must be equal to one of the allowed values",
                };
                if (vErrors === null) {
                  vErrors = [err87];
                } else {
                  vErrors.push(err87);
                }
                errors++;
              }
            }
            if (data25.subject !== undefined) {
              let data28 = data25.subject;
              if (typeof data28 === "string") {
                if (func2(data28) > 1024) {
                  const err88 = {
                    instancePath: instancePath + "/approvals/" + i1 + "/subject",
                    schemaPath: "#/properties/approvals/items/properties/subject/maxLength",
                    keyword: "maxLength",
                    params: { limit: 1024 },
                    message: "must NOT have more than 1024 characters",
                  };
                  if (vErrors === null) {
                    vErrors = [err88];
                  } else {
                    vErrors.push(err88);
                  }
                  errors++;
                }
                if (func2(data28) < 1) {
                  const err89 = {
                    instancePath: instancePath + "/approvals/" + i1 + "/subject",
                    schemaPath: "#/properties/approvals/items/properties/subject/minLength",
                    keyword: "minLength",
                    params: { limit: 1 },
                    message: "must NOT have fewer than 1 characters",
                  };
                  if (vErrors === null) {
                    vErrors = [err89];
                  } else {
                    vErrors.push(err89);
                  }
                  errors++;
                }
              } else {
                const err90 = {
                  instancePath: instancePath + "/approvals/" + i1 + "/subject",
                  schemaPath: "#/properties/approvals/items/properties/subject/type",
                  keyword: "type",
                  params: { type: "string" },
                  message: "must be string",
                };
                if (vErrors === null) {
                  vErrors = [err90];
                } else {
                  vErrors.push(err90);
                }
                errors++;
              }
            }
            if (data25.actor !== undefined) {
              if (
                !validate21(data25.actor, {
                  instancePath: instancePath + "/approvals/" + i1 + "/actor",
                  parentData: data25,
                  parentDataProperty: "actor",
                  rootData,
                  dynamicAnchors,
                })
              ) {
                vErrors = vErrors === null ? validate21.errors : vErrors.concat(validate21.errors);
                errors = vErrors.length;
              }
            }
            if (data25.decidedAt !== undefined) {
              let data30 = data25.decidedAt;
              if (typeof data30 === "string") {
                if (!pattern12.test(data30)) {
                  const err91 = {
                    instancePath: instancePath + "/approvals/" + i1 + "/decidedAt",
                    schemaPath: "urn:factory:common:Instant:1/pattern",
                    keyword: "pattern",
                    params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
                    message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
                  };
                  if (vErrors === null) {
                    vErrors = [err91];
                  } else {
                    vErrors.push(err91);
                  }
                  errors++;
                }
                if (!formats0(data30)) {
                  const err92 = {
                    instancePath: instancePath + "/approvals/" + i1 + "/decidedAt",
                    schemaPath: "urn:factory:common:Instant:1/format",
                    keyword: "format",
                    params: { format: "date-time" },
                    message: 'must match format "' + "date-time" + '"',
                  };
                  if (vErrors === null) {
                    vErrors = [err92];
                  } else {
                    vErrors.push(err92);
                  }
                  errors++;
                }
              } else {
                const err93 = {
                  instancePath: instancePath + "/approvals/" + i1 + "/decidedAt",
                  schemaPath: "urn:factory:common:Instant:1/type",
                  keyword: "type",
                  params: { type: "string" },
                  message: "must be string",
                };
                if (vErrors === null) {
                  vErrors = [err93];
                } else {
                  vErrors.push(err93);
                }
                errors++;
              }
            }
            if (data25.citationId !== undefined) {
              let data31 = data25.citationId;
              if (typeof data31 === "string") {
                if (!pattern4.test(data31)) {
                  const err94 = {
                    instancePath: instancePath + "/approvals/" + i1 + "/citationId",
                    schemaPath: "urn:factory:common:Id:1/pattern",
                    keyword: "pattern",
                    params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                    message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                  };
                  if (vErrors === null) {
                    vErrors = [err94];
                  } else {
                    vErrors.push(err94);
                  }
                  errors++;
                }
              } else {
                const err95 = {
                  instancePath: instancePath + "/approvals/" + i1 + "/citationId",
                  schemaPath: "urn:factory:common:Id:1/type",
                  keyword: "type",
                  params: { type: "string" },
                  message: "must be string",
                };
                if (vErrors === null) {
                  vErrors = [err95];
                } else {
                  vErrors.push(err95);
                }
                errors++;
              }
            }
          } else {
            const err96 = {
              instancePath: instancePath + "/approvals/" + i1,
              schemaPath: "#/properties/approvals/items/type",
              keyword: "type",
              params: { type: "object" },
              message: "must be object",
            };
            if (vErrors === null) {
              vErrors = [err96];
            } else {
              vErrors.push(err96);
            }
            errors++;
          }
        }
      } else {
        const err97 = {
          instancePath: instancePath + "/approvals",
          schemaPath: "#/properties/approvals/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err97];
        } else {
          vErrors.push(err97);
        }
        errors++;
      }
    }
    if (data.latestSummary !== undefined) {
      let data32 = data.latestSummary;
      if (data32 && typeof data32 == "object" && !Array.isArray(data32)) {
        if (data32.ref === undefined) {
          const err98 = {
            instancePath: instancePath + "/latestSummary",
            schemaPath: "#/properties/latestSummary/required",
            keyword: "required",
            params: { missingProperty: "ref" },
            message: "must have required property '" + "ref" + "'",
          };
          if (vErrors === null) {
            vErrors = [err98];
          } else {
            vErrors.push(err98);
          }
          errors++;
        }
        if (data32.text === undefined) {
          const err99 = {
            instancePath: instancePath + "/latestSummary",
            schemaPath: "#/properties/latestSummary/required",
            keyword: "required",
            params: { missingProperty: "text" },
            message: "must have required property '" + "text" + "'",
          };
          if (vErrors === null) {
            vErrors = [err99];
          } else {
            vErrors.push(err99);
          }
          errors++;
        }
        if (data32.origin === undefined) {
          const err100 = {
            instancePath: instancePath + "/latestSummary",
            schemaPath: "#/properties/latestSummary/required",
            keyword: "required",
            params: { missingProperty: "origin" },
            message: "must have required property '" + "origin" + "'",
          };
          if (vErrors === null) {
            vErrors = [err100];
          } else {
            vErrors.push(err100);
          }
          errors++;
        }
        if (data32.role === undefined) {
          const err101 = {
            instancePath: instancePath + "/latestSummary",
            schemaPath: "#/properties/latestSummary/required",
            keyword: "required",
            params: { missingProperty: "role" },
            message: "must have required property '" + "role" + "'",
          };
          if (vErrors === null) {
            vErrors = [err101];
          } else {
            vErrors.push(err101);
          }
          errors++;
        }
        if (data32.createdAt === undefined) {
          const err102 = {
            instancePath: instancePath + "/latestSummary",
            schemaPath: "#/properties/latestSummary/required",
            keyword: "required",
            params: { missingProperty: "createdAt" },
            message: "must have required property '" + "createdAt" + "'",
          };
          if (vErrors === null) {
            vErrors = [err102];
          } else {
            vErrors.push(err102);
          }
          errors++;
        }
        if (data32.entriesSince === undefined) {
          const err103 = {
            instancePath: instancePath + "/latestSummary",
            schemaPath: "#/properties/latestSummary/required",
            keyword: "required",
            params: { missingProperty: "entriesSince" },
            message: "must have required property '" + "entriesSince" + "'",
          };
          if (vErrors === null) {
            vErrors = [err103];
          } else {
            vErrors.push(err103);
          }
          errors++;
        }
        for (const key4 in data32) {
          if (
            !(
              key4 === "ref" ||
              key4 === "text" ||
              key4 === "origin" ||
              key4 === "role" ||
              key4 === "createdAt" ||
              key4 === "entriesSince"
            )
          ) {
            const err104 = {
              instancePath: instancePath + "/latestSummary",
              schemaPath: "#/properties/latestSummary/additionalProperties",
              keyword: "additionalProperties",
              params: { additionalProperty: key4 },
              message: "must NOT have additional properties",
            };
            if (vErrors === null) {
              vErrors = [err104];
            } else {
              vErrors.push(err104);
            }
            errors++;
          }
        }
        if (data32.ref !== undefined) {
          if (
            !validate30(data32.ref, {
              instancePath: instancePath + "/latestSummary/ref",
              parentData: data32,
              parentDataProperty: "ref",
              rootData,
              dynamicAnchors,
            })
          ) {
            vErrors = vErrors === null ? validate30.errors : vErrors.concat(validate30.errors);
            errors = vErrors.length;
          }
        }
        if (data32.text !== undefined) {
          let data34 = data32.text;
          if (typeof data34 === "string") {
            if (func2(data34) > 16000) {
              const err105 = {
                instancePath: instancePath + "/latestSummary/text",
                schemaPath: "#/properties/latestSummary/properties/text/maxLength",
                keyword: "maxLength",
                params: { limit: 16000 },
                message: "must NOT have more than 16000 characters",
              };
              if (vErrors === null) {
                vErrors = [err105];
              } else {
                vErrors.push(err105);
              }
              errors++;
            }
            if (func2(data34) < 1) {
              const err106 = {
                instancePath: instancePath + "/latestSummary/text",
                schemaPath: "#/properties/latestSummary/properties/text/minLength",
                keyword: "minLength",
                params: { limit: 1 },
                message: "must NOT have fewer than 1 characters",
              };
              if (vErrors === null) {
                vErrors = [err106];
              } else {
                vErrors.push(err106);
              }
              errors++;
            }
          } else {
            const err107 = {
              instancePath: instancePath + "/latestSummary/text",
              schemaPath: "#/properties/latestSummary/properties/text/type",
              keyword: "type",
              params: { type: "string" },
              message: "must be string",
            };
            if (vErrors === null) {
              vErrors = [err107];
            } else {
              vErrors.push(err107);
            }
            errors++;
          }
        }
        if (data32.origin !== undefined) {
          let data35 = data32.origin;
          if (typeof data35 !== "string") {
            const err108 = {
              instancePath: instancePath + "/latestSummary/origin",
              schemaPath: "#/properties/latestSummary/properties/origin/type",
              keyword: "type",
              params: { type: "string" },
              message: "must be string",
            };
            if (vErrors === null) {
              vErrors = [err108];
            } else {
              vErrors.push(err108);
            }
            errors++;
          }
          if (!(data35 === "run_result" || data35 === "outline")) {
            const err109 = {
              instancePath: instancePath + "/latestSummary/origin",
              schemaPath: "#/properties/latestSummary/properties/origin/enum",
              keyword: "enum",
              params: { allowedValues: schema109.properties.latestSummary.properties.origin.enum },
              message: "must be equal to one of the allowed values",
            };
            if (vErrors === null) {
              vErrors = [err109];
            } else {
              vErrors.push(err109);
            }
            errors++;
          }
        }
        if (data32.role !== undefined) {
          let data36 = data32.role;
          if (typeof data36 === "string") {
            if (!pattern6.test(data36)) {
              const err110 = {
                instancePath: instancePath + "/latestSummary/role",
                schemaPath: "#/properties/latestSummary/properties/role/pattern",
                keyword: "pattern",
                params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
              };
              if (vErrors === null) {
                vErrors = [err110];
              } else {
                vErrors.push(err110);
              }
              errors++;
            }
          } else {
            const err111 = {
              instancePath: instancePath + "/latestSummary/role",
              schemaPath: "#/properties/latestSummary/properties/role/type",
              keyword: "type",
              params: { type: "string" },
              message: "must be string",
            };
            if (vErrors === null) {
              vErrors = [err111];
            } else {
              vErrors.push(err111);
            }
            errors++;
          }
        }
        if (data32.createdAt !== undefined) {
          let data37 = data32.createdAt;
          if (typeof data37 === "string") {
            if (!pattern12.test(data37)) {
              const err112 = {
                instancePath: instancePath + "/latestSummary/createdAt",
                schemaPath: "urn:factory:common:Instant:1/pattern",
                keyword: "pattern",
                params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
                message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
              };
              if (vErrors === null) {
                vErrors = [err112];
              } else {
                vErrors.push(err112);
              }
              errors++;
            }
            if (!formats0(data37)) {
              const err113 = {
                instancePath: instancePath + "/latestSummary/createdAt",
                schemaPath: "urn:factory:common:Instant:1/format",
                keyword: "format",
                params: { format: "date-time" },
                message: 'must match format "' + "date-time" + '"',
              };
              if (vErrors === null) {
                vErrors = [err113];
              } else {
                vErrors.push(err113);
              }
              errors++;
            }
          } else {
            const err114 = {
              instancePath: instancePath + "/latestSummary/createdAt",
              schemaPath: "urn:factory:common:Instant:1/type",
              keyword: "type",
              params: { type: "string" },
              message: "must be string",
            };
            if (vErrors === null) {
              vErrors = [err114];
            } else {
              vErrors.push(err114);
            }
            errors++;
          }
        }
        if (data32.entriesSince !== undefined) {
          let data38 = data32.entriesSince;
          if (!(typeof data38 == "number" && !(data38 % 1) && !isNaN(data38) && isFinite(data38))) {
            const err115 = {
              instancePath: instancePath + "/latestSummary/entriesSince",
              schemaPath: "#/properties/latestSummary/properties/entriesSince/type",
              keyword: "type",
              params: { type: "integer" },
              message: "must be integer",
            };
            if (vErrors === null) {
              vErrors = [err115];
            } else {
              vErrors.push(err115);
            }
            errors++;
          }
          if (typeof data38 == "number" && isFinite(data38)) {
            if (data38 > 9007199254740991 || isNaN(data38)) {
              const err116 = {
                instancePath: instancePath + "/latestSummary/entriesSince",
                schemaPath: "#/properties/latestSummary/properties/entriesSince/maximum",
                keyword: "maximum",
                params: { comparison: "<=", limit: 9007199254740991 },
                message: "must be <= 9007199254740991",
              };
              if (vErrors === null) {
                vErrors = [err116];
              } else {
                vErrors.push(err116);
              }
              errors++;
            }
            if (data38 < 0 || isNaN(data38)) {
              const err117 = {
                instancePath: instancePath + "/latestSummary/entriesSince",
                schemaPath: "#/properties/latestSummary/properties/entriesSince/minimum",
                keyword: "minimum",
                params: { comparison: ">=", limit: 0 },
                message: "must be >= 0",
              };
              if (vErrors === null) {
                vErrors = [err117];
              } else {
                vErrors.push(err117);
              }
              errors++;
            }
          }
        }
      } else {
        const err118 = {
          instancePath: instancePath + "/latestSummary",
          schemaPath: "#/properties/latestSummary/type",
          keyword: "type",
          params: { type: "object" },
          message: "must be object",
        };
        if (vErrors === null) {
          vErrors = [err118];
        } else {
          vErrors.push(err118);
        }
        errors++;
      }
    }
    if (data.omitted !== undefined) {
      let data39 = data.omitted;
      if (Array.isArray(data39)) {
        const len2 = data39.length;
        for (let i2 = 0; i2 < len2; i2++) {
          let data40 = data39[i2];
          if (data40 && typeof data40 == "object" && !Array.isArray(data40)) {
            if (data40.section === undefined) {
              const err119 = {
                instancePath: instancePath + "/omitted/" + i2,
                schemaPath: "#/properties/omitted/items/required",
                keyword: "required",
                params: { missingProperty: "section" },
                message: "must have required property '" + "section" + "'",
              };
              if (vErrors === null) {
                vErrors = [err119];
              } else {
                vErrors.push(err119);
              }
              errors++;
            }
            if (data40.count === undefined) {
              const err120 = {
                instancePath: instancePath + "/omitted/" + i2,
                schemaPath: "#/properties/omitted/items/required",
                keyword: "required",
                params: { missingProperty: "count" },
                message: "must have required property '" + "count" + "'",
              };
              if (vErrors === null) {
                vErrors = [err120];
              } else {
                vErrors.push(err120);
              }
              errors++;
            }
            for (const key5 in data40) {
              if (!(key5 === "section" || key5 === "count")) {
                const err121 = {
                  instancePath: instancePath + "/omitted/" + i2,
                  schemaPath: "#/properties/omitted/items/additionalProperties",
                  keyword: "additionalProperties",
                  params: { additionalProperty: key5 },
                  message: "must NOT have additional properties",
                };
                if (vErrors === null) {
                  vErrors = [err121];
                } else {
                  vErrors.push(err121);
                }
                errors++;
              }
            }
            if (data40.section !== undefined) {
              let data41 = data40.section;
              if (typeof data41 === "string") {
                if (!pattern92.test(data41)) {
                  const err122 = {
                    instancePath: instancePath + "/omitted/" + i2 + "/section",
                    schemaPath: "#/properties/omitted/items/properties/section/pattern",
                    keyword: "pattern",
                    params: { pattern: "^[a-z][A-Za-z0-9_]{0,63}$" },
                    message: 'must match pattern "' + "^[a-z][A-Za-z0-9_]{0,63}$" + '"',
                  };
                  if (vErrors === null) {
                    vErrors = [err122];
                  } else {
                    vErrors.push(err122);
                  }
                  errors++;
                }
              } else {
                const err123 = {
                  instancePath: instancePath + "/omitted/" + i2 + "/section",
                  schemaPath: "#/properties/omitted/items/properties/section/type",
                  keyword: "type",
                  params: { type: "string" },
                  message: "must be string",
                };
                if (vErrors === null) {
                  vErrors = [err123];
                } else {
                  vErrors.push(err123);
                }
                errors++;
              }
            }
            if (data40.count !== undefined) {
              let data42 = data40.count;
              if (!(typeof data42 == "number" && !(data42 % 1) && !isNaN(data42) && isFinite(data42))) {
                const err124 = {
                  instancePath: instancePath + "/omitted/" + i2 + "/count",
                  schemaPath: "#/properties/omitted/items/properties/count/type",
                  keyword: "type",
                  params: { type: "integer" },
                  message: "must be integer",
                };
                if (vErrors === null) {
                  vErrors = [err124];
                } else {
                  vErrors.push(err124);
                }
                errors++;
              }
              if (typeof data42 == "number" && isFinite(data42)) {
                if (data42 > 9007199254740991 || isNaN(data42)) {
                  const err125 = {
                    instancePath: instancePath + "/omitted/" + i2 + "/count",
                    schemaPath: "#/properties/omitted/items/properties/count/maximum",
                    keyword: "maximum",
                    params: { comparison: "<=", limit: 9007199254740991 },
                    message: "must be <= 9007199254740991",
                  };
                  if (vErrors === null) {
                    vErrors = [err125];
                  } else {
                    vErrors.push(err125);
                  }
                  errors++;
                }
                if (data42 < 1 || isNaN(data42)) {
                  const err126 = {
                    instancePath: instancePath + "/omitted/" + i2 + "/count",
                    schemaPath: "#/properties/omitted/items/properties/count/minimum",
                    keyword: "minimum",
                    params: { comparison: ">=", limit: 1 },
                    message: "must be >= 1",
                  };
                  if (vErrors === null) {
                    vErrors = [err126];
                  } else {
                    vErrors.push(err126);
                  }
                  errors++;
                }
              }
            }
          } else {
            const err127 = {
              instancePath: instancePath + "/omitted/" + i2,
              schemaPath: "#/properties/omitted/items/type",
              keyword: "type",
              params: { type: "object" },
              message: "must be object",
            };
            if (vErrors === null) {
              vErrors = [err127];
            } else {
              vErrors.push(err127);
            }
            errors++;
          }
        }
      } else {
        const err128 = {
          instancePath: instancePath + "/omitted",
          schemaPath: "#/properties/omitted/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err128];
        } else {
          vErrors.push(err128);
        }
        errors++;
      }
    }
    if (data.unavailable !== undefined) {
      let data43 = data.unavailable;
      if (Array.isArray(data43)) {
        const len3 = data43.length;
        for (let i3 = 0; i3 < len3; i3++) {
          let data44 = data43[i3];
          if (typeof data44 === "string") {
            if (!pattern92.test(data44)) {
              const err129 = {
                instancePath: instancePath + "/unavailable/" + i3,
                schemaPath: "#/properties/unavailable/items/pattern",
                keyword: "pattern",
                params: { pattern: "^[a-z][A-Za-z0-9_]{0,63}$" },
                message: 'must match pattern "' + "^[a-z][A-Za-z0-9_]{0,63}$" + '"',
              };
              if (vErrors === null) {
                vErrors = [err129];
              } else {
                vErrors.push(err129);
              }
              errors++;
            }
          } else {
            const err130 = {
              instancePath: instancePath + "/unavailable/" + i3,
              schemaPath: "#/properties/unavailable/items/type",
              keyword: "type",
              params: { type: "string" },
              message: "must be string",
            };
            if (vErrors === null) {
              vErrors = [err130];
            } else {
              vErrors.push(err130);
            }
            errors++;
          }
        }
        let i4 = data43.length;
        let j0;
        if (i4 > 1) {
          const indices0 = {};
          for (; i4--; ) {
            let item0 = data43[i4];
            if (typeof item0 !== "string") {
              continue;
            }
            if (typeof indices0[item0] == "number") {
              j0 = indices0[item0];
              const err131 = {
                instancePath: instancePath + "/unavailable",
                schemaPath: "#/properties/unavailable/uniqueItems",
                keyword: "uniqueItems",
                params: { i: i4, j: j0 },
                message: "must NOT have duplicate items (items ## " + j0 + " and " + i4 + " are identical)",
              };
              if (vErrors === null) {
                vErrors = [err131];
              } else {
                vErrors.push(err131);
              }
              errors++;
              break;
            }
            indices0[item0] = i4;
          }
        }
      } else {
        const err132 = {
          instancePath: instancePath + "/unavailable",
          schemaPath: "#/properties/unavailable/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err132];
        } else {
          vErrors.push(err132);
        }
        errors++;
      }
    }
    if (data.summaryRefs !== undefined) {
      let data45 = data.summaryRefs;
      if (Array.isArray(data45)) {
        const len4 = data45.length;
        for (let i5 = 0; i5 < len4; i5++) {
          if (
            !validate30(data45[i5], {
              instancePath: instancePath + "/summaryRefs/" + i5,
              parentData: data45,
              parentDataProperty: i5,
              rootData,
              dynamicAnchors,
            })
          ) {
            vErrors = vErrors === null ? validate30.errors : vErrors.concat(validate30.errors);
            errors = vErrors.length;
          }
        }
        let i6 = data45.length;
        let j1;
        if (i6 > 1) {
          outer0: for (; i6--; ) {
            for (j1 = i6; j1--; ) {
              if (func0(data45[i6], data45[j1])) {
                const err133 = {
                  instancePath: instancePath + "/summaryRefs",
                  schemaPath: "#/properties/summaryRefs/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i6, j: j1 },
                  message: "must NOT have duplicate items (items ## " + j1 + " and " + i6 + " are identical)",
                };
                if (vErrors === null) {
                  vErrors = [err133];
                } else {
                  vErrors.push(err133);
                }
                errors++;
                break outer0;
              }
            }
          }
        }
      } else {
        const err134 = {
          instancePath: instancePath + "/summaryRefs",
          schemaPath: "#/properties/summaryRefs/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err134];
        } else {
          vErrors.push(err134);
        }
        errors++;
      }
    }
    if (data.timelineRefs !== undefined) {
      let data47 = data.timelineRefs;
      if (Array.isArray(data47)) {
        const len5 = data47.length;
        for (let i7 = 0; i7 < len5; i7++) {
          if (
            !validate30(data47[i7], {
              instancePath: instancePath + "/timelineRefs/" + i7,
              parentData: data47,
              parentDataProperty: i7,
              rootData,
              dynamicAnchors,
            })
          ) {
            vErrors = vErrors === null ? validate30.errors : vErrors.concat(validate30.errors);
            errors = vErrors.length;
          }
        }
      } else {
        const err135 = {
          instancePath: instancePath + "/timelineRefs",
          schemaPath: "#/properties/timelineRefs/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err135];
        } else {
          vErrors.push(err135);
        }
        errors++;
      }
    }
    if (data.decisions !== undefined) {
      let data49 = data.decisions;
      if (Array.isArray(data49)) {
        const len6 = data49.length;
        for (let i8 = 0; i8 < len6; i8++) {
          if (
            !validate30(data49[i8], {
              instancePath: instancePath + "/decisions/" + i8,
              parentData: data49,
              parentDataProperty: i8,
              rootData,
              dynamicAnchors,
            })
          ) {
            vErrors = vErrors === null ? validate30.errors : vErrors.concat(validate30.errors);
            errors = vErrors.length;
          }
        }
        let i9 = data49.length;
        let j2;
        if (i9 > 1) {
          outer1: for (; i9--; ) {
            for (j2 = i9; j2--; ) {
              if (func0(data49[i9], data49[j2])) {
                const err136 = {
                  instancePath: instancePath + "/decisions",
                  schemaPath: "#/properties/decisions/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i9, j: j2 },
                  message: "must NOT have duplicate items (items ## " + j2 + " and " + i9 + " are identical)",
                };
                if (vErrors === null) {
                  vErrors = [err136];
                } else {
                  vErrors.push(err136);
                }
                errors++;
                break outer1;
              }
            }
          }
        }
      } else {
        const err137 = {
          instancePath: instancePath + "/decisions",
          schemaPath: "#/properties/decisions/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err137];
        } else {
          vErrors.push(err137);
        }
        errors++;
      }
    }
    if (data.artifactRefs !== undefined) {
      let data51 = data.artifactRefs;
      if (Array.isArray(data51)) {
        const len7 = data51.length;
        for (let i10 = 0; i10 < len7; i10++) {
          if (
            !validate30(data51[i10], {
              instancePath: instancePath + "/artifactRefs/" + i10,
              parentData: data51,
              parentDataProperty: i10,
              rootData,
              dynamicAnchors,
            })
          ) {
            vErrors = vErrors === null ? validate30.errors : vErrors.concat(validate30.errors);
            errors = vErrors.length;
          }
        }
        let i11 = data51.length;
        let j3;
        if (i11 > 1) {
          outer2: for (; i11--; ) {
            for (j3 = i11; j3--; ) {
              if (func0(data51[i11], data51[j3])) {
                const err138 = {
                  instancePath: instancePath + "/artifactRefs",
                  schemaPath: "#/properties/artifactRefs/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i11, j: j3 },
                  message: "must NOT have duplicate items (items ## " + j3 + " and " + i11 + " are identical)",
                };
                if (vErrors === null) {
                  vErrors = [err138];
                } else {
                  vErrors.push(err138);
                }
                errors++;
                break outer2;
              }
            }
          }
        }
      } else {
        const err139 = {
          instancePath: instancePath + "/artifactRefs",
          schemaPath: "#/properties/artifactRefs/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err139];
        } else {
          vErrors.push(err139);
        }
        errors++;
      }
    }
    if (data.sessionRefs !== undefined) {
      let data53 = data.sessionRefs;
      if (Array.isArray(data53)) {
        const len8 = data53.length;
        for (let i12 = 0; i12 < len8; i12++) {
          if (
            !validate30(data53[i12], {
              instancePath: instancePath + "/sessionRefs/" + i12,
              parentData: data53,
              parentDataProperty: i12,
              rootData,
              dynamicAnchors,
            })
          ) {
            vErrors = vErrors === null ? validate30.errors : vErrors.concat(validate30.errors);
            errors = vErrors.length;
          }
        }
        let i13 = data53.length;
        let j4;
        if (i13 > 1) {
          outer3: for (; i13--; ) {
            for (j4 = i13; j4--; ) {
              if (func0(data53[i13], data53[j4])) {
                const err140 = {
                  instancePath: instancePath + "/sessionRefs",
                  schemaPath: "#/properties/sessionRefs/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i13, j: j4 },
                  message: "must NOT have duplicate items (items ## " + j4 + " and " + i13 + " are identical)",
                };
                if (vErrors === null) {
                  vErrors = [err140];
                } else {
                  vErrors.push(err140);
                }
                errors++;
                break outer3;
              }
            }
          }
        }
      } else {
        const err141 = {
          instancePath: instancePath + "/sessionRefs",
          schemaPath: "#/properties/sessionRefs/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err141];
        } else {
          vErrors.push(err141);
        }
        errors++;
      }
    }
    if (data.pullRequestRefs !== undefined) {
      let data55 = data.pullRequestRefs;
      if (Array.isArray(data55)) {
        const len9 = data55.length;
        for (let i14 = 0; i14 < len9; i14++) {
          if (
            !validate30(data55[i14], {
              instancePath: instancePath + "/pullRequestRefs/" + i14,
              parentData: data55,
              parentDataProperty: i14,
              rootData,
              dynamicAnchors,
            })
          ) {
            vErrors = vErrors === null ? validate30.errors : vErrors.concat(validate30.errors);
            errors = vErrors.length;
          }
        }
        let i15 = data55.length;
        let j5;
        if (i15 > 1) {
          outer4: for (; i15--; ) {
            for (j5 = i15; j5--; ) {
              if (func0(data55[i15], data55[j5])) {
                const err142 = {
                  instancePath: instancePath + "/pullRequestRefs",
                  schemaPath: "#/properties/pullRequestRefs/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i15, j: j5 },
                  message: "must NOT have duplicate items (items ## " + j5 + " and " + i15 + " are identical)",
                };
                if (vErrors === null) {
                  vErrors = [err142];
                } else {
                  vErrors.push(err142);
                }
                errors++;
                break outer4;
              }
            }
          }
        }
      } else {
        const err143 = {
          instancePath: instancePath + "/pullRequestRefs",
          schemaPath: "#/properties/pullRequestRefs/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err143];
        } else {
          vErrors.push(err143);
        }
        errors++;
      }
    }
    if (data.checkIns !== undefined) {
      let data57 = data.checkIns;
      if (Array.isArray(data57)) {
        const len10 = data57.length;
        for (let i16 = 0; i16 < len10; i16++) {
          if (
            !validate30(data57[i16], {
              instancePath: instancePath + "/checkIns/" + i16,
              parentData: data57,
              parentDataProperty: i16,
              rootData,
              dynamicAnchors,
            })
          ) {
            vErrors = vErrors === null ? validate30.errors : vErrors.concat(validate30.errors);
            errors = vErrors.length;
          }
        }
        let i17 = data57.length;
        let j6;
        if (i17 > 1) {
          outer5: for (; i17--; ) {
            for (j6 = i17; j6--; ) {
              if (func0(data57[i17], data57[j6])) {
                const err144 = {
                  instancePath: instancePath + "/checkIns",
                  schemaPath: "#/properties/checkIns/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i17, j: j6 },
                  message: "must NOT have duplicate items (items ## " + j6 + " and " + i17 + " are identical)",
                };
                if (vErrors === null) {
                  vErrors = [err144];
                } else {
                  vErrors.push(err144);
                }
                errors++;
                break outer5;
              }
            }
          }
        }
      } else {
        const err145 = {
          instancePath: instancePath + "/checkIns",
          schemaPath: "#/properties/checkIns/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err145];
        } else {
          vErrors.push(err145);
        }
        errors++;
      }
    }
    if (data.adrRefs !== undefined) {
      let data59 = data.adrRefs;
      if (Array.isArray(data59)) {
        const len11 = data59.length;
        for (let i18 = 0; i18 < len11; i18++) {
          if (
            !validate30(data59[i18], {
              instancePath: instancePath + "/adrRefs/" + i18,
              parentData: data59,
              parentDataProperty: i18,
              rootData,
              dynamicAnchors,
            })
          ) {
            vErrors = vErrors === null ? validate30.errors : vErrors.concat(validate30.errors);
            errors = vErrors.length;
          }
        }
        let i19 = data59.length;
        let j7;
        if (i19 > 1) {
          outer6: for (; i19--; ) {
            for (j7 = i19; j7--; ) {
              if (func0(data59[i19], data59[j7])) {
                const err146 = {
                  instancePath: instancePath + "/adrRefs",
                  schemaPath: "#/properties/adrRefs/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i19, j: j7 },
                  message: "must NOT have duplicate items (items ## " + j7 + " and " + i19 + " are identical)",
                };
                if (vErrors === null) {
                  vErrors = [err146];
                } else {
                  vErrors.push(err146);
                }
                errors++;
                break outer6;
              }
            }
          }
        }
      } else {
        const err147 = {
          instancePath: instancePath + "/adrRefs",
          schemaPath: "#/properties/adrRefs/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err147];
        } else {
          vErrors.push(err147);
        }
        errors++;
      }
    }
    if (data.knowledgeRefs !== undefined) {
      let data61 = data.knowledgeRefs;
      if (Array.isArray(data61)) {
        const len12 = data61.length;
        for (let i20 = 0; i20 < len12; i20++) {
          if (
            !validate30(data61[i20], {
              instancePath: instancePath + "/knowledgeRefs/" + i20,
              parentData: data61,
              parentDataProperty: i20,
              rootData,
              dynamicAnchors,
            })
          ) {
            vErrors = vErrors === null ? validate30.errors : vErrors.concat(validate30.errors);
            errors = vErrors.length;
          }
        }
        let i21 = data61.length;
        let j8;
        if (i21 > 1) {
          outer7: for (; i21--; ) {
            for (j8 = i21; j8--; ) {
              if (func0(data61[i21], data61[j8])) {
                const err148 = {
                  instancePath: instancePath + "/knowledgeRefs",
                  schemaPath: "#/properties/knowledgeRefs/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i21, j: j8 },
                  message: "must NOT have duplicate items (items ## " + j8 + " and " + i21 + " are identical)",
                };
                if (vErrors === null) {
                  vErrors = [err148];
                } else {
                  vErrors.push(err148);
                }
                errors++;
                break outer7;
              }
            }
          }
        }
      } else {
        const err149 = {
          instancePath: instancePath + "/knowledgeRefs",
          schemaPath: "#/properties/knowledgeRefs/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err149];
        } else {
          vErrors.push(err149);
        }
        errors++;
      }
    }
    if (data.openThreads !== undefined) {
      let data63 = data.openThreads;
      if (Array.isArray(data63)) {
        const len13 = data63.length;
        for (let i22 = 0; i22 < len13; i22++) {
          if (
            !validate30(data63[i22], {
              instancePath: instancePath + "/openThreads/" + i22,
              parentData: data63,
              parentDataProperty: i22,
              rootData,
              dynamicAnchors,
            })
          ) {
            vErrors = vErrors === null ? validate30.errors : vErrors.concat(validate30.errors);
            errors = vErrors.length;
          }
        }
        let i23 = data63.length;
        let j9;
        if (i23 > 1) {
          outer8: for (; i23--; ) {
            for (j9 = i23; j9--; ) {
              if (func0(data63[i23], data63[j9])) {
                const err150 = {
                  instancePath: instancePath + "/openThreads",
                  schemaPath: "#/properties/openThreads/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i23, j: j9 },
                  message: "must NOT have duplicate items (items ## " + j9 + " and " + i23 + " are identical)",
                };
                if (vErrors === null) {
                  vErrors = [err150];
                } else {
                  vErrors.push(err150);
                }
                errors++;
                break outer8;
              }
            }
          }
        }
      } else {
        const err151 = {
          instancePath: instancePath + "/openThreads",
          schemaPath: "#/properties/openThreads/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err151];
        } else {
          vErrors.push(err151);
        }
        errors++;
      }
    }
    if (data.openSteers !== undefined) {
      let data65 = data.openSteers;
      if (Array.isArray(data65)) {
        const len14 = data65.length;
        for (let i24 = 0; i24 < len14; i24++) {
          if (
            !validate30(data65[i24], {
              instancePath: instancePath + "/openSteers/" + i24,
              parentData: data65,
              parentDataProperty: i24,
              rootData,
              dynamicAnchors,
            })
          ) {
            vErrors = vErrors === null ? validate30.errors : vErrors.concat(validate30.errors);
            errors = vErrors.length;
          }
        }
        let i25 = data65.length;
        let j10;
        if (i25 > 1) {
          outer9: for (; i25--; ) {
            for (j10 = i25; j10--; ) {
              if (func0(data65[i25], data65[j10])) {
                const err152 = {
                  instancePath: instancePath + "/openSteers",
                  schemaPath: "#/properties/openSteers/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i25, j: j10 },
                  message: "must NOT have duplicate items (items ## " + j10 + " and " + i25 + " are identical)",
                };
                if (vErrors === null) {
                  vErrors = [err152];
                } else {
                  vErrors.push(err152);
                }
                errors++;
                break outer9;
              }
            }
          }
        }
      } else {
        const err153 = {
          instancePath: instancePath + "/openSteers",
          schemaPath: "#/properties/openSteers/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err153];
        } else {
          vErrors.push(err153);
        }
        errors++;
      }
    }
    if (data.humanSteps !== undefined) {
      let data67 = data.humanSteps;
      if (Array.isArray(data67)) {
        const len15 = data67.length;
        for (let i26 = 0; i26 < len15; i26++) {
          if (
            !validate30(data67[i26], {
              instancePath: instancePath + "/humanSteps/" + i26,
              parentData: data67,
              parentDataProperty: i26,
              rootData,
              dynamicAnchors,
            })
          ) {
            vErrors = vErrors === null ? validate30.errors : vErrors.concat(validate30.errors);
            errors = vErrors.length;
          }
        }
        let i27 = data67.length;
        let j11;
        if (i27 > 1) {
          outer10: for (; i27--; ) {
            for (j11 = i27; j11--; ) {
              if (func0(data67[i27], data67[j11])) {
                const err154 = {
                  instancePath: instancePath + "/humanSteps",
                  schemaPath: "#/properties/humanSteps/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i27, j: j11 },
                  message: "must NOT have duplicate items (items ## " + j11 + " and " + i27 + " are identical)",
                };
                if (vErrors === null) {
                  vErrors = [err154];
                } else {
                  vErrors.push(err154);
                }
                errors++;
                break outer10;
              }
            }
          }
        }
      } else {
        const err155 = {
          instancePath: instancePath + "/humanSteps",
          schemaPath: "#/properties/humanSteps/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err155];
        } else {
          vErrors.push(err155);
        }
        errors++;
      }
    }
    if (data.linkedItems !== undefined) {
      let data69 = data.linkedItems;
      if (Array.isArray(data69)) {
        const len16 = data69.length;
        for (let i28 = 0; i28 < len16; i28++) {
          let data70 = data69[i28];
          if (data70 && typeof data70 == "object" && !Array.isArray(data70)) {
            if (data70.itemId === undefined) {
              const err156 = {
                instancePath: instancePath + "/linkedItems/" + i28,
                schemaPath: "#/properties/linkedItems/items/required",
                keyword: "required",
                params: { missingProperty: "itemId" },
                message: "must have required property '" + "itemId" + "'",
              };
              if (vErrors === null) {
                vErrors = [err156];
              } else {
                vErrors.push(err156);
              }
              errors++;
            }
            if (data70.kind === undefined) {
              const err157 = {
                instancePath: instancePath + "/linkedItems/" + i28,
                schemaPath: "#/properties/linkedItems/items/required",
                keyword: "required",
                params: { missingProperty: "kind" },
                message: "must have required property '" + "kind" + "'",
              };
              if (vErrors === null) {
                vErrors = [err157];
              } else {
                vErrors.push(err157);
              }
              errors++;
            }
            for (const key6 in data70) {
              if (!(key6 === "itemId" || key6 === "kind")) {
                const err158 = {
                  instancePath: instancePath + "/linkedItems/" + i28,
                  schemaPath: "#/properties/linkedItems/items/additionalProperties",
                  keyword: "additionalProperties",
                  params: { additionalProperty: key6 },
                  message: "must NOT have additional properties",
                };
                if (vErrors === null) {
                  vErrors = [err158];
                } else {
                  vErrors.push(err158);
                }
                errors++;
              }
            }
            if (data70.itemId !== undefined) {
              let data71 = data70.itemId;
              if (typeof data71 === "string") {
                if (!pattern4.test(data71)) {
                  const err159 = {
                    instancePath: instancePath + "/linkedItems/" + i28 + "/itemId",
                    schemaPath: "urn:factory:common:ItemId:1/pattern",
                    keyword: "pattern",
                    params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                    message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                  };
                  if (vErrors === null) {
                    vErrors = [err159];
                  } else {
                    vErrors.push(err159);
                  }
                  errors++;
                }
              } else {
                const err160 = {
                  instancePath: instancePath + "/linkedItems/" + i28 + "/itemId",
                  schemaPath: "urn:factory:common:ItemId:1/type",
                  keyword: "type",
                  params: { type: "string" },
                  message: "must be string",
                };
                if (vErrors === null) {
                  vErrors = [err160];
                } else {
                  vErrors.push(err160);
                }
                errors++;
              }
            }
            if (data70.kind !== undefined) {
              let data72 = data70.kind;
              if (typeof data72 !== "string") {
                const err161 = {
                  instancePath: instancePath + "/linkedItems/" + i28 + "/kind",
                  schemaPath: "#/properties/linkedItems/items/properties/kind/type",
                  keyword: "type",
                  params: { type: "string" },
                  message: "must be string",
                };
                if (vErrors === null) {
                  vErrors = [err161];
                } else {
                  vErrors.push(err161);
                }
                errors++;
              }
              if (
                !(
                  data72 === "spawned" ||
                  data72 === "blocks" ||
                  data72 === "informs" ||
                  data72 === "revisits" ||
                  data72 === "relates"
                )
              ) {
                const err162 = {
                  instancePath: instancePath + "/linkedItems/" + i28 + "/kind",
                  schemaPath: "#/properties/linkedItems/items/properties/kind/enum",
                  keyword: "enum",
                  params: { allowedValues: schema109.properties.linkedItems.items.properties.kind.enum },
                  message: "must be equal to one of the allowed values",
                };
                if (vErrors === null) {
                  vErrors = [err162];
                } else {
                  vErrors.push(err162);
                }
                errors++;
              }
            }
          } else {
            const err163 = {
              instancePath: instancePath + "/linkedItems/" + i28,
              schemaPath: "#/properties/linkedItems/items/type",
              keyword: "type",
              params: { type: "object" },
              message: "must be object",
            };
            if (vErrors === null) {
              vErrors = [err163];
            } else {
              vErrors.push(err163);
            }
            errors++;
          }
        }
        let i29 = data69.length;
        let j12;
        if (i29 > 1) {
          outer11: for (; i29--; ) {
            for (j12 = i29; j12--; ) {
              if (func0(data69[i29], data69[j12])) {
                const err164 = {
                  instancePath: instancePath + "/linkedItems",
                  schemaPath: "#/properties/linkedItems/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i29, j: j12 },
                  message: "must NOT have duplicate items (items ## " + j12 + " and " + i29 + " are identical)",
                };
                if (vErrors === null) {
                  vErrors = [err164];
                } else {
                  vErrors.push(err164);
                }
                errors++;
                break outer11;
              }
            }
          }
        }
      } else {
        const err165 = {
          instancePath: instancePath + "/linkedItems",
          schemaPath: "#/properties/linkedItems/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err165];
        } else {
          vErrors.push(err165);
        }
        errors++;
      }
    }
    if (data.spend !== undefined) {
      if (
        !validate84(data.spend, {
          instancePath: instancePath + "/spend",
          parentData: data,
          parentDataProperty: "spend",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate84.errors : vErrors.concat(validate84.errors);
        errors = vErrors.length;
      }
    }
    if (data.transcriptAvailability !== undefined) {
      let data74 = data.transcriptAvailability;
      if (Array.isArray(data74)) {
        const len17 = data74.length;
        for (let i30 = 0; i30 < len17; i30++) {
          let data75 = data74[i30];
          if (data75 && typeof data75 == "object" && !Array.isArray(data75)) {
            if (data75.sessionId === undefined) {
              const err166 = {
                instancePath: instancePath + "/transcriptAvailability/" + i30,
                schemaPath: "#/properties/transcriptAvailability/items/required",
                keyword: "required",
                params: { missingProperty: "sessionId" },
                message: "must have required property '" + "sessionId" + "'",
              };
              if (vErrors === null) {
                vErrors = [err166];
              } else {
                vErrors.push(err166);
              }
              errors++;
            }
            if (data75.status === undefined) {
              const err167 = {
                instancePath: instancePath + "/transcriptAvailability/" + i30,
                schemaPath: "#/properties/transcriptAvailability/items/required",
                keyword: "required",
                params: { missingProperty: "status" },
                message: "must have required property '" + "status" + "'",
              };
              if (vErrors === null) {
                vErrors = [err167];
              } else {
                vErrors.push(err167);
              }
              errors++;
            }
            for (const key7 in data75) {
              if (!(key7 === "sessionId" || key7 === "status" || key7 === "expiredAt")) {
                const err168 = {
                  instancePath: instancePath + "/transcriptAvailability/" + i30,
                  schemaPath: "#/properties/transcriptAvailability/items/additionalProperties",
                  keyword: "additionalProperties",
                  params: { additionalProperty: key7 },
                  message: "must NOT have additional properties",
                };
                if (vErrors === null) {
                  vErrors = [err168];
                } else {
                  vErrors.push(err168);
                }
                errors++;
              }
            }
            if (data75.sessionId !== undefined) {
              let data76 = data75.sessionId;
              if (typeof data76 === "string") {
                if (!pattern4.test(data76)) {
                  const err169 = {
                    instancePath: instancePath + "/transcriptAvailability/" + i30 + "/sessionId",
                    schemaPath: "urn:factory:common:Id:1/pattern",
                    keyword: "pattern",
                    params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                    message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                  };
                  if (vErrors === null) {
                    vErrors = [err169];
                  } else {
                    vErrors.push(err169);
                  }
                  errors++;
                }
              } else {
                const err170 = {
                  instancePath: instancePath + "/transcriptAvailability/" + i30 + "/sessionId",
                  schemaPath: "urn:factory:common:Id:1/type",
                  keyword: "type",
                  params: { type: "string" },
                  message: "must be string",
                };
                if (vErrors === null) {
                  vErrors = [err170];
                } else {
                  vErrors.push(err170);
                }
                errors++;
              }
            }
            if (data75.status !== undefined) {
              let data77 = data75.status;
              if (typeof data77 !== "string") {
                const err171 = {
                  instancePath: instancePath + "/transcriptAvailability/" + i30 + "/status",
                  schemaPath: "#/properties/transcriptAvailability/items/properties/status/type",
                  keyword: "type",
                  params: { type: "string" },
                  message: "must be string",
                };
                if (vErrors === null) {
                  vErrors = [err171];
                } else {
                  vErrors.push(err171);
                }
                errors++;
              }
              if (
                !(data77 === "available" || data77 === "expired" || data77 === "quarantined" || data77 === "redacted")
              ) {
                const err172 = {
                  instancePath: instancePath + "/transcriptAvailability/" + i30 + "/status",
                  schemaPath: "#/properties/transcriptAvailability/items/properties/status/enum",
                  keyword: "enum",
                  params: { allowedValues: schema109.properties.transcriptAvailability.items.properties.status.enum },
                  message: "must be equal to one of the allowed values",
                };
                if (vErrors === null) {
                  vErrors = [err172];
                } else {
                  vErrors.push(err172);
                }
                errors++;
              }
            }
            if (data75.expiredAt !== undefined) {
              let data78 = data75.expiredAt;
              if (typeof data78 === "string") {
                if (!pattern12.test(data78)) {
                  const err173 = {
                    instancePath: instancePath + "/transcriptAvailability/" + i30 + "/expiredAt",
                    schemaPath: "urn:factory:common:Instant:1/pattern",
                    keyword: "pattern",
                    params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
                    message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
                  };
                  if (vErrors === null) {
                    vErrors = [err173];
                  } else {
                    vErrors.push(err173);
                  }
                  errors++;
                }
                if (!formats0(data78)) {
                  const err174 = {
                    instancePath: instancePath + "/transcriptAvailability/" + i30 + "/expiredAt",
                    schemaPath: "urn:factory:common:Instant:1/format",
                    keyword: "format",
                    params: { format: "date-time" },
                    message: 'must match format "' + "date-time" + '"',
                  };
                  if (vErrors === null) {
                    vErrors = [err174];
                  } else {
                    vErrors.push(err174);
                  }
                  errors++;
                }
              } else {
                const err175 = {
                  instancePath: instancePath + "/transcriptAvailability/" + i30 + "/expiredAt",
                  schemaPath: "urn:factory:common:Instant:1/type",
                  keyword: "type",
                  params: { type: "string" },
                  message: "must be string",
                };
                if (vErrors === null) {
                  vErrors = [err175];
                } else {
                  vErrors.push(err175);
                }
                errors++;
              }
            }
          } else {
            const err176 = {
              instancePath: instancePath + "/transcriptAvailability/" + i30,
              schemaPath: "#/properties/transcriptAvailability/items/type",
              keyword: "type",
              params: { type: "object" },
              message: "must be object",
            };
            if (vErrors === null) {
              vErrors = [err176];
            } else {
              vErrors.push(err176);
            }
            errors++;
          }
        }
      } else {
        const err177 = {
          instancePath: instancePath + "/transcriptAvailability",
          schemaPath: "#/properties/transcriptAvailability/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err177];
        } else {
          vErrors.push(err177);
        }
        errors++;
      }
    }
    if (data.labels !== undefined) {
      if (
        !validate23(data.labels, {
          instancePath: instancePath + "/labels",
          parentData: data,
          parentDataProperty: "labels",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate23.errors : vErrors.concat(validate23.errors);
        errors = vErrors.length;
      }
    }
  } else {
    const err178 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "object" },
      message: "must be object",
    };
    if (vErrors === null) {
      vErrors = [err178];
    } else {
      vErrors.push(err178);
    }
    errors++;
  }
  validate65.errors = vErrors;
  return errors === 0;
}
validate65.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateWorkSummary = validate93;
const schema141 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:evidence:WorkSummary:1",
  title: "WorkSummary",
  description:
    "The stored summary of a finished run on a work item: its committed result for a completed run, or an outline for a failed, superseded or cancelled run. coversThrough records the per-project ledger feed position covered through the run's last turn commit so later entries can be listed after it.",
  type: "object",
  additionalProperties: false,
  required: [
    "summaryId",
    "projectId",
    "itemId",
    "runId",
    "role",
    "origin",
    "text",
    "coversThrough",
    "createdAt",
    "labels",
    "provenanceRef",
  ],
  properties: {
    summaryId: { $ref: "urn:factory:common:Id:1" },
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    itemId: { $ref: "urn:factory:common:ItemId:1" },
    runId: { $ref: "urn:factory:common:RunId:1" },
    role: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
    origin: { type: "string", enum: ["run_result", "outline"] },
    text: { type: "string", minLength: 1, maxLength: 16000 },
    coversThrough: { type: "integer", minimum: 0, maximum: 9007199254740991 },
    createdAt: { $ref: "urn:factory:common:Instant:1" },
    labels: { $ref: "urn:factory:common:Labels:1" },
    provenanceRef: { $ref: "urn:factory:common:Id:1" },
  },
};
const schema145 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:RunId:1",
  title: "RunId",
  description: "One run of an assignment (kernel RunId).",
  type: "string",
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
  "x-factory-brand": "RunId",
};
function validate93(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:evidence:WorkSummary:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate93.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (data && typeof data == "object" && !Array.isArray(data)) {
    if (data.summaryId === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "summaryId" },
        message: "must have required property '" + "summaryId" + "'",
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
    if (data.role === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "role" },
        message: "must have required property '" + "role" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.origin === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "origin" },
        message: "must have required property '" + "origin" + "'",
      };
      if (vErrors === null) {
        vErrors = [err5];
      } else {
        vErrors.push(err5);
      }
      errors++;
    }
    if (data.text === undefined) {
      const err6 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "text" },
        message: "must have required property '" + "text" + "'",
      };
      if (vErrors === null) {
        vErrors = [err6];
      } else {
        vErrors.push(err6);
      }
      errors++;
    }
    if (data.coversThrough === undefined) {
      const err7 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "coversThrough" },
        message: "must have required property '" + "coversThrough" + "'",
      };
      if (vErrors === null) {
        vErrors = [err7];
      } else {
        vErrors.push(err7);
      }
      errors++;
    }
    if (data.createdAt === undefined) {
      const err8 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "createdAt" },
        message: "must have required property '" + "createdAt" + "'",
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
    if (data.provenanceRef === undefined) {
      const err10 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "provenanceRef" },
        message: "must have required property '" + "provenanceRef" + "'",
      };
      if (vErrors === null) {
        vErrors = [err10];
      } else {
        vErrors.push(err10);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!func1.call(schema141.properties, key0)) {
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
    if (data.summaryId !== undefined) {
      let data0 = data.summaryId;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
          const err12 = {
            instancePath: instancePath + "/summaryId",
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
          instancePath: instancePath + "/summaryId",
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
    if (data.projectId !== undefined) {
      let data1 = data.projectId;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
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
    if (data.itemId !== undefined) {
      let data2 = data.itemId;
      if (typeof data2 === "string") {
        if (!pattern4.test(data2)) {
          const err16 = {
            instancePath: instancePath + "/itemId",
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
          instancePath: instancePath + "/itemId",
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
    if (data.runId !== undefined) {
      let data3 = data.runId;
      if (typeof data3 === "string") {
        if (!pattern4.test(data3)) {
          const err18 = {
            instancePath: instancePath + "/runId",
            schemaPath: "urn:factory:common:RunId:1/pattern",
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
          instancePath: instancePath + "/runId",
          schemaPath: "urn:factory:common:RunId:1/type",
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
    if (data.role !== undefined) {
      let data4 = data.role;
      if (typeof data4 === "string") {
        if (!pattern6.test(data4)) {
          const err20 = {
            instancePath: instancePath + "/role",
            schemaPath: "#/properties/role/pattern",
            keyword: "pattern",
            params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
            message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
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
          instancePath: instancePath + "/role",
          schemaPath: "#/properties/role/type",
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
    if (data.origin !== undefined) {
      let data5 = data.origin;
      if (typeof data5 !== "string") {
        const err22 = {
          instancePath: instancePath + "/origin",
          schemaPath: "#/properties/origin/type",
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
      if (!(data5 === "run_result" || data5 === "outline")) {
        const err23 = {
          instancePath: instancePath + "/origin",
          schemaPath: "#/properties/origin/enum",
          keyword: "enum",
          params: { allowedValues: schema141.properties.origin.enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err23];
        } else {
          vErrors.push(err23);
        }
        errors++;
      }
    }
    if (data.text !== undefined) {
      let data6 = data.text;
      if (typeof data6 === "string") {
        if (func2(data6) > 16000) {
          const err24 = {
            instancePath: instancePath + "/text",
            schemaPath: "#/properties/text/maxLength",
            keyword: "maxLength",
            params: { limit: 16000 },
            message: "must NOT have more than 16000 characters",
          };
          if (vErrors === null) {
            vErrors = [err24];
          } else {
            vErrors.push(err24);
          }
          errors++;
        }
        if (func2(data6) < 1) {
          const err25 = {
            instancePath: instancePath + "/text",
            schemaPath: "#/properties/text/minLength",
            keyword: "minLength",
            params: { limit: 1 },
            message: "must NOT have fewer than 1 characters",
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
          instancePath: instancePath + "/text",
          schemaPath: "#/properties/text/type",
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
    if (data.coversThrough !== undefined) {
      let data7 = data.coversThrough;
      if (!(typeof data7 == "number" && !(data7 % 1) && !isNaN(data7) && isFinite(data7))) {
        const err27 = {
          instancePath: instancePath + "/coversThrough",
          schemaPath: "#/properties/coversThrough/type",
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
      if (typeof data7 == "number" && isFinite(data7)) {
        if (data7 > 9007199254740991 || isNaN(data7)) {
          const err28 = {
            instancePath: instancePath + "/coversThrough",
            schemaPath: "#/properties/coversThrough/maximum",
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
        if (data7 < 0 || isNaN(data7)) {
          const err29 = {
            instancePath: instancePath + "/coversThrough",
            schemaPath: "#/properties/coversThrough/minimum",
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
    if (data.createdAt !== undefined) {
      let data8 = data.createdAt;
      if (typeof data8 === "string") {
        if (!pattern12.test(data8)) {
          const err30 = {
            instancePath: instancePath + "/createdAt",
            schemaPath: "urn:factory:common:Instant:1/pattern",
            keyword: "pattern",
            params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
            message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err30];
          } else {
            vErrors.push(err30);
          }
          errors++;
        }
        if (!formats0(data8)) {
          const err31 = {
            instancePath: instancePath + "/createdAt",
            schemaPath: "urn:factory:common:Instant:1/format",
            keyword: "format",
            params: { format: "date-time" },
            message: 'must match format "' + "date-time" + '"',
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
          instancePath: instancePath + "/createdAt",
          schemaPath: "urn:factory:common:Instant:1/type",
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
    if (data.labels !== undefined) {
      if (
        !validate23(data.labels, {
          instancePath: instancePath + "/labels",
          parentData: data,
          parentDataProperty: "labels",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate23.errors : vErrors.concat(validate23.errors);
        errors = vErrors.length;
      }
    }
    if (data.provenanceRef !== undefined) {
      let data10 = data.provenanceRef;
      if (typeof data10 === "string") {
        if (!pattern4.test(data10)) {
          const err33 = {
            instancePath: instancePath + "/provenanceRef",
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
          instancePath: instancePath + "/provenanceRef",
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
  validate93.errors = vErrors;
  return errors === 0;
}
validate93.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
