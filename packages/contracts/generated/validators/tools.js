import * as req0__ns from "ajv/dist/runtime/equal.js";

const req0 = req0__ns.default ?? req0__ns;

import * as req1__ns from "ajv/dist/runtime/ucs2length.js";

const req1 = req1__ns.default ?? req1__ns;

import * as req2__ns from "../../src/formats.ts";

const req2 = req2__ns.default ?? req2__ns;
("use strict");
export const validateAssessmentOutcome = validate20;
const schema31 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:tools:AssessmentOutcome:1",
  title: "AssessmentOutcome",
  description: "What a check-in assessment decides; it can be reached with an absent report.",
  type: "string",
  enum: ["continue", "nudge", "switch_approach", "escalate", "stop"],
};
function validate20(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:tools:AssessmentOutcome:1" */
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
  if (
    !(data === "continue" || data === "nudge" || data === "switch_approach" || data === "escalate" || data === "stop")
  ) {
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
export const validateCheckInReport = validate21;
const schema32 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:tools:CheckInReport:1",
  title: "CheckInReport",
  $comment:
    "lifecycle: draft. A provisional versioned shape: the exact check-in questions are reserved for the check-in part, which sets the final fields before this moves to published.",
  description:
    "A run's own report for a check-in trigger. It is an assertion, never a substitute for objective evidence, and an absent report is itself a typed assessment input. Every reference carries its labels.",
  type: "object",
  additionalProperties: false,
  required: ["schemaVersion", "triggerId", "evidenceRefs"],
  properties: {
    schemaVersion: { type: "integer", minimum: 1, maximum: 9007199254740991 },
    triggerId: { $ref: "urn:factory:common:Id:1" },
    onTrack: { type: "boolean" },
    blocked: { type: "boolean" },
    looping: { type: "boolean" },
    alternativesTried: { type: "integer", minimum: 0, maximum: 1000 },
    summaryRef: { $ref: "urn:factory:common:Ref:1" },
    evidenceRefs: {
      type: "array",
      uniqueItems: true,
      "x-factory-set": true,
      items: { $ref: "urn:factory:common:Ref:1" },
    },
  },
};
const schema33 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:Id:1",
  title: "Id",
  description:
    "An opaque identifier with no kernel brand. ASCII only, so a digest never depends on Unicode normalization.",
  type: "string",
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
};
const pattern4 = new RegExp("^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$", "u");
const schema34 = {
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
const schema38 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:Digest:1",
  title: "Digest",
  description:
    'A SHA-256 digest: "sha256:" and 64 lowercase hex digits, over the RFC 8785 canonical JSON of a value or over raw bytes. A field that holds one says which with x-factory-digest.',
  type: "string",
  pattern: "^sha256:[0-9a-f]{64}$",
};
const func1 = Object.prototype.hasOwnProperty;
const pattern6 = new RegExp("^[a-z][a-z0-9_]{0,63}$", "u");
const pattern9 = new RegExp("^sha256:[0-9a-f]{64}$", "u");
const pattern10 = new RegExp("^urn:factory:[a-z][a-z0-9-]*:[A-Z][A-Za-z0-9]*:[1-9][0-9]*$", "u");
const schema39 = {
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
const func0 = req0.default;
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
function validate22(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:common:Ref:1" */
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
      if (!func1.call(schema34.properties, key0)) {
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
        if (!pattern6.test(data1)) {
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
        if (!pattern9.test(data4)) {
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
        if (!pattern10.test(data5)) {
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
  validate22.errors = vErrors;
  return errors === 0;
}
validate22.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
function validate21(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:tools:CheckInReport:1" */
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
    if (data.triggerId === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "triggerId" },
        message: "must have required property '" + "triggerId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.evidenceRefs === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "evidenceRefs" },
        message: "must have required property '" + "evidenceRefs" + "'",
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
        !(
          key0 === "schemaVersion" ||
          key0 === "triggerId" ||
          key0 === "onTrack" ||
          key0 === "blocked" ||
          key0 === "looping" ||
          key0 === "alternativesTried" ||
          key0 === "summaryRef" ||
          key0 === "evidenceRefs"
        )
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
    if (data.schemaVersion !== undefined) {
      let data0 = data.schemaVersion;
      if (!(typeof data0 == "number" && !(data0 % 1) && !isNaN(data0) && isFinite(data0))) {
        const err4 = {
          instancePath: instancePath + "/schemaVersion",
          schemaPath: "#/properties/schemaVersion/type",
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
      if (typeof data0 == "number" && isFinite(data0)) {
        if (data0 > 9007199254740991 || isNaN(data0)) {
          const err5 = {
            instancePath: instancePath + "/schemaVersion",
            schemaPath: "#/properties/schemaVersion/maximum",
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
        if (data0 < 1 || isNaN(data0)) {
          const err6 = {
            instancePath: instancePath + "/schemaVersion",
            schemaPath: "#/properties/schemaVersion/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 1 },
            message: "must be >= 1",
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
    if (data.triggerId !== undefined) {
      let data1 = data.triggerId;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
          const err7 = {
            instancePath: instancePath + "/triggerId",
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
          instancePath: instancePath + "/triggerId",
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
    if (data.onTrack !== undefined) {
      if (typeof data.onTrack !== "boolean") {
        const err9 = {
          instancePath: instancePath + "/onTrack",
          schemaPath: "#/properties/onTrack/type",
          keyword: "type",
          params: { type: "boolean" },
          message: "must be boolean",
        };
        if (vErrors === null) {
          vErrors = [err9];
        } else {
          vErrors.push(err9);
        }
        errors++;
      }
    }
    if (data.blocked !== undefined) {
      if (typeof data.blocked !== "boolean") {
        const err10 = {
          instancePath: instancePath + "/blocked",
          schemaPath: "#/properties/blocked/type",
          keyword: "type",
          params: { type: "boolean" },
          message: "must be boolean",
        };
        if (vErrors === null) {
          vErrors = [err10];
        } else {
          vErrors.push(err10);
        }
        errors++;
      }
    }
    if (data.looping !== undefined) {
      if (typeof data.looping !== "boolean") {
        const err11 = {
          instancePath: instancePath + "/looping",
          schemaPath: "#/properties/looping/type",
          keyword: "type",
          params: { type: "boolean" },
          message: "must be boolean",
        };
        if (vErrors === null) {
          vErrors = [err11];
        } else {
          vErrors.push(err11);
        }
        errors++;
      }
    }
    if (data.alternativesTried !== undefined) {
      let data5 = data.alternativesTried;
      if (!(typeof data5 == "number" && !(data5 % 1) && !isNaN(data5) && isFinite(data5))) {
        const err12 = {
          instancePath: instancePath + "/alternativesTried",
          schemaPath: "#/properties/alternativesTried/type",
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
      if (typeof data5 == "number" && isFinite(data5)) {
        if (data5 > 1000 || isNaN(data5)) {
          const err13 = {
            instancePath: instancePath + "/alternativesTried",
            schemaPath: "#/properties/alternativesTried/maximum",
            keyword: "maximum",
            params: { comparison: "<=", limit: 1000 },
            message: "must be <= 1000",
          };
          if (vErrors === null) {
            vErrors = [err13];
          } else {
            vErrors.push(err13);
          }
          errors++;
        }
        if (data5 < 0 || isNaN(data5)) {
          const err14 = {
            instancePath: instancePath + "/alternativesTried",
            schemaPath: "#/properties/alternativesTried/minimum",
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
    if (data.summaryRef !== undefined) {
      if (
        !validate22(data.summaryRef, {
          instancePath: instancePath + "/summaryRef",
          parentData: data,
          parentDataProperty: "summaryRef",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate22.errors : vErrors.concat(validate22.errors);
        errors = vErrors.length;
      }
    }
    if (data.evidenceRefs !== undefined) {
      let data7 = data.evidenceRefs;
      if (Array.isArray(data7)) {
        const len0 = data7.length;
        for (let i0 = 0; i0 < len0; i0++) {
          if (
            !validate22(data7[i0], {
              instancePath: instancePath + "/evidenceRefs/" + i0,
              parentData: data7,
              parentDataProperty: i0,
              rootData,
              dynamicAnchors,
            })
          ) {
            vErrors = vErrors === null ? validate22.errors : vErrors.concat(validate22.errors);
            errors = vErrors.length;
          }
        }
        let i1 = data7.length;
        let j0;
        if (i1 > 1) {
          outer0: for (; i1--; ) {
            for (j0 = i1; j0--; ) {
              if (func0(data7[i1], data7[j0])) {
                const err15 = {
                  instancePath: instancePath + "/evidenceRefs",
                  schemaPath: "#/properties/evidenceRefs/uniqueItems",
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
                break outer0;
              }
            }
          }
        }
      } else {
        const err16 = {
          instancePath: instancePath + "/evidenceRefs",
          schemaPath: "#/properties/evidenceRefs/type",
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
  validate21.errors = vErrors;
  return errors === 0;
}
validate21.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateEvidenceReadInput = validate27;
const schema44 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:tools:EvidenceReadInput:1",
  title: "EvidenceReadInput",
  description:
    "The input of the evidence_read MCP tool, authored as a flat object so providers that reject a top-level oneOf in tool schemas still accept it: either a direct lookup by ref, or a search with at least one filter (text, itemId, kinds or standing) plus optional limit (default 20, maximum 50) and cursor (rule evidence-read-mode).",
  type: "object",
  additionalProperties: false,
  properties: {
    ref: { $ref: "urn:factory:common:InputRef:1" },
    text: { type: "string", minLength: 1, maxLength: 1000 },
    itemId: { $ref: "urn:factory:common:ItemId:1" },
    kinds: {
      type: "array",
      minItems: 1,
      uniqueItems: true,
      "x-factory-set": true,
      items: { type: "string", enum: ["fact", "claim", "decision", "suggestion", "interpretation", "correction"] },
    },
    standing: { $ref: "urn:factory:evidence:EntryStanding:1" },
    limit: { type: "integer", minimum: 1, maximum: 50 },
    cursor: { type: "string", pattern: "^[A-Za-z0-9._:~=-]{1,512}$" },
  },
};
const schema49 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:ItemId:1",
  title: "ItemId",
  description: "A work item (kernel ItemId).",
  type: "string",
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
  "x-factory-brand": "ItemId",
};
const schema50 = {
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
const schema45 = {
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
function validate28(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:common:InputRef:1" */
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
        if (!pattern6.test(data0)) {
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
        if (!pattern9.test(data3)) {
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
  validate28.errors = vErrors;
  return errors === 0;
}
validate28.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
const func5 = req1.default;
const pattern20 = new RegExp("^[A-Za-z0-9._:~=-]{1,512}$", "u");
function validate27(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:tools:EvidenceReadInput:1" */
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
    for (const key0 in data) {
      if (
        !(
          key0 === "ref" ||
          key0 === "text" ||
          key0 === "itemId" ||
          key0 === "kinds" ||
          key0 === "standing" ||
          key0 === "limit" ||
          key0 === "cursor"
        )
      ) {
        const err0 = {
          instancePath,
          schemaPath: "#/additionalProperties",
          keyword: "additionalProperties",
          params: { additionalProperty: key0 },
          message: "must NOT have additional properties",
        };
        if (vErrors === null) {
          vErrors = [err0];
        } else {
          vErrors.push(err0);
        }
        errors++;
      }
    }
    if (data.ref !== undefined) {
      if (
        !validate28(data.ref, {
          instancePath: instancePath + "/ref",
          parentData: data,
          parentDataProperty: "ref",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate28.errors : vErrors.concat(validate28.errors);
        errors = vErrors.length;
      }
    }
    if (data.text !== undefined) {
      let data1 = data.text;
      if (typeof data1 === "string") {
        if (func5(data1) > 1000) {
          const err1 = {
            instancePath: instancePath + "/text",
            schemaPath: "#/properties/text/maxLength",
            keyword: "maxLength",
            params: { limit: 1000 },
            message: "must NOT have more than 1000 characters",
          };
          if (vErrors === null) {
            vErrors = [err1];
          } else {
            vErrors.push(err1);
          }
          errors++;
        }
        if (func5(data1) < 1) {
          const err2 = {
            instancePath: instancePath + "/text",
            schemaPath: "#/properties/text/minLength",
            keyword: "minLength",
            params: { limit: 1 },
            message: "must NOT have fewer than 1 characters",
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
          instancePath: instancePath + "/text",
          schemaPath: "#/properties/text/type",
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
      let data2 = data.itemId;
      if (typeof data2 === "string") {
        if (!pattern4.test(data2)) {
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
    if (data.kinds !== undefined) {
      let data3 = data.kinds;
      if (Array.isArray(data3)) {
        if (data3.length < 1) {
          const err6 = {
            instancePath: instancePath + "/kinds",
            schemaPath: "#/properties/kinds/minItems",
            keyword: "minItems",
            params: { limit: 1 },
            message: "must NOT have fewer than 1 items",
          };
          if (vErrors === null) {
            vErrors = [err6];
          } else {
            vErrors.push(err6);
          }
          errors++;
        }
        const len0 = data3.length;
        for (let i0 = 0; i0 < len0; i0++) {
          let data4 = data3[i0];
          if (typeof data4 !== "string") {
            const err7 = {
              instancePath: instancePath + "/kinds/" + i0,
              schemaPath: "#/properties/kinds/items/type",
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
          if (
            !(
              data4 === "fact" ||
              data4 === "claim" ||
              data4 === "decision" ||
              data4 === "suggestion" ||
              data4 === "interpretation" ||
              data4 === "correction"
            )
          ) {
            const err8 = {
              instancePath: instancePath + "/kinds/" + i0,
              schemaPath: "#/properties/kinds/items/enum",
              keyword: "enum",
              params: { allowedValues: schema44.properties.kinds.items.enum },
              message: "must be equal to one of the allowed values",
            };
            if (vErrors === null) {
              vErrors = [err8];
            } else {
              vErrors.push(err8);
            }
            errors++;
          }
        }
        let i1 = data3.length;
        let j0;
        if (i1 > 1) {
          const indices0 = {};
          for (; i1--; ) {
            let item0 = data3[i1];
            if (typeof item0 !== "string") {
              continue;
            }
            if (typeof indices0[item0] == "number") {
              j0 = indices0[item0];
              const err9 = {
                instancePath: instancePath + "/kinds",
                schemaPath: "#/properties/kinds/uniqueItems",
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
              break;
            }
            indices0[item0] = i1;
          }
        }
      } else {
        const err10 = {
          instancePath: instancePath + "/kinds",
          schemaPath: "#/properties/kinds/type",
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
    if (data.standing !== undefined) {
      let data5 = data.standing;
      if (typeof data5 !== "string") {
        const err11 = {
          instancePath: instancePath + "/standing",
          schemaPath: "urn:factory:evidence:EntryStanding:1/type",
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
        !(
          data5 === "unverified" ||
          data5 === "reported" ||
          data5 === "verified" ||
          data5 === "user_confirmed" ||
          data5 === "pending" ||
          data5 === "accepted" ||
          data5 === "rejected" ||
          data5 === "refuted" ||
          data5 === "superseded"
        )
      ) {
        const err12 = {
          instancePath: instancePath + "/standing",
          schemaPath: "urn:factory:evidence:EntryStanding:1/enum",
          keyword: "enum",
          params: { allowedValues: schema50.enum },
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
    if (data.limit !== undefined) {
      let data6 = data.limit;
      if (!(typeof data6 == "number" && !(data6 % 1) && !isNaN(data6) && isFinite(data6))) {
        const err13 = {
          instancePath: instancePath + "/limit",
          schemaPath: "#/properties/limit/type",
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
      if (typeof data6 == "number" && isFinite(data6)) {
        if (data6 > 50 || isNaN(data6)) {
          const err14 = {
            instancePath: instancePath + "/limit",
            schemaPath: "#/properties/limit/maximum",
            keyword: "maximum",
            params: { comparison: "<=", limit: 50 },
            message: "must be <= 50",
          };
          if (vErrors === null) {
            vErrors = [err14];
          } else {
            vErrors.push(err14);
          }
          errors++;
        }
        if (data6 < 1 || isNaN(data6)) {
          const err15 = {
            instancePath: instancePath + "/limit",
            schemaPath: "#/properties/limit/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 1 },
            message: "must be >= 1",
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
    if (data.cursor !== undefined) {
      let data7 = data.cursor;
      if (typeof data7 === "string") {
        if (!pattern20.test(data7)) {
          const err16 = {
            instancePath: instancePath + "/cursor",
            schemaPath: "#/properties/cursor/pattern",
            keyword: "pattern",
            params: { pattern: "^[A-Za-z0-9._:~=-]{1,512}$" },
            message: 'must match pattern "' + "^[A-Za-z0-9._:~=-]{1,512}$" + '"',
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
          instancePath: instancePath + "/cursor",
          schemaPath: "#/properties/cursor/type",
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
  } else {
    const err18 = {
      instancePath,
      schemaPath: "#/type",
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
  validate27.errors = vErrors;
  return errors === 0;
}
validate27.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateEvidenceView = validate30;
const schema51 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:tools:EvidenceView:1",
  title: "EvidenceView",
  description:
    "The result of evidence_read: the matching ledger entries with their derived standings, any citations they rest on (interpretations, owner bases and effective owner follow-ups always carry their citations beside them), and the cursor for the next page when more candidates remain. Entries in followUps are in ledger order, which the producer of the page guarantees; a check that is not on the page was proven when the entry was written.",
  type: "object",
  additionalProperties: false,
  required: ["entries", "citations"],
  properties: {
    entries: { type: "array", items: { $ref: "urn:factory:evidence:LedgerEntryView:1" } },
    citations: { type: "array", items: { $ref: "urn:factory:evidence:Citation:1" } },
    nextCursor: { type: "string", pattern: "^[A-Za-z0-9._:~=-]{1,512}$" },
  },
};
const schema52 = {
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
const schema57 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:Instant:1",
  title: "Instant",
  description:
    "A UTC instant in its one spelling, exactly what Date.prototype.toISOString produces. The wire form is this string, not the kernel Instant (epoch milliseconds).",
  type: "string",
  format: "date-time",
  pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$",
};
const schema53 = {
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
const pattern21 = new RegExp("^[a-z][a-z0-9_.]{0,63}$", "u");
const pattern23 = new RegExp("^urn:factory:[a-z][a-z0-9-]{0,63}:[A-Z][A-Za-z0-9]{0,63}:[1-9][0-9]{0,8}$", "u");
const pattern24 = new RegExp("^[\\s\\S]+$", "u");
const schema55 = {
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
const pattern26 = new RegExp("^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$", "u");
const formats0 = req2.uri;
const formats2 = req2["date-time"];
function validate34(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:evidence:EvidenceItem:1" */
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
              if (func5(data2) > 2000) {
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
              if (func5(data2) < 1) {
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
              if (func5(data4) > 2048) {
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
              if (!formats0(data4)) {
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
              if (!pattern26.test(data5)) {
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
              if (!formats2(data5)) {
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
              if (func5(data6) > 2000) {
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
              if (func5(data6) < 1) {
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
              if (func5(data8) > 512) {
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
              if (func5(data8) < 1) {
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
              if (func5(data9) > 128) {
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
              if (func5(data9) < 1) {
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
              if (func5(data10) > 1024) {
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
              if (func5(data10) < 1) {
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
              if (func5(data14) > 4000) {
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
              if (func5(data14) < 1) {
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
              if (func5(data16) > 4000) {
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
              !validate22(data.output, {
                instancePath: instancePath + "/output",
                parentData: data,
                parentDataProperty: "output",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate22.errors : vErrors.concat(validate22.errors);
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
              if (func5(data19) > 1024) {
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
              if (func5(data19) < 1) {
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
                params: { allowedValues: schema55.oneOf[4].properties.outcome.enum },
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
              !validate22(data.report, {
                instancePath: instancePath + "/report",
                parentData: data,
                parentDataProperty: "report",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate22.errors : vErrors.concat(validate22.errors);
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
              !validate22(data.ref, {
                instancePath: instancePath + "/ref",
                parentData: data,
                parentDataProperty: "ref",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate22.errors : vErrors.concat(validate22.errors);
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
  validate34.errors = vErrors;
  evaluated0.props = props0;
  return errors === 0;
}
validate34.evaluated = { dynamicProps: true, dynamicItems: false };
const schema58 = {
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
const pattern27 = new RegExp("\\S", "u");
function validate39(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:evidence:EvidenceBasis:1" */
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
              if (func5(data1) > 4000) {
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
              if (func5(data1) < 1) {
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
              if (!pattern27.test(data1)) {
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
  validate39.errors = vErrors;
  evaluated0.props = props0;
  return errors === 0;
}
validate39.evaluated = { dynamicProps: true, dynamicItems: false };
const schema61 = {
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
function validate41(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:evidence:EvidenceFollows:1" */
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
          params: { allowedValues: schema61.properties.relation.enum },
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
  validate41.errors = vErrors;
  return errors === 0;
}
validate41.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
function validate33(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:evidence:EvidenceBody:1" */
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
              if (func5(data1) > 4000) {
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
              if (func5(data1) < 1) {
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
              if (!pattern21.test(data2)) {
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
                params: { allowedValues: schema53.oneOf[0].properties.outcome.enum },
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
                  if (!pattern23.test(data6)) {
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
                    if (!pattern24.test(key2)) {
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
                  !validate34(data8[i0], {
                    instancePath: instancePath + "/evidence/" + i0,
                    parentData: data8,
                    parentDataProperty: i0,
                    rootData,
                    dynamicAnchors,
                  })
                ) {
                  vErrors = vErrors === null ? validate34.errors : vErrors.concat(validate34.errors);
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
              if (func5(data11) > 4000) {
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
              if (func5(data11) < 1) {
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
              !validate39(data.basis, {
                instancePath: instancePath + "/basis",
                parentData: data,
                parentDataProperty: "basis",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate39.errors : vErrors.concat(validate39.errors);
              errors = vErrors.length;
            }
          }
          if (data.follows !== undefined) {
            if (
              !validate41(data.follows, {
                instancePath: instancePath + "/follows",
                parentData: data,
                parentDataProperty: "follows",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate41.errors : vErrors.concat(validate41.errors);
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
                  !validate34(data14[i1], {
                    instancePath: instancePath + "/evidence/" + i1,
                    parentData: data14,
                    parentDataProperty: i1,
                    rootData,
                    dynamicAnchors,
                  })
                ) {
                  vErrors = vErrors === null ? validate34.errors : vErrors.concat(validate34.errors);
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
              if (func5(data17) > 4000) {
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
              if (func5(data17) < 1) {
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
              !validate39(data.basis, {
                instancePath: instancePath + "/basis",
                parentData: data,
                parentDataProperty: "basis",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate39.errors : vErrors.concat(validate39.errors);
              errors = vErrors.length;
            }
          }
          if (data.rationale !== undefined) {
            let data19 = data.rationale;
            if (typeof data19 === "string") {
              if (func5(data19) > 4000) {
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
              if (func5(data19) < 1) {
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
                  if (func5(data21) > 4000) {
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
                  if (func5(data21) < 1) {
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
              !validate41(data.follows, {
                instancePath: instancePath + "/follows",
                parentData: data,
                parentDataProperty: "follows",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate41.errors : vErrors.concat(validate41.errors);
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
                  !validate34(data23[i3], {
                    instancePath: instancePath + "/evidence/" + i3,
                    parentData: data23,
                    parentDataProperty: i3,
                    rootData,
                    dynamicAnchors,
                  })
                ) {
                  vErrors = vErrors === null ? validate34.errors : vErrors.concat(validate34.errors);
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
              if (func5(data26) > 4000) {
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
              if (func5(data26) < 1) {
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
              if (func5(data27) > 4000) {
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
              if (func5(data27) < 1) {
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
              !validate41(data.follows, {
                instancePath: instancePath + "/follows",
                parentData: data,
                parentDataProperty: "follows",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate41.errors : vErrors.concat(validate41.errors);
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
                  !validate34(data29[i4], {
                    instancePath: instancePath + "/evidence/" + i4,
                    parentData: data29,
                    parentDataProperty: i4,
                    rootData,
                    dynamicAnchors,
                  })
                ) {
                  vErrors = vErrors === null ? validate34.errors : vErrors.concat(validate34.errors);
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
              if (func5(data32) > 4000) {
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
              if (func5(data32) < 1) {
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
              !validate39(data.basis, {
                instancePath: instancePath + "/basis",
                parentData: data,
                parentDataProperty: "basis",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate39.errors : vErrors.concat(validate39.errors);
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
              if (func5(data35) > 2000) {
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
              if (func5(data35) < 1) {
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
              !validate41(data.follows, {
                instancePath: instancePath + "/follows",
                parentData: data,
                parentDataProperty: "follows",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate41.errors : vErrors.concat(validate41.errors);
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
                  !validate34(data37[i5], {
                    instancePath: instancePath + "/evidence/" + i5,
                    parentData: data37,
                    parentDataProperty: i5,
                    rootData,
                    dynamicAnchors,
                  })
                ) {
                  vErrors = vErrors === null ? validate34.errors : vErrors.concat(validate34.errors);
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
              if (func5(data40) > 4000) {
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
              if (func5(data40) < 1) {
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
              !validate39(data.basis, {
                instancePath: instancePath + "/basis",
                parentData: data,
                parentDataProperty: "basis",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate39.errors : vErrors.concat(validate39.errors);
              errors = vErrors.length;
            }
          }
          if (data.reason !== undefined) {
            let data42 = data.reason;
            if (typeof data42 === "string") {
              if (func5(data42) > 4000) {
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
              if (func5(data42) < 1) {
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
                    params: { allowedValues: schema53.oneOf[5].properties.follows.properties.relation.enum },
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
                  !validate34(data46[i6], {
                    instancePath: instancePath + "/evidence/" + i6,
                    parentData: data46,
                    parentDataProperty: i6,
                    rootData,
                    dynamicAnchors,
                  })
                ) {
                  vErrors = vErrors === null ? validate34.errors : vErrors.concat(validate34.errors);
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
  validate33.errors = vErrors;
  evaluated0.props = props1;
  return errors === 0;
}
validate33.evaluated = { dynamicProps: true, dynamicItems: false };
const schema65 = {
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
function validate55(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:common:ActorRef:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate55.evaluated;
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
          params: { allowedValues: schema65.properties.kind.enum },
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
  validate55.errors = vErrors;
  return errors === 0;
}
validate55.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
function validate31(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:evidence:LedgerEntryView:1" */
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
      if (!func1.call(schema52.properties, key0)) {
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
        !validate22(data.ref, {
          instancePath: instancePath + "/ref",
          parentData: data,
          parentDataProperty: "ref",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate22.errors : vErrors.concat(validate22.errors);
        errors = vErrors.length;
      }
    }
    if (data.body !== undefined) {
      if (
        !validate33(data.body, {
          instancePath: instancePath + "/body",
          parentData: data,
          parentDataProperty: "body",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data.producer !== undefined) {
      if (
        !validate55(data.producer, {
          instancePath: instancePath + "/producer",
          parentData: data,
          parentDataProperty: "producer",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate55.errors : vErrors.concat(validate55.errors);
        errors = vErrors.length;
      }
    }
    if (data.observedAt !== undefined) {
      let data3 = data.observedAt;
      if (typeof data3 === "string") {
        if (!pattern26.test(data3)) {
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
        if (!formats2(data3)) {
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
        if (!pattern26.test(data4)) {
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
        if (!formats2(data4)) {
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
          params: { allowedValues: schema50.enum },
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
              if (!func1.call(schema52.properties.followUps.items.properties, key1)) {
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
                  params: { allowedValues: schema52.properties.followUps.items.properties.relation.enum },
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
                  params: { allowedValues: schema52.properties.followUps.items.properties.authority.enum },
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
                !validate55(data9.producer, {
                  instancePath: instancePath + "/followUps/" + i0 + "/producer",
                  parentData: data9,
                  parentDataProperty: "producer",
                  rootData,
                  dynamicAnchors,
                })
              ) {
                vErrors = vErrors === null ? validate55.errors : vErrors.concat(validate55.errors);
                errors = vErrors.length;
              }
            }
            if (data9.observedAt !== undefined) {
              let data17 = data9.observedAt;
              if (typeof data17 === "string") {
                if (!pattern26.test(data17)) {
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
                if (!formats2(data17)) {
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
  validate31.errors = vErrors;
  return errors === 0;
}
validate31.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
const schema77 = {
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
const schema81 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:CommandId:1",
  title: "CommandId",
  description: "A command's identity (kernel CommandId).",
  type: "string",
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
  "x-factory-brand": "CommandId",
};
const pattern44 = new RegExp("^(_instance|[A-Za-z0-9][A-Za-z0-9._:~-]{0,127})$", "u");
const pattern45 = new RegExp("^[a-z][a-z0-9_-]{0,63}$", "u");
const pattern46 = new RegExp("^[^\\u0000]+$", "u");
function validate60(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:evidence:Citation:1" */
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
      if (!func1.call(schema77.properties, key0)) {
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
        if (!pattern44.test(data1)) {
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
          params: { allowedValues: schema77.properties.kind.enum },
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
        if (!pattern45.test(data3)) {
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
        if (func5(data4) < 1) {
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
        if (!pattern46.test(data4)) {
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
        if (!pattern9.test(data5)) {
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
        if (!pattern26.test(data9)) {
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
        if (!formats2(data9)) {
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
        !validate55(data.actor, {
          instancePath: instancePath + "/actor",
          parentData: data,
          parentDataProperty: "actor",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate55.errors : vErrors.concat(validate55.errors);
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
  validate60.errors = vErrors;
  return errors === 0;
}
validate60.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
function validate30(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:tools:EvidenceView:1" */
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
    if (data.entries === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "entries" },
        message: "must have required property '" + "entries" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.citations === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "citations" },
        message: "must have required property '" + "citations" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "entries" || key0 === "citations" || key0 === "nextCursor")) {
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
    if (data.entries !== undefined) {
      let data0 = data.entries;
      if (Array.isArray(data0)) {
        const len0 = data0.length;
        for (let i0 = 0; i0 < len0; i0++) {
          if (
            !validate31(data0[i0], {
              instancePath: instancePath + "/entries/" + i0,
              parentData: data0,
              parentDataProperty: i0,
              rootData,
              dynamicAnchors,
            })
          ) {
            vErrors = vErrors === null ? validate31.errors : vErrors.concat(validate31.errors);
            errors = vErrors.length;
          }
        }
      } else {
        const err3 = {
          instancePath: instancePath + "/entries",
          schemaPath: "#/properties/entries/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err3];
        } else {
          vErrors.push(err3);
        }
        errors++;
      }
    }
    if (data.citations !== undefined) {
      let data2 = data.citations;
      if (Array.isArray(data2)) {
        const len1 = data2.length;
        for (let i1 = 0; i1 < len1; i1++) {
          if (
            !validate60(data2[i1], {
              instancePath: instancePath + "/citations/" + i1,
              parentData: data2,
              parentDataProperty: i1,
              rootData,
              dynamicAnchors,
            })
          ) {
            vErrors = vErrors === null ? validate60.errors : vErrors.concat(validate60.errors);
            errors = vErrors.length;
          }
        }
      } else {
        const err4 = {
          instancePath: instancePath + "/citations",
          schemaPath: "#/properties/citations/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err4];
        } else {
          vErrors.push(err4);
        }
        errors++;
      }
    }
    if (data.nextCursor !== undefined) {
      let data4 = data.nextCursor;
      if (typeof data4 === "string") {
        if (!pattern20.test(data4)) {
          const err5 = {
            instancePath: instancePath + "/nextCursor",
            schemaPath: "#/properties/nextCursor/pattern",
            keyword: "pattern",
            params: { pattern: "^[A-Za-z0-9._:~=-]{1,512}$" },
            message: 'must match pattern "' + "^[A-Za-z0-9._:~=-]{1,512}$" + '"',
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
          instancePath: instancePath + "/nextCursor",
          schemaPath: "#/properties/nextCursor/type",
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
  validate30.errors = vErrors;
  return errors === 0;
}
validate30.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateGetWorkContextInput = validate64;
const schema85 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:tools:GetWorkContextInput:1",
  title: "GetWorkContextInput",
  description:
    "The input of the get_work_context MCP tool: the work item to read within the session's project and one of the three named briefing depths (summary, decisions or full).",
  type: "object",
  additionalProperties: false,
  required: ["itemId", "depth"],
  properties: {
    itemId: { $ref: "urn:factory:common:ItemId:1" },
    depth: { type: "string", enum: ["summary", "decisions", "full"] },
  },
};
function validate64(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:tools:GetWorkContextInput:1" */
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
    if (data.itemId === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "itemId" },
        message: "must have required property '" + "itemId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.depth === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "depth" },
        message: "must have required property '" + "depth" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "itemId" || key0 === "depth")) {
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
    if (data.itemId !== undefined) {
      let data0 = data.itemId;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
          const err3 = {
            instancePath: instancePath + "/itemId",
            schemaPath: "urn:factory:common:ItemId:1/pattern",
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
          instancePath: instancePath + "/itemId",
          schemaPath: "urn:factory:common:ItemId:1/type",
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
    if (data.depth !== undefined) {
      let data1 = data.depth;
      if (typeof data1 !== "string") {
        const err5 = {
          instancePath: instancePath + "/depth",
          schemaPath: "#/properties/depth/type",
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
      if (!(data1 === "summary" || data1 === "decisions" || data1 === "full")) {
        const err6 = {
          instancePath: instancePath + "/depth",
          schemaPath: "#/properties/depth/enum",
          keyword: "enum",
          params: { allowedValues: schema85.properties.depth.enum },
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
  validate64.errors = vErrors;
  return errors === 0;
}
validate64.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateLeaseDisposition = validate65;
const schema87 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:tools:LeaseDisposition:1",
  title: "LeaseDisposition",
  description:
    "The answer to a lease request. A held lease carries the generation that fences every later renew and release.",
  type: "object",
  discriminator: { propertyName: "variant" },
  oneOf: [
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "requestId", "position"],
      properties: {
        variant: { const: "queued" },
        requestId: { $ref: "urn:factory:common:Id:1" },
        position: { type: "integer", minimum: 1, maximum: 9007199254740991 },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "leaseId", "generation", "expiresAt"],
      properties: {
        variant: { const: "held" },
        leaseId: { $ref: "urn:factory:common:Id:1" },
        generation: { type: "integer", minimum: 1, maximum: 9007199254740991 },
        expiresAt: { $ref: "urn:factory:common:Instant:1" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "reasonCode"],
      properties: { variant: { const: "denied" }, reasonCode: { type: "string", pattern: "^[a-z][a-z0-9_]{0,63}$" } },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "resourceRef"],
      properties: { variant: { const: "quarantined" }, resourceRef: { $ref: "urn:factory:common:Id:1" } },
    },
  ],
};
function validate65(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:tools:LeaseDisposition:1" */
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
    const tag0 = data.variant;
    if (typeof tag0 == "string") {
      if (tag0 === "queued") {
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
          if (data.requestId === undefined) {
            const err1 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "requestId" },
              message: "must have required property '" + "requestId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err1];
            } else {
              vErrors.push(err1);
            }
            errors++;
          }
          if (data.position === undefined) {
            const err2 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "position" },
              message: "must have required property '" + "position" + "'",
            };
            if (vErrors === null) {
              vErrors = [err2];
            } else {
              vErrors.push(err2);
            }
            errors++;
          }
          for (const key0 in data) {
            if (!(key0 === "variant" || key0 === "requestId" || key0 === "position")) {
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
            if ("queued" !== data.variant) {
              const err4 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/0/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "queued" },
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
          if (data.requestId !== undefined) {
            let data1 = data.requestId;
            if (typeof data1 === "string") {
              if (!pattern4.test(data1)) {
                const err5 = {
                  instancePath: instancePath + "/requestId",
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
                instancePath: instancePath + "/requestId",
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
          if (data.position !== undefined) {
            let data2 = data.position;
            if (!(typeof data2 == "number" && !(data2 % 1) && !isNaN(data2) && isFinite(data2))) {
              const err7 = {
                instancePath: instancePath + "/position",
                schemaPath: "#/oneOf/0/properties/position/type",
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
                  instancePath: instancePath + "/position",
                  schemaPath: "#/oneOf/0/properties/position/maximum",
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
                  instancePath: instancePath + "/position",
                  schemaPath: "#/oneOf/0/properties/position/minimum",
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
      } else if (tag0 === "held") {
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
          if (data.leaseId === undefined) {
            const err12 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "leaseId" },
              message: "must have required property '" + "leaseId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err12];
            } else {
              vErrors.push(err12);
            }
            errors++;
          }
          if (data.generation === undefined) {
            const err13 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "generation" },
              message: "must have required property '" + "generation" + "'",
            };
            if (vErrors === null) {
              vErrors = [err13];
            } else {
              vErrors.push(err13);
            }
            errors++;
          }
          if (data.expiresAt === undefined) {
            const err14 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "expiresAt" },
              message: "must have required property '" + "expiresAt" + "'",
            };
            if (vErrors === null) {
              vErrors = [err14];
            } else {
              vErrors.push(err14);
            }
            errors++;
          }
          for (const key1 in data) {
            if (!(key1 === "variant" || key1 === "leaseId" || key1 === "generation" || key1 === "expiresAt")) {
              const err15 = {
                instancePath,
                schemaPath: "#/oneOf/1/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key1 },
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
            if ("held" !== data.variant) {
              const err16 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/1/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "held" },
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
          if (data.leaseId !== undefined) {
            let data4 = data.leaseId;
            if (typeof data4 === "string") {
              if (!pattern4.test(data4)) {
                const err17 = {
                  instancePath: instancePath + "/leaseId",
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
                instancePath: instancePath + "/leaseId",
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
          if (data.generation !== undefined) {
            let data5 = data.generation;
            if (!(typeof data5 == "number" && !(data5 % 1) && !isNaN(data5) && isFinite(data5))) {
              const err19 = {
                instancePath: instancePath + "/generation",
                schemaPath: "#/oneOf/1/properties/generation/type",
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
            if (typeof data5 == "number" && isFinite(data5)) {
              if (data5 > 9007199254740991 || isNaN(data5)) {
                const err20 = {
                  instancePath: instancePath + "/generation",
                  schemaPath: "#/oneOf/1/properties/generation/maximum",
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
              if (data5 < 1 || isNaN(data5)) {
                const err21 = {
                  instancePath: instancePath + "/generation",
                  schemaPath: "#/oneOf/1/properties/generation/minimum",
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
          if (data.expiresAt !== undefined) {
            let data6 = data.expiresAt;
            if (typeof data6 === "string") {
              if (!pattern26.test(data6)) {
                const err22 = {
                  instancePath: instancePath + "/expiresAt",
                  schemaPath: "urn:factory:common:Instant:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
                  message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err22];
                } else {
                  vErrors.push(err22);
                }
                errors++;
              }
              if (!formats2(data6)) {
                const err23 = {
                  instancePath: instancePath + "/expiresAt",
                  schemaPath: "urn:factory:common:Instant:1/format",
                  keyword: "format",
                  params: { format: "date-time" },
                  message: 'must match format "' + "date-time" + '"',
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
                instancePath: instancePath + "/expiresAt",
                schemaPath: "urn:factory:common:Instant:1/type",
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
            schemaPath: "#/oneOf/1/type",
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
        if (props0 !== true) {
          props0 = true;
        }
      } else if (tag0 === "denied") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.variant === undefined) {
            const err26 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "variant" },
              message: "must have required property '" + "variant" + "'",
            };
            if (vErrors === null) {
              vErrors = [err26];
            } else {
              vErrors.push(err26);
            }
            errors++;
          }
          if (data.reasonCode === undefined) {
            const err27 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "reasonCode" },
              message: "must have required property '" + "reasonCode" + "'",
            };
            if (vErrors === null) {
              vErrors = [err27];
            } else {
              vErrors.push(err27);
            }
            errors++;
          }
          for (const key2 in data) {
            if (!(key2 === "variant" || key2 === "reasonCode")) {
              const err28 = {
                instancePath,
                schemaPath: "#/oneOf/2/additionalProperties",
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
          if (data.variant !== undefined) {
            if ("denied" !== data.variant) {
              const err29 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/2/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "denied" },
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
          if (data.reasonCode !== undefined) {
            let data8 = data.reasonCode;
            if (typeof data8 === "string") {
              if (!pattern6.test(data8)) {
                const err30 = {
                  instancePath: instancePath + "/reasonCode",
                  schemaPath: "#/oneOf/2/properties/reasonCode/pattern",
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
      } else if (tag0 === "quarantined") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.variant === undefined) {
            const err33 = {
              instancePath,
              schemaPath: "#/oneOf/3/required",
              keyword: "required",
              params: { missingProperty: "variant" },
              message: "must have required property '" + "variant" + "'",
            };
            if (vErrors === null) {
              vErrors = [err33];
            } else {
              vErrors.push(err33);
            }
            errors++;
          }
          if (data.resourceRef === undefined) {
            const err34 = {
              instancePath,
              schemaPath: "#/oneOf/3/required",
              keyword: "required",
              params: { missingProperty: "resourceRef" },
              message: "must have required property '" + "resourceRef" + "'",
            };
            if (vErrors === null) {
              vErrors = [err34];
            } else {
              vErrors.push(err34);
            }
            errors++;
          }
          for (const key3 in data) {
            if (!(key3 === "variant" || key3 === "resourceRef")) {
              const err35 = {
                instancePath,
                schemaPath: "#/oneOf/3/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key3 },
                message: "must NOT have additional properties",
              };
              if (vErrors === null) {
                vErrors = [err35];
              } else {
                vErrors.push(err35);
              }
              errors++;
            }
          }
          if (data.variant !== undefined) {
            if ("quarantined" !== data.variant) {
              const err36 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/3/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "quarantined" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err36];
              } else {
                vErrors.push(err36);
              }
              errors++;
            }
          }
          if (data.resourceRef !== undefined) {
            let data10 = data.resourceRef;
            if (typeof data10 === "string") {
              if (!pattern4.test(data10)) {
                const err37 = {
                  instancePath: instancePath + "/resourceRef",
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
                instancePath: instancePath + "/resourceRef",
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
      } else {
        const err40 = {
          instancePath,
          schemaPath: "#/discriminator",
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
        instancePath,
        schemaPath: "#/discriminator",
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
  validate65.errors = vErrors;
  evaluated0.props = props0;
  return errors === 0;
}
validate65.evaluated = { dynamicProps: true, dynamicItems: false };
export const validateLeaseRequest = validate66;
const schema92 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:tools:LeaseRequest:1",
  title: "LeaseRequest",
  description:
    "A run's request to hold resources. The lease owner is a run; requestId keeps a repeated acquisition one request.",
  type: "object",
  additionalProperties: false,
  required: ["requestId", "runId", "resourceIds", "priority", "ttlMs", "waitMode"],
  properties: {
    requestId: { $ref: "urn:factory:common:Id:1" },
    runId: { $ref: "urn:factory:common:RunId:1" },
    resourceIds: {
      type: "array",
      minItems: 1,
      uniqueItems: true,
      "x-factory-set": true,
      items: { $ref: "urn:factory:common:Id:1" },
    },
    priority: { type: "integer", minimum: 0, maximum: 1000 },
    ttlMs: { type: "integer", minimum: 1, maximum: 9007199254740991 },
    waitMode: { type: "string", enum: ["wait", "no_wait"] },
  },
};
const schema94 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:RunId:1",
  title: "RunId",
  description: "One run of an assignment (kernel RunId).",
  type: "string",
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
  "x-factory-brand": "RunId",
};
function validate66(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:tools:LeaseRequest:1" */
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
    if (data.runId === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "runId" },
        message: "must have required property '" + "runId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.resourceIds === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "resourceIds" },
        message: "must have required property '" + "resourceIds" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.priority === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "priority" },
        message: "must have required property '" + "priority" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.ttlMs === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "ttlMs" },
        message: "must have required property '" + "ttlMs" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.waitMode === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "waitMode" },
        message: "must have required property '" + "waitMode" + "'",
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
          key0 === "requestId" ||
          key0 === "runId" ||
          key0 === "resourceIds" ||
          key0 === "priority" ||
          key0 === "ttlMs" ||
          key0 === "waitMode"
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
    if (data.requestId !== undefined) {
      let data0 = data.requestId;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
          const err7 = {
            instancePath: instancePath + "/requestId",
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
          instancePath: instancePath + "/requestId",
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
    if (data.runId !== undefined) {
      let data1 = data.runId;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
          const err9 = {
            instancePath: instancePath + "/runId",
            schemaPath: "urn:factory:common:RunId:1/pattern",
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
          instancePath: instancePath + "/runId",
          schemaPath: "urn:factory:common:RunId:1/type",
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
    if (data.resourceIds !== undefined) {
      let data2 = data.resourceIds;
      if (Array.isArray(data2)) {
        if (data2.length < 1) {
          const err11 = {
            instancePath: instancePath + "/resourceIds",
            schemaPath: "#/properties/resourceIds/minItems",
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
        const len0 = data2.length;
        for (let i0 = 0; i0 < len0; i0++) {
          let data3 = data2[i0];
          if (typeof data3 === "string") {
            if (!pattern4.test(data3)) {
              const err12 = {
                instancePath: instancePath + "/resourceIds/" + i0,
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
              instancePath: instancePath + "/resourceIds/" + i0,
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
        let i1 = data2.length;
        let j0;
        if (i1 > 1) {
          outer0: for (; i1--; ) {
            for (j0 = i1; j0--; ) {
              if (func0(data2[i1], data2[j0])) {
                const err14 = {
                  instancePath: instancePath + "/resourceIds",
                  schemaPath: "#/properties/resourceIds/uniqueItems",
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
          instancePath: instancePath + "/resourceIds",
          schemaPath: "#/properties/resourceIds/type",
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
    if (data.priority !== undefined) {
      let data4 = data.priority;
      if (!(typeof data4 == "number" && !(data4 % 1) && !isNaN(data4) && isFinite(data4))) {
        const err16 = {
          instancePath: instancePath + "/priority",
          schemaPath: "#/properties/priority/type",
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
      if (typeof data4 == "number" && isFinite(data4)) {
        if (data4 > 1000 || isNaN(data4)) {
          const err17 = {
            instancePath: instancePath + "/priority",
            schemaPath: "#/properties/priority/maximum",
            keyword: "maximum",
            params: { comparison: "<=", limit: 1000 },
            message: "must be <= 1000",
          };
          if (vErrors === null) {
            vErrors = [err17];
          } else {
            vErrors.push(err17);
          }
          errors++;
        }
        if (data4 < 0 || isNaN(data4)) {
          const err18 = {
            instancePath: instancePath + "/priority",
            schemaPath: "#/properties/priority/minimum",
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
    if (data.ttlMs !== undefined) {
      let data5 = data.ttlMs;
      if (!(typeof data5 == "number" && !(data5 % 1) && !isNaN(data5) && isFinite(data5))) {
        const err19 = {
          instancePath: instancePath + "/ttlMs",
          schemaPath: "#/properties/ttlMs/type",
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
      if (typeof data5 == "number" && isFinite(data5)) {
        if (data5 > 9007199254740991 || isNaN(data5)) {
          const err20 = {
            instancePath: instancePath + "/ttlMs",
            schemaPath: "#/properties/ttlMs/maximum",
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
        if (data5 < 1 || isNaN(data5)) {
          const err21 = {
            instancePath: instancePath + "/ttlMs",
            schemaPath: "#/properties/ttlMs/minimum",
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
    if (data.waitMode !== undefined) {
      let data6 = data.waitMode;
      if (typeof data6 !== "string") {
        const err22 = {
          instancePath: instancePath + "/waitMode",
          schemaPath: "#/properties/waitMode/type",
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
      if (!(data6 === "wait" || data6 === "no_wait")) {
        const err23 = {
          instancePath: instancePath + "/waitMode",
          schemaPath: "#/properties/waitMode/enum",
          keyword: "enum",
          params: { allowedValues: schema92.properties.waitMode.enum },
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
  validate66.errors = vErrors;
  return errors === 0;
}
validate66.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateProposalReceipt = validate67;
const schema96 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:tools:ProposalReceipt:1",
  title: "ProposalReceipt",
  description:
    "The receipt for an effect or publication proposal: its identity, where authorization left it and what may follow. A proposal records an intent; trusted activities execute it. approvalRef is present while the proposal waits for an approval, may remain once it decided the proposal, and is absent on a rejected proposal (rule proposal-approval).",
  type: "object",
  additionalProperties: false,
  required: ["proposalId", "disposition", "permittedNextSteps"],
  properties: {
    proposalId: { $ref: "urn:factory:common:Id:1" },
    operationId: { $ref: "urn:factory:common:Id:1" },
    disposition: { type: "string", enum: ["rejected", "denied", "allowed", "approval_pending"] },
    approvalRef: { $ref: "urn:factory:common:Id:1" },
    permittedNextSteps: {
      type: "array",
      uniqueItems: true,
      "x-factory-set": true,
      items: { type: "string", pattern: "^[a-z][a-z0-9_]{0,63}$" },
    },
  },
};
function validate67(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:tools:ProposalReceipt:1" */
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
    if (data.proposalId === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "proposalId" },
        message: "must have required property '" + "proposalId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.disposition === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "disposition" },
        message: "must have required property '" + "disposition" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.permittedNextSteps === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "permittedNextSteps" },
        message: "must have required property '" + "permittedNextSteps" + "'",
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
        !(
          key0 === "proposalId" ||
          key0 === "operationId" ||
          key0 === "disposition" ||
          key0 === "approvalRef" ||
          key0 === "permittedNextSteps"
        )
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
    if (data.proposalId !== undefined) {
      let data0 = data.proposalId;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
          const err4 = {
            instancePath: instancePath + "/proposalId",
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
          instancePath: instancePath + "/proposalId",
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
    if (data.operationId !== undefined) {
      let data1 = data.operationId;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
          const err6 = {
            instancePath: instancePath + "/operationId",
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
          instancePath: instancePath + "/operationId",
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
    if (data.disposition !== undefined) {
      let data2 = data.disposition;
      if (typeof data2 !== "string") {
        const err8 = {
          instancePath: instancePath + "/disposition",
          schemaPath: "#/properties/disposition/type",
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
      if (!(data2 === "rejected" || data2 === "denied" || data2 === "allowed" || data2 === "approval_pending")) {
        const err9 = {
          instancePath: instancePath + "/disposition",
          schemaPath: "#/properties/disposition/enum",
          keyword: "enum",
          params: { allowedValues: schema96.properties.disposition.enum },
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
    if (data.approvalRef !== undefined) {
      let data3 = data.approvalRef;
      if (typeof data3 === "string") {
        if (!pattern4.test(data3)) {
          const err10 = {
            instancePath: instancePath + "/approvalRef",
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
          instancePath: instancePath + "/approvalRef",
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
    if (data.permittedNextSteps !== undefined) {
      let data4 = data.permittedNextSteps;
      if (Array.isArray(data4)) {
        const len0 = data4.length;
        for (let i0 = 0; i0 < len0; i0++) {
          let data5 = data4[i0];
          if (typeof data5 === "string") {
            if (!pattern6.test(data5)) {
              const err12 = {
                instancePath: instancePath + "/permittedNextSteps/" + i0,
                schemaPath: "#/properties/permittedNextSteps/items/pattern",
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
              instancePath: instancePath + "/permittedNextSteps/" + i0,
              schemaPath: "#/properties/permittedNextSteps/items/type",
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
              const err14 = {
                instancePath: instancePath + "/permittedNextSteps",
                schemaPath: "#/properties/permittedNextSteps/uniqueItems",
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
              break;
            }
            indices0[item0] = i1;
          }
        }
      } else {
        const err15 = {
          instancePath: instancePath + "/permittedNextSteps",
          schemaPath: "#/properties/permittedNextSteps/type",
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
  validate67.errors = vErrors;
  return errors === 0;
}
validate67.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateRecordEvidenceBasis = validate68;
const schema100 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:tools:RecordEvidenceBasis:1",
  title: "RecordEvidenceBasis",
  description:
    "The basis an agent run may assert through record_evidence: only unverified or reported. Verified and owner bases cannot be expressed on the agent input surface.",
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
  ],
};
function validate68(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:tools:RecordEvidenceBasis:1" */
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
              if (func5(data1) > 4000) {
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
              if (func5(data1) < 1) {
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
              if (!pattern27.test(data1)) {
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
      } else {
        const err13 = {
          instancePath,
          schemaPath: "#/discriminator",
          keyword: "discriminator",
          params: { error: "mapping", tag: "variant", tagValue: tag0 },
          message: 'value of tag "variant" must be in oneOf',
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
        instancePath,
        schemaPath: "#/discriminator",
        keyword: "discriminator",
        params: { error: "tag", tag: "variant", tagValue: tag0 },
        message: 'tag "variant" must be string',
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
  validate68.errors = vErrors;
  evaluated0.props = props0;
  return errors === 0;
}
validate68.evaluated = { dynamicProps: true, dynamicItems: false };
export const validateRecordEvidenceInput = validate69;
const schema101 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:tools:RecordEvidenceInput:1",
  title: "RecordEvidenceInput",
  description:
    "The input of the record_evidence MCP tool: a run's claim, decision, suggestion, interpretation or correction, referencing stored project objects by InputRef and carrying zero authority fields. Agents may assert only unverified or reported basis and never record machine facts; trusted checks and the owner raise standing later.",
  type: "object",
  discriminator: { propertyName: "variant" },
  oneOf: [
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "statement", "evidence", "basis"],
      properties: {
        variant: { const: "claim" },
        statement: { type: "string", minLength: 1, maxLength: 4000 },
        basis: { $ref: "urn:factory:tools:RecordEvidenceBasis:1" },
        follows: { $ref: "urn:factory:evidence:EvidenceFollows:1" },
        evidence: { type: "array", maxItems: 20, items: { $ref: "urn:factory:tools:RecordEvidenceItem:1" } },
        clientCallId: { $ref: "urn:factory:common:Id:1" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "statement", "evidence", "basis", "rationale"],
      properties: {
        variant: { const: "decision" },
        statement: { type: "string", minLength: 1, maxLength: 4000 },
        basis: { $ref: "urn:factory:tools:RecordEvidenceBasis:1" },
        rationale: { type: "string", minLength: 1, maxLength: 4000 },
        alternatives: { type: "array", maxItems: 20, items: { type: "string", minLength: 1, maxLength: 4000 } },
        follows: { $ref: "urn:factory:evidence:EvidenceFollows:1" },
        evidence: { type: "array", maxItems: 20, items: { $ref: "urn:factory:tools:RecordEvidenceItem:1" } },
        clientCallId: { $ref: "urn:factory:common:Id:1" },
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
        evidence: { type: "array", maxItems: 20, items: { $ref: "urn:factory:tools:RecordEvidenceItem:1" } },
        clientCallId: { $ref: "urn:factory:common:Id:1" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "statement", "evidence", "basis", "citationId", "quote"],
      properties: {
        variant: { const: "interpretation" },
        statement: { type: "string", minLength: 1, maxLength: 4000 },
        basis: { $ref: "urn:factory:tools:RecordEvidenceBasis:1" },
        citationId: { $ref: "urn:factory:common:Id:1" },
        quote: { type: "string", minLength: 1, maxLength: 2000 },
        follows: { $ref: "urn:factory:evidence:EvidenceFollows:1" },
        evidence: { type: "array", maxItems: 20, items: { $ref: "urn:factory:tools:RecordEvidenceItem:1" } },
        clientCallId: { $ref: "urn:factory:common:Id:1" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "statement", "evidence", "basis", "reason", "follows"],
      properties: {
        variant: { const: "correction" },
        statement: { type: "string", minLength: 1, maxLength: 4000 },
        basis: { $ref: "urn:factory:tools:RecordEvidenceBasis:1" },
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
        evidence: { type: "array", maxItems: 20, items: { $ref: "urn:factory:tools:RecordEvidenceItem:1" } },
        clientCallId: { $ref: "urn:factory:common:Id:1" },
      },
    },
  ],
};
const schema103 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:tools:RecordEvidenceItem:1",
  title: "RecordEvidenceItem",
  description:
    "One piece of supporting evidence attached to a record_evidence tool call, referencing stored project objects by InputRef so the host resolves projectId and labels itself.",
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
        output: { $ref: "urn:factory:common:InputRef:1" },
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
        report: { $ref: "urn:factory:common:InputRef:1" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "ref"],
      properties: { variant: { const: "object" }, ref: { $ref: "urn:factory:common:InputRef:1" } },
    },
  ],
};
function validate71(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:tools:RecordEvidenceItem:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate71.evaluated;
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
              if (func5(data2) > 2000) {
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
              if (func5(data2) < 1) {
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
              if (func5(data4) > 2048) {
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
              if (!formats0(data4)) {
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
              if (!pattern26.test(data5)) {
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
              if (!formats2(data5)) {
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
              if (func5(data6) > 2000) {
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
              if (func5(data6) < 1) {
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
              if (func5(data8) > 512) {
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
              if (func5(data8) < 1) {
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
              if (func5(data9) > 128) {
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
              if (func5(data9) < 1) {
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
              if (func5(data10) > 1024) {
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
              if (func5(data10) < 1) {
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
              if (func5(data14) > 4000) {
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
              if (func5(data14) < 1) {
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
              if (func5(data16) > 4000) {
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
              !validate28(data.output, {
                instancePath: instancePath + "/output",
                parentData: data,
                parentDataProperty: "output",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate28.errors : vErrors.concat(validate28.errors);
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
              if (func5(data19) > 1024) {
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
              if (func5(data19) < 1) {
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
                params: { allowedValues: schema103.oneOf[4].properties.outcome.enum },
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
              !validate28(data.report, {
                instancePath: instancePath + "/report",
                parentData: data,
                parentDataProperty: "report",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate28.errors : vErrors.concat(validate28.errors);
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
              !validate28(data.ref, {
                instancePath: instancePath + "/ref",
                parentData: data,
                parentDataProperty: "ref",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate28.errors : vErrors.concat(validate28.errors);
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
  validate71.errors = vErrors;
  evaluated0.props = props0;
  return errors === 0;
}
validate71.evaluated = { dynamicProps: true, dynamicItems: false };
function validate69(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:tools:RecordEvidenceInput:1" */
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
    const tag0 = data.variant;
    if (typeof tag0 == "string") {
      if (tag0 === "claim") {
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
          if (data.basis === undefined) {
            const err3 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "basis" },
              message: "must have required property '" + "basis" + "'",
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
              !(
                key0 === "variant" ||
                key0 === "statement" ||
                key0 === "basis" ||
                key0 === "follows" ||
                key0 === "evidence" ||
                key0 === "clientCallId"
              )
            ) {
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
            if ("claim" !== data.variant) {
              const err5 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/0/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "claim" },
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
          if (data.statement !== undefined) {
            let data1 = data.statement;
            if (typeof data1 === "string") {
              if (func5(data1) > 4000) {
                const err6 = {
                  instancePath: instancePath + "/statement",
                  schemaPath: "#/oneOf/0/properties/statement/maxLength",
                  keyword: "maxLength",
                  params: { limit: 4000 },
                  message: "must NOT have more than 4000 characters",
                };
                if (vErrors === null) {
                  vErrors = [err6];
                } else {
                  vErrors.push(err6);
                }
                errors++;
              }
              if (func5(data1) < 1) {
                const err7 = {
                  instancePath: instancePath + "/statement",
                  schemaPath: "#/oneOf/0/properties/statement/minLength",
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
                instancePath: instancePath + "/statement",
                schemaPath: "#/oneOf/0/properties/statement/type",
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
          if (data.basis !== undefined) {
            let data2 = data.basis;
            if (data2 && typeof data2 == "object" && !Array.isArray(data2)) {
              const tag1 = data2.variant;
              if (typeof tag1 == "string") {
                if (tag1 === "unverified") {
                  if (data2 && typeof data2 == "object" && !Array.isArray(data2)) {
                    if (data2.variant === undefined) {
                      const err9 = {
                        instancePath: instancePath + "/basis",
                        schemaPath: "urn:factory:tools:RecordEvidenceBasis:1/oneOf/0/required",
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
                    if (data2.verifyBy === undefined) {
                      const err10 = {
                        instancePath: instancePath + "/basis",
                        schemaPath: "urn:factory:tools:RecordEvidenceBasis:1/oneOf/0/required",
                        keyword: "required",
                        params: { missingProperty: "verifyBy" },
                        message: "must have required property '" + "verifyBy" + "'",
                      };
                      if (vErrors === null) {
                        vErrors = [err10];
                      } else {
                        vErrors.push(err10);
                      }
                      errors++;
                    }
                    for (const key1 in data2) {
                      if (!(key1 === "variant" || key1 === "verifyBy")) {
                        const err11 = {
                          instancePath: instancePath + "/basis",
                          schemaPath: "urn:factory:tools:RecordEvidenceBasis:1/oneOf/0/additionalProperties",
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
                    if (data2.variant !== undefined) {
                      if ("unverified" !== data2.variant) {
                        const err12 = {
                          instancePath: instancePath + "/basis/variant",
                          schemaPath: "urn:factory:tools:RecordEvidenceBasis:1/oneOf/0/properties/variant/const",
                          keyword: "const",
                          params: { allowedValue: "unverified" },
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
                    if (data2.verifyBy !== undefined) {
                      let data4 = data2.verifyBy;
                      if (typeof data4 === "string") {
                        if (func5(data4) > 4000) {
                          const err13 = {
                            instancePath: instancePath + "/basis/verifyBy",
                            schemaPath: "urn:factory:tools:RecordEvidenceBasis:1/oneOf/0/properties/verifyBy/maxLength",
                            keyword: "maxLength",
                            params: { limit: 4000 },
                            message: "must NOT have more than 4000 characters",
                          };
                          if (vErrors === null) {
                            vErrors = [err13];
                          } else {
                            vErrors.push(err13);
                          }
                          errors++;
                        }
                        if (func5(data4) < 1) {
                          const err14 = {
                            instancePath: instancePath + "/basis/verifyBy",
                            schemaPath: "urn:factory:tools:RecordEvidenceBasis:1/oneOf/0/properties/verifyBy/minLength",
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
                        if (!pattern27.test(data4)) {
                          const err15 = {
                            instancePath: instancePath + "/basis/verifyBy",
                            schemaPath: "urn:factory:tools:RecordEvidenceBasis:1/oneOf/0/properties/verifyBy/pattern",
                            keyword: "pattern",
                            params: { pattern: "\\S" },
                            message: 'must match pattern "' + "\\S" + '"',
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
                          instancePath: instancePath + "/basis/verifyBy",
                          schemaPath: "urn:factory:tools:RecordEvidenceBasis:1/oneOf/0/properties/verifyBy/type",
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
                      instancePath: instancePath + "/basis",
                      schemaPath: "urn:factory:tools:RecordEvidenceBasis:1/oneOf/0/type",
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
                  var props0 = true;
                } else if (tag1 === "reported") {
                  if (data2 && typeof data2 == "object" && !Array.isArray(data2)) {
                    if (data2.variant === undefined) {
                      const err18 = {
                        instancePath: instancePath + "/basis",
                        schemaPath: "urn:factory:tools:RecordEvidenceBasis:1/oneOf/1/required",
                        keyword: "required",
                        params: { missingProperty: "variant" },
                        message: "must have required property '" + "variant" + "'",
                      };
                      if (vErrors === null) {
                        vErrors = [err18];
                      } else {
                        vErrors.push(err18);
                      }
                      errors++;
                    }
                    for (const key2 in data2) {
                      if (!(key2 === "variant")) {
                        const err19 = {
                          instancePath: instancePath + "/basis",
                          schemaPath: "urn:factory:tools:RecordEvidenceBasis:1/oneOf/1/additionalProperties",
                          keyword: "additionalProperties",
                          params: { additionalProperty: key2 },
                          message: "must NOT have additional properties",
                        };
                        if (vErrors === null) {
                          vErrors = [err19];
                        } else {
                          vErrors.push(err19);
                        }
                        errors++;
                      }
                    }
                    if (data2.variant !== undefined) {
                      if ("reported" !== data2.variant) {
                        const err20 = {
                          instancePath: instancePath + "/basis/variant",
                          schemaPath: "urn:factory:tools:RecordEvidenceBasis:1/oneOf/1/properties/variant/const",
                          keyword: "const",
                          params: { allowedValue: "reported" },
                          message: "must be equal to constant",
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
                      instancePath: instancePath + "/basis",
                      schemaPath: "urn:factory:tools:RecordEvidenceBasis:1/oneOf/1/type",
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
                    instancePath: instancePath + "/basis",
                    schemaPath: "urn:factory:tools:RecordEvidenceBasis:1/discriminator",
                    keyword: "discriminator",
                    params: { error: "mapping", tag: "variant", tagValue: tag1 },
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
                  instancePath: instancePath + "/basis",
                  schemaPath: "urn:factory:tools:RecordEvidenceBasis:1/discriminator",
                  keyword: "discriminator",
                  params: { error: "tag", tag: "variant", tagValue: tag1 },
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
                instancePath: instancePath + "/basis",
                schemaPath: "urn:factory:tools:RecordEvidenceBasis:1/type",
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
          if (data.follows !== undefined) {
            if (
              !validate41(data.follows, {
                instancePath: instancePath + "/follows",
                parentData: data,
                parentDataProperty: "follows",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate41.errors : vErrors.concat(validate41.errors);
              errors = vErrors.length;
            }
          }
          if (data.evidence !== undefined) {
            let data7 = data.evidence;
            if (Array.isArray(data7)) {
              if (data7.length > 20) {
                const err25 = {
                  instancePath: instancePath + "/evidence",
                  schemaPath: "#/oneOf/0/properties/evidence/maxItems",
                  keyword: "maxItems",
                  params: { limit: 20 },
                  message: "must NOT have more than 20 items",
                };
                if (vErrors === null) {
                  vErrors = [err25];
                } else {
                  vErrors.push(err25);
                }
                errors++;
              }
              const len0 = data7.length;
              for (let i0 = 0; i0 < len0; i0++) {
                if (
                  !validate71(data7[i0], {
                    instancePath: instancePath + "/evidence/" + i0,
                    parentData: data7,
                    parentDataProperty: i0,
                    rootData,
                    dynamicAnchors,
                  })
                ) {
                  vErrors = vErrors === null ? validate71.errors : vErrors.concat(validate71.errors);
                  errors = vErrors.length;
                }
              }
            } else {
              const err26 = {
                instancePath: instancePath + "/evidence",
                schemaPath: "#/oneOf/0/properties/evidence/type",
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
          if (data.clientCallId !== undefined) {
            let data9 = data.clientCallId;
            if (typeof data9 === "string") {
              if (!pattern4.test(data9)) {
                const err27 = {
                  instancePath: instancePath + "/clientCallId",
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
                instancePath: instancePath + "/clientCallId",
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
            schemaPath: "#/oneOf/0/type",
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
        var props2 = true;
      } else if (tag0 === "decision") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.variant === undefined) {
            const err30 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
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
          if (data.statement === undefined) {
            const err31 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "statement" },
              message: "must have required property '" + "statement" + "'",
            };
            if (vErrors === null) {
              vErrors = [err31];
            } else {
              vErrors.push(err31);
            }
            errors++;
          }
          if (data.evidence === undefined) {
            const err32 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "evidence" },
              message: "must have required property '" + "evidence" + "'",
            };
            if (vErrors === null) {
              vErrors = [err32];
            } else {
              vErrors.push(err32);
            }
            errors++;
          }
          if (data.basis === undefined) {
            const err33 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "basis" },
              message: "must have required property '" + "basis" + "'",
            };
            if (vErrors === null) {
              vErrors = [err33];
            } else {
              vErrors.push(err33);
            }
            errors++;
          }
          if (data.rationale === undefined) {
            const err34 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "rationale" },
              message: "must have required property '" + "rationale" + "'",
            };
            if (vErrors === null) {
              vErrors = [err34];
            } else {
              vErrors.push(err34);
            }
            errors++;
          }
          for (const key3 in data) {
            if (
              !(
                key3 === "variant" ||
                key3 === "statement" ||
                key3 === "basis" ||
                key3 === "rationale" ||
                key3 === "alternatives" ||
                key3 === "follows" ||
                key3 === "evidence" ||
                key3 === "clientCallId"
              )
            ) {
              const err35 = {
                instancePath,
                schemaPath: "#/oneOf/1/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key3 },
                message: "must NOT have additional properties",
              };
              if (vErrors === null) {
                vErrors = [err35];
              } else {
                vErrors.push(err35);
              }
              errors++;
            }
          }
          if (data.variant !== undefined) {
            if ("decision" !== data.variant) {
              const err36 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/1/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "decision" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err36];
              } else {
                vErrors.push(err36);
              }
              errors++;
            }
          }
          if (data.statement !== undefined) {
            let data11 = data.statement;
            if (typeof data11 === "string") {
              if (func5(data11) > 4000) {
                const err37 = {
                  instancePath: instancePath + "/statement",
                  schemaPath: "#/oneOf/1/properties/statement/maxLength",
                  keyword: "maxLength",
                  params: { limit: 4000 },
                  message: "must NOT have more than 4000 characters",
                };
                if (vErrors === null) {
                  vErrors = [err37];
                } else {
                  vErrors.push(err37);
                }
                errors++;
              }
              if (func5(data11) < 1) {
                const err38 = {
                  instancePath: instancePath + "/statement",
                  schemaPath: "#/oneOf/1/properties/statement/minLength",
                  keyword: "minLength",
                  params: { limit: 1 },
                  message: "must NOT have fewer than 1 characters",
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
                instancePath: instancePath + "/statement",
                schemaPath: "#/oneOf/1/properties/statement/type",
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
          if (data.basis !== undefined) {
            let data12 = data.basis;
            if (data12 && typeof data12 == "object" && !Array.isArray(data12)) {
              const tag2 = data12.variant;
              if (typeof tag2 == "string") {
                if (tag2 === "unverified") {
                  if (data12 && typeof data12 == "object" && !Array.isArray(data12)) {
                    if (data12.variant === undefined) {
                      const err40 = {
                        instancePath: instancePath + "/basis",
                        schemaPath: "urn:factory:tools:RecordEvidenceBasis:1/oneOf/0/required",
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
                    if (data12.verifyBy === undefined) {
                      const err41 = {
                        instancePath: instancePath + "/basis",
                        schemaPath: "urn:factory:tools:RecordEvidenceBasis:1/oneOf/0/required",
                        keyword: "required",
                        params: { missingProperty: "verifyBy" },
                        message: "must have required property '" + "verifyBy" + "'",
                      };
                      if (vErrors === null) {
                        vErrors = [err41];
                      } else {
                        vErrors.push(err41);
                      }
                      errors++;
                    }
                    for (const key4 in data12) {
                      if (!(key4 === "variant" || key4 === "verifyBy")) {
                        const err42 = {
                          instancePath: instancePath + "/basis",
                          schemaPath: "urn:factory:tools:RecordEvidenceBasis:1/oneOf/0/additionalProperties",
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
                    if (data12.variant !== undefined) {
                      if ("unverified" !== data12.variant) {
                        const err43 = {
                          instancePath: instancePath + "/basis/variant",
                          schemaPath: "urn:factory:tools:RecordEvidenceBasis:1/oneOf/0/properties/variant/const",
                          keyword: "const",
                          params: { allowedValue: "unverified" },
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
                    if (data12.verifyBy !== undefined) {
                      let data14 = data12.verifyBy;
                      if (typeof data14 === "string") {
                        if (func5(data14) > 4000) {
                          const err44 = {
                            instancePath: instancePath + "/basis/verifyBy",
                            schemaPath: "urn:factory:tools:RecordEvidenceBasis:1/oneOf/0/properties/verifyBy/maxLength",
                            keyword: "maxLength",
                            params: { limit: 4000 },
                            message: "must NOT have more than 4000 characters",
                          };
                          if (vErrors === null) {
                            vErrors = [err44];
                          } else {
                            vErrors.push(err44);
                          }
                          errors++;
                        }
                        if (func5(data14) < 1) {
                          const err45 = {
                            instancePath: instancePath + "/basis/verifyBy",
                            schemaPath: "urn:factory:tools:RecordEvidenceBasis:1/oneOf/0/properties/verifyBy/minLength",
                            keyword: "minLength",
                            params: { limit: 1 },
                            message: "must NOT have fewer than 1 characters",
                          };
                          if (vErrors === null) {
                            vErrors = [err45];
                          } else {
                            vErrors.push(err45);
                          }
                          errors++;
                        }
                        if (!pattern27.test(data14)) {
                          const err46 = {
                            instancePath: instancePath + "/basis/verifyBy",
                            schemaPath: "urn:factory:tools:RecordEvidenceBasis:1/oneOf/0/properties/verifyBy/pattern",
                            keyword: "pattern",
                            params: { pattern: "\\S" },
                            message: 'must match pattern "' + "\\S" + '"',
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
                          instancePath: instancePath + "/basis/verifyBy",
                          schemaPath: "urn:factory:tools:RecordEvidenceBasis:1/oneOf/0/properties/verifyBy/type",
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
                      instancePath: instancePath + "/basis",
                      schemaPath: "urn:factory:tools:RecordEvidenceBasis:1/oneOf/0/type",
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
                  var props3 = true;
                } else if (tag2 === "reported") {
                  if (data12 && typeof data12 == "object" && !Array.isArray(data12)) {
                    if (data12.variant === undefined) {
                      const err49 = {
                        instancePath: instancePath + "/basis",
                        schemaPath: "urn:factory:tools:RecordEvidenceBasis:1/oneOf/1/required",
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
                    for (const key5 in data12) {
                      if (!(key5 === "variant")) {
                        const err50 = {
                          instancePath: instancePath + "/basis",
                          schemaPath: "urn:factory:tools:RecordEvidenceBasis:1/oneOf/1/additionalProperties",
                          keyword: "additionalProperties",
                          params: { additionalProperty: key5 },
                          message: "must NOT have additional properties",
                        };
                        if (vErrors === null) {
                          vErrors = [err50];
                        } else {
                          vErrors.push(err50);
                        }
                        errors++;
                      }
                    }
                    if (data12.variant !== undefined) {
                      if ("reported" !== data12.variant) {
                        const err51 = {
                          instancePath: instancePath + "/basis/variant",
                          schemaPath: "urn:factory:tools:RecordEvidenceBasis:1/oneOf/1/properties/variant/const",
                          keyword: "const",
                          params: { allowedValue: "reported" },
                          message: "must be equal to constant",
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
                      instancePath: instancePath + "/basis",
                      schemaPath: "urn:factory:tools:RecordEvidenceBasis:1/oneOf/1/type",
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
                  if (props3 !== true) {
                    props3 = true;
                  }
                } else {
                  const err53 = {
                    instancePath: instancePath + "/basis",
                    schemaPath: "urn:factory:tools:RecordEvidenceBasis:1/discriminator",
                    keyword: "discriminator",
                    params: { error: "mapping", tag: "variant", tagValue: tag2 },
                    message: 'value of tag "variant" must be in oneOf',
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
                  instancePath: instancePath + "/basis",
                  schemaPath: "urn:factory:tools:RecordEvidenceBasis:1/discriminator",
                  keyword: "discriminator",
                  params: { error: "tag", tag: "variant", tagValue: tag2 },
                  message: 'tag "variant" must be string',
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
                instancePath: instancePath + "/basis",
                schemaPath: "urn:factory:tools:RecordEvidenceBasis:1/type",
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
          if (data.rationale !== undefined) {
            let data16 = data.rationale;
            if (typeof data16 === "string") {
              if (func5(data16) > 4000) {
                const err56 = {
                  instancePath: instancePath + "/rationale",
                  schemaPath: "#/oneOf/1/properties/rationale/maxLength",
                  keyword: "maxLength",
                  params: { limit: 4000 },
                  message: "must NOT have more than 4000 characters",
                };
                if (vErrors === null) {
                  vErrors = [err56];
                } else {
                  vErrors.push(err56);
                }
                errors++;
              }
              if (func5(data16) < 1) {
                const err57 = {
                  instancePath: instancePath + "/rationale",
                  schemaPath: "#/oneOf/1/properties/rationale/minLength",
                  keyword: "minLength",
                  params: { limit: 1 },
                  message: "must NOT have fewer than 1 characters",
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
                instancePath: instancePath + "/rationale",
                schemaPath: "#/oneOf/1/properties/rationale/type",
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
          if (data.alternatives !== undefined) {
            let data17 = data.alternatives;
            if (Array.isArray(data17)) {
              if (data17.length > 20) {
                const err59 = {
                  instancePath: instancePath + "/alternatives",
                  schemaPath: "#/oneOf/1/properties/alternatives/maxItems",
                  keyword: "maxItems",
                  params: { limit: 20 },
                  message: "must NOT have more than 20 items",
                };
                if (vErrors === null) {
                  vErrors = [err59];
                } else {
                  vErrors.push(err59);
                }
                errors++;
              }
              const len1 = data17.length;
              for (let i1 = 0; i1 < len1; i1++) {
                let data18 = data17[i1];
                if (typeof data18 === "string") {
                  if (func5(data18) > 4000) {
                    const err60 = {
                      instancePath: instancePath + "/alternatives/" + i1,
                      schemaPath: "#/oneOf/1/properties/alternatives/items/maxLength",
                      keyword: "maxLength",
                      params: { limit: 4000 },
                      message: "must NOT have more than 4000 characters",
                    };
                    if (vErrors === null) {
                      vErrors = [err60];
                    } else {
                      vErrors.push(err60);
                    }
                    errors++;
                  }
                  if (func5(data18) < 1) {
                    const err61 = {
                      instancePath: instancePath + "/alternatives/" + i1,
                      schemaPath: "#/oneOf/1/properties/alternatives/items/minLength",
                      keyword: "minLength",
                      params: { limit: 1 },
                      message: "must NOT have fewer than 1 characters",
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
                    instancePath: instancePath + "/alternatives/" + i1,
                    schemaPath: "#/oneOf/1/properties/alternatives/items/type",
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
                instancePath: instancePath + "/alternatives",
                schemaPath: "#/oneOf/1/properties/alternatives/type",
                keyword: "type",
                params: { type: "array" },
                message: "must be array",
              };
              if (vErrors === null) {
                vErrors = [err63];
              } else {
                vErrors.push(err63);
              }
              errors++;
            }
          }
          if (data.follows !== undefined) {
            if (
              !validate41(data.follows, {
                instancePath: instancePath + "/follows",
                parentData: data,
                parentDataProperty: "follows",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate41.errors : vErrors.concat(validate41.errors);
              errors = vErrors.length;
            }
          }
          if (data.evidence !== undefined) {
            let data20 = data.evidence;
            if (Array.isArray(data20)) {
              if (data20.length > 20) {
                const err64 = {
                  instancePath: instancePath + "/evidence",
                  schemaPath: "#/oneOf/1/properties/evidence/maxItems",
                  keyword: "maxItems",
                  params: { limit: 20 },
                  message: "must NOT have more than 20 items",
                };
                if (vErrors === null) {
                  vErrors = [err64];
                } else {
                  vErrors.push(err64);
                }
                errors++;
              }
              const len2 = data20.length;
              for (let i2 = 0; i2 < len2; i2++) {
                if (
                  !validate71(data20[i2], {
                    instancePath: instancePath + "/evidence/" + i2,
                    parentData: data20,
                    parentDataProperty: i2,
                    rootData,
                    dynamicAnchors,
                  })
                ) {
                  vErrors = vErrors === null ? validate71.errors : vErrors.concat(validate71.errors);
                  errors = vErrors.length;
                }
              }
            } else {
              const err65 = {
                instancePath: instancePath + "/evidence",
                schemaPath: "#/oneOf/1/properties/evidence/type",
                keyword: "type",
                params: { type: "array" },
                message: "must be array",
              };
              if (vErrors === null) {
                vErrors = [err65];
              } else {
                vErrors.push(err65);
              }
              errors++;
            }
          }
          if (data.clientCallId !== undefined) {
            let data22 = data.clientCallId;
            if (typeof data22 === "string") {
              if (!pattern4.test(data22)) {
                const err66 = {
                  instancePath: instancePath + "/clientCallId",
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
                instancePath: instancePath + "/clientCallId",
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
        } else {
          const err68 = {
            instancePath,
            schemaPath: "#/oneOf/1/type",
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
        if (props2 !== true) {
          props2 = true;
        }
      } else if (tag0 === "suggestion") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.variant === undefined) {
            const err69 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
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
          if (data.statement === undefined) {
            const err70 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "statement" },
              message: "must have required property '" + "statement" + "'",
            };
            if (vErrors === null) {
              vErrors = [err70];
            } else {
              vErrors.push(err70);
            }
            errors++;
          }
          if (data.evidence === undefined) {
            const err71 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "evidence" },
              message: "must have required property '" + "evidence" + "'",
            };
            if (vErrors === null) {
              vErrors = [err71];
            } else {
              vErrors.push(err71);
            }
            errors++;
          }
          if (data.reason === undefined) {
            const err72 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "reason" },
              message: "must have required property '" + "reason" + "'",
            };
            if (vErrors === null) {
              vErrors = [err72];
            } else {
              vErrors.push(err72);
            }
            errors++;
          }
          for (const key6 in data) {
            if (
              !(
                key6 === "variant" ||
                key6 === "statement" ||
                key6 === "reason" ||
                key6 === "follows" ||
                key6 === "evidence" ||
                key6 === "clientCallId"
              )
            ) {
              const err73 = {
                instancePath,
                schemaPath: "#/oneOf/2/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key6 },
                message: "must NOT have additional properties",
              };
              if (vErrors === null) {
                vErrors = [err73];
              } else {
                vErrors.push(err73);
              }
              errors++;
            }
          }
          if (data.variant !== undefined) {
            if ("suggestion" !== data.variant) {
              const err74 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/2/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "suggestion" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err74];
              } else {
                vErrors.push(err74);
              }
              errors++;
            }
          }
          if (data.statement !== undefined) {
            let data24 = data.statement;
            if (typeof data24 === "string") {
              if (func5(data24) > 4000) {
                const err75 = {
                  instancePath: instancePath + "/statement",
                  schemaPath: "#/oneOf/2/properties/statement/maxLength",
                  keyword: "maxLength",
                  params: { limit: 4000 },
                  message: "must NOT have more than 4000 characters",
                };
                if (vErrors === null) {
                  vErrors = [err75];
                } else {
                  vErrors.push(err75);
                }
                errors++;
              }
              if (func5(data24) < 1) {
                const err76 = {
                  instancePath: instancePath + "/statement",
                  schemaPath: "#/oneOf/2/properties/statement/minLength",
                  keyword: "minLength",
                  params: { limit: 1 },
                  message: "must NOT have fewer than 1 characters",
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
                instancePath: instancePath + "/statement",
                schemaPath: "#/oneOf/2/properties/statement/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err77];
              } else {
                vErrors.push(err77);
              }
              errors++;
            }
          }
          if (data.reason !== undefined) {
            let data25 = data.reason;
            if (typeof data25 === "string") {
              if (func5(data25) > 4000) {
                const err78 = {
                  instancePath: instancePath + "/reason",
                  schemaPath: "#/oneOf/2/properties/reason/maxLength",
                  keyword: "maxLength",
                  params: { limit: 4000 },
                  message: "must NOT have more than 4000 characters",
                };
                if (vErrors === null) {
                  vErrors = [err78];
                } else {
                  vErrors.push(err78);
                }
                errors++;
              }
              if (func5(data25) < 1) {
                const err79 = {
                  instancePath: instancePath + "/reason",
                  schemaPath: "#/oneOf/2/properties/reason/minLength",
                  keyword: "minLength",
                  params: { limit: 1 },
                  message: "must NOT have fewer than 1 characters",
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
                instancePath: instancePath + "/reason",
                schemaPath: "#/oneOf/2/properties/reason/type",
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
          if (data.follows !== undefined) {
            if (
              !validate41(data.follows, {
                instancePath: instancePath + "/follows",
                parentData: data,
                parentDataProperty: "follows",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate41.errors : vErrors.concat(validate41.errors);
              errors = vErrors.length;
            }
          }
          if (data.evidence !== undefined) {
            let data27 = data.evidence;
            if (Array.isArray(data27)) {
              if (data27.length > 20) {
                const err81 = {
                  instancePath: instancePath + "/evidence",
                  schemaPath: "#/oneOf/2/properties/evidence/maxItems",
                  keyword: "maxItems",
                  params: { limit: 20 },
                  message: "must NOT have more than 20 items",
                };
                if (vErrors === null) {
                  vErrors = [err81];
                } else {
                  vErrors.push(err81);
                }
                errors++;
              }
              const len3 = data27.length;
              for (let i3 = 0; i3 < len3; i3++) {
                if (
                  !validate71(data27[i3], {
                    instancePath: instancePath + "/evidence/" + i3,
                    parentData: data27,
                    parentDataProperty: i3,
                    rootData,
                    dynamicAnchors,
                  })
                ) {
                  vErrors = vErrors === null ? validate71.errors : vErrors.concat(validate71.errors);
                  errors = vErrors.length;
                }
              }
            } else {
              const err82 = {
                instancePath: instancePath + "/evidence",
                schemaPath: "#/oneOf/2/properties/evidence/type",
                keyword: "type",
                params: { type: "array" },
                message: "must be array",
              };
              if (vErrors === null) {
                vErrors = [err82];
              } else {
                vErrors.push(err82);
              }
              errors++;
            }
          }
          if (data.clientCallId !== undefined) {
            let data29 = data.clientCallId;
            if (typeof data29 === "string") {
              if (!pattern4.test(data29)) {
                const err83 = {
                  instancePath: instancePath + "/clientCallId",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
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
                instancePath: instancePath + "/clientCallId",
                schemaPath: "urn:factory:common:Id:1/type",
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
        } else {
          const err85 = {
            instancePath,
            schemaPath: "#/oneOf/2/type",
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
        if (props2 !== true) {
          props2 = true;
        }
      } else if (tag0 === "interpretation") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.variant === undefined) {
            const err86 = {
              instancePath,
              schemaPath: "#/oneOf/3/required",
              keyword: "required",
              params: { missingProperty: "variant" },
              message: "must have required property '" + "variant" + "'",
            };
            if (vErrors === null) {
              vErrors = [err86];
            } else {
              vErrors.push(err86);
            }
            errors++;
          }
          if (data.statement === undefined) {
            const err87 = {
              instancePath,
              schemaPath: "#/oneOf/3/required",
              keyword: "required",
              params: { missingProperty: "statement" },
              message: "must have required property '" + "statement" + "'",
            };
            if (vErrors === null) {
              vErrors = [err87];
            } else {
              vErrors.push(err87);
            }
            errors++;
          }
          if (data.evidence === undefined) {
            const err88 = {
              instancePath,
              schemaPath: "#/oneOf/3/required",
              keyword: "required",
              params: { missingProperty: "evidence" },
              message: "must have required property '" + "evidence" + "'",
            };
            if (vErrors === null) {
              vErrors = [err88];
            } else {
              vErrors.push(err88);
            }
            errors++;
          }
          if (data.basis === undefined) {
            const err89 = {
              instancePath,
              schemaPath: "#/oneOf/3/required",
              keyword: "required",
              params: { missingProperty: "basis" },
              message: "must have required property '" + "basis" + "'",
            };
            if (vErrors === null) {
              vErrors = [err89];
            } else {
              vErrors.push(err89);
            }
            errors++;
          }
          if (data.citationId === undefined) {
            const err90 = {
              instancePath,
              schemaPath: "#/oneOf/3/required",
              keyword: "required",
              params: { missingProperty: "citationId" },
              message: "must have required property '" + "citationId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err90];
            } else {
              vErrors.push(err90);
            }
            errors++;
          }
          if (data.quote === undefined) {
            const err91 = {
              instancePath,
              schemaPath: "#/oneOf/3/required",
              keyword: "required",
              params: { missingProperty: "quote" },
              message: "must have required property '" + "quote" + "'",
            };
            if (vErrors === null) {
              vErrors = [err91];
            } else {
              vErrors.push(err91);
            }
            errors++;
          }
          for (const key7 in data) {
            if (
              !(
                key7 === "variant" ||
                key7 === "statement" ||
                key7 === "basis" ||
                key7 === "citationId" ||
                key7 === "quote" ||
                key7 === "follows" ||
                key7 === "evidence" ||
                key7 === "clientCallId"
              )
            ) {
              const err92 = {
                instancePath,
                schemaPath: "#/oneOf/3/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key7 },
                message: "must NOT have additional properties",
              };
              if (vErrors === null) {
                vErrors = [err92];
              } else {
                vErrors.push(err92);
              }
              errors++;
            }
          }
          if (data.variant !== undefined) {
            if ("interpretation" !== data.variant) {
              const err93 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/3/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "interpretation" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err93];
              } else {
                vErrors.push(err93);
              }
              errors++;
            }
          }
          if (data.statement !== undefined) {
            let data31 = data.statement;
            if (typeof data31 === "string") {
              if (func5(data31) > 4000) {
                const err94 = {
                  instancePath: instancePath + "/statement",
                  schemaPath: "#/oneOf/3/properties/statement/maxLength",
                  keyword: "maxLength",
                  params: { limit: 4000 },
                  message: "must NOT have more than 4000 characters",
                };
                if (vErrors === null) {
                  vErrors = [err94];
                } else {
                  vErrors.push(err94);
                }
                errors++;
              }
              if (func5(data31) < 1) {
                const err95 = {
                  instancePath: instancePath + "/statement",
                  schemaPath: "#/oneOf/3/properties/statement/minLength",
                  keyword: "minLength",
                  params: { limit: 1 },
                  message: "must NOT have fewer than 1 characters",
                };
                if (vErrors === null) {
                  vErrors = [err95];
                } else {
                  vErrors.push(err95);
                }
                errors++;
              }
            } else {
              const err96 = {
                instancePath: instancePath + "/statement",
                schemaPath: "#/oneOf/3/properties/statement/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err96];
              } else {
                vErrors.push(err96);
              }
              errors++;
            }
          }
          if (data.basis !== undefined) {
            let data32 = data.basis;
            if (data32 && typeof data32 == "object" && !Array.isArray(data32)) {
              const tag3 = data32.variant;
              if (typeof tag3 == "string") {
                if (tag3 === "unverified") {
                  if (data32 && typeof data32 == "object" && !Array.isArray(data32)) {
                    if (data32.variant === undefined) {
                      const err97 = {
                        instancePath: instancePath + "/basis",
                        schemaPath: "urn:factory:tools:RecordEvidenceBasis:1/oneOf/0/required",
                        keyword: "required",
                        params: { missingProperty: "variant" },
                        message: "must have required property '" + "variant" + "'",
                      };
                      if (vErrors === null) {
                        vErrors = [err97];
                      } else {
                        vErrors.push(err97);
                      }
                      errors++;
                    }
                    if (data32.verifyBy === undefined) {
                      const err98 = {
                        instancePath: instancePath + "/basis",
                        schemaPath: "urn:factory:tools:RecordEvidenceBasis:1/oneOf/0/required",
                        keyword: "required",
                        params: { missingProperty: "verifyBy" },
                        message: "must have required property '" + "verifyBy" + "'",
                      };
                      if (vErrors === null) {
                        vErrors = [err98];
                      } else {
                        vErrors.push(err98);
                      }
                      errors++;
                    }
                    for (const key8 in data32) {
                      if (!(key8 === "variant" || key8 === "verifyBy")) {
                        const err99 = {
                          instancePath: instancePath + "/basis",
                          schemaPath: "urn:factory:tools:RecordEvidenceBasis:1/oneOf/0/additionalProperties",
                          keyword: "additionalProperties",
                          params: { additionalProperty: key8 },
                          message: "must NOT have additional properties",
                        };
                        if (vErrors === null) {
                          vErrors = [err99];
                        } else {
                          vErrors.push(err99);
                        }
                        errors++;
                      }
                    }
                    if (data32.variant !== undefined) {
                      if ("unverified" !== data32.variant) {
                        const err100 = {
                          instancePath: instancePath + "/basis/variant",
                          schemaPath: "urn:factory:tools:RecordEvidenceBasis:1/oneOf/0/properties/variant/const",
                          keyword: "const",
                          params: { allowedValue: "unverified" },
                          message: "must be equal to constant",
                        };
                        if (vErrors === null) {
                          vErrors = [err100];
                        } else {
                          vErrors.push(err100);
                        }
                        errors++;
                      }
                    }
                    if (data32.verifyBy !== undefined) {
                      let data34 = data32.verifyBy;
                      if (typeof data34 === "string") {
                        if (func5(data34) > 4000) {
                          const err101 = {
                            instancePath: instancePath + "/basis/verifyBy",
                            schemaPath: "urn:factory:tools:RecordEvidenceBasis:1/oneOf/0/properties/verifyBy/maxLength",
                            keyword: "maxLength",
                            params: { limit: 4000 },
                            message: "must NOT have more than 4000 characters",
                          };
                          if (vErrors === null) {
                            vErrors = [err101];
                          } else {
                            vErrors.push(err101);
                          }
                          errors++;
                        }
                        if (func5(data34) < 1) {
                          const err102 = {
                            instancePath: instancePath + "/basis/verifyBy",
                            schemaPath: "urn:factory:tools:RecordEvidenceBasis:1/oneOf/0/properties/verifyBy/minLength",
                            keyword: "minLength",
                            params: { limit: 1 },
                            message: "must NOT have fewer than 1 characters",
                          };
                          if (vErrors === null) {
                            vErrors = [err102];
                          } else {
                            vErrors.push(err102);
                          }
                          errors++;
                        }
                        if (!pattern27.test(data34)) {
                          const err103 = {
                            instancePath: instancePath + "/basis/verifyBy",
                            schemaPath: "urn:factory:tools:RecordEvidenceBasis:1/oneOf/0/properties/verifyBy/pattern",
                            keyword: "pattern",
                            params: { pattern: "\\S" },
                            message: 'must match pattern "' + "\\S" + '"',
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
                          instancePath: instancePath + "/basis/verifyBy",
                          schemaPath: "urn:factory:tools:RecordEvidenceBasis:1/oneOf/0/properties/verifyBy/type",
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
                  } else {
                    const err105 = {
                      instancePath: instancePath + "/basis",
                      schemaPath: "urn:factory:tools:RecordEvidenceBasis:1/oneOf/0/type",
                      keyword: "type",
                      params: { type: "object" },
                      message: "must be object",
                    };
                    if (vErrors === null) {
                      vErrors = [err105];
                    } else {
                      vErrors.push(err105);
                    }
                    errors++;
                  }
                  var props6 = true;
                } else if (tag3 === "reported") {
                  if (data32 && typeof data32 == "object" && !Array.isArray(data32)) {
                    if (data32.variant === undefined) {
                      const err106 = {
                        instancePath: instancePath + "/basis",
                        schemaPath: "urn:factory:tools:RecordEvidenceBasis:1/oneOf/1/required",
                        keyword: "required",
                        params: { missingProperty: "variant" },
                        message: "must have required property '" + "variant" + "'",
                      };
                      if (vErrors === null) {
                        vErrors = [err106];
                      } else {
                        vErrors.push(err106);
                      }
                      errors++;
                    }
                    for (const key9 in data32) {
                      if (!(key9 === "variant")) {
                        const err107 = {
                          instancePath: instancePath + "/basis",
                          schemaPath: "urn:factory:tools:RecordEvidenceBasis:1/oneOf/1/additionalProperties",
                          keyword: "additionalProperties",
                          params: { additionalProperty: key9 },
                          message: "must NOT have additional properties",
                        };
                        if (vErrors === null) {
                          vErrors = [err107];
                        } else {
                          vErrors.push(err107);
                        }
                        errors++;
                      }
                    }
                    if (data32.variant !== undefined) {
                      if ("reported" !== data32.variant) {
                        const err108 = {
                          instancePath: instancePath + "/basis/variant",
                          schemaPath: "urn:factory:tools:RecordEvidenceBasis:1/oneOf/1/properties/variant/const",
                          keyword: "const",
                          params: { allowedValue: "reported" },
                          message: "must be equal to constant",
                        };
                        if (vErrors === null) {
                          vErrors = [err108];
                        } else {
                          vErrors.push(err108);
                        }
                        errors++;
                      }
                    }
                  } else {
                    const err109 = {
                      instancePath: instancePath + "/basis",
                      schemaPath: "urn:factory:tools:RecordEvidenceBasis:1/oneOf/1/type",
                      keyword: "type",
                      params: { type: "object" },
                      message: "must be object",
                    };
                    if (vErrors === null) {
                      vErrors = [err109];
                    } else {
                      vErrors.push(err109);
                    }
                    errors++;
                  }
                  if (props6 !== true) {
                    props6 = true;
                  }
                } else {
                  const err110 = {
                    instancePath: instancePath + "/basis",
                    schemaPath: "urn:factory:tools:RecordEvidenceBasis:1/discriminator",
                    keyword: "discriminator",
                    params: { error: "mapping", tag: "variant", tagValue: tag3 },
                    message: 'value of tag "variant" must be in oneOf',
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
                  instancePath: instancePath + "/basis",
                  schemaPath: "urn:factory:tools:RecordEvidenceBasis:1/discriminator",
                  keyword: "discriminator",
                  params: { error: "tag", tag: "variant", tagValue: tag3 },
                  message: 'tag "variant" must be string',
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
                instancePath: instancePath + "/basis",
                schemaPath: "urn:factory:tools:RecordEvidenceBasis:1/type",
                keyword: "type",
                params: { type: "object" },
                message: "must be object",
              };
              if (vErrors === null) {
                vErrors = [err112];
              } else {
                vErrors.push(err112);
              }
              errors++;
            }
          }
          if (data.citationId !== undefined) {
            let data36 = data.citationId;
            if (typeof data36 === "string") {
              if (!pattern4.test(data36)) {
                const err113 = {
                  instancePath: instancePath + "/citationId",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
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
                instancePath: instancePath + "/citationId",
                schemaPath: "urn:factory:common:Id:1/type",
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
          if (data.quote !== undefined) {
            let data37 = data.quote;
            if (typeof data37 === "string") {
              if (func5(data37) > 2000) {
                const err115 = {
                  instancePath: instancePath + "/quote",
                  schemaPath: "#/oneOf/3/properties/quote/maxLength",
                  keyword: "maxLength",
                  params: { limit: 2000 },
                  message: "must NOT have more than 2000 characters",
                };
                if (vErrors === null) {
                  vErrors = [err115];
                } else {
                  vErrors.push(err115);
                }
                errors++;
              }
              if (func5(data37) < 1) {
                const err116 = {
                  instancePath: instancePath + "/quote",
                  schemaPath: "#/oneOf/3/properties/quote/minLength",
                  keyword: "minLength",
                  params: { limit: 1 },
                  message: "must NOT have fewer than 1 characters",
                };
                if (vErrors === null) {
                  vErrors = [err116];
                } else {
                  vErrors.push(err116);
                }
                errors++;
              }
            } else {
              const err117 = {
                instancePath: instancePath + "/quote",
                schemaPath: "#/oneOf/3/properties/quote/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err117];
              } else {
                vErrors.push(err117);
              }
              errors++;
            }
          }
          if (data.follows !== undefined) {
            if (
              !validate41(data.follows, {
                instancePath: instancePath + "/follows",
                parentData: data,
                parentDataProperty: "follows",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate41.errors : vErrors.concat(validate41.errors);
              errors = vErrors.length;
            }
          }
          if (data.evidence !== undefined) {
            let data39 = data.evidence;
            if (Array.isArray(data39)) {
              if (data39.length > 20) {
                const err118 = {
                  instancePath: instancePath + "/evidence",
                  schemaPath: "#/oneOf/3/properties/evidence/maxItems",
                  keyword: "maxItems",
                  params: { limit: 20 },
                  message: "must NOT have more than 20 items",
                };
                if (vErrors === null) {
                  vErrors = [err118];
                } else {
                  vErrors.push(err118);
                }
                errors++;
              }
              const len4 = data39.length;
              for (let i4 = 0; i4 < len4; i4++) {
                if (
                  !validate71(data39[i4], {
                    instancePath: instancePath + "/evidence/" + i4,
                    parentData: data39,
                    parentDataProperty: i4,
                    rootData,
                    dynamicAnchors,
                  })
                ) {
                  vErrors = vErrors === null ? validate71.errors : vErrors.concat(validate71.errors);
                  errors = vErrors.length;
                }
              }
            } else {
              const err119 = {
                instancePath: instancePath + "/evidence",
                schemaPath: "#/oneOf/3/properties/evidence/type",
                keyword: "type",
                params: { type: "array" },
                message: "must be array",
              };
              if (vErrors === null) {
                vErrors = [err119];
              } else {
                vErrors.push(err119);
              }
              errors++;
            }
          }
          if (data.clientCallId !== undefined) {
            let data41 = data.clientCallId;
            if (typeof data41 === "string") {
              if (!pattern4.test(data41)) {
                const err120 = {
                  instancePath: instancePath + "/clientCallId",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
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
                instancePath: instancePath + "/clientCallId",
                schemaPath: "urn:factory:common:Id:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err121];
              } else {
                vErrors.push(err121);
              }
              errors++;
            }
          }
        } else {
          const err122 = {
            instancePath,
            schemaPath: "#/oneOf/3/type",
            keyword: "type",
            params: { type: "object" },
            message: "must be object",
          };
          if (vErrors === null) {
            vErrors = [err122];
          } else {
            vErrors.push(err122);
          }
          errors++;
        }
        if (props2 !== true) {
          props2 = true;
        }
      } else if (tag0 === "correction") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.variant === undefined) {
            const err123 = {
              instancePath,
              schemaPath: "#/oneOf/4/required",
              keyword: "required",
              params: { missingProperty: "variant" },
              message: "must have required property '" + "variant" + "'",
            };
            if (vErrors === null) {
              vErrors = [err123];
            } else {
              vErrors.push(err123);
            }
            errors++;
          }
          if (data.statement === undefined) {
            const err124 = {
              instancePath,
              schemaPath: "#/oneOf/4/required",
              keyword: "required",
              params: { missingProperty: "statement" },
              message: "must have required property '" + "statement" + "'",
            };
            if (vErrors === null) {
              vErrors = [err124];
            } else {
              vErrors.push(err124);
            }
            errors++;
          }
          if (data.evidence === undefined) {
            const err125 = {
              instancePath,
              schemaPath: "#/oneOf/4/required",
              keyword: "required",
              params: { missingProperty: "evidence" },
              message: "must have required property '" + "evidence" + "'",
            };
            if (vErrors === null) {
              vErrors = [err125];
            } else {
              vErrors.push(err125);
            }
            errors++;
          }
          if (data.basis === undefined) {
            const err126 = {
              instancePath,
              schemaPath: "#/oneOf/4/required",
              keyword: "required",
              params: { missingProperty: "basis" },
              message: "must have required property '" + "basis" + "'",
            };
            if (vErrors === null) {
              vErrors = [err126];
            } else {
              vErrors.push(err126);
            }
            errors++;
          }
          if (data.reason === undefined) {
            const err127 = {
              instancePath,
              schemaPath: "#/oneOf/4/required",
              keyword: "required",
              params: { missingProperty: "reason" },
              message: "must have required property '" + "reason" + "'",
            };
            if (vErrors === null) {
              vErrors = [err127];
            } else {
              vErrors.push(err127);
            }
            errors++;
          }
          if (data.follows === undefined) {
            const err128 = {
              instancePath,
              schemaPath: "#/oneOf/4/required",
              keyword: "required",
              params: { missingProperty: "follows" },
              message: "must have required property '" + "follows" + "'",
            };
            if (vErrors === null) {
              vErrors = [err128];
            } else {
              vErrors.push(err128);
            }
            errors++;
          }
          for (const key10 in data) {
            if (
              !(
                key10 === "variant" ||
                key10 === "statement" ||
                key10 === "basis" ||
                key10 === "reason" ||
                key10 === "follows" ||
                key10 === "evidence" ||
                key10 === "clientCallId"
              )
            ) {
              const err129 = {
                instancePath,
                schemaPath: "#/oneOf/4/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key10 },
                message: "must NOT have additional properties",
              };
              if (vErrors === null) {
                vErrors = [err129];
              } else {
                vErrors.push(err129);
              }
              errors++;
            }
          }
          if (data.variant !== undefined) {
            if ("correction" !== data.variant) {
              const err130 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/4/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "correction" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err130];
              } else {
                vErrors.push(err130);
              }
              errors++;
            }
          }
          if (data.statement !== undefined) {
            let data43 = data.statement;
            if (typeof data43 === "string") {
              if (func5(data43) > 4000) {
                const err131 = {
                  instancePath: instancePath + "/statement",
                  schemaPath: "#/oneOf/4/properties/statement/maxLength",
                  keyword: "maxLength",
                  params: { limit: 4000 },
                  message: "must NOT have more than 4000 characters",
                };
                if (vErrors === null) {
                  vErrors = [err131];
                } else {
                  vErrors.push(err131);
                }
                errors++;
              }
              if (func5(data43) < 1) {
                const err132 = {
                  instancePath: instancePath + "/statement",
                  schemaPath: "#/oneOf/4/properties/statement/minLength",
                  keyword: "minLength",
                  params: { limit: 1 },
                  message: "must NOT have fewer than 1 characters",
                };
                if (vErrors === null) {
                  vErrors = [err132];
                } else {
                  vErrors.push(err132);
                }
                errors++;
              }
            } else {
              const err133 = {
                instancePath: instancePath + "/statement",
                schemaPath: "#/oneOf/4/properties/statement/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err133];
              } else {
                vErrors.push(err133);
              }
              errors++;
            }
          }
          if (data.basis !== undefined) {
            let data44 = data.basis;
            if (data44 && typeof data44 == "object" && !Array.isArray(data44)) {
              const tag4 = data44.variant;
              if (typeof tag4 == "string") {
                if (tag4 === "unverified") {
                  if (data44 && typeof data44 == "object" && !Array.isArray(data44)) {
                    if (data44.variant === undefined) {
                      const err134 = {
                        instancePath: instancePath + "/basis",
                        schemaPath: "urn:factory:tools:RecordEvidenceBasis:1/oneOf/0/required",
                        keyword: "required",
                        params: { missingProperty: "variant" },
                        message: "must have required property '" + "variant" + "'",
                      };
                      if (vErrors === null) {
                        vErrors = [err134];
                      } else {
                        vErrors.push(err134);
                      }
                      errors++;
                    }
                    if (data44.verifyBy === undefined) {
                      const err135 = {
                        instancePath: instancePath + "/basis",
                        schemaPath: "urn:factory:tools:RecordEvidenceBasis:1/oneOf/0/required",
                        keyword: "required",
                        params: { missingProperty: "verifyBy" },
                        message: "must have required property '" + "verifyBy" + "'",
                      };
                      if (vErrors === null) {
                        vErrors = [err135];
                      } else {
                        vErrors.push(err135);
                      }
                      errors++;
                    }
                    for (const key11 in data44) {
                      if (!(key11 === "variant" || key11 === "verifyBy")) {
                        const err136 = {
                          instancePath: instancePath + "/basis",
                          schemaPath: "urn:factory:tools:RecordEvidenceBasis:1/oneOf/0/additionalProperties",
                          keyword: "additionalProperties",
                          params: { additionalProperty: key11 },
                          message: "must NOT have additional properties",
                        };
                        if (vErrors === null) {
                          vErrors = [err136];
                        } else {
                          vErrors.push(err136);
                        }
                        errors++;
                      }
                    }
                    if (data44.variant !== undefined) {
                      if ("unverified" !== data44.variant) {
                        const err137 = {
                          instancePath: instancePath + "/basis/variant",
                          schemaPath: "urn:factory:tools:RecordEvidenceBasis:1/oneOf/0/properties/variant/const",
                          keyword: "const",
                          params: { allowedValue: "unverified" },
                          message: "must be equal to constant",
                        };
                        if (vErrors === null) {
                          vErrors = [err137];
                        } else {
                          vErrors.push(err137);
                        }
                        errors++;
                      }
                    }
                    if (data44.verifyBy !== undefined) {
                      let data46 = data44.verifyBy;
                      if (typeof data46 === "string") {
                        if (func5(data46) > 4000) {
                          const err138 = {
                            instancePath: instancePath + "/basis/verifyBy",
                            schemaPath: "urn:factory:tools:RecordEvidenceBasis:1/oneOf/0/properties/verifyBy/maxLength",
                            keyword: "maxLength",
                            params: { limit: 4000 },
                            message: "must NOT have more than 4000 characters",
                          };
                          if (vErrors === null) {
                            vErrors = [err138];
                          } else {
                            vErrors.push(err138);
                          }
                          errors++;
                        }
                        if (func5(data46) < 1) {
                          const err139 = {
                            instancePath: instancePath + "/basis/verifyBy",
                            schemaPath: "urn:factory:tools:RecordEvidenceBasis:1/oneOf/0/properties/verifyBy/minLength",
                            keyword: "minLength",
                            params: { limit: 1 },
                            message: "must NOT have fewer than 1 characters",
                          };
                          if (vErrors === null) {
                            vErrors = [err139];
                          } else {
                            vErrors.push(err139);
                          }
                          errors++;
                        }
                        if (!pattern27.test(data46)) {
                          const err140 = {
                            instancePath: instancePath + "/basis/verifyBy",
                            schemaPath: "urn:factory:tools:RecordEvidenceBasis:1/oneOf/0/properties/verifyBy/pattern",
                            keyword: "pattern",
                            params: { pattern: "\\S" },
                            message: 'must match pattern "' + "\\S" + '"',
                          };
                          if (vErrors === null) {
                            vErrors = [err140];
                          } else {
                            vErrors.push(err140);
                          }
                          errors++;
                        }
                      } else {
                        const err141 = {
                          instancePath: instancePath + "/basis/verifyBy",
                          schemaPath: "urn:factory:tools:RecordEvidenceBasis:1/oneOf/0/properties/verifyBy/type",
                          keyword: "type",
                          params: { type: "string" },
                          message: "must be string",
                        };
                        if (vErrors === null) {
                          vErrors = [err141];
                        } else {
                          vErrors.push(err141);
                        }
                        errors++;
                      }
                    }
                  } else {
                    const err142 = {
                      instancePath: instancePath + "/basis",
                      schemaPath: "urn:factory:tools:RecordEvidenceBasis:1/oneOf/0/type",
                      keyword: "type",
                      params: { type: "object" },
                      message: "must be object",
                    };
                    if (vErrors === null) {
                      vErrors = [err142];
                    } else {
                      vErrors.push(err142);
                    }
                    errors++;
                  }
                  var props8 = true;
                } else if (tag4 === "reported") {
                  if (data44 && typeof data44 == "object" && !Array.isArray(data44)) {
                    if (data44.variant === undefined) {
                      const err143 = {
                        instancePath: instancePath + "/basis",
                        schemaPath: "urn:factory:tools:RecordEvidenceBasis:1/oneOf/1/required",
                        keyword: "required",
                        params: { missingProperty: "variant" },
                        message: "must have required property '" + "variant" + "'",
                      };
                      if (vErrors === null) {
                        vErrors = [err143];
                      } else {
                        vErrors.push(err143);
                      }
                      errors++;
                    }
                    for (const key12 in data44) {
                      if (!(key12 === "variant")) {
                        const err144 = {
                          instancePath: instancePath + "/basis",
                          schemaPath: "urn:factory:tools:RecordEvidenceBasis:1/oneOf/1/additionalProperties",
                          keyword: "additionalProperties",
                          params: { additionalProperty: key12 },
                          message: "must NOT have additional properties",
                        };
                        if (vErrors === null) {
                          vErrors = [err144];
                        } else {
                          vErrors.push(err144);
                        }
                        errors++;
                      }
                    }
                    if (data44.variant !== undefined) {
                      if ("reported" !== data44.variant) {
                        const err145 = {
                          instancePath: instancePath + "/basis/variant",
                          schemaPath: "urn:factory:tools:RecordEvidenceBasis:1/oneOf/1/properties/variant/const",
                          keyword: "const",
                          params: { allowedValue: "reported" },
                          message: "must be equal to constant",
                        };
                        if (vErrors === null) {
                          vErrors = [err145];
                        } else {
                          vErrors.push(err145);
                        }
                        errors++;
                      }
                    }
                  } else {
                    const err146 = {
                      instancePath: instancePath + "/basis",
                      schemaPath: "urn:factory:tools:RecordEvidenceBasis:1/oneOf/1/type",
                      keyword: "type",
                      params: { type: "object" },
                      message: "must be object",
                    };
                    if (vErrors === null) {
                      vErrors = [err146];
                    } else {
                      vErrors.push(err146);
                    }
                    errors++;
                  }
                  if (props8 !== true) {
                    props8 = true;
                  }
                } else {
                  const err147 = {
                    instancePath: instancePath + "/basis",
                    schemaPath: "urn:factory:tools:RecordEvidenceBasis:1/discriminator",
                    keyword: "discriminator",
                    params: { error: "mapping", tag: "variant", tagValue: tag4 },
                    message: 'value of tag "variant" must be in oneOf',
                  };
                  if (vErrors === null) {
                    vErrors = [err147];
                  } else {
                    vErrors.push(err147);
                  }
                  errors++;
                }
              } else {
                const err148 = {
                  instancePath: instancePath + "/basis",
                  schemaPath: "urn:factory:tools:RecordEvidenceBasis:1/discriminator",
                  keyword: "discriminator",
                  params: { error: "tag", tag: "variant", tagValue: tag4 },
                  message: 'tag "variant" must be string',
                };
                if (vErrors === null) {
                  vErrors = [err148];
                } else {
                  vErrors.push(err148);
                }
                errors++;
              }
            } else {
              const err149 = {
                instancePath: instancePath + "/basis",
                schemaPath: "urn:factory:tools:RecordEvidenceBasis:1/type",
                keyword: "type",
                params: { type: "object" },
                message: "must be object",
              };
              if (vErrors === null) {
                vErrors = [err149];
              } else {
                vErrors.push(err149);
              }
              errors++;
            }
          }
          if (data.reason !== undefined) {
            let data48 = data.reason;
            if (typeof data48 === "string") {
              if (func5(data48) > 4000) {
                const err150 = {
                  instancePath: instancePath + "/reason",
                  schemaPath: "#/oneOf/4/properties/reason/maxLength",
                  keyword: "maxLength",
                  params: { limit: 4000 },
                  message: "must NOT have more than 4000 characters",
                };
                if (vErrors === null) {
                  vErrors = [err150];
                } else {
                  vErrors.push(err150);
                }
                errors++;
              }
              if (func5(data48) < 1) {
                const err151 = {
                  instancePath: instancePath + "/reason",
                  schemaPath: "#/oneOf/4/properties/reason/minLength",
                  keyword: "minLength",
                  params: { limit: 1 },
                  message: "must NOT have fewer than 1 characters",
                };
                if (vErrors === null) {
                  vErrors = [err151];
                } else {
                  vErrors.push(err151);
                }
                errors++;
              }
            } else {
              const err152 = {
                instancePath: instancePath + "/reason",
                schemaPath: "#/oneOf/4/properties/reason/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err152];
              } else {
                vErrors.push(err152);
              }
              errors++;
            }
          }
          if (data.follows !== undefined) {
            let data49 = data.follows;
            if (data49 && typeof data49 == "object" && !Array.isArray(data49)) {
              if (data49.entryId === undefined) {
                const err153 = {
                  instancePath: instancePath + "/follows",
                  schemaPath: "#/oneOf/4/properties/follows/required",
                  keyword: "required",
                  params: { missingProperty: "entryId" },
                  message: "must have required property '" + "entryId" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err153];
                } else {
                  vErrors.push(err153);
                }
                errors++;
              }
              if (data49.relation === undefined) {
                const err154 = {
                  instancePath: instancePath + "/follows",
                  schemaPath: "#/oneOf/4/properties/follows/required",
                  keyword: "required",
                  params: { missingProperty: "relation" },
                  message: "must have required property '" + "relation" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err154];
                } else {
                  vErrors.push(err154);
                }
                errors++;
              }
              for (const key13 in data49) {
                if (!(key13 === "entryId" || key13 === "relation")) {
                  const err155 = {
                    instancePath: instancePath + "/follows",
                    schemaPath: "#/oneOf/4/properties/follows/additionalProperties",
                    keyword: "additionalProperties",
                    params: { additionalProperty: key13 },
                    message: "must NOT have additional properties",
                  };
                  if (vErrors === null) {
                    vErrors = [err155];
                  } else {
                    vErrors.push(err155);
                  }
                  errors++;
                }
              }
              if (data49.entryId !== undefined) {
                let data50 = data49.entryId;
                if (typeof data50 === "string") {
                  if (!pattern4.test(data50)) {
                    const err156 = {
                      instancePath: instancePath + "/follows/entryId",
                      schemaPath: "urn:factory:common:Id:1/pattern",
                      keyword: "pattern",
                      params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                      message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                    };
                    if (vErrors === null) {
                      vErrors = [err156];
                    } else {
                      vErrors.push(err156);
                    }
                    errors++;
                  }
                } else {
                  const err157 = {
                    instancePath: instancePath + "/follows/entryId",
                    schemaPath: "urn:factory:common:Id:1/type",
                    keyword: "type",
                    params: { type: "string" },
                    message: "must be string",
                  };
                  if (vErrors === null) {
                    vErrors = [err157];
                  } else {
                    vErrors.push(err157);
                  }
                  errors++;
                }
              }
              if (data49.relation !== undefined) {
                let data51 = data49.relation;
                if (typeof data51 !== "string") {
                  const err158 = {
                    instancePath: instancePath + "/follows/relation",
                    schemaPath: "#/oneOf/4/properties/follows/properties/relation/type",
                    keyword: "type",
                    params: { type: "string" },
                    message: "must be string",
                  };
                  if (vErrors === null) {
                    vErrors = [err158];
                  } else {
                    vErrors.push(err158);
                  }
                  errors++;
                }
                if (!(data51 === "refutes" || data51 === "replaces")) {
                  const err159 = {
                    instancePath: instancePath + "/follows/relation",
                    schemaPath: "#/oneOf/4/properties/follows/properties/relation/enum",
                    keyword: "enum",
                    params: { allowedValues: schema101.oneOf[4].properties.follows.properties.relation.enum },
                    message: "must be equal to one of the allowed values",
                  };
                  if (vErrors === null) {
                    vErrors = [err159];
                  } else {
                    vErrors.push(err159);
                  }
                  errors++;
                }
              }
            } else {
              const err160 = {
                instancePath: instancePath + "/follows",
                schemaPath: "#/oneOf/4/properties/follows/type",
                keyword: "type",
                params: { type: "object" },
                message: "must be object",
              };
              if (vErrors === null) {
                vErrors = [err160];
              } else {
                vErrors.push(err160);
              }
              errors++;
            }
          }
          if (data.evidence !== undefined) {
            let data52 = data.evidence;
            if (Array.isArray(data52)) {
              if (data52.length > 20) {
                const err161 = {
                  instancePath: instancePath + "/evidence",
                  schemaPath: "#/oneOf/4/properties/evidence/maxItems",
                  keyword: "maxItems",
                  params: { limit: 20 },
                  message: "must NOT have more than 20 items",
                };
                if (vErrors === null) {
                  vErrors = [err161];
                } else {
                  vErrors.push(err161);
                }
                errors++;
              }
              const len5 = data52.length;
              for (let i5 = 0; i5 < len5; i5++) {
                if (
                  !validate71(data52[i5], {
                    instancePath: instancePath + "/evidence/" + i5,
                    parentData: data52,
                    parentDataProperty: i5,
                    rootData,
                    dynamicAnchors,
                  })
                ) {
                  vErrors = vErrors === null ? validate71.errors : vErrors.concat(validate71.errors);
                  errors = vErrors.length;
                }
              }
            } else {
              const err162 = {
                instancePath: instancePath + "/evidence",
                schemaPath: "#/oneOf/4/properties/evidence/type",
                keyword: "type",
                params: { type: "array" },
                message: "must be array",
              };
              if (vErrors === null) {
                vErrors = [err162];
              } else {
                vErrors.push(err162);
              }
              errors++;
            }
          }
          if (data.clientCallId !== undefined) {
            let data54 = data.clientCallId;
            if (typeof data54 === "string") {
              if (!pattern4.test(data54)) {
                const err163 = {
                  instancePath: instancePath + "/clientCallId",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err163];
                } else {
                  vErrors.push(err163);
                }
                errors++;
              }
            } else {
              const err164 = {
                instancePath: instancePath + "/clientCallId",
                schemaPath: "urn:factory:common:Id:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err164];
              } else {
                vErrors.push(err164);
              }
              errors++;
            }
          }
        } else {
          const err165 = {
            instancePath,
            schemaPath: "#/oneOf/4/type",
            keyword: "type",
            params: { type: "object" },
            message: "must be object",
          };
          if (vErrors === null) {
            vErrors = [err165];
          } else {
            vErrors.push(err165);
          }
          errors++;
        }
        if (props2 !== true) {
          props2 = true;
        }
      } else {
        const err166 = {
          instancePath,
          schemaPath: "#/discriminator",
          keyword: "discriminator",
          params: { error: "mapping", tag: "variant", tagValue: tag0 },
          message: 'value of tag "variant" must be in oneOf',
        };
        if (vErrors === null) {
          vErrors = [err166];
        } else {
          vErrors.push(err166);
        }
        errors++;
      }
    } else {
      const err167 = {
        instancePath,
        schemaPath: "#/discriminator",
        keyword: "discriminator",
        params: { error: "tag", tag: "variant", tagValue: tag0 },
        message: 'tag "variant" must be string',
      };
      if (vErrors === null) {
        vErrors = [err167];
      } else {
        vErrors.push(err167);
      }
      errors++;
    }
  } else {
    const err168 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "object" },
      message: "must be object",
    };
    if (vErrors === null) {
      vErrors = [err168];
    } else {
      vErrors.push(err168);
    }
    errors++;
  }
  validate69.errors = vErrors;
  evaluated0.props = props2;
  return errors === 0;
}
validate69.evaluated = { dynamicProps: true, dynamicItems: false };
export const validateRecordEvidenceItem = validate71;
export const validateStagedReportReceipt = validate83;
const schema116 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:tools:StagedReportReceipt:1",
  title: "StagedReportReceipt",
  description:
    "The receipt for a staged check-in report: one report per trigger and revision, staged under the turn's request identity and published only by the turn's commit.",
  type: "object",
  additionalProperties: false,
  required: ["requestIdentity", "triggerId", "revision", "disposition"],
  properties: {
    requestIdentity: { $ref: "urn:factory:common:RequestIdentity:1" },
    triggerId: { $ref: "urn:factory:common:Id:1" },
    revision: { type: "integer", minimum: 0, maximum: 9007199254740991 },
    disposition: { const: "staged" },
  },
};
const schema117 = {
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
const schema118 = {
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
const schema120 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:AssignmentId:1",
  title: "AssignmentId",
  description: "An assignment of a work item to an agent (kernel AssignmentId).",
  type: "string",
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
  "x-factory-brand": "AssignmentId",
};
const schema121 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:TurnSeq:1",
  title: "TurnSeq",
  description: "The sequence number of a logical turn within its assignment (kernel TurnSeq).",
  type: "integer",
  minimum: 0,
  maximum: 9007199254740991,
  "x-factory-brand": "TurnSeq",
};
function validate85(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:common:LogicalTurn:1" */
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
  validate85.errors = vErrors;
  return errors === 0;
}
validate85.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
function validate84(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:common:RequestIdentity:1" */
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
        !validate85(data.logicalTurn, {
          instancePath: instancePath + "/logicalTurn",
          parentData: data,
          parentDataProperty: "logicalTurn",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate85.errors : vErrors.concat(validate85.errors);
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
  validate84.errors = vErrors;
  return errors === 0;
}
validate84.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
function validate83(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:tools:StagedReportReceipt:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate83.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (data && typeof data == "object" && !Array.isArray(data)) {
    if (data.requestIdentity === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "requestIdentity" },
        message: "must have required property '" + "requestIdentity" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.triggerId === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "triggerId" },
        message: "must have required property '" + "triggerId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.revision === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "revision" },
        message: "must have required property '" + "revision" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.disposition === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "disposition" },
        message: "must have required property '" + "disposition" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "requestIdentity" || key0 === "triggerId" || key0 === "revision" || key0 === "disposition")) {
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
    if (data.requestIdentity !== undefined) {
      if (
        !validate84(data.requestIdentity, {
          instancePath: instancePath + "/requestIdentity",
          parentData: data,
          parentDataProperty: "requestIdentity",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate84.errors : vErrors.concat(validate84.errors);
        errors = vErrors.length;
      }
    }
    if (data.triggerId !== undefined) {
      let data1 = data.triggerId;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
          const err5 = {
            instancePath: instancePath + "/triggerId",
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
          instancePath: instancePath + "/triggerId",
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
      if (!(typeof data2 == "number" && !(data2 % 1) && !isNaN(data2) && isFinite(data2))) {
        const err7 = {
          instancePath: instancePath + "/revision",
          schemaPath: "#/properties/revision/type",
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
            instancePath: instancePath + "/revision",
            schemaPath: "#/properties/revision/maximum",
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
        if (data2 < 0 || isNaN(data2)) {
          const err9 = {
            instancePath: instancePath + "/revision",
            schemaPath: "#/properties/revision/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 0 },
            message: "must be >= 0",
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
    if (data.disposition !== undefined) {
      if ("staged" !== data.disposition) {
        const err10 = {
          instancePath: instancePath + "/disposition",
          schemaPath: "#/properties/disposition/const",
          keyword: "const",
          params: { allowedValue: "staged" },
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
  validate83.errors = vErrors;
  return errors === 0;
}
validate83.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateToolCatalogueEntry = validate88;
const schema123 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:tools:ToolCatalogueEntry:1",
  title: "ToolCatalogueEntry",
  description:
    "One MCP tool as the catalogue declares it. Idempotency letters: R repeatable read, T turn-staged under a request identity, C scoped command and receipt, O logical operation key and step receipts, H host-allocated evidence identity and digest. Label letters: L inherited labels, D presentation check on stored data, F final destination rendering, reach check and approval. outageSafe admits the tool while the policy store is unreachable, so it requires a name on the closed outage list (record_evidence alone in this major), local reach only, no approval or rendering (no F), no stored content (no D), no staging, command or operation (only R or H) and no effect class, for a run audience (rule tool-outage-safe). A run tool is for runs alone, and a human or administrator tool is for humans alone (rule tool-audience); lease_force_release keeps the human audience and resource_register the administrator audience (rule tool-privileged).",
  type: "object",
  additionalProperties: false,
  required: [
    "name",
    "version",
    "inputSchemaId",
    "outputSchemaId",
    "owner",
    "requiredScope",
    "actors",
    "audience",
    "idempotency",
    "labels",
    "reach",
    "effects",
    "failures",
    "outageSafe",
  ],
  properties: {
    name: { type: "string", pattern: "^[a-z][a-z0-9_]{0,63}$" },
    version: { type: "string", pattern: "^(0|[1-9][0-9]{0,5})\\.(0|[1-9][0-9]{0,5})\\.(0|[1-9][0-9]{0,5})$" },
    inputSchemaId: { type: "string", pattern: "^urn:factory:[a-z][a-z0-9-]*:[A-Z][A-Za-z0-9]*:[1-9][0-9]*$" },
    outputSchemaId: { type: "string", pattern: "^urn:factory:[a-z][a-z0-9-]*:[A-Z][A-Za-z0-9]*:[1-9][0-9]*$" },
    owner: { type: "string", pattern: "^[a-z][a-z0-9-]{0,63}$" },
    requiredScope: { type: "string", pattern: "^[a-z][a-z0-9_]{0,63}(\\.[a-z][a-z0-9_]{0,63}){1,3}$" },
    actors: {
      type: "array",
      minItems: 1,
      uniqueItems: true,
      "x-factory-set": true,
      items: { type: "string", enum: ["human", "client", "run", "connector", "service", "instance"] },
    },
    audience: { type: "string", enum: ["run", "human", "administrator"] },
    idempotency: {
      type: "array",
      minItems: 1,
      uniqueItems: true,
      "x-factory-set": true,
      items: { type: "string", enum: ["R", "T", "C", "O", "H"] },
    },
    labels: {
      type: "array",
      uniqueItems: true,
      "x-factory-set": true,
      items: { type: "string", enum: ["L", "D", "F"] },
    },
    reach: {
      type: "array",
      minItems: 1,
      uniqueItems: true,
      "x-factory-set": true,
      items: { type: "string", enum: ["local", "project_inert", "project_active", "outside"] },
    },
    effects: {
      type: "array",
      uniqueItems: true,
      "x-factory-set": true,
      items: { type: "string", pattern: "^[a-z][a-z0-9_]{0,63}$" },
    },
    failures: {
      type: "array",
      uniqueItems: true,
      "x-factory-set": true,
      items: { $ref: "urn:factory:common:ProblemCode:1" },
    },
    outageSafe: { type: "boolean" },
  },
};
const schema124 = {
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
  ],
};
const pattern85 = new RegExp("^(0|[1-9][0-9]{0,5})\\.(0|[1-9][0-9]{0,5})\\.(0|[1-9][0-9]{0,5})$", "u");
const pattern88 = new RegExp("^[a-z][a-z0-9-]{0,63}$", "u");
const pattern89 = new RegExp("^[a-z][a-z0-9_]{0,63}(\\.[a-z][a-z0-9_]{0,63}){1,3}$", "u");
function validate88(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:tools:ToolCatalogueEntry:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate88.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (data && typeof data == "object" && !Array.isArray(data)) {
    if (data.name === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "name" },
        message: "must have required property '" + "name" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.version === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "version" },
        message: "must have required property '" + "version" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.inputSchemaId === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "inputSchemaId" },
        message: "must have required property '" + "inputSchemaId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.outputSchemaId === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "outputSchemaId" },
        message: "must have required property '" + "outputSchemaId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.owner === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "owner" },
        message: "must have required property '" + "owner" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.requiredScope === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "requiredScope" },
        message: "must have required property '" + "requiredScope" + "'",
      };
      if (vErrors === null) {
        vErrors = [err5];
      } else {
        vErrors.push(err5);
      }
      errors++;
    }
    if (data.actors === undefined) {
      const err6 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "actors" },
        message: "must have required property '" + "actors" + "'",
      };
      if (vErrors === null) {
        vErrors = [err6];
      } else {
        vErrors.push(err6);
      }
      errors++;
    }
    if (data.audience === undefined) {
      const err7 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "audience" },
        message: "must have required property '" + "audience" + "'",
      };
      if (vErrors === null) {
        vErrors = [err7];
      } else {
        vErrors.push(err7);
      }
      errors++;
    }
    if (data.idempotency === undefined) {
      const err8 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "idempotency" },
        message: "must have required property '" + "idempotency" + "'",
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
    if (data.reach === undefined) {
      const err10 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "reach" },
        message: "must have required property '" + "reach" + "'",
      };
      if (vErrors === null) {
        vErrors = [err10];
      } else {
        vErrors.push(err10);
      }
      errors++;
    }
    if (data.effects === undefined) {
      const err11 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "effects" },
        message: "must have required property '" + "effects" + "'",
      };
      if (vErrors === null) {
        vErrors = [err11];
      } else {
        vErrors.push(err11);
      }
      errors++;
    }
    if (data.failures === undefined) {
      const err12 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "failures" },
        message: "must have required property '" + "failures" + "'",
      };
      if (vErrors === null) {
        vErrors = [err12];
      } else {
        vErrors.push(err12);
      }
      errors++;
    }
    if (data.outageSafe === undefined) {
      const err13 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "outageSafe" },
        message: "must have required property '" + "outageSafe" + "'",
      };
      if (vErrors === null) {
        vErrors = [err13];
      } else {
        vErrors.push(err13);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!func1.call(schema123.properties, key0)) {
        const err14 = {
          instancePath,
          schemaPath: "#/additionalProperties",
          keyword: "additionalProperties",
          params: { additionalProperty: key0 },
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
    if (data.name !== undefined) {
      let data0 = data.name;
      if (typeof data0 === "string") {
        if (!pattern6.test(data0)) {
          const err15 = {
            instancePath: instancePath + "/name",
            schemaPath: "#/properties/name/pattern",
            keyword: "pattern",
            params: { pattern: "^[a-z][a-z0-9_]{0,63}$" },
            message: 'must match pattern "' + "^[a-z][a-z0-9_]{0,63}$" + '"',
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
          instancePath: instancePath + "/name",
          schemaPath: "#/properties/name/type",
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
    if (data.version !== undefined) {
      let data1 = data.version;
      if (typeof data1 === "string") {
        if (!pattern85.test(data1)) {
          const err17 = {
            instancePath: instancePath + "/version",
            schemaPath: "#/properties/version/pattern",
            keyword: "pattern",
            params: { pattern: "^(0|[1-9][0-9]{0,5})\\.(0|[1-9][0-9]{0,5})\\.(0|[1-9][0-9]{0,5})$" },
            message: 'must match pattern "' + "^(0|[1-9][0-9]{0,5})\\.(0|[1-9][0-9]{0,5})\\.(0|[1-9][0-9]{0,5})$" + '"',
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
          instancePath: instancePath + "/version",
          schemaPath: "#/properties/version/type",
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
    if (data.inputSchemaId !== undefined) {
      let data2 = data.inputSchemaId;
      if (typeof data2 === "string") {
        if (!pattern10.test(data2)) {
          const err19 = {
            instancePath: instancePath + "/inputSchemaId",
            schemaPath: "#/properties/inputSchemaId/pattern",
            keyword: "pattern",
            params: { pattern: "^urn:factory:[a-z][a-z0-9-]*:[A-Z][A-Za-z0-9]*:[1-9][0-9]*$" },
            message: 'must match pattern "' + "^urn:factory:[a-z][a-z0-9-]*:[A-Z][A-Za-z0-9]*:[1-9][0-9]*$" + '"',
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
          instancePath: instancePath + "/inputSchemaId",
          schemaPath: "#/properties/inputSchemaId/type",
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
    if (data.outputSchemaId !== undefined) {
      let data3 = data.outputSchemaId;
      if (typeof data3 === "string") {
        if (!pattern10.test(data3)) {
          const err21 = {
            instancePath: instancePath + "/outputSchemaId",
            schemaPath: "#/properties/outputSchemaId/pattern",
            keyword: "pattern",
            params: { pattern: "^urn:factory:[a-z][a-z0-9-]*:[A-Z][A-Za-z0-9]*:[1-9][0-9]*$" },
            message: 'must match pattern "' + "^urn:factory:[a-z][a-z0-9-]*:[A-Z][A-Za-z0-9]*:[1-9][0-9]*$" + '"',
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
          instancePath: instancePath + "/outputSchemaId",
          schemaPath: "#/properties/outputSchemaId/type",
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
    if (data.owner !== undefined) {
      let data4 = data.owner;
      if (typeof data4 === "string") {
        if (!pattern88.test(data4)) {
          const err23 = {
            instancePath: instancePath + "/owner",
            schemaPath: "#/properties/owner/pattern",
            keyword: "pattern",
            params: { pattern: "^[a-z][a-z0-9-]{0,63}$" },
            message: 'must match pattern "' + "^[a-z][a-z0-9-]{0,63}$" + '"',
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
          instancePath: instancePath + "/owner",
          schemaPath: "#/properties/owner/type",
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
    if (data.requiredScope !== undefined) {
      let data5 = data.requiredScope;
      if (typeof data5 === "string") {
        if (!pattern89.test(data5)) {
          const err25 = {
            instancePath: instancePath + "/requiredScope",
            schemaPath: "#/properties/requiredScope/pattern",
            keyword: "pattern",
            params: { pattern: "^[a-z][a-z0-9_]{0,63}(\\.[a-z][a-z0-9_]{0,63}){1,3}$" },
            message: 'must match pattern "' + "^[a-z][a-z0-9_]{0,63}(\\.[a-z][a-z0-9_]{0,63}){1,3}$" + '"',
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
          instancePath: instancePath + "/requiredScope",
          schemaPath: "#/properties/requiredScope/type",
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
    if (data.actors !== undefined) {
      let data6 = data.actors;
      if (Array.isArray(data6)) {
        if (data6.length < 1) {
          const err27 = {
            instancePath: instancePath + "/actors",
            schemaPath: "#/properties/actors/minItems",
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
        const len0 = data6.length;
        for (let i0 = 0; i0 < len0; i0++) {
          let data7 = data6[i0];
          if (typeof data7 !== "string") {
            const err28 = {
              instancePath: instancePath + "/actors/" + i0,
              schemaPath: "#/properties/actors/items/type",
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
              data7 === "human" ||
              data7 === "client" ||
              data7 === "run" ||
              data7 === "connector" ||
              data7 === "service" ||
              data7 === "instance"
            )
          ) {
            const err29 = {
              instancePath: instancePath + "/actors/" + i0,
              schemaPath: "#/properties/actors/items/enum",
              keyword: "enum",
              params: { allowedValues: schema123.properties.actors.items.enum },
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
        let i1 = data6.length;
        let j0;
        if (i1 > 1) {
          const indices0 = {};
          for (; i1--; ) {
            let item0 = data6[i1];
            if (typeof item0 !== "string") {
              continue;
            }
            if (typeof indices0[item0] == "number") {
              j0 = indices0[item0];
              const err30 = {
                instancePath: instancePath + "/actors",
                schemaPath: "#/properties/actors/uniqueItems",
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
              break;
            }
            indices0[item0] = i1;
          }
        }
      } else {
        const err31 = {
          instancePath: instancePath + "/actors",
          schemaPath: "#/properties/actors/type",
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
    if (data.audience !== undefined) {
      let data8 = data.audience;
      if (typeof data8 !== "string") {
        const err32 = {
          instancePath: instancePath + "/audience",
          schemaPath: "#/properties/audience/type",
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
      if (!(data8 === "run" || data8 === "human" || data8 === "administrator")) {
        const err33 = {
          instancePath: instancePath + "/audience",
          schemaPath: "#/properties/audience/enum",
          keyword: "enum",
          params: { allowedValues: schema123.properties.audience.enum },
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
    if (data.idempotency !== undefined) {
      let data9 = data.idempotency;
      if (Array.isArray(data9)) {
        if (data9.length < 1) {
          const err34 = {
            instancePath: instancePath + "/idempotency",
            schemaPath: "#/properties/idempotency/minItems",
            keyword: "minItems",
            params: { limit: 1 },
            message: "must NOT have fewer than 1 items",
          };
          if (vErrors === null) {
            vErrors = [err34];
          } else {
            vErrors.push(err34);
          }
          errors++;
        }
        const len1 = data9.length;
        for (let i2 = 0; i2 < len1; i2++) {
          let data10 = data9[i2];
          if (typeof data10 !== "string") {
            const err35 = {
              instancePath: instancePath + "/idempotency/" + i2,
              schemaPath: "#/properties/idempotency/items/type",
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
          if (!(data10 === "R" || data10 === "T" || data10 === "C" || data10 === "O" || data10 === "H")) {
            const err36 = {
              instancePath: instancePath + "/idempotency/" + i2,
              schemaPath: "#/properties/idempotency/items/enum",
              keyword: "enum",
              params: { allowedValues: schema123.properties.idempotency.items.enum },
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
        let i3 = data9.length;
        let j1;
        if (i3 > 1) {
          const indices1 = {};
          for (; i3--; ) {
            let item1 = data9[i3];
            if (typeof item1 !== "string") {
              continue;
            }
            if (typeof indices1[item1] == "number") {
              j1 = indices1[item1];
              const err37 = {
                instancePath: instancePath + "/idempotency",
                schemaPath: "#/properties/idempotency/uniqueItems",
                keyword: "uniqueItems",
                params: { i: i3, j: j1 },
                message: "must NOT have duplicate items (items ## " + j1 + " and " + i3 + " are identical)",
              };
              if (vErrors === null) {
                vErrors = [err37];
              } else {
                vErrors.push(err37);
              }
              errors++;
              break;
            }
            indices1[item1] = i3;
          }
        }
      } else {
        const err38 = {
          instancePath: instancePath + "/idempotency",
          schemaPath: "#/properties/idempotency/type",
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
    if (data.labels !== undefined) {
      let data11 = data.labels;
      if (Array.isArray(data11)) {
        const len2 = data11.length;
        for (let i4 = 0; i4 < len2; i4++) {
          let data12 = data11[i4];
          if (typeof data12 !== "string") {
            const err39 = {
              instancePath: instancePath + "/labels/" + i4,
              schemaPath: "#/properties/labels/items/type",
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
          if (!(data12 === "L" || data12 === "D" || data12 === "F")) {
            const err40 = {
              instancePath: instancePath + "/labels/" + i4,
              schemaPath: "#/properties/labels/items/enum",
              keyword: "enum",
              params: { allowedValues: schema123.properties.labels.items.enum },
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
        let i5 = data11.length;
        let j2;
        if (i5 > 1) {
          const indices2 = {};
          for (; i5--; ) {
            let item2 = data11[i5];
            if (typeof item2 !== "string") {
              continue;
            }
            if (typeof indices2[item2] == "number") {
              j2 = indices2[item2];
              const err41 = {
                instancePath: instancePath + "/labels",
                schemaPath: "#/properties/labels/uniqueItems",
                keyword: "uniqueItems",
                params: { i: i5, j: j2 },
                message: "must NOT have duplicate items (items ## " + j2 + " and " + i5 + " are identical)",
              };
              if (vErrors === null) {
                vErrors = [err41];
              } else {
                vErrors.push(err41);
              }
              errors++;
              break;
            }
            indices2[item2] = i5;
          }
        }
      } else {
        const err42 = {
          instancePath: instancePath + "/labels",
          schemaPath: "#/properties/labels/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err42];
        } else {
          vErrors.push(err42);
        }
        errors++;
      }
    }
    if (data.reach !== undefined) {
      let data13 = data.reach;
      if (Array.isArray(data13)) {
        if (data13.length < 1) {
          const err43 = {
            instancePath: instancePath + "/reach",
            schemaPath: "#/properties/reach/minItems",
            keyword: "minItems",
            params: { limit: 1 },
            message: "must NOT have fewer than 1 items",
          };
          if (vErrors === null) {
            vErrors = [err43];
          } else {
            vErrors.push(err43);
          }
          errors++;
        }
        const len3 = data13.length;
        for (let i6 = 0; i6 < len3; i6++) {
          let data14 = data13[i6];
          if (typeof data14 !== "string") {
            const err44 = {
              instancePath: instancePath + "/reach/" + i6,
              schemaPath: "#/properties/reach/items/type",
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
          if (
            !(data14 === "local" || data14 === "project_inert" || data14 === "project_active" || data14 === "outside")
          ) {
            const err45 = {
              instancePath: instancePath + "/reach/" + i6,
              schemaPath: "#/properties/reach/items/enum",
              keyword: "enum",
              params: { allowedValues: schema123.properties.reach.items.enum },
              message: "must be equal to one of the allowed values",
            };
            if (vErrors === null) {
              vErrors = [err45];
            } else {
              vErrors.push(err45);
            }
            errors++;
          }
        }
        let i7 = data13.length;
        let j3;
        if (i7 > 1) {
          const indices3 = {};
          for (; i7--; ) {
            let item3 = data13[i7];
            if (typeof item3 !== "string") {
              continue;
            }
            if (typeof indices3[item3] == "number") {
              j3 = indices3[item3];
              const err46 = {
                instancePath: instancePath + "/reach",
                schemaPath: "#/properties/reach/uniqueItems",
                keyword: "uniqueItems",
                params: { i: i7, j: j3 },
                message: "must NOT have duplicate items (items ## " + j3 + " and " + i7 + " are identical)",
              };
              if (vErrors === null) {
                vErrors = [err46];
              } else {
                vErrors.push(err46);
              }
              errors++;
              break;
            }
            indices3[item3] = i7;
          }
        }
      } else {
        const err47 = {
          instancePath: instancePath + "/reach",
          schemaPath: "#/properties/reach/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err47];
        } else {
          vErrors.push(err47);
        }
        errors++;
      }
    }
    if (data.effects !== undefined) {
      let data15 = data.effects;
      if (Array.isArray(data15)) {
        const len4 = data15.length;
        for (let i8 = 0; i8 < len4; i8++) {
          let data16 = data15[i8];
          if (typeof data16 === "string") {
            if (!pattern6.test(data16)) {
              const err48 = {
                instancePath: instancePath + "/effects/" + i8,
                schemaPath: "#/properties/effects/items/pattern",
                keyword: "pattern",
                params: { pattern: "^[a-z][a-z0-9_]{0,63}$" },
                message: 'must match pattern "' + "^[a-z][a-z0-9_]{0,63}$" + '"',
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
              instancePath: instancePath + "/effects/" + i8,
              schemaPath: "#/properties/effects/items/type",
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
        let i9 = data15.length;
        let j4;
        if (i9 > 1) {
          const indices4 = {};
          for (; i9--; ) {
            let item4 = data15[i9];
            if (typeof item4 !== "string") {
              continue;
            }
            if (typeof indices4[item4] == "number") {
              j4 = indices4[item4];
              const err50 = {
                instancePath: instancePath + "/effects",
                schemaPath: "#/properties/effects/uniqueItems",
                keyword: "uniqueItems",
                params: { i: i9, j: j4 },
                message: "must NOT have duplicate items (items ## " + j4 + " and " + i9 + " are identical)",
              };
              if (vErrors === null) {
                vErrors = [err50];
              } else {
                vErrors.push(err50);
              }
              errors++;
              break;
            }
            indices4[item4] = i9;
          }
        }
      } else {
        const err51 = {
          instancePath: instancePath + "/effects",
          schemaPath: "#/properties/effects/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err51];
        } else {
          vErrors.push(err51);
        }
        errors++;
      }
    }
    if (data.failures !== undefined) {
      let data17 = data.failures;
      if (Array.isArray(data17)) {
        const len5 = data17.length;
        for (let i10 = 0; i10 < len5; i10++) {
          let data18 = data17[i10];
          if (typeof data18 !== "string") {
            const err52 = {
              instancePath: instancePath + "/failures/" + i10,
              schemaPath: "urn:factory:common:ProblemCode:1/type",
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
          if (
            !(
              data18 === "unauthenticated" ||
              data18 === "invalid_request" ||
              data18 === "IDEMPOTENCY_CONFLICT" ||
              data18 === "stale_revision" ||
              data18 === "attempt_superseded" ||
              data18 === "access_denied" ||
              data18 === "project_required" ||
              data18 === "unroutable" ||
              data18 === "client_too_old" ||
              data18 === "unsupported_version" ||
              data18 === "cursor_expired" ||
              data18 === "transcript_expired" ||
              data18 === "MIGRATION_REQUIRED" ||
              data18 === "runtime_revoked" ||
              data18 === "AUTH_ISOLATION_UNSUPPORTED" ||
              data18 === "quarantined" ||
              data18 === "redacted" ||
              data18 === "POLICY_STORE_UNAVAILABLE" ||
              data18 === "FORBIDDEN_AGENT_CONFIG_WRITE" ||
              data18 === "INVARIANT_FLOOR_VIOLATION" ||
              data18 === "PRIVILEGED_KEY_UNCITED" ||
              data18 === "SETTINGS_VALIDATION_FAILED" ||
              data18 === "EMPTY_ACTIVE_BINDING"
            )
          ) {
            const err53 = {
              instancePath: instancePath + "/failures/" + i10,
              schemaPath: "urn:factory:common:ProblemCode:1/enum",
              keyword: "enum",
              params: { allowedValues: schema124.enum },
              message: "must be equal to one of the allowed values",
            };
            if (vErrors === null) {
              vErrors = [err53];
            } else {
              vErrors.push(err53);
            }
            errors++;
          }
        }
        let i11 = data17.length;
        let j5;
        if (i11 > 1) {
          outer0: for (; i11--; ) {
            for (j5 = i11; j5--; ) {
              if (func0(data17[i11], data17[j5])) {
                const err54 = {
                  instancePath: instancePath + "/failures",
                  schemaPath: "#/properties/failures/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i11, j: j5 },
                  message: "must NOT have duplicate items (items ## " + j5 + " and " + i11 + " are identical)",
                };
                if (vErrors === null) {
                  vErrors = [err54];
                } else {
                  vErrors.push(err54);
                }
                errors++;
                break outer0;
              }
            }
          }
        }
      } else {
        const err55 = {
          instancePath: instancePath + "/failures",
          schemaPath: "#/properties/failures/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err55];
        } else {
          vErrors.push(err55);
        }
        errors++;
      }
    }
    if (data.outageSafe !== undefined) {
      if (typeof data.outageSafe !== "boolean") {
        const err56 = {
          instancePath: instancePath + "/outageSafe",
          schemaPath: "#/properties/outageSafe/type",
          keyword: "type",
          params: { type: "boolean" },
          message: "must be boolean",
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
      instancePath,
      schemaPath: "#/type",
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
  validate88.errors = vErrors;
  return errors === 0;
}
validate88.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
