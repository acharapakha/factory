import * as req0__ns from "ajv/dist/runtime/equal.js";

const req0 = typeof req0__ns.default === "function" ? req0__ns : (req0__ns.default ?? req0__ns);

import * as req1__ns from "ajv/dist/runtime/ucs2length.js";

const req1 = typeof req1__ns.default === "function" ? req1__ns : (req1__ns.default ?? req1__ns);

import * as req2__ns from "../../src/formats.ts";

const req2 = typeof req2__ns.default === "function" ? req2__ns : (req2__ns.default ?? req2__ns);
("use strict");
export const validateAnswerSuggestion = validate20;
const schema31 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:work:AnswerSuggestion:1",
  title: "AnswerSuggestion",
  description: "Answer a numbered suggestion from the sealed retro report.",
  type: "object",
  additionalProperties: false,
  required: ["number", "resultDigest", "choice"],
  properties: {
    number: { type: "integer", minimum: 1, maximum: 3 },
    resultDigest: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "canonical" },
    choice: { type: "string", enum: ["accept", "decline"] },
  },
};
const schema32 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:Digest:1",
  title: "Digest",
  description:
    'A SHA-256 digest: "sha256:" and 64 lowercase hex digits, over the RFC 8785 canonical JSON of a value or over raw bytes. A field that holds one says which with x-factory-digest.',
  type: "string",
  pattern: "^sha256:[0-9a-f]{64}$",
};
const pattern4 = new RegExp("^sha256:[0-9a-f]{64}$", "u");
function validate20(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:work:AnswerSuggestion:1" */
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
    if (data.number === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "number" },
        message: "must have required property '" + "number" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.resultDigest === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "resultDigest" },
        message: "must have required property '" + "resultDigest" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.choice === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "choice" },
        message: "must have required property '" + "choice" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "number" || key0 === "resultDigest" || key0 === "choice")) {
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
    if (data.number !== undefined) {
      let data0 = data.number;
      if (!(typeof data0 == "number" && !(data0 % 1) && !isNaN(data0) && isFinite(data0))) {
        const err4 = {
          instancePath: instancePath + "/number",
          schemaPath: "#/properties/number/type",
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
        if (data0 > 3 || isNaN(data0)) {
          const err5 = {
            instancePath: instancePath + "/number",
            schemaPath: "#/properties/number/maximum",
            keyword: "maximum",
            params: { comparison: "<=", limit: 3 },
            message: "must be <= 3",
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
            instancePath: instancePath + "/number",
            schemaPath: "#/properties/number/minimum",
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
    if (data.resultDigest !== undefined) {
      let data1 = data.resultDigest;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
          const err7 = {
            instancePath: instancePath + "/resultDigest",
            schemaPath: "urn:factory:common:Digest:1/pattern",
            keyword: "pattern",
            params: { pattern: "^sha256:[0-9a-f]{64}$" },
            message: 'must match pattern "' + "^sha256:[0-9a-f]{64}$" + '"',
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
          instancePath: instancePath + "/resultDigest",
          schemaPath: "urn:factory:common:Digest:1/type",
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
    if (data.choice !== undefined) {
      let data2 = data.choice;
      if (typeof data2 !== "string") {
        const err9 = {
          instancePath: instancePath + "/choice",
          schemaPath: "#/properties/choice/type",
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
      if (!(data2 === "accept" || data2 === "decline")) {
        const err10 = {
          instancePath: instancePath + "/choice",
          schemaPath: "#/properties/choice/enum",
          keyword: "enum",
          params: { allowedValues: schema31.properties.choice.enum },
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
  validate20.errors = vErrors;
  return errors === 0;
}
validate20.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateArchitectureOutcome = validate21;
const schema33 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:work:ArchitectureOutcome:1",
  title: "ArchitectureOutcome",
  description:
    "The durable final artifact of an architecture item, which preserves the actual disagreement: the quorum with every dissent, the owner's cited decision, and a complete manifest of the records it rests on. A quorum with dissent is never unanimous, and a result that is not unanimous records its dissent; each dissent is by a quorum member about a listed candidate and listed scenarios, once per member and candidate; mixedProvider says whether the provider set has more than one provider (rule quorum-consistent in src/rules-work.ts).",
  type: "object",
  additionalProperties: false,
  required: [
    "outcomeId",
    "itemId",
    "revision",
    "framingRef",
    "scenarioRefs",
    "candidateRefs",
    "phaseCheckpoints",
    "quorum",
    "comparisonRef",
    "ownerDecision",
    "designRefs",
    "diagramSourceRefs",
    "ledgerRefs",
    "decisionRefs",
    "adrVersions",
    "contractVersions",
    "validationEvidenceRefs",
    "knowledgeRefs",
    "manifestDigest",
  ],
  properties: {
    outcomeId: { $ref: "urn:factory:common:Id:1" },
    itemId: { $ref: "urn:factory:common:ItemId:1" },
    revision: { $ref: "urn:factory:common:Id:1" },
    framingRef: { $ref: "urn:factory:common:Id:1" },
    scenarioRefs: {
      type: "array",
      items: { $ref: "urn:factory:common:Id:1" },
      uniqueItems: true,
      "x-factory-set": true,
    },
    candidateRefs: {
      type: "array",
      minItems: 1,
      items: { $ref: "urn:factory:common:Id:1" },
      uniqueItems: true,
      "x-factory-set": true,
    },
    phaseCheckpoints: { type: "array", items: { $ref: "urn:factory:common:Id:1" }, uniqueItems: true },
    quorum: {
      type: "object",
      additionalProperties: false,
      required: [
        "strategy",
        "memberRefs",
        "providerSet",
        "mixedProvider",
        "ballotSetRef",
        "aggregateResult",
        "dissent",
      ],
      properties: {
        strategy: { type: "string", pattern: "^[a-z][a-z0-9_]{0,63}$" },
        memberRefs: {
          type: "array",
          minItems: 1,
          items: { $ref: "urn:factory:common:Id:1" },
          uniqueItems: true,
          "x-factory-set": true,
        },
        providerSet: {
          type: "array",
          minItems: 1,
          items: { $ref: "urn:factory:common:Id:1" },
          uniqueItems: true,
          "x-factory-set": true,
        },
        mixedProvider: { type: "boolean" },
        ballotSetRef: { $ref: "urn:factory:common:Id:1" },
        aggregateResult: { type: "string", enum: ["unanimous", "majority", "split"] },
        dissent: { type: "array", items: { $ref: "urn:factory:work:Dissent:1" } },
      },
    },
    comparisonRef: { $ref: "urn:factory:common:Id:1" },
    ownerDecision: {
      type: "object",
      additionalProperties: false,
      required: ["citationRef", "selectedParts", "rationaleRef"],
      properties: {
        citationRef: { $ref: "urn:factory:common:Id:1" },
        selectedParts: {
          type: "array",
          minItems: 1,
          items: { $ref: "urn:factory:common:Id:1" },
          uniqueItems: true,
          "x-factory-set": true,
        },
        rationaleRef: { $ref: "urn:factory:common:Id:1" },
      },
    },
    designRefs: { type: "array", items: { $ref: "urn:factory:common:Id:1" }, uniqueItems: true, "x-factory-set": true },
    diagramSourceRefs: {
      type: "array",
      items: { $ref: "urn:factory:common:Id:1" },
      uniqueItems: true,
      "x-factory-set": true,
    },
    ledgerRefs: { type: "array", items: { $ref: "urn:factory:common:Id:1" }, uniqueItems: true, "x-factory-set": true },
    decisionRefs: {
      type: "array",
      items: { $ref: "urn:factory:common:Id:1" },
      uniqueItems: true,
      "x-factory-set": true,
    },
    adrVersions: {
      type: "array",
      items: { $ref: "urn:factory:common:Id:1" },
      uniqueItems: true,
      "x-factory-set": true,
    },
    contractVersions: {
      type: "array",
      items: { $ref: "urn:factory:common:Id:1" },
      uniqueItems: true,
      "x-factory-set": true,
    },
    validationEvidenceRefs: {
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
    planningHandoffRef: { $ref: "urn:factory:common:Id:1" },
    manifestDigest: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "canonical" },
  },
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
  $id: "urn:factory:common:ItemId:1",
  title: "ItemId",
  description: "A work item (kernel ItemId).",
  type: "string",
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
  "x-factory-brand": "ItemId",
};
const func1 = Object.prototype.hasOwnProperty;
const func0 = req0.default;
const pattern5 = new RegExp("^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$", "u");
const pattern12 = new RegExp("^[a-z][a-z0-9_]{0,63}$", "u");
const schema44 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:work:Dissent:1",
  title: "Dissent",
  description:
    "One quorum member's recorded disagreement, kept in the final artifact with how it was treated. The disposition is closed.",
  type: "object",
  additionalProperties: false,
  required: ["memberRef", "scenarioRefs", "positionRef", "strongestArgumentRef", "disposition"],
  properties: {
    memberRef: { $ref: "urn:factory:common:Id:1" },
    candidateRef: { $ref: "urn:factory:common:Id:1" },
    scenarioRefs: {
      type: "array",
      items: { $ref: "urn:factory:common:Id:1" },
      uniqueItems: true,
      "x-factory-set": true,
    },
    positionRef: { $ref: "urn:factory:common:Id:1" },
    strongestArgumentRef: { $ref: "urn:factory:common:Id:1" },
    disposition: { type: "string", enum: ["retained", "incorporated", "overruled", "unresolved"] },
    responseRef: { $ref: "urn:factory:common:Id:1" },
  },
};
function validate22(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:work:Dissent:1" */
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
    if (data.memberRef === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "memberRef" },
        message: "must have required property '" + "memberRef" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.scenarioRefs === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "scenarioRefs" },
        message: "must have required property '" + "scenarioRefs" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.positionRef === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "positionRef" },
        message: "must have required property '" + "positionRef" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.strongestArgumentRef === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "strongestArgumentRef" },
        message: "must have required property '" + "strongestArgumentRef" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.disposition === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "disposition" },
        message: "must have required property '" + "disposition" + "'",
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
          key0 === "memberRef" ||
          key0 === "candidateRef" ||
          key0 === "scenarioRefs" ||
          key0 === "positionRef" ||
          key0 === "strongestArgumentRef" ||
          key0 === "disposition" ||
          key0 === "responseRef"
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
    if (data.memberRef !== undefined) {
      let data0 = data.memberRef;
      if (typeof data0 === "string") {
        if (!pattern5.test(data0)) {
          const err6 = {
            instancePath: instancePath + "/memberRef",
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
          instancePath: instancePath + "/memberRef",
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
    if (data.candidateRef !== undefined) {
      let data1 = data.candidateRef;
      if (typeof data1 === "string") {
        if (!pattern5.test(data1)) {
          const err8 = {
            instancePath: instancePath + "/candidateRef",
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
          instancePath: instancePath + "/candidateRef",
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
    if (data.scenarioRefs !== undefined) {
      let data2 = data.scenarioRefs;
      if (Array.isArray(data2)) {
        const len0 = data2.length;
        for (let i0 = 0; i0 < len0; i0++) {
          let data3 = data2[i0];
          if (typeof data3 === "string") {
            if (!pattern5.test(data3)) {
              const err10 = {
                instancePath: instancePath + "/scenarioRefs/" + i0,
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
              instancePath: instancePath + "/scenarioRefs/" + i0,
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
        let i1 = data2.length;
        let j0;
        if (i1 > 1) {
          outer0: for (; i1--; ) {
            for (j0 = i1; j0--; ) {
              if (func0(data2[i1], data2[j0])) {
                const err12 = {
                  instancePath: instancePath + "/scenarioRefs",
                  schemaPath: "#/properties/scenarioRefs/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i1, j: j0 },
                  message: "must NOT have duplicate items (items ## " + j0 + " and " + i1 + " are identical)",
                };
                if (vErrors === null) {
                  vErrors = [err12];
                } else {
                  vErrors.push(err12);
                }
                errors++;
                break outer0;
              }
            }
          }
        }
      } else {
        const err13 = {
          instancePath: instancePath + "/scenarioRefs",
          schemaPath: "#/properties/scenarioRefs/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err13];
        } else {
          vErrors.push(err13);
        }
        errors++;
      }
    }
    if (data.positionRef !== undefined) {
      let data4 = data.positionRef;
      if (typeof data4 === "string") {
        if (!pattern5.test(data4)) {
          const err14 = {
            instancePath: instancePath + "/positionRef",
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
          instancePath: instancePath + "/positionRef",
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
    if (data.strongestArgumentRef !== undefined) {
      let data5 = data.strongestArgumentRef;
      if (typeof data5 === "string") {
        if (!pattern5.test(data5)) {
          const err16 = {
            instancePath: instancePath + "/strongestArgumentRef",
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
          instancePath: instancePath + "/strongestArgumentRef",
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
    if (data.disposition !== undefined) {
      let data6 = data.disposition;
      if (typeof data6 !== "string") {
        const err18 = {
          instancePath: instancePath + "/disposition",
          schemaPath: "#/properties/disposition/type",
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
      if (!(data6 === "retained" || data6 === "incorporated" || data6 === "overruled" || data6 === "unresolved")) {
        const err19 = {
          instancePath: instancePath + "/disposition",
          schemaPath: "#/properties/disposition/enum",
          keyword: "enum",
          params: { allowedValues: schema44.properties.disposition.enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err19];
        } else {
          vErrors.push(err19);
        }
        errors++;
      }
    }
    if (data.responseRef !== undefined) {
      let data7 = data.responseRef;
      if (typeof data7 === "string") {
        if (!pattern5.test(data7)) {
          const err20 = {
            instancePath: instancePath + "/responseRef",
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
          instancePath: instancePath + "/responseRef",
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
  validate22.errors = vErrors;
  return errors === 0;
}
validate22.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
function validate21(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:work:ArchitectureOutcome:1" */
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
    if (data.outcomeId === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "outcomeId" },
        message: "must have required property '" + "outcomeId" + "'",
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
    if (data.framingRef === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "framingRef" },
        message: "must have required property '" + "framingRef" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.scenarioRefs === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "scenarioRefs" },
        message: "must have required property '" + "scenarioRefs" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.candidateRefs === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "candidateRefs" },
        message: "must have required property '" + "candidateRefs" + "'",
      };
      if (vErrors === null) {
        vErrors = [err5];
      } else {
        vErrors.push(err5);
      }
      errors++;
    }
    if (data.phaseCheckpoints === undefined) {
      const err6 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "phaseCheckpoints" },
        message: "must have required property '" + "phaseCheckpoints" + "'",
      };
      if (vErrors === null) {
        vErrors = [err6];
      } else {
        vErrors.push(err6);
      }
      errors++;
    }
    if (data.quorum === undefined) {
      const err7 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "quorum" },
        message: "must have required property '" + "quorum" + "'",
      };
      if (vErrors === null) {
        vErrors = [err7];
      } else {
        vErrors.push(err7);
      }
      errors++;
    }
    if (data.comparisonRef === undefined) {
      const err8 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "comparisonRef" },
        message: "must have required property '" + "comparisonRef" + "'",
      };
      if (vErrors === null) {
        vErrors = [err8];
      } else {
        vErrors.push(err8);
      }
      errors++;
    }
    if (data.ownerDecision === undefined) {
      const err9 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "ownerDecision" },
        message: "must have required property '" + "ownerDecision" + "'",
      };
      if (vErrors === null) {
        vErrors = [err9];
      } else {
        vErrors.push(err9);
      }
      errors++;
    }
    if (data.designRefs === undefined) {
      const err10 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "designRefs" },
        message: "must have required property '" + "designRefs" + "'",
      };
      if (vErrors === null) {
        vErrors = [err10];
      } else {
        vErrors.push(err10);
      }
      errors++;
    }
    if (data.diagramSourceRefs === undefined) {
      const err11 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "diagramSourceRefs" },
        message: "must have required property '" + "diagramSourceRefs" + "'",
      };
      if (vErrors === null) {
        vErrors = [err11];
      } else {
        vErrors.push(err11);
      }
      errors++;
    }
    if (data.ledgerRefs === undefined) {
      const err12 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "ledgerRefs" },
        message: "must have required property '" + "ledgerRefs" + "'",
      };
      if (vErrors === null) {
        vErrors = [err12];
      } else {
        vErrors.push(err12);
      }
      errors++;
    }
    if (data.decisionRefs === undefined) {
      const err13 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "decisionRefs" },
        message: "must have required property '" + "decisionRefs" + "'",
      };
      if (vErrors === null) {
        vErrors = [err13];
      } else {
        vErrors.push(err13);
      }
      errors++;
    }
    if (data.adrVersions === undefined) {
      const err14 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "adrVersions" },
        message: "must have required property '" + "adrVersions" + "'",
      };
      if (vErrors === null) {
        vErrors = [err14];
      } else {
        vErrors.push(err14);
      }
      errors++;
    }
    if (data.contractVersions === undefined) {
      const err15 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "contractVersions" },
        message: "must have required property '" + "contractVersions" + "'",
      };
      if (vErrors === null) {
        vErrors = [err15];
      } else {
        vErrors.push(err15);
      }
      errors++;
    }
    if (data.validationEvidenceRefs === undefined) {
      const err16 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "validationEvidenceRefs" },
        message: "must have required property '" + "validationEvidenceRefs" + "'",
      };
      if (vErrors === null) {
        vErrors = [err16];
      } else {
        vErrors.push(err16);
      }
      errors++;
    }
    if (data.knowledgeRefs === undefined) {
      const err17 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "knowledgeRefs" },
        message: "must have required property '" + "knowledgeRefs" + "'",
      };
      if (vErrors === null) {
        vErrors = [err17];
      } else {
        vErrors.push(err17);
      }
      errors++;
    }
    if (data.manifestDigest === undefined) {
      const err18 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "manifestDigest" },
        message: "must have required property '" + "manifestDigest" + "'",
      };
      if (vErrors === null) {
        vErrors = [err18];
      } else {
        vErrors.push(err18);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!func1.call(schema33.properties, key0)) {
        const err19 = {
          instancePath,
          schemaPath: "#/additionalProperties",
          keyword: "additionalProperties",
          params: { additionalProperty: key0 },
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
    if (data.outcomeId !== undefined) {
      let data0 = data.outcomeId;
      if (typeof data0 === "string") {
        if (!pattern5.test(data0)) {
          const err20 = {
            instancePath: instancePath + "/outcomeId",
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
          instancePath: instancePath + "/outcomeId",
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
    if (data.itemId !== undefined) {
      let data1 = data.itemId;
      if (typeof data1 === "string") {
        if (!pattern5.test(data1)) {
          const err22 = {
            instancePath: instancePath + "/itemId",
            schemaPath: "urn:factory:common:ItemId:1/pattern",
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
          instancePath: instancePath + "/itemId",
          schemaPath: "urn:factory:common:ItemId:1/type",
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
    if (data.revision !== undefined) {
      let data2 = data.revision;
      if (typeof data2 === "string") {
        if (!pattern5.test(data2)) {
          const err24 = {
            instancePath: instancePath + "/revision",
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
          instancePath: instancePath + "/revision",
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
    if (data.framingRef !== undefined) {
      let data3 = data.framingRef;
      if (typeof data3 === "string") {
        if (!pattern5.test(data3)) {
          const err26 = {
            instancePath: instancePath + "/framingRef",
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
          instancePath: instancePath + "/framingRef",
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
    if (data.scenarioRefs !== undefined) {
      let data4 = data.scenarioRefs;
      if (Array.isArray(data4)) {
        const len0 = data4.length;
        for (let i0 = 0; i0 < len0; i0++) {
          let data5 = data4[i0];
          if (typeof data5 === "string") {
            if (!pattern5.test(data5)) {
              const err28 = {
                instancePath: instancePath + "/scenarioRefs/" + i0,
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
              instancePath: instancePath + "/scenarioRefs/" + i0,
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
        let i1 = data4.length;
        let j0;
        if (i1 > 1) {
          outer0: for (; i1--; ) {
            for (j0 = i1; j0--; ) {
              if (func0(data4[i1], data4[j0])) {
                const err30 = {
                  instancePath: instancePath + "/scenarioRefs",
                  schemaPath: "#/properties/scenarioRefs/uniqueItems",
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
          instancePath: instancePath + "/scenarioRefs",
          schemaPath: "#/properties/scenarioRefs/type",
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
    if (data.candidateRefs !== undefined) {
      let data6 = data.candidateRefs;
      if (Array.isArray(data6)) {
        if (data6.length < 1) {
          const err32 = {
            instancePath: instancePath + "/candidateRefs",
            schemaPath: "#/properties/candidateRefs/minItems",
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
        const len1 = data6.length;
        for (let i2 = 0; i2 < len1; i2++) {
          let data7 = data6[i2];
          if (typeof data7 === "string") {
            if (!pattern5.test(data7)) {
              const err33 = {
                instancePath: instancePath + "/candidateRefs/" + i2,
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
              instancePath: instancePath + "/candidateRefs/" + i2,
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
        let i3 = data6.length;
        let j1;
        if (i3 > 1) {
          outer1: for (; i3--; ) {
            for (j1 = i3; j1--; ) {
              if (func0(data6[i3], data6[j1])) {
                const err35 = {
                  instancePath: instancePath + "/candidateRefs",
                  schemaPath: "#/properties/candidateRefs/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i3, j: j1 },
                  message: "must NOT have duplicate items (items ## " + j1 + " and " + i3 + " are identical)",
                };
                if (vErrors === null) {
                  vErrors = [err35];
                } else {
                  vErrors.push(err35);
                }
                errors++;
                break outer1;
              }
            }
          }
        }
      } else {
        const err36 = {
          instancePath: instancePath + "/candidateRefs",
          schemaPath: "#/properties/candidateRefs/type",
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
    if (data.phaseCheckpoints !== undefined) {
      let data8 = data.phaseCheckpoints;
      if (Array.isArray(data8)) {
        const len2 = data8.length;
        for (let i4 = 0; i4 < len2; i4++) {
          let data9 = data8[i4];
          if (typeof data9 === "string") {
            if (!pattern5.test(data9)) {
              const err37 = {
                instancePath: instancePath + "/phaseCheckpoints/" + i4,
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
              instancePath: instancePath + "/phaseCheckpoints/" + i4,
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
        let i5 = data8.length;
        let j2;
        if (i5 > 1) {
          outer2: for (; i5--; ) {
            for (j2 = i5; j2--; ) {
              if (func0(data8[i5], data8[j2])) {
                const err39 = {
                  instancePath: instancePath + "/phaseCheckpoints",
                  schemaPath: "#/properties/phaseCheckpoints/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i5, j: j2 },
                  message: "must NOT have duplicate items (items ## " + j2 + " and " + i5 + " are identical)",
                };
                if (vErrors === null) {
                  vErrors = [err39];
                } else {
                  vErrors.push(err39);
                }
                errors++;
                break outer2;
              }
            }
          }
        }
      } else {
        const err40 = {
          instancePath: instancePath + "/phaseCheckpoints",
          schemaPath: "#/properties/phaseCheckpoints/type",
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
    if (data.quorum !== undefined) {
      let data10 = data.quorum;
      if (data10 && typeof data10 == "object" && !Array.isArray(data10)) {
        if (data10.strategy === undefined) {
          const err41 = {
            instancePath: instancePath + "/quorum",
            schemaPath: "#/properties/quorum/required",
            keyword: "required",
            params: { missingProperty: "strategy" },
            message: "must have required property '" + "strategy" + "'",
          };
          if (vErrors === null) {
            vErrors = [err41];
          } else {
            vErrors.push(err41);
          }
          errors++;
        }
        if (data10.memberRefs === undefined) {
          const err42 = {
            instancePath: instancePath + "/quorum",
            schemaPath: "#/properties/quorum/required",
            keyword: "required",
            params: { missingProperty: "memberRefs" },
            message: "must have required property '" + "memberRefs" + "'",
          };
          if (vErrors === null) {
            vErrors = [err42];
          } else {
            vErrors.push(err42);
          }
          errors++;
        }
        if (data10.providerSet === undefined) {
          const err43 = {
            instancePath: instancePath + "/quorum",
            schemaPath: "#/properties/quorum/required",
            keyword: "required",
            params: { missingProperty: "providerSet" },
            message: "must have required property '" + "providerSet" + "'",
          };
          if (vErrors === null) {
            vErrors = [err43];
          } else {
            vErrors.push(err43);
          }
          errors++;
        }
        if (data10.mixedProvider === undefined) {
          const err44 = {
            instancePath: instancePath + "/quorum",
            schemaPath: "#/properties/quorum/required",
            keyword: "required",
            params: { missingProperty: "mixedProvider" },
            message: "must have required property '" + "mixedProvider" + "'",
          };
          if (vErrors === null) {
            vErrors = [err44];
          } else {
            vErrors.push(err44);
          }
          errors++;
        }
        if (data10.ballotSetRef === undefined) {
          const err45 = {
            instancePath: instancePath + "/quorum",
            schemaPath: "#/properties/quorum/required",
            keyword: "required",
            params: { missingProperty: "ballotSetRef" },
            message: "must have required property '" + "ballotSetRef" + "'",
          };
          if (vErrors === null) {
            vErrors = [err45];
          } else {
            vErrors.push(err45);
          }
          errors++;
        }
        if (data10.aggregateResult === undefined) {
          const err46 = {
            instancePath: instancePath + "/quorum",
            schemaPath: "#/properties/quorum/required",
            keyword: "required",
            params: { missingProperty: "aggregateResult" },
            message: "must have required property '" + "aggregateResult" + "'",
          };
          if (vErrors === null) {
            vErrors = [err46];
          } else {
            vErrors.push(err46);
          }
          errors++;
        }
        if (data10.dissent === undefined) {
          const err47 = {
            instancePath: instancePath + "/quorum",
            schemaPath: "#/properties/quorum/required",
            keyword: "required",
            params: { missingProperty: "dissent" },
            message: "must have required property '" + "dissent" + "'",
          };
          if (vErrors === null) {
            vErrors = [err47];
          } else {
            vErrors.push(err47);
          }
          errors++;
        }
        for (const key1 in data10) {
          if (
            !(
              key1 === "strategy" ||
              key1 === "memberRefs" ||
              key1 === "providerSet" ||
              key1 === "mixedProvider" ||
              key1 === "ballotSetRef" ||
              key1 === "aggregateResult" ||
              key1 === "dissent"
            )
          ) {
            const err48 = {
              instancePath: instancePath + "/quorum",
              schemaPath: "#/properties/quorum/additionalProperties",
              keyword: "additionalProperties",
              params: { additionalProperty: key1 },
              message: "must NOT have additional properties",
            };
            if (vErrors === null) {
              vErrors = [err48];
            } else {
              vErrors.push(err48);
            }
            errors++;
          }
        }
        if (data10.strategy !== undefined) {
          let data11 = data10.strategy;
          if (typeof data11 === "string") {
            if (!pattern12.test(data11)) {
              const err49 = {
                instancePath: instancePath + "/quorum/strategy",
                schemaPath: "#/properties/quorum/properties/strategy/pattern",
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
              instancePath: instancePath + "/quorum/strategy",
              schemaPath: "#/properties/quorum/properties/strategy/type",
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
        if (data10.memberRefs !== undefined) {
          let data12 = data10.memberRefs;
          if (Array.isArray(data12)) {
            if (data12.length < 1) {
              const err51 = {
                instancePath: instancePath + "/quorum/memberRefs",
                schemaPath: "#/properties/quorum/properties/memberRefs/minItems",
                keyword: "minItems",
                params: { limit: 1 },
                message: "must NOT have fewer than 1 items",
              };
              if (vErrors === null) {
                vErrors = [err51];
              } else {
                vErrors.push(err51);
              }
              errors++;
            }
            const len3 = data12.length;
            for (let i6 = 0; i6 < len3; i6++) {
              let data13 = data12[i6];
              if (typeof data13 === "string") {
                if (!pattern5.test(data13)) {
                  const err52 = {
                    instancePath: instancePath + "/quorum/memberRefs/" + i6,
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
                  instancePath: instancePath + "/quorum/memberRefs/" + i6,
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
            let i7 = data12.length;
            let j3;
            if (i7 > 1) {
              outer3: for (; i7--; ) {
                for (j3 = i7; j3--; ) {
                  if (func0(data12[i7], data12[j3])) {
                    const err54 = {
                      instancePath: instancePath + "/quorum/memberRefs",
                      schemaPath: "#/properties/quorum/properties/memberRefs/uniqueItems",
                      keyword: "uniqueItems",
                      params: { i: i7, j: j3 },
                      message: "must NOT have duplicate items (items ## " + j3 + " and " + i7 + " are identical)",
                    };
                    if (vErrors === null) {
                      vErrors = [err54];
                    } else {
                      vErrors.push(err54);
                    }
                    errors++;
                    break outer3;
                  }
                }
              }
            }
          } else {
            const err55 = {
              instancePath: instancePath + "/quorum/memberRefs",
              schemaPath: "#/properties/quorum/properties/memberRefs/type",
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
        if (data10.providerSet !== undefined) {
          let data14 = data10.providerSet;
          if (Array.isArray(data14)) {
            if (data14.length < 1) {
              const err56 = {
                instancePath: instancePath + "/quorum/providerSet",
                schemaPath: "#/properties/quorum/properties/providerSet/minItems",
                keyword: "minItems",
                params: { limit: 1 },
                message: "must NOT have fewer than 1 items",
              };
              if (vErrors === null) {
                vErrors = [err56];
              } else {
                vErrors.push(err56);
              }
              errors++;
            }
            const len4 = data14.length;
            for (let i8 = 0; i8 < len4; i8++) {
              let data15 = data14[i8];
              if (typeof data15 === "string") {
                if (!pattern5.test(data15)) {
                  const err57 = {
                    instancePath: instancePath + "/quorum/providerSet/" + i8,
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
                  instancePath: instancePath + "/quorum/providerSet/" + i8,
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
            let i9 = data14.length;
            let j4;
            if (i9 > 1) {
              outer4: for (; i9--; ) {
                for (j4 = i9; j4--; ) {
                  if (func0(data14[i9], data14[j4])) {
                    const err59 = {
                      instancePath: instancePath + "/quorum/providerSet",
                      schemaPath: "#/properties/quorum/properties/providerSet/uniqueItems",
                      keyword: "uniqueItems",
                      params: { i: i9, j: j4 },
                      message: "must NOT have duplicate items (items ## " + j4 + " and " + i9 + " are identical)",
                    };
                    if (vErrors === null) {
                      vErrors = [err59];
                    } else {
                      vErrors.push(err59);
                    }
                    errors++;
                    break outer4;
                  }
                }
              }
            }
          } else {
            const err60 = {
              instancePath: instancePath + "/quorum/providerSet",
              schemaPath: "#/properties/quorum/properties/providerSet/type",
              keyword: "type",
              params: { type: "array" },
              message: "must be array",
            };
            if (vErrors === null) {
              vErrors = [err60];
            } else {
              vErrors.push(err60);
            }
            errors++;
          }
        }
        if (data10.mixedProvider !== undefined) {
          if (typeof data10.mixedProvider !== "boolean") {
            const err61 = {
              instancePath: instancePath + "/quorum/mixedProvider",
              schemaPath: "#/properties/quorum/properties/mixedProvider/type",
              keyword: "type",
              params: { type: "boolean" },
              message: "must be boolean",
            };
            if (vErrors === null) {
              vErrors = [err61];
            } else {
              vErrors.push(err61);
            }
            errors++;
          }
        }
        if (data10.ballotSetRef !== undefined) {
          let data17 = data10.ballotSetRef;
          if (typeof data17 === "string") {
            if (!pattern5.test(data17)) {
              const err62 = {
                instancePath: instancePath + "/quorum/ballotSetRef",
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
              instancePath: instancePath + "/quorum/ballotSetRef",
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
        if (data10.aggregateResult !== undefined) {
          let data18 = data10.aggregateResult;
          if (typeof data18 !== "string") {
            const err64 = {
              instancePath: instancePath + "/quorum/aggregateResult",
              schemaPath: "#/properties/quorum/properties/aggregateResult/type",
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
          if (!(data18 === "unanimous" || data18 === "majority" || data18 === "split")) {
            const err65 = {
              instancePath: instancePath + "/quorum/aggregateResult",
              schemaPath: "#/properties/quorum/properties/aggregateResult/enum",
              keyword: "enum",
              params: { allowedValues: schema33.properties.quorum.properties.aggregateResult.enum },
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
        if (data10.dissent !== undefined) {
          let data19 = data10.dissent;
          if (Array.isArray(data19)) {
            const len5 = data19.length;
            for (let i10 = 0; i10 < len5; i10++) {
              if (
                !validate22(data19[i10], {
                  instancePath: instancePath + "/quorum/dissent/" + i10,
                  parentData: data19,
                  parentDataProperty: i10,
                  rootData,
                  dynamicAnchors,
                })
              ) {
                vErrors = vErrors === null ? validate22.errors : vErrors.concat(validate22.errors);
                errors = vErrors.length;
              }
            }
          } else {
            const err66 = {
              instancePath: instancePath + "/quorum/dissent",
              schemaPath: "#/properties/quorum/properties/dissent/type",
              keyword: "type",
              params: { type: "array" },
              message: "must be array",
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
          instancePath: instancePath + "/quorum",
          schemaPath: "#/properties/quorum/type",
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
    }
    if (data.comparisonRef !== undefined) {
      let data21 = data.comparisonRef;
      if (typeof data21 === "string") {
        if (!pattern5.test(data21)) {
          const err68 = {
            instancePath: instancePath + "/comparisonRef",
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
          instancePath: instancePath + "/comparisonRef",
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
    if (data.ownerDecision !== undefined) {
      let data22 = data.ownerDecision;
      if (data22 && typeof data22 == "object" && !Array.isArray(data22)) {
        if (data22.citationRef === undefined) {
          const err70 = {
            instancePath: instancePath + "/ownerDecision",
            schemaPath: "#/properties/ownerDecision/required",
            keyword: "required",
            params: { missingProperty: "citationRef" },
            message: "must have required property '" + "citationRef" + "'",
          };
          if (vErrors === null) {
            vErrors = [err70];
          } else {
            vErrors.push(err70);
          }
          errors++;
        }
        if (data22.selectedParts === undefined) {
          const err71 = {
            instancePath: instancePath + "/ownerDecision",
            schemaPath: "#/properties/ownerDecision/required",
            keyword: "required",
            params: { missingProperty: "selectedParts" },
            message: "must have required property '" + "selectedParts" + "'",
          };
          if (vErrors === null) {
            vErrors = [err71];
          } else {
            vErrors.push(err71);
          }
          errors++;
        }
        if (data22.rationaleRef === undefined) {
          const err72 = {
            instancePath: instancePath + "/ownerDecision",
            schemaPath: "#/properties/ownerDecision/required",
            keyword: "required",
            params: { missingProperty: "rationaleRef" },
            message: "must have required property '" + "rationaleRef" + "'",
          };
          if (vErrors === null) {
            vErrors = [err72];
          } else {
            vErrors.push(err72);
          }
          errors++;
        }
        for (const key2 in data22) {
          if (!(key2 === "citationRef" || key2 === "selectedParts" || key2 === "rationaleRef")) {
            const err73 = {
              instancePath: instancePath + "/ownerDecision",
              schemaPath: "#/properties/ownerDecision/additionalProperties",
              keyword: "additionalProperties",
              params: { additionalProperty: key2 },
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
        if (data22.citationRef !== undefined) {
          let data23 = data22.citationRef;
          if (typeof data23 === "string") {
            if (!pattern5.test(data23)) {
              const err74 = {
                instancePath: instancePath + "/ownerDecision/citationRef",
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
              instancePath: instancePath + "/ownerDecision/citationRef",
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
        if (data22.selectedParts !== undefined) {
          let data24 = data22.selectedParts;
          if (Array.isArray(data24)) {
            if (data24.length < 1) {
              const err76 = {
                instancePath: instancePath + "/ownerDecision/selectedParts",
                schemaPath: "#/properties/ownerDecision/properties/selectedParts/minItems",
                keyword: "minItems",
                params: { limit: 1 },
                message: "must NOT have fewer than 1 items",
              };
              if (vErrors === null) {
                vErrors = [err76];
              } else {
                vErrors.push(err76);
              }
              errors++;
            }
            const len6 = data24.length;
            for (let i11 = 0; i11 < len6; i11++) {
              let data25 = data24[i11];
              if (typeof data25 === "string") {
                if (!pattern5.test(data25)) {
                  const err77 = {
                    instancePath: instancePath + "/ownerDecision/selectedParts/" + i11,
                    schemaPath: "urn:factory:common:Id:1/pattern",
                    keyword: "pattern",
                    params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                    message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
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
                  instancePath: instancePath + "/ownerDecision/selectedParts/" + i11,
                  schemaPath: "urn:factory:common:Id:1/type",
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
            let i12 = data24.length;
            let j5;
            if (i12 > 1) {
              outer5: for (; i12--; ) {
                for (j5 = i12; j5--; ) {
                  if (func0(data24[i12], data24[j5])) {
                    const err79 = {
                      instancePath: instancePath + "/ownerDecision/selectedParts",
                      schemaPath: "#/properties/ownerDecision/properties/selectedParts/uniqueItems",
                      keyword: "uniqueItems",
                      params: { i: i12, j: j5 },
                      message: "must NOT have duplicate items (items ## " + j5 + " and " + i12 + " are identical)",
                    };
                    if (vErrors === null) {
                      vErrors = [err79];
                    } else {
                      vErrors.push(err79);
                    }
                    errors++;
                    break outer5;
                  }
                }
              }
            }
          } else {
            const err80 = {
              instancePath: instancePath + "/ownerDecision/selectedParts",
              schemaPath: "#/properties/ownerDecision/properties/selectedParts/type",
              keyword: "type",
              params: { type: "array" },
              message: "must be array",
            };
            if (vErrors === null) {
              vErrors = [err80];
            } else {
              vErrors.push(err80);
            }
            errors++;
          }
        }
        if (data22.rationaleRef !== undefined) {
          let data26 = data22.rationaleRef;
          if (typeof data26 === "string") {
            if (!pattern5.test(data26)) {
              const err81 = {
                instancePath: instancePath + "/ownerDecision/rationaleRef",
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
              instancePath: instancePath + "/ownerDecision/rationaleRef",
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
      } else {
        const err83 = {
          instancePath: instancePath + "/ownerDecision",
          schemaPath: "#/properties/ownerDecision/type",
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
    }
    if (data.designRefs !== undefined) {
      let data27 = data.designRefs;
      if (Array.isArray(data27)) {
        const len7 = data27.length;
        for (let i13 = 0; i13 < len7; i13++) {
          let data28 = data27[i13];
          if (typeof data28 === "string") {
            if (!pattern5.test(data28)) {
              const err84 = {
                instancePath: instancePath + "/designRefs/" + i13,
                schemaPath: "urn:factory:common:Id:1/pattern",
                keyword: "pattern",
                params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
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
              instancePath: instancePath + "/designRefs/" + i13,
              schemaPath: "urn:factory:common:Id:1/type",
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
        let i14 = data27.length;
        let j6;
        if (i14 > 1) {
          outer6: for (; i14--; ) {
            for (j6 = i14; j6--; ) {
              if (func0(data27[i14], data27[j6])) {
                const err86 = {
                  instancePath: instancePath + "/designRefs",
                  schemaPath: "#/properties/designRefs/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i14, j: j6 },
                  message: "must NOT have duplicate items (items ## " + j6 + " and " + i14 + " are identical)",
                };
                if (vErrors === null) {
                  vErrors = [err86];
                } else {
                  vErrors.push(err86);
                }
                errors++;
                break outer6;
              }
            }
          }
        }
      } else {
        const err87 = {
          instancePath: instancePath + "/designRefs",
          schemaPath: "#/properties/designRefs/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err87];
        } else {
          vErrors.push(err87);
        }
        errors++;
      }
    }
    if (data.diagramSourceRefs !== undefined) {
      let data29 = data.diagramSourceRefs;
      if (Array.isArray(data29)) {
        const len8 = data29.length;
        for (let i15 = 0; i15 < len8; i15++) {
          let data30 = data29[i15];
          if (typeof data30 === "string") {
            if (!pattern5.test(data30)) {
              const err88 = {
                instancePath: instancePath + "/diagramSourceRefs/" + i15,
                schemaPath: "urn:factory:common:Id:1/pattern",
                keyword: "pattern",
                params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
              };
              if (vErrors === null) {
                vErrors = [err88];
              } else {
                vErrors.push(err88);
              }
              errors++;
            }
          } else {
            const err89 = {
              instancePath: instancePath + "/diagramSourceRefs/" + i15,
              schemaPath: "urn:factory:common:Id:1/type",
              keyword: "type",
              params: { type: "string" },
              message: "must be string",
            };
            if (vErrors === null) {
              vErrors = [err89];
            } else {
              vErrors.push(err89);
            }
            errors++;
          }
        }
        let i16 = data29.length;
        let j7;
        if (i16 > 1) {
          outer7: for (; i16--; ) {
            for (j7 = i16; j7--; ) {
              if (func0(data29[i16], data29[j7])) {
                const err90 = {
                  instancePath: instancePath + "/diagramSourceRefs",
                  schemaPath: "#/properties/diagramSourceRefs/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i16, j: j7 },
                  message: "must NOT have duplicate items (items ## " + j7 + " and " + i16 + " are identical)",
                };
                if (vErrors === null) {
                  vErrors = [err90];
                } else {
                  vErrors.push(err90);
                }
                errors++;
                break outer7;
              }
            }
          }
        }
      } else {
        const err91 = {
          instancePath: instancePath + "/diagramSourceRefs",
          schemaPath: "#/properties/diagramSourceRefs/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err91];
        } else {
          vErrors.push(err91);
        }
        errors++;
      }
    }
    if (data.ledgerRefs !== undefined) {
      let data31 = data.ledgerRefs;
      if (Array.isArray(data31)) {
        const len9 = data31.length;
        for (let i17 = 0; i17 < len9; i17++) {
          let data32 = data31[i17];
          if (typeof data32 === "string") {
            if (!pattern5.test(data32)) {
              const err92 = {
                instancePath: instancePath + "/ledgerRefs/" + i17,
                schemaPath: "urn:factory:common:Id:1/pattern",
                keyword: "pattern",
                params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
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
              instancePath: instancePath + "/ledgerRefs/" + i17,
              schemaPath: "urn:factory:common:Id:1/type",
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
        let i18 = data31.length;
        let j8;
        if (i18 > 1) {
          outer8: for (; i18--; ) {
            for (j8 = i18; j8--; ) {
              if (func0(data31[i18], data31[j8])) {
                const err94 = {
                  instancePath: instancePath + "/ledgerRefs",
                  schemaPath: "#/properties/ledgerRefs/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i18, j: j8 },
                  message: "must NOT have duplicate items (items ## " + j8 + " and " + i18 + " are identical)",
                };
                if (vErrors === null) {
                  vErrors = [err94];
                } else {
                  vErrors.push(err94);
                }
                errors++;
                break outer8;
              }
            }
          }
        }
      } else {
        const err95 = {
          instancePath: instancePath + "/ledgerRefs",
          schemaPath: "#/properties/ledgerRefs/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err95];
        } else {
          vErrors.push(err95);
        }
        errors++;
      }
    }
    if (data.decisionRefs !== undefined) {
      let data33 = data.decisionRefs;
      if (Array.isArray(data33)) {
        const len10 = data33.length;
        for (let i19 = 0; i19 < len10; i19++) {
          let data34 = data33[i19];
          if (typeof data34 === "string") {
            if (!pattern5.test(data34)) {
              const err96 = {
                instancePath: instancePath + "/decisionRefs/" + i19,
                schemaPath: "urn:factory:common:Id:1/pattern",
                keyword: "pattern",
                params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
              };
              if (vErrors === null) {
                vErrors = [err96];
              } else {
                vErrors.push(err96);
              }
              errors++;
            }
          } else {
            const err97 = {
              instancePath: instancePath + "/decisionRefs/" + i19,
              schemaPath: "urn:factory:common:Id:1/type",
              keyword: "type",
              params: { type: "string" },
              message: "must be string",
            };
            if (vErrors === null) {
              vErrors = [err97];
            } else {
              vErrors.push(err97);
            }
            errors++;
          }
        }
        let i20 = data33.length;
        let j9;
        if (i20 > 1) {
          outer9: for (; i20--; ) {
            for (j9 = i20; j9--; ) {
              if (func0(data33[i20], data33[j9])) {
                const err98 = {
                  instancePath: instancePath + "/decisionRefs",
                  schemaPath: "#/properties/decisionRefs/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i20, j: j9 },
                  message: "must NOT have duplicate items (items ## " + j9 + " and " + i20 + " are identical)",
                };
                if (vErrors === null) {
                  vErrors = [err98];
                } else {
                  vErrors.push(err98);
                }
                errors++;
                break outer9;
              }
            }
          }
        }
      } else {
        const err99 = {
          instancePath: instancePath + "/decisionRefs",
          schemaPath: "#/properties/decisionRefs/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err99];
        } else {
          vErrors.push(err99);
        }
        errors++;
      }
    }
    if (data.adrVersions !== undefined) {
      let data35 = data.adrVersions;
      if (Array.isArray(data35)) {
        const len11 = data35.length;
        for (let i21 = 0; i21 < len11; i21++) {
          let data36 = data35[i21];
          if (typeof data36 === "string") {
            if (!pattern5.test(data36)) {
              const err100 = {
                instancePath: instancePath + "/adrVersions/" + i21,
                schemaPath: "urn:factory:common:Id:1/pattern",
                keyword: "pattern",
                params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
              };
              if (vErrors === null) {
                vErrors = [err100];
              } else {
                vErrors.push(err100);
              }
              errors++;
            }
          } else {
            const err101 = {
              instancePath: instancePath + "/adrVersions/" + i21,
              schemaPath: "urn:factory:common:Id:1/type",
              keyword: "type",
              params: { type: "string" },
              message: "must be string",
            };
            if (vErrors === null) {
              vErrors = [err101];
            } else {
              vErrors.push(err101);
            }
            errors++;
          }
        }
        let i22 = data35.length;
        let j10;
        if (i22 > 1) {
          outer10: for (; i22--; ) {
            for (j10 = i22; j10--; ) {
              if (func0(data35[i22], data35[j10])) {
                const err102 = {
                  instancePath: instancePath + "/adrVersions",
                  schemaPath: "#/properties/adrVersions/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i22, j: j10 },
                  message: "must NOT have duplicate items (items ## " + j10 + " and " + i22 + " are identical)",
                };
                if (vErrors === null) {
                  vErrors = [err102];
                } else {
                  vErrors.push(err102);
                }
                errors++;
                break outer10;
              }
            }
          }
        }
      } else {
        const err103 = {
          instancePath: instancePath + "/adrVersions",
          schemaPath: "#/properties/adrVersions/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err103];
        } else {
          vErrors.push(err103);
        }
        errors++;
      }
    }
    if (data.contractVersions !== undefined) {
      let data37 = data.contractVersions;
      if (Array.isArray(data37)) {
        const len12 = data37.length;
        for (let i23 = 0; i23 < len12; i23++) {
          let data38 = data37[i23];
          if (typeof data38 === "string") {
            if (!pattern5.test(data38)) {
              const err104 = {
                instancePath: instancePath + "/contractVersions/" + i23,
                schemaPath: "urn:factory:common:Id:1/pattern",
                keyword: "pattern",
                params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
              };
              if (vErrors === null) {
                vErrors = [err104];
              } else {
                vErrors.push(err104);
              }
              errors++;
            }
          } else {
            const err105 = {
              instancePath: instancePath + "/contractVersions/" + i23,
              schemaPath: "urn:factory:common:Id:1/type",
              keyword: "type",
              params: { type: "string" },
              message: "must be string",
            };
            if (vErrors === null) {
              vErrors = [err105];
            } else {
              vErrors.push(err105);
            }
            errors++;
          }
        }
        let i24 = data37.length;
        let j11;
        if (i24 > 1) {
          outer11: for (; i24--; ) {
            for (j11 = i24; j11--; ) {
              if (func0(data37[i24], data37[j11])) {
                const err106 = {
                  instancePath: instancePath + "/contractVersions",
                  schemaPath: "#/properties/contractVersions/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i24, j: j11 },
                  message: "must NOT have duplicate items (items ## " + j11 + " and " + i24 + " are identical)",
                };
                if (vErrors === null) {
                  vErrors = [err106];
                } else {
                  vErrors.push(err106);
                }
                errors++;
                break outer11;
              }
            }
          }
        }
      } else {
        const err107 = {
          instancePath: instancePath + "/contractVersions",
          schemaPath: "#/properties/contractVersions/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err107];
        } else {
          vErrors.push(err107);
        }
        errors++;
      }
    }
    if (data.validationEvidenceRefs !== undefined) {
      let data39 = data.validationEvidenceRefs;
      if (Array.isArray(data39)) {
        const len13 = data39.length;
        for (let i25 = 0; i25 < len13; i25++) {
          let data40 = data39[i25];
          if (typeof data40 === "string") {
            if (!pattern5.test(data40)) {
              const err108 = {
                instancePath: instancePath + "/validationEvidenceRefs/" + i25,
                schemaPath: "urn:factory:common:Id:1/pattern",
                keyword: "pattern",
                params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
              };
              if (vErrors === null) {
                vErrors = [err108];
              } else {
                vErrors.push(err108);
              }
              errors++;
            }
          } else {
            const err109 = {
              instancePath: instancePath + "/validationEvidenceRefs/" + i25,
              schemaPath: "urn:factory:common:Id:1/type",
              keyword: "type",
              params: { type: "string" },
              message: "must be string",
            };
            if (vErrors === null) {
              vErrors = [err109];
            } else {
              vErrors.push(err109);
            }
            errors++;
          }
        }
        let i26 = data39.length;
        let j12;
        if (i26 > 1) {
          outer12: for (; i26--; ) {
            for (j12 = i26; j12--; ) {
              if (func0(data39[i26], data39[j12])) {
                const err110 = {
                  instancePath: instancePath + "/validationEvidenceRefs",
                  schemaPath: "#/properties/validationEvidenceRefs/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i26, j: j12 },
                  message: "must NOT have duplicate items (items ## " + j12 + " and " + i26 + " are identical)",
                };
                if (vErrors === null) {
                  vErrors = [err110];
                } else {
                  vErrors.push(err110);
                }
                errors++;
                break outer12;
              }
            }
          }
        }
      } else {
        const err111 = {
          instancePath: instancePath + "/validationEvidenceRefs",
          schemaPath: "#/properties/validationEvidenceRefs/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err111];
        } else {
          vErrors.push(err111);
        }
        errors++;
      }
    }
    if (data.knowledgeRefs !== undefined) {
      let data41 = data.knowledgeRefs;
      if (Array.isArray(data41)) {
        const len14 = data41.length;
        for (let i27 = 0; i27 < len14; i27++) {
          let data42 = data41[i27];
          if (typeof data42 === "string") {
            if (!pattern5.test(data42)) {
              const err112 = {
                instancePath: instancePath + "/knowledgeRefs/" + i27,
                schemaPath: "urn:factory:common:Id:1/pattern",
                keyword: "pattern",
                params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
              };
              if (vErrors === null) {
                vErrors = [err112];
              } else {
                vErrors.push(err112);
              }
              errors++;
            }
          } else {
            const err113 = {
              instancePath: instancePath + "/knowledgeRefs/" + i27,
              schemaPath: "urn:factory:common:Id:1/type",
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
        }
        let i28 = data41.length;
        let j13;
        if (i28 > 1) {
          outer13: for (; i28--; ) {
            for (j13 = i28; j13--; ) {
              if (func0(data41[i28], data41[j13])) {
                const err114 = {
                  instancePath: instancePath + "/knowledgeRefs",
                  schemaPath: "#/properties/knowledgeRefs/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i28, j: j13 },
                  message: "must NOT have duplicate items (items ## " + j13 + " and " + i28 + " are identical)",
                };
                if (vErrors === null) {
                  vErrors = [err114];
                } else {
                  vErrors.push(err114);
                }
                errors++;
                break outer13;
              }
            }
          }
        }
      } else {
        const err115 = {
          instancePath: instancePath + "/knowledgeRefs",
          schemaPath: "#/properties/knowledgeRefs/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err115];
        } else {
          vErrors.push(err115);
        }
        errors++;
      }
    }
    if (data.planningHandoffRef !== undefined) {
      let data43 = data.planningHandoffRef;
      if (typeof data43 === "string") {
        if (!pattern5.test(data43)) {
          const err116 = {
            instancePath: instancePath + "/planningHandoffRef",
            schemaPath: "urn:factory:common:Id:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
            message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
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
          instancePath: instancePath + "/planningHandoffRef",
          schemaPath: "urn:factory:common:Id:1/type",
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
    if (data.manifestDigest !== undefined) {
      let data44 = data.manifestDigest;
      if (typeof data44 === "string") {
        if (!pattern4.test(data44)) {
          const err118 = {
            instancePath: instancePath + "/manifestDigest",
            schemaPath: "urn:factory:common:Digest:1/pattern",
            keyword: "pattern",
            params: { pattern: "^sha256:[0-9a-f]{64}$" },
            message: 'must match pattern "' + "^sha256:[0-9a-f]{64}$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err118];
          } else {
            vErrors.push(err118);
          }
          errors++;
        }
      } else {
        const err119 = {
          instancePath: instancePath + "/manifestDigest",
          schemaPath: "urn:factory:common:Digest:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err119];
        } else {
          vErrors.push(err119);
        }
        errors++;
      }
    }
  } else {
    const err120 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "object" },
      message: "must be object",
    };
    if (vErrors === null) {
      vErrors = [err120];
    } else {
      vErrors.push(err120);
    }
    errors++;
  }
  validate21.errors = vErrors;
  return errors === 0;
}
validate21.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateArchitectureOutcomeRef = validate24;
const schema65 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:work:ArchitectureOutcomeRef:1",
  title: "ArchitectureOutcomeRef",
  $comment:
    "lifecycle: draft. The design names this shape without fields; the owning feature sets the final fields before it moves to published.",
  description:
    "The result of knowledge.recordAdr.v1: the recorded outcome's identity and revision, bound by its manifest digest.",
  type: "object",
  additionalProperties: false,
  required: ["outcomeId", "revision", "manifestDigest"],
  properties: {
    outcomeId: { $ref: "urn:factory:common:Id:1" },
    revision: { $ref: "urn:factory:common:Id:1" },
    manifestDigest: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "canonical" },
    adrRef: { $ref: "urn:factory:common:Id:1" },
  },
};
function validate24(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:work:ArchitectureOutcomeRef:1" */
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
    if (data.outcomeId === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "outcomeId" },
        message: "must have required property '" + "outcomeId" + "'",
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
    if (data.manifestDigest === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "manifestDigest" },
        message: "must have required property '" + "manifestDigest" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "outcomeId" || key0 === "revision" || key0 === "manifestDigest" || key0 === "adrRef")) {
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
    if (data.outcomeId !== undefined) {
      let data0 = data.outcomeId;
      if (typeof data0 === "string") {
        if (!pattern5.test(data0)) {
          const err4 = {
            instancePath: instancePath + "/outcomeId",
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
          instancePath: instancePath + "/outcomeId",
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
        if (!pattern5.test(data1)) {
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
    if (data.manifestDigest !== undefined) {
      let data2 = data.manifestDigest;
      if (typeof data2 === "string") {
        if (!pattern4.test(data2)) {
          const err8 = {
            instancePath: instancePath + "/manifestDigest",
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
          instancePath: instancePath + "/manifestDigest",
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
    if (data.adrRef !== undefined) {
      let data3 = data.adrRef;
      if (typeof data3 === "string") {
        if (!pattern5.test(data3)) {
          const err10 = {
            instancePath: instancePath + "/adrRef",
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
          instancePath: instancePath + "/adrRef",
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
  } else {
    const err12 = {
      instancePath,
      schemaPath: "#/type",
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
  validate24.errors = vErrors;
  return errors === 0;
}
validate24.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateBugTest = validate25;
const schema70 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:work:BugTest:1",
  title: "BugTest",
  $comment: "lifecycle: draft.",
  description: "The host binds the agent's untrusted last message to its run and the source it read.",
  type: "object",
  additionalProperties: false,
  required: ["kind", "projectId", "itemId", "traversalId", "runId", "sourceRevision", "body"],
  properties: {
    kind: { const: "test" },
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    itemId: { $ref: "urn:factory:common:ItemId:1" },
    traversalId: { $ref: "urn:factory:common:Id:1" },
    runId: { $ref: "urn:factory:common:RunId:1" },
    sourceRevision: { type: "string", pattern: "^([0-9a-f]{40}|[0-9a-f]{64})$" },
    body: {
      type: "object",
      additionalProperties: false,
      required: ["path", "source"],
      properties: {
        path: { type: "string", minLength: 1, maxLength: 240 },
        source: { type: "string", pattern: "\\S", maxLength: 65536 },
      },
    },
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
const schema74 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:RunId:1",
  title: "RunId",
  description: "One run of an assignment (kernel RunId).",
  type: "string",
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
  "x-factory-brand": "RunId",
};
const pattern44 = new RegExp("^([0-9a-f]{40}|[0-9a-f]{64})$", "u");
const pattern45 = new RegExp("\\S", "u");
const func17 = req1.default;
function validate25(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:work:BugTest:1" */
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
    if (data.traversalId === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "traversalId" },
        message: "must have required property '" + "traversalId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.runId === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "runId" },
        message: "must have required property '" + "runId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.sourceRevision === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "sourceRevision" },
        message: "must have required property '" + "sourceRevision" + "'",
      };
      if (vErrors === null) {
        vErrors = [err5];
      } else {
        vErrors.push(err5);
      }
      errors++;
    }
    if (data.body === undefined) {
      const err6 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "body" },
        message: "must have required property '" + "body" + "'",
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
          key0 === "kind" ||
          key0 === "projectId" ||
          key0 === "itemId" ||
          key0 === "traversalId" ||
          key0 === "runId" ||
          key0 === "sourceRevision" ||
          key0 === "body"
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
    if (data.kind !== undefined) {
      if ("test" !== data.kind) {
        const err8 = {
          instancePath: instancePath + "/kind",
          schemaPath: "#/properties/kind/const",
          keyword: "const",
          params: { allowedValue: "test" },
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
    if (data.projectId !== undefined) {
      let data1 = data.projectId;
      if (typeof data1 === "string") {
        if (!pattern5.test(data1)) {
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
      let data2 = data.itemId;
      if (typeof data2 === "string") {
        if (!pattern5.test(data2)) {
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
      let data3 = data.traversalId;
      if (typeof data3 === "string") {
        if (!pattern5.test(data3)) {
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
    if (data.runId !== undefined) {
      let data4 = data.runId;
      if (typeof data4 === "string") {
        if (!pattern5.test(data4)) {
          const err15 = {
            instancePath: instancePath + "/runId",
            schemaPath: "urn:factory:common:RunId:1/pattern",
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
          instancePath: instancePath + "/runId",
          schemaPath: "urn:factory:common:RunId:1/type",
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
    if (data.sourceRevision !== undefined) {
      let data5 = data.sourceRevision;
      if (typeof data5 === "string") {
        if (!pattern44.test(data5)) {
          const err17 = {
            instancePath: instancePath + "/sourceRevision",
            schemaPath: "#/properties/sourceRevision/pattern",
            keyword: "pattern",
            params: { pattern: "^([0-9a-f]{40}|[0-9a-f]{64})$" },
            message: 'must match pattern "' + "^([0-9a-f]{40}|[0-9a-f]{64})$" + '"',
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
          instancePath: instancePath + "/sourceRevision",
          schemaPath: "#/properties/sourceRevision/type",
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
    if (data.body !== undefined) {
      let data6 = data.body;
      if (data6 && typeof data6 == "object" && !Array.isArray(data6)) {
        if (data6.path === undefined) {
          const err19 = {
            instancePath: instancePath + "/body",
            schemaPath: "#/properties/body/required",
            keyword: "required",
            params: { missingProperty: "path" },
            message: "must have required property '" + "path" + "'",
          };
          if (vErrors === null) {
            vErrors = [err19];
          } else {
            vErrors.push(err19);
          }
          errors++;
        }
        if (data6.source === undefined) {
          const err20 = {
            instancePath: instancePath + "/body",
            schemaPath: "#/properties/body/required",
            keyword: "required",
            params: { missingProperty: "source" },
            message: "must have required property '" + "source" + "'",
          };
          if (vErrors === null) {
            vErrors = [err20];
          } else {
            vErrors.push(err20);
          }
          errors++;
        }
        for (const key1 in data6) {
          if (!(key1 === "path" || key1 === "source")) {
            const err21 = {
              instancePath: instancePath + "/body",
              schemaPath: "#/properties/body/additionalProperties",
              keyword: "additionalProperties",
              params: { additionalProperty: key1 },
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
        if (data6.path !== undefined) {
          let data7 = data6.path;
          if (typeof data7 === "string") {
            if (func17(data7) > 240) {
              const err22 = {
                instancePath: instancePath + "/body/path",
                schemaPath: "#/properties/body/properties/path/maxLength",
                keyword: "maxLength",
                params: { limit: 240 },
                message: "must NOT have more than 240 characters",
              };
              if (vErrors === null) {
                vErrors = [err22];
              } else {
                vErrors.push(err22);
              }
              errors++;
            }
            if (func17(data7) < 1) {
              const err23 = {
                instancePath: instancePath + "/body/path",
                schemaPath: "#/properties/body/properties/path/minLength",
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
              instancePath: instancePath + "/body/path",
              schemaPath: "#/properties/body/properties/path/type",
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
        if (data6.source !== undefined) {
          let data8 = data6.source;
          if (typeof data8 === "string") {
            if (func17(data8) > 65536) {
              const err25 = {
                instancePath: instancePath + "/body/source",
                schemaPath: "#/properties/body/properties/source/maxLength",
                keyword: "maxLength",
                params: { limit: 65536 },
                message: "must NOT have more than 65536 characters",
              };
              if (vErrors === null) {
                vErrors = [err25];
              } else {
                vErrors.push(err25);
              }
              errors++;
            }
            if (!pattern45.test(data8)) {
              const err26 = {
                instancePath: instancePath + "/body/source",
                schemaPath: "#/properties/body/properties/source/pattern",
                keyword: "pattern",
                params: { pattern: "\\S" },
                message: 'must match pattern "' + "\\S" + '"',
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
              instancePath: instancePath + "/body/source",
              schemaPath: "#/properties/body/properties/source/type",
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
          instancePath: instancePath + "/body",
          schemaPath: "#/properties/body/type",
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
  validate25.errors = vErrors;
  return errors === 0;
}
validate25.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateBugTriage = validate26;
const schema75 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:work:BugTriage:1",
  title: "BugTriage",
  $comment: "lifecycle: draft.",
  description: "The host binds the agent's untrusted last message to its run and the source it read.",
  type: "object",
  additionalProperties: false,
  required: ["kind", "projectId", "itemId", "traversalId", "runId", "sourceRevision", "body"],
  properties: {
    kind: { const: "triage" },
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    itemId: { $ref: "urn:factory:common:ItemId:1" },
    traversalId: { $ref: "urn:factory:common:Id:1" },
    runId: { $ref: "urn:factory:common:RunId:1" },
    sourceRevision: { type: "string", pattern: "^([0-9a-f]{40}|[0-9a-f]{64})$" },
    body: {
      type: "object",
      additionalProperties: false,
      required: ["verdict", "severity", "finding"],
      properties: {
        verdict: {
          type: "string",
          enum: ["bug", "duplicate", "feature_request", "insufficient_information", "non_bug", "systemic_cause"],
        },
        severity: { type: "string", enum: ["low", "medium", "high", "critical"] },
        finding: { type: "string", pattern: "\\S", maxLength: 4000 },
      },
    },
  },
};
function validate26(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:work:BugTriage:1" */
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
    if (data.traversalId === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "traversalId" },
        message: "must have required property '" + "traversalId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.runId === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "runId" },
        message: "must have required property '" + "runId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.sourceRevision === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "sourceRevision" },
        message: "must have required property '" + "sourceRevision" + "'",
      };
      if (vErrors === null) {
        vErrors = [err5];
      } else {
        vErrors.push(err5);
      }
      errors++;
    }
    if (data.body === undefined) {
      const err6 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "body" },
        message: "must have required property '" + "body" + "'",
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
          key0 === "kind" ||
          key0 === "projectId" ||
          key0 === "itemId" ||
          key0 === "traversalId" ||
          key0 === "runId" ||
          key0 === "sourceRevision" ||
          key0 === "body"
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
    if (data.kind !== undefined) {
      if ("triage" !== data.kind) {
        const err8 = {
          instancePath: instancePath + "/kind",
          schemaPath: "#/properties/kind/const",
          keyword: "const",
          params: { allowedValue: "triage" },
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
    if (data.projectId !== undefined) {
      let data1 = data.projectId;
      if (typeof data1 === "string") {
        if (!pattern5.test(data1)) {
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
      let data2 = data.itemId;
      if (typeof data2 === "string") {
        if (!pattern5.test(data2)) {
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
      let data3 = data.traversalId;
      if (typeof data3 === "string") {
        if (!pattern5.test(data3)) {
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
    if (data.runId !== undefined) {
      let data4 = data.runId;
      if (typeof data4 === "string") {
        if (!pattern5.test(data4)) {
          const err15 = {
            instancePath: instancePath + "/runId",
            schemaPath: "urn:factory:common:RunId:1/pattern",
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
          instancePath: instancePath + "/runId",
          schemaPath: "urn:factory:common:RunId:1/type",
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
    if (data.sourceRevision !== undefined) {
      let data5 = data.sourceRevision;
      if (typeof data5 === "string") {
        if (!pattern44.test(data5)) {
          const err17 = {
            instancePath: instancePath + "/sourceRevision",
            schemaPath: "#/properties/sourceRevision/pattern",
            keyword: "pattern",
            params: { pattern: "^([0-9a-f]{40}|[0-9a-f]{64})$" },
            message: 'must match pattern "' + "^([0-9a-f]{40}|[0-9a-f]{64})$" + '"',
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
          instancePath: instancePath + "/sourceRevision",
          schemaPath: "#/properties/sourceRevision/type",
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
    if (data.body !== undefined) {
      let data6 = data.body;
      if (data6 && typeof data6 == "object" && !Array.isArray(data6)) {
        if (data6.verdict === undefined) {
          const err19 = {
            instancePath: instancePath + "/body",
            schemaPath: "#/properties/body/required",
            keyword: "required",
            params: { missingProperty: "verdict" },
            message: "must have required property '" + "verdict" + "'",
          };
          if (vErrors === null) {
            vErrors = [err19];
          } else {
            vErrors.push(err19);
          }
          errors++;
        }
        if (data6.severity === undefined) {
          const err20 = {
            instancePath: instancePath + "/body",
            schemaPath: "#/properties/body/required",
            keyword: "required",
            params: { missingProperty: "severity" },
            message: "must have required property '" + "severity" + "'",
          };
          if (vErrors === null) {
            vErrors = [err20];
          } else {
            vErrors.push(err20);
          }
          errors++;
        }
        if (data6.finding === undefined) {
          const err21 = {
            instancePath: instancePath + "/body",
            schemaPath: "#/properties/body/required",
            keyword: "required",
            params: { missingProperty: "finding" },
            message: "must have required property '" + "finding" + "'",
          };
          if (vErrors === null) {
            vErrors = [err21];
          } else {
            vErrors.push(err21);
          }
          errors++;
        }
        for (const key1 in data6) {
          if (!(key1 === "verdict" || key1 === "severity" || key1 === "finding")) {
            const err22 = {
              instancePath: instancePath + "/body",
              schemaPath: "#/properties/body/additionalProperties",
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
        if (data6.verdict !== undefined) {
          let data7 = data6.verdict;
          if (typeof data7 !== "string") {
            const err23 = {
              instancePath: instancePath + "/body/verdict",
              schemaPath: "#/properties/body/properties/verdict/type",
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
          if (
            !(
              data7 === "bug" ||
              data7 === "duplicate" ||
              data7 === "feature_request" ||
              data7 === "insufficient_information" ||
              data7 === "non_bug" ||
              data7 === "systemic_cause"
            )
          ) {
            const err24 = {
              instancePath: instancePath + "/body/verdict",
              schemaPath: "#/properties/body/properties/verdict/enum",
              keyword: "enum",
              params: { allowedValues: schema75.properties.body.properties.verdict.enum },
              message: "must be equal to one of the allowed values",
            };
            if (vErrors === null) {
              vErrors = [err24];
            } else {
              vErrors.push(err24);
            }
            errors++;
          }
        }
        if (data6.severity !== undefined) {
          let data8 = data6.severity;
          if (typeof data8 !== "string") {
            const err25 = {
              instancePath: instancePath + "/body/severity",
              schemaPath: "#/properties/body/properties/severity/type",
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
          if (!(data8 === "low" || data8 === "medium" || data8 === "high" || data8 === "critical")) {
            const err26 = {
              instancePath: instancePath + "/body/severity",
              schemaPath: "#/properties/body/properties/severity/enum",
              keyword: "enum",
              params: { allowedValues: schema75.properties.body.properties.severity.enum },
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
        if (data6.finding !== undefined) {
          let data9 = data6.finding;
          if (typeof data9 === "string") {
            if (func17(data9) > 4000) {
              const err27 = {
                instancePath: instancePath + "/body/finding",
                schemaPath: "#/properties/body/properties/finding/maxLength",
                keyword: "maxLength",
                params: { limit: 4000 },
                message: "must NOT have more than 4000 characters",
              };
              if (vErrors === null) {
                vErrors = [err27];
              } else {
                vErrors.push(err27);
              }
              errors++;
            }
            if (!pattern45.test(data9)) {
              const err28 = {
                instancePath: instancePath + "/body/finding",
                schemaPath: "#/properties/body/properties/finding/pattern",
                keyword: "pattern",
                params: { pattern: "\\S" },
                message: 'must match pattern "' + "\\S" + '"',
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
              instancePath: instancePath + "/body/finding",
              schemaPath: "#/properties/body/properties/finding/type",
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
          instancePath: instancePath + "/body",
          schemaPath: "#/properties/body/type",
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
  validate26.errors = vErrors;
  return errors === 0;
}
validate26.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateCancelWork = validate27;
const schema80 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:work:CancelWork:1",
  title: "CancelWork",
  $comment: "lifecycle: draft.",
  description: "Cancel the reviewed item or run.",
  type: "object",
  additionalProperties: false,
  required: ["target"],
  properties: {
    target: { $ref: "urn:factory:human-desk:DeskTarget:1" },
    reason: { type: "string", minLength: 1, maxLength: 65536 },
  },
};
const schema81 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:human-desk:DeskTarget:1",
  title: "DeskTarget",
  $comment: "lifecycle: draft.",
  description: "The reviewed destination of a control or instruction.",
  type: "object",
  discriminator: { propertyName: "variant" },
  oneOf: [
    { type: "object", additionalProperties: false, required: ["variant"], properties: { variant: { const: "item" } } },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "runId"],
      properties: { variant: { const: "run" }, runId: { $ref: "urn:factory:common:RunId:1" } },
    },
  ],
};
function validate28(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:human-desk:DeskTarget:1" */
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
      if (tag0 === "item") {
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
            if ("item" !== data.variant) {
              const err2 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/0/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "item" },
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
      } else if (tag0 === "run") {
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
          if (data.runId === undefined) {
            const err5 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "runId" },
              message: "must have required property '" + "runId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err5];
            } else {
              vErrors.push(err5);
            }
            errors++;
          }
          for (const key1 in data) {
            if (!(key1 === "variant" || key1 === "runId")) {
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
            if ("run" !== data.variant) {
              const err7 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/1/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "run" },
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
          if (data.runId !== undefined) {
            let data2 = data.runId;
            if (typeof data2 === "string") {
              if (!pattern5.test(data2)) {
                const err8 = {
                  instancePath: instancePath + "/runId",
                  schemaPath: "urn:factory:common:RunId:1/pattern",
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
                instancePath: instancePath + "/runId",
                schemaPath: "urn:factory:common:RunId:1/type",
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
            schemaPath: "#/oneOf/1/type",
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
        if (props0 !== true) {
          props0 = true;
        }
      } else {
        const err11 = {
          instancePath,
          schemaPath: "#/discriminator",
          keyword: "discriminator",
          params: { error: "mapping", tag: "variant", tagValue: tag0 },
          message: 'value of tag "variant" must be in oneOf',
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
        instancePath,
        schemaPath: "#/discriminator",
        keyword: "discriminator",
        params: { error: "tag", tag: "variant", tagValue: tag0 },
        message: 'tag "variant" must be string',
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
  validate28.errors = vErrors;
  evaluated0.props = props0;
  return errors === 0;
}
validate28.evaluated = { dynamicProps: true, dynamicItems: false };
function validate27(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:work:CancelWork:1" */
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
    if (data.target === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "target" },
        message: "must have required property '" + "target" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "target" || key0 === "reason")) {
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
    if (data.target !== undefined) {
      if (
        !validate28(data.target, {
          instancePath: instancePath + "/target",
          parentData: data,
          parentDataProperty: "target",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate28.errors : vErrors.concat(validate28.errors);
        errors = vErrors.length;
      }
    }
    if (data.reason !== undefined) {
      let data1 = data.reason;
      if (typeof data1 === "string") {
        if (func17(data1) > 65536) {
          const err2 = {
            instancePath: instancePath + "/reason",
            schemaPath: "#/properties/reason/maxLength",
            keyword: "maxLength",
            params: { limit: 65536 },
            message: "must NOT have more than 65536 characters",
          };
          if (vErrors === null) {
            vErrors = [err2];
          } else {
            vErrors.push(err2);
          }
          errors++;
        }
        if (func17(data1) < 1) {
          const err3 = {
            instancePath: instancePath + "/reason",
            schemaPath: "#/properties/reason/minLength",
            keyword: "minLength",
            params: { limit: 1 },
            message: "must NOT have fewer than 1 characters",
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
          instancePath: instancePath + "/reason",
          schemaPath: "#/properties/reason/type",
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
  validate27.errors = vErrors;
  return errors === 0;
}
validate27.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateDeliveryOrder = validate30;
const schema83 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:work:DeliveryOrder:1",
  title: "DeliveryOrder",
  $comment: "lifecycle: draft.",
  description:
    "The project's delivery turn and the order of changes eligible for delivery at one instant. Later approvals, pauses or releases can change the order.",
  type: "object",
  additionalProperties: false,
  required: ["projectId", "holder", "next"],
  properties: {
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    holder: {
      description:
        "The change that holds the turn, even during a pause or cleanup. A running change that lost its approval, or needs a new one after using it, no longer holds it once everything it sent is settled. claimedAt is when the item took the turn. stageId names the step of the work that took it.",
      type: "object",
      discriminator: { propertyName: "variant" },
      oneOf: [
        {
          type: "object",
          additionalProperties: false,
          required: ["variant"],
          properties: { variant: { const: "none" } },
        },
        {
          type: "object",
          additionalProperties: false,
          required: ["variant", "itemId", "stageId", "claimedAt"],
          properties: {
            variant: { const: "held" },
            itemId: { $ref: "urn:factory:common:ItemId:1" },
            stageId: { $ref: "urn:factory:common:Id:1" },
            claimedAt: { $ref: "urn:factory:common:Instant:1" },
          },
        },
      ],
    },
    next: {
      description:
        "Changes that can take the turn, first next, without the holder. Changes that are paused or still need approval are left out. An empty list means that no change is waiting that could take it now. The order is undecided if all waiters still need approval or a shipment blocks delivery without a holder.",
      type: "object",
      discriminator: { propertyName: "variant" },
      oneOf: [
        {
          type: "object",
          additionalProperties: false,
          required: ["variant"],
          properties: { variant: { const: "undecided" } },
        },
        {
          type: "object",
          additionalProperties: false,
          required: ["variant", "itemIds"],
          properties: {
            variant: { const: "ordered" },
            itemIds: { type: "array", uniqueItems: true, items: { $ref: "urn:factory:common:ItemId:1" } },
          },
        },
      ],
    },
  },
};
const schema87 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:Instant:1",
  title: "Instant",
  description:
    "A UTC instant in its one spelling, exactly what Date.prototype.toISOString produces. The wire form is this string, not the kernel Instant (epoch milliseconds).",
  type: "string",
  format: "date-time",
  pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$",
};
const pattern56 = new RegExp("^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$", "u");
const formats0 = req2["date-time"];
function validate30(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:work:DeliveryOrder:1" */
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
    if (data.holder === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "holder" },
        message: "must have required property '" + "holder" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.next === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "next" },
        message: "must have required property '" + "next" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "projectId" || key0 === "holder" || key0 === "next")) {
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
        if (!pattern5.test(data0)) {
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
    if (data.holder !== undefined) {
      let data1 = data.holder;
      if (data1 && typeof data1 == "object" && !Array.isArray(data1)) {
        const tag0 = data1.variant;
        if (typeof tag0 == "string") {
          if (tag0 === "none") {
            if (data1 && typeof data1 == "object" && !Array.isArray(data1)) {
              if (data1.variant === undefined) {
                const err6 = {
                  instancePath: instancePath + "/holder",
                  schemaPath: "#/properties/holder/oneOf/0/required",
                  keyword: "required",
                  params: { missingProperty: "variant" },
                  message: "must have required property '" + "variant" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err6];
                } else {
                  vErrors.push(err6);
                }
                errors++;
              }
              for (const key1 in data1) {
                if (!(key1 === "variant")) {
                  const err7 = {
                    instancePath: instancePath + "/holder",
                    schemaPath: "#/properties/holder/oneOf/0/additionalProperties",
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
                if ("none" !== data1.variant) {
                  const err8 = {
                    instancePath: instancePath + "/holder/variant",
                    schemaPath: "#/properties/holder/oneOf/0/properties/variant/const",
                    keyword: "const",
                    params: { allowedValue: "none" },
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
            } else {
              const err9 = {
                instancePath: instancePath + "/holder",
                schemaPath: "#/properties/holder/oneOf/0/type",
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
          } else if (tag0 === "held") {
            if (data1 && typeof data1 == "object" && !Array.isArray(data1)) {
              if (data1.variant === undefined) {
                const err10 = {
                  instancePath: instancePath + "/holder",
                  schemaPath: "#/properties/holder/oneOf/1/required",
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
              if (data1.itemId === undefined) {
                const err11 = {
                  instancePath: instancePath + "/holder",
                  schemaPath: "#/properties/holder/oneOf/1/required",
                  keyword: "required",
                  params: { missingProperty: "itemId" },
                  message: "must have required property '" + "itemId" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err11];
                } else {
                  vErrors.push(err11);
                }
                errors++;
              }
              if (data1.stageId === undefined) {
                const err12 = {
                  instancePath: instancePath + "/holder",
                  schemaPath: "#/properties/holder/oneOf/1/required",
                  keyword: "required",
                  params: { missingProperty: "stageId" },
                  message: "must have required property '" + "stageId" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err12];
                } else {
                  vErrors.push(err12);
                }
                errors++;
              }
              if (data1.claimedAt === undefined) {
                const err13 = {
                  instancePath: instancePath + "/holder",
                  schemaPath: "#/properties/holder/oneOf/1/required",
                  keyword: "required",
                  params: { missingProperty: "claimedAt" },
                  message: "must have required property '" + "claimedAt" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err13];
                } else {
                  vErrors.push(err13);
                }
                errors++;
              }
              for (const key2 in data1) {
                if (!(key2 === "variant" || key2 === "itemId" || key2 === "stageId" || key2 === "claimedAt")) {
                  const err14 = {
                    instancePath: instancePath + "/holder",
                    schemaPath: "#/properties/holder/oneOf/1/additionalProperties",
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
                if ("held" !== data1.variant) {
                  const err15 = {
                    instancePath: instancePath + "/holder/variant",
                    schemaPath: "#/properties/holder/oneOf/1/properties/variant/const",
                    keyword: "const",
                    params: { allowedValue: "held" },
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
              if (data1.itemId !== undefined) {
                let data4 = data1.itemId;
                if (typeof data4 === "string") {
                  if (!pattern5.test(data4)) {
                    const err16 = {
                      instancePath: instancePath + "/holder/itemId",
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
                    instancePath: instancePath + "/holder/itemId",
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
              if (data1.stageId !== undefined) {
                let data5 = data1.stageId;
                if (typeof data5 === "string") {
                  if (!pattern5.test(data5)) {
                    const err18 = {
                      instancePath: instancePath + "/holder/stageId",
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
                    instancePath: instancePath + "/holder/stageId",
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
              if (data1.claimedAt !== undefined) {
                let data6 = data1.claimedAt;
                if (typeof data6 === "string") {
                  if (!pattern56.test(data6)) {
                    const err20 = {
                      instancePath: instancePath + "/holder/claimedAt",
                      schemaPath: "urn:factory:common:Instant:1/pattern",
                      keyword: "pattern",
                      params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
                      message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
                    };
                    if (vErrors === null) {
                      vErrors = [err20];
                    } else {
                      vErrors.push(err20);
                    }
                    errors++;
                  }
                  if (!formats0(data6)) {
                    const err21 = {
                      instancePath: instancePath + "/holder/claimedAt",
                      schemaPath: "urn:factory:common:Instant:1/format",
                      keyword: "format",
                      params: { format: "date-time" },
                      message: 'must match format "' + "date-time" + '"',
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
                    instancePath: instancePath + "/holder/claimedAt",
                    schemaPath: "urn:factory:common:Instant:1/type",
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
                instancePath: instancePath + "/holder",
                schemaPath: "#/properties/holder/oneOf/1/type",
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
              instancePath: instancePath + "/holder",
              schemaPath: "#/properties/holder/discriminator",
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
            instancePath: instancePath + "/holder",
            schemaPath: "#/properties/holder/discriminator",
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
          instancePath: instancePath + "/holder",
          schemaPath: "#/properties/holder/type",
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
    if (data.next !== undefined) {
      let data7 = data.next;
      if (data7 && typeof data7 == "object" && !Array.isArray(data7)) {
        const tag1 = data7.variant;
        if (typeof tag1 == "string") {
          if (tag1 === "undecided") {
            if (data7 && typeof data7 == "object" && !Array.isArray(data7)) {
              if (data7.variant === undefined) {
                const err27 = {
                  instancePath: instancePath + "/next",
                  schemaPath: "#/properties/next/oneOf/0/required",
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
              for (const key3 in data7) {
                if (!(key3 === "variant")) {
                  const err28 = {
                    instancePath: instancePath + "/next",
                    schemaPath: "#/properties/next/oneOf/0/additionalProperties",
                    keyword: "additionalProperties",
                    params: { additionalProperty: key3 },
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
              if (data7.variant !== undefined) {
                if ("undecided" !== data7.variant) {
                  const err29 = {
                    instancePath: instancePath + "/next/variant",
                    schemaPath: "#/properties/next/oneOf/0/properties/variant/const",
                    keyword: "const",
                    params: { allowedValue: "undecided" },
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
            } else {
              const err30 = {
                instancePath: instancePath + "/next",
                schemaPath: "#/properties/next/oneOf/0/type",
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
            var props1 = true;
          } else if (tag1 === "ordered") {
            if (data7 && typeof data7 == "object" && !Array.isArray(data7)) {
              if (data7.variant === undefined) {
                const err31 = {
                  instancePath: instancePath + "/next",
                  schemaPath: "#/properties/next/oneOf/1/required",
                  keyword: "required",
                  params: { missingProperty: "variant" },
                  message: "must have required property '" + "variant" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err31];
                } else {
                  vErrors.push(err31);
                }
                errors++;
              }
              if (data7.itemIds === undefined) {
                const err32 = {
                  instancePath: instancePath + "/next",
                  schemaPath: "#/properties/next/oneOf/1/required",
                  keyword: "required",
                  params: { missingProperty: "itemIds" },
                  message: "must have required property '" + "itemIds" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err32];
                } else {
                  vErrors.push(err32);
                }
                errors++;
              }
              for (const key4 in data7) {
                if (!(key4 === "variant" || key4 === "itemIds")) {
                  const err33 = {
                    instancePath: instancePath + "/next",
                    schemaPath: "#/properties/next/oneOf/1/additionalProperties",
                    keyword: "additionalProperties",
                    params: { additionalProperty: key4 },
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
              if (data7.variant !== undefined) {
                if ("ordered" !== data7.variant) {
                  const err34 = {
                    instancePath: instancePath + "/next/variant",
                    schemaPath: "#/properties/next/oneOf/1/properties/variant/const",
                    keyword: "const",
                    params: { allowedValue: "ordered" },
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
              if (data7.itemIds !== undefined) {
                let data10 = data7.itemIds;
                if (Array.isArray(data10)) {
                  const len0 = data10.length;
                  for (let i0 = 0; i0 < len0; i0++) {
                    let data11 = data10[i0];
                    if (typeof data11 === "string") {
                      if (!pattern5.test(data11)) {
                        const err35 = {
                          instancePath: instancePath + "/next/itemIds/" + i0,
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
                        instancePath: instancePath + "/next/itemIds/" + i0,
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
                  let i1 = data10.length;
                  let j0;
                  if (i1 > 1) {
                    outer0: for (; i1--; ) {
                      for (j0 = i1; j0--; ) {
                        if (func0(data10[i1], data10[j0])) {
                          const err37 = {
                            instancePath: instancePath + "/next/itemIds",
                            schemaPath: "#/properties/next/oneOf/1/properties/itemIds/uniqueItems",
                            keyword: "uniqueItems",
                            params: { i: i1, j: j0 },
                            message: "must NOT have duplicate items (items ## " + j0 + " and " + i1 + " are identical)",
                          };
                          if (vErrors === null) {
                            vErrors = [err37];
                          } else {
                            vErrors.push(err37);
                          }
                          errors++;
                          break outer0;
                        }
                      }
                    }
                  }
                } else {
                  const err38 = {
                    instancePath: instancePath + "/next/itemIds",
                    schemaPath: "#/properties/next/oneOf/1/properties/itemIds/type",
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
                instancePath: instancePath + "/next",
                schemaPath: "#/properties/next/oneOf/1/type",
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
              instancePath: instancePath + "/next",
              schemaPath: "#/properties/next/discriminator",
              keyword: "discriminator",
              params: { error: "mapping", tag: "variant", tagValue: tag1 },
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
            instancePath: instancePath + "/next",
            schemaPath: "#/properties/next/discriminator",
            keyword: "discriminator",
            params: { error: "tag", tag: "variant", tagValue: tag1 },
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
          instancePath: instancePath + "/next",
          schemaPath: "#/properties/next/type",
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
      instancePath,
      schemaPath: "#/type",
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
  validate30.errors = vErrors;
  return errors === 0;
}
validate30.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateDissent = validate22;
export const validateItemLink = validate31;
const schema89 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:work:ItemLink:1",
  title: "ItemLink",
  description:
    "A typed link between two items of one project; an item never links to itself (rule link-not-self in src/rules-work.ts). Only spawned consumes lineage depth.",
  type: "object",
  additionalProperties: false,
  required: ["projectId", "sourceItemId", "targetItemId", "kind", "evidenceRef"],
  properties: {
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    sourceItemId: { $ref: "urn:factory:common:ItemId:1" },
    targetItemId: { $ref: "urn:factory:common:ItemId:1" },
    kind: { type: "string", enum: ["spawned", "blocks", "informs", "revisits", "relates"] },
    evidenceRef: { $ref: "urn:factory:common:Id:1" },
  },
};
function validate31(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:work:ItemLink:1" */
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
    if (data.sourceItemId === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "sourceItemId" },
        message: "must have required property '" + "sourceItemId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.targetItemId === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "targetItemId" },
        message: "must have required property '" + "targetItemId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.kind === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "kind" },
        message: "must have required property '" + "kind" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.evidenceRef === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "evidenceRef" },
        message: "must have required property '" + "evidenceRef" + "'",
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
          key0 === "sourceItemId" ||
          key0 === "targetItemId" ||
          key0 === "kind" ||
          key0 === "evidenceRef"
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
        if (!pattern5.test(data0)) {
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
    if (data.sourceItemId !== undefined) {
      let data1 = data.sourceItemId;
      if (typeof data1 === "string") {
        if (!pattern5.test(data1)) {
          const err8 = {
            instancePath: instancePath + "/sourceItemId",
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
          instancePath: instancePath + "/sourceItemId",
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
    if (data.targetItemId !== undefined) {
      let data2 = data.targetItemId;
      if (typeof data2 === "string") {
        if (!pattern5.test(data2)) {
          const err10 = {
            instancePath: instancePath + "/targetItemId",
            schemaPath: "urn:factory:common:ItemId:1/pattern",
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
          instancePath: instancePath + "/targetItemId",
          schemaPath: "urn:factory:common:ItemId:1/type",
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
    if (data.kind !== undefined) {
      let data3 = data.kind;
      if (typeof data3 !== "string") {
        const err12 = {
          instancePath: instancePath + "/kind",
          schemaPath: "#/properties/kind/type",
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
      if (
        !(
          data3 === "spawned" ||
          data3 === "blocks" ||
          data3 === "informs" ||
          data3 === "revisits" ||
          data3 === "relates"
        )
      ) {
        const err13 = {
          instancePath: instancePath + "/kind",
          schemaPath: "#/properties/kind/enum",
          keyword: "enum",
          params: { allowedValues: schema89.properties.kind.enum },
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
    if (data.evidenceRef !== undefined) {
      let data4 = data.evidenceRef;
      if (typeof data4 === "string") {
        if (!pattern5.test(data4)) {
          const err14 = {
            instancePath: instancePath + "/evidenceRef",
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
          instancePath: instancePath + "/evidenceRef",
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
  validate31.errors = vErrors;
  return errors === 0;
}
validate31.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateItemStatus = validate32;
const schema94 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:work:ItemStatus:1",
  title: "ItemStatus",
  description: "State of the item machine, or unknown when the reader has no reliable state.",
  type: "string",
  pattern: "^[a-z][a-z0-9_]{0,63}$",
  "x-factory-open": true,
  "x-extensible-enum": [
    "received",
    "triaging",
    "ready",
    "awaiting_type",
    "running",
    "paused",
    "parked_migration",
    "parked_runtime",
    "stopping",
    "delivered",
    "failed",
    "closed",
    "cancelled",
    "unknown",
  ],
};
function validate32(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:work:ItemStatus:1" */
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
    if (!pattern12.test(data)) {
      const err0 = {
        instancePath,
        schemaPath: "#/pattern",
        keyword: "pattern",
        params: { pattern: "^[a-z][a-z0-9_]{0,63}$" },
        message: 'must match pattern "' + "^[a-z][a-z0-9_]{0,63}$" + '"',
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
export const validateLineageGrant = validate33;
const schema95 = {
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
function validate33(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:work:LineageGrant:1" */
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
        if (!pattern5.test(data0)) {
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
            if (!pattern5.test(data2)) {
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
        if (!pattern5.test(data4)) {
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
  validate33.errors = vErrors;
  return errors === 0;
}
validate33.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateLinkedOutcome = validate34;
const schema99 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:work:LinkedOutcome:1",
  title: "LinkedOutcome",
  description:
    "A linked item's terminal outcome, with one typed disposition per waiting item: resume with updated criteria and inputs, or superseded by other items. Each waiter appears once (rule ids-distinct), is not the source item and is not superseded by itself (rule linked-outcome in src/rules-work.ts). A waiter left out ends unresolved.",
  type: "object",
  additionalProperties: false,
  required: ["sourceItemId", "outcomeRef", "waitingItems"],
  properties: {
    sourceItemId: { $ref: "urn:factory:common:ItemId:1" },
    outcomeRef: { $ref: "urn:factory:common:Id:1" },
    waitingItems: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["itemId", "disposition"],
        properties: {
          itemId: { $ref: "urn:factory:common:ItemId:1" },
          disposition: {
            type: "object",
            discriminator: { propertyName: "variant" },
            oneOf: [
              {
                type: "object",
                additionalProperties: false,
                required: ["variant", "criteriaRef", "inputRefs"],
                properties: {
                  variant: { const: "resume" },
                  criteriaRef: { $ref: "urn:factory:common:Id:1" },
                  inputRefs: {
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
                required: ["variant", "itemIds"],
                properties: {
                  variant: { const: "superseded_by" },
                  itemIds: {
                    type: "array",
                    minItems: 1,
                    items: { $ref: "urn:factory:common:ItemId:1" },
                    uniqueItems: true,
                    "x-factory-set": true,
                  },
                },
              },
            ],
          },
        },
      },
    },
  },
};
function validate34(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:work:LinkedOutcome:1" */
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
    if (data.sourceItemId === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "sourceItemId" },
        message: "must have required property '" + "sourceItemId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.outcomeRef === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "outcomeRef" },
        message: "must have required property '" + "outcomeRef" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.waitingItems === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "waitingItems" },
        message: "must have required property '" + "waitingItems" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "sourceItemId" || key0 === "outcomeRef" || key0 === "waitingItems")) {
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
    if (data.sourceItemId !== undefined) {
      let data0 = data.sourceItemId;
      if (typeof data0 === "string") {
        if (!pattern5.test(data0)) {
          const err4 = {
            instancePath: instancePath + "/sourceItemId",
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
          instancePath: instancePath + "/sourceItemId",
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
    if (data.outcomeRef !== undefined) {
      let data1 = data.outcomeRef;
      if (typeof data1 === "string") {
        if (!pattern5.test(data1)) {
          const err6 = {
            instancePath: instancePath + "/outcomeRef",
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
          instancePath: instancePath + "/outcomeRef",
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
    if (data.waitingItems !== undefined) {
      let data2 = data.waitingItems;
      if (Array.isArray(data2)) {
        const len0 = data2.length;
        for (let i0 = 0; i0 < len0; i0++) {
          let data3 = data2[i0];
          if (data3 && typeof data3 == "object" && !Array.isArray(data3)) {
            if (data3.itemId === undefined) {
              const err8 = {
                instancePath: instancePath + "/waitingItems/" + i0,
                schemaPath: "#/properties/waitingItems/items/required",
                keyword: "required",
                params: { missingProperty: "itemId" },
                message: "must have required property '" + "itemId" + "'",
              };
              if (vErrors === null) {
                vErrors = [err8];
              } else {
                vErrors.push(err8);
              }
              errors++;
            }
            if (data3.disposition === undefined) {
              const err9 = {
                instancePath: instancePath + "/waitingItems/" + i0,
                schemaPath: "#/properties/waitingItems/items/required",
                keyword: "required",
                params: { missingProperty: "disposition" },
                message: "must have required property '" + "disposition" + "'",
              };
              if (vErrors === null) {
                vErrors = [err9];
              } else {
                vErrors.push(err9);
              }
              errors++;
            }
            for (const key1 in data3) {
              if (!(key1 === "itemId" || key1 === "disposition")) {
                const err10 = {
                  instancePath: instancePath + "/waitingItems/" + i0,
                  schemaPath: "#/properties/waitingItems/items/additionalProperties",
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
            if (data3.itemId !== undefined) {
              let data4 = data3.itemId;
              if (typeof data4 === "string") {
                if (!pattern5.test(data4)) {
                  const err11 = {
                    instancePath: instancePath + "/waitingItems/" + i0 + "/itemId",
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
                  instancePath: instancePath + "/waitingItems/" + i0 + "/itemId",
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
            if (data3.disposition !== undefined) {
              let data5 = data3.disposition;
              if (data5 && typeof data5 == "object" && !Array.isArray(data5)) {
                const tag0 = data5.variant;
                if (typeof tag0 == "string") {
                  if (tag0 === "resume") {
                    if (data5 && typeof data5 == "object" && !Array.isArray(data5)) {
                      if (data5.variant === undefined) {
                        const err13 = {
                          instancePath: instancePath + "/waitingItems/" + i0 + "/disposition",
                          schemaPath: "#/properties/waitingItems/items/properties/disposition/oneOf/0/required",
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
                      if (data5.criteriaRef === undefined) {
                        const err14 = {
                          instancePath: instancePath + "/waitingItems/" + i0 + "/disposition",
                          schemaPath: "#/properties/waitingItems/items/properties/disposition/oneOf/0/required",
                          keyword: "required",
                          params: { missingProperty: "criteriaRef" },
                          message: "must have required property '" + "criteriaRef" + "'",
                        };
                        if (vErrors === null) {
                          vErrors = [err14];
                        } else {
                          vErrors.push(err14);
                        }
                        errors++;
                      }
                      if (data5.inputRefs === undefined) {
                        const err15 = {
                          instancePath: instancePath + "/waitingItems/" + i0 + "/disposition",
                          schemaPath: "#/properties/waitingItems/items/properties/disposition/oneOf/0/required",
                          keyword: "required",
                          params: { missingProperty: "inputRefs" },
                          message: "must have required property '" + "inputRefs" + "'",
                        };
                        if (vErrors === null) {
                          vErrors = [err15];
                        } else {
                          vErrors.push(err15);
                        }
                        errors++;
                      }
                      for (const key2 in data5) {
                        if (!(key2 === "variant" || key2 === "criteriaRef" || key2 === "inputRefs")) {
                          const err16 = {
                            instancePath: instancePath + "/waitingItems/" + i0 + "/disposition",
                            schemaPath:
                              "#/properties/waitingItems/items/properties/disposition/oneOf/0/additionalProperties",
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
                      if (data5.variant !== undefined) {
                        if ("resume" !== data5.variant) {
                          const err17 = {
                            instancePath: instancePath + "/waitingItems/" + i0 + "/disposition/variant",
                            schemaPath:
                              "#/properties/waitingItems/items/properties/disposition/oneOf/0/properties/variant/const",
                            keyword: "const",
                            params: { allowedValue: "resume" },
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
                      if (data5.criteriaRef !== undefined) {
                        let data7 = data5.criteriaRef;
                        if (typeof data7 === "string") {
                          if (!pattern5.test(data7)) {
                            const err18 = {
                              instancePath: instancePath + "/waitingItems/" + i0 + "/disposition/criteriaRef",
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
                            instancePath: instancePath + "/waitingItems/" + i0 + "/disposition/criteriaRef",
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
                      if (data5.inputRefs !== undefined) {
                        let data8 = data5.inputRefs;
                        if (Array.isArray(data8)) {
                          const len1 = data8.length;
                          for (let i1 = 0; i1 < len1; i1++) {
                            let data9 = data8[i1];
                            if (typeof data9 === "string") {
                              if (!pattern5.test(data9)) {
                                const err20 = {
                                  instancePath: instancePath + "/waitingItems/" + i0 + "/disposition/inputRefs/" + i1,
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
                                instancePath: instancePath + "/waitingItems/" + i0 + "/disposition/inputRefs/" + i1,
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
                          let i2 = data8.length;
                          let j0;
                          if (i2 > 1) {
                            outer0: for (; i2--; ) {
                              for (j0 = i2; j0--; ) {
                                if (func0(data8[i2], data8[j0])) {
                                  const err22 = {
                                    instancePath: instancePath + "/waitingItems/" + i0 + "/disposition/inputRefs",
                                    schemaPath:
                                      "#/properties/waitingItems/items/properties/disposition/oneOf/0/properties/inputRefs/uniqueItems",
                                    keyword: "uniqueItems",
                                    params: { i: i2, j: j0 },
                                    message:
                                      "must NOT have duplicate items (items ## " +
                                      j0 +
                                      " and " +
                                      i2 +
                                      " are identical)",
                                  };
                                  if (vErrors === null) {
                                    vErrors = [err22];
                                  } else {
                                    vErrors.push(err22);
                                  }
                                  errors++;
                                  break outer0;
                                }
                              }
                            }
                          }
                        } else {
                          const err23 = {
                            instancePath: instancePath + "/waitingItems/" + i0 + "/disposition/inputRefs",
                            schemaPath:
                              "#/properties/waitingItems/items/properties/disposition/oneOf/0/properties/inputRefs/type",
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
                        instancePath: instancePath + "/waitingItems/" + i0 + "/disposition",
                        schemaPath: "#/properties/waitingItems/items/properties/disposition/oneOf/0/type",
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
                  } else if (tag0 === "superseded_by") {
                    if (data5 && typeof data5 == "object" && !Array.isArray(data5)) {
                      if (data5.variant === undefined) {
                        const err25 = {
                          instancePath: instancePath + "/waitingItems/" + i0 + "/disposition",
                          schemaPath: "#/properties/waitingItems/items/properties/disposition/oneOf/1/required",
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
                      if (data5.itemIds === undefined) {
                        const err26 = {
                          instancePath: instancePath + "/waitingItems/" + i0 + "/disposition",
                          schemaPath: "#/properties/waitingItems/items/properties/disposition/oneOf/1/required",
                          keyword: "required",
                          params: { missingProperty: "itemIds" },
                          message: "must have required property '" + "itemIds" + "'",
                        };
                        if (vErrors === null) {
                          vErrors = [err26];
                        } else {
                          vErrors.push(err26);
                        }
                        errors++;
                      }
                      for (const key3 in data5) {
                        if (!(key3 === "variant" || key3 === "itemIds")) {
                          const err27 = {
                            instancePath: instancePath + "/waitingItems/" + i0 + "/disposition",
                            schemaPath:
                              "#/properties/waitingItems/items/properties/disposition/oneOf/1/additionalProperties",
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
                      if (data5.variant !== undefined) {
                        if ("superseded_by" !== data5.variant) {
                          const err28 = {
                            instancePath: instancePath + "/waitingItems/" + i0 + "/disposition/variant",
                            schemaPath:
                              "#/properties/waitingItems/items/properties/disposition/oneOf/1/properties/variant/const",
                            keyword: "const",
                            params: { allowedValue: "superseded_by" },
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
                      if (data5.itemIds !== undefined) {
                        let data11 = data5.itemIds;
                        if (Array.isArray(data11)) {
                          if (data11.length < 1) {
                            const err29 = {
                              instancePath: instancePath + "/waitingItems/" + i0 + "/disposition/itemIds",
                              schemaPath:
                                "#/properties/waitingItems/items/properties/disposition/oneOf/1/properties/itemIds/minItems",
                              keyword: "minItems",
                              params: { limit: 1 },
                              message: "must NOT have fewer than 1 items",
                            };
                            if (vErrors === null) {
                              vErrors = [err29];
                            } else {
                              vErrors.push(err29);
                            }
                            errors++;
                          }
                          const len2 = data11.length;
                          for (let i3 = 0; i3 < len2; i3++) {
                            let data12 = data11[i3];
                            if (typeof data12 === "string") {
                              if (!pattern5.test(data12)) {
                                const err30 = {
                                  instancePath: instancePath + "/waitingItems/" + i0 + "/disposition/itemIds/" + i3,
                                  schemaPath: "urn:factory:common:ItemId:1/pattern",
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
                                instancePath: instancePath + "/waitingItems/" + i0 + "/disposition/itemIds/" + i3,
                                schemaPath: "urn:factory:common:ItemId:1/type",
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
                          let i4 = data11.length;
                          let j1;
                          if (i4 > 1) {
                            outer1: for (; i4--; ) {
                              for (j1 = i4; j1--; ) {
                                if (func0(data11[i4], data11[j1])) {
                                  const err32 = {
                                    instancePath: instancePath + "/waitingItems/" + i0 + "/disposition/itemIds",
                                    schemaPath:
                                      "#/properties/waitingItems/items/properties/disposition/oneOf/1/properties/itemIds/uniqueItems",
                                    keyword: "uniqueItems",
                                    params: { i: i4, j: j1 },
                                    message:
                                      "must NOT have duplicate items (items ## " +
                                      j1 +
                                      " and " +
                                      i4 +
                                      " are identical)",
                                  };
                                  if (vErrors === null) {
                                    vErrors = [err32];
                                  } else {
                                    vErrors.push(err32);
                                  }
                                  errors++;
                                  break outer1;
                                }
                              }
                            }
                          }
                        } else {
                          const err33 = {
                            instancePath: instancePath + "/waitingItems/" + i0 + "/disposition/itemIds",
                            schemaPath:
                              "#/properties/waitingItems/items/properties/disposition/oneOf/1/properties/itemIds/type",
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
                    } else {
                      const err34 = {
                        instancePath: instancePath + "/waitingItems/" + i0 + "/disposition",
                        schemaPath: "#/properties/waitingItems/items/properties/disposition/oneOf/1/type",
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
                    if (props0 !== true) {
                      props0 = true;
                    }
                  } else {
                    const err35 = {
                      instancePath: instancePath + "/waitingItems/" + i0 + "/disposition",
                      schemaPath: "#/properties/waitingItems/items/properties/disposition/discriminator",
                      keyword: "discriminator",
                      params: { error: "mapping", tag: "variant", tagValue: tag0 },
                      message: 'value of tag "variant" must be in oneOf',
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
                    instancePath: instancePath + "/waitingItems/" + i0 + "/disposition",
                    schemaPath: "#/properties/waitingItems/items/properties/disposition/discriminator",
                    keyword: "discriminator",
                    params: { error: "tag", tag: "variant", tagValue: tag0 },
                    message: 'tag "variant" must be string',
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
                  instancePath: instancePath + "/waitingItems/" + i0 + "/disposition",
                  schemaPath: "#/properties/waitingItems/items/properties/disposition/type",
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
              instancePath: instancePath + "/waitingItems/" + i0,
              schemaPath: "#/properties/waitingItems/items/type",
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
          instancePath: instancePath + "/waitingItems",
          schemaPath: "#/properties/waitingItems/type",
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
  } else {
    const err40 = {
      instancePath,
      schemaPath: "#/type",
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
  validate34.errors = vErrors;
  return errors === 0;
}
validate34.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateOutcomeInputs = validate35;
const schema106 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:work:OutcomeInputs:1",
  title: "OutcomeInputs",
  $comment:
    "lifecycle: draft. The design names this shape without fields; the owning feature sets the final fields before it moves to published.",
  description: "The input of knowledge.recordAdr.v1: the architecture outcome to record, for one revision of an item.",
  type: "object",
  additionalProperties: false,
  required: ["itemId", "revision", "outcome"],
  properties: {
    itemId: { $ref: "urn:factory:common:ItemId:1" },
    revision: { $ref: "urn:factory:common:Id:1" },
    outcome: { $ref: "urn:factory:work:ArchitectureOutcome:1" },
  },
};
function validate35(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:work:OutcomeInputs:1" */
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
      if (!(key0 === "itemId" || key0 === "revision" || key0 === "outcome")) {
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
    if (data.itemId !== undefined) {
      let data0 = data.itemId;
      if (typeof data0 === "string") {
        if (!pattern5.test(data0)) {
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
    if (data.revision !== undefined) {
      let data1 = data.revision;
      if (typeof data1 === "string") {
        if (!pattern5.test(data1)) {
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
    if (data.outcome !== undefined) {
      if (
        !validate21(data.outcome, {
          instancePath: instancePath + "/outcome",
          parentData: data,
          parentDataProperty: "outcome",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate21.errors : vErrors.concat(validate21.errors);
        errors = vErrors.length;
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
  validate35.errors = vErrors;
  return errors === 0;
}
validate35.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validatePauseWork = validate37;
const schema109 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:work:PauseWork:1",
  title: "PauseWork",
  $comment: "lifecycle: draft.",
  description: "Pause admission for the reviewed item.",
  type: "object",
  additionalProperties: false,
  properties: {},
};
function validate37(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:work:PauseWork:1" */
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
    for (const key0 in data) {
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
  } else {
    const err1 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "object" },
      message: "must be object",
    };
    if (vErrors === null) {
      vErrors = [err1];
    } else {
      vErrors.push(err1);
    }
    errors++;
  }
  validate37.errors = vErrors;
  return errors === 0;
}
validate37.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateResearchBrief = validate38;
const schema110 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:work:ResearchBrief:1",
  title: "ResearchBrief",
  description: "The host binds the agent's untrusted last message to its run and the source it read.",
  type: "object",
  additionalProperties: false,
  required: ["kind", "projectId", "itemId", "traversalId", "runId", "sourceRevision", "body"],
  properties: {
    kind: { const: "brief" },
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    itemId: { $ref: "urn:factory:common:ItemId:1" },
    traversalId: { $ref: "urn:factory:common:Id:1" },
    runId: { $ref: "urn:factory:common:RunId:1" },
    sourceRevision: { type: "string", pattern: "^([0-9a-f]{40}|[0-9a-f]{64})$" },
    body: {
      type: "object",
      additionalProperties: false,
      required: ["summary", "questions", "directions"],
      properties: {
        summary: { type: "string", pattern: "\\S", maxLength: 2000 },
        questions: {
          type: "array",
          minItems: 1,
          maxItems: 10,
          items: { type: "string", pattern: "\\S", maxLength: 500 },
        },
        directions: {
          type: "array",
          minItems: 2,
          maxItems: 6,
          uniqueItems: true,
          items: { type: "string", pattern: "\\S", maxLength: 500 },
        },
      },
    },
  },
};
function validate38(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:work:ResearchBrief:1" */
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
    if (data.traversalId === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "traversalId" },
        message: "must have required property '" + "traversalId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.runId === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "runId" },
        message: "must have required property '" + "runId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.sourceRevision === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "sourceRevision" },
        message: "must have required property '" + "sourceRevision" + "'",
      };
      if (vErrors === null) {
        vErrors = [err5];
      } else {
        vErrors.push(err5);
      }
      errors++;
    }
    if (data.body === undefined) {
      const err6 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "body" },
        message: "must have required property '" + "body" + "'",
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
          key0 === "kind" ||
          key0 === "projectId" ||
          key0 === "itemId" ||
          key0 === "traversalId" ||
          key0 === "runId" ||
          key0 === "sourceRevision" ||
          key0 === "body"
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
    if (data.kind !== undefined) {
      if ("brief" !== data.kind) {
        const err8 = {
          instancePath: instancePath + "/kind",
          schemaPath: "#/properties/kind/const",
          keyword: "const",
          params: { allowedValue: "brief" },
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
    if (data.projectId !== undefined) {
      let data1 = data.projectId;
      if (typeof data1 === "string") {
        if (!pattern5.test(data1)) {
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
      let data2 = data.itemId;
      if (typeof data2 === "string") {
        if (!pattern5.test(data2)) {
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
      let data3 = data.traversalId;
      if (typeof data3 === "string") {
        if (!pattern5.test(data3)) {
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
    if (data.runId !== undefined) {
      let data4 = data.runId;
      if (typeof data4 === "string") {
        if (!pattern5.test(data4)) {
          const err15 = {
            instancePath: instancePath + "/runId",
            schemaPath: "urn:factory:common:RunId:1/pattern",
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
          instancePath: instancePath + "/runId",
          schemaPath: "urn:factory:common:RunId:1/type",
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
    if (data.sourceRevision !== undefined) {
      let data5 = data.sourceRevision;
      if (typeof data5 === "string") {
        if (!pattern44.test(data5)) {
          const err17 = {
            instancePath: instancePath + "/sourceRevision",
            schemaPath: "#/properties/sourceRevision/pattern",
            keyword: "pattern",
            params: { pattern: "^([0-9a-f]{40}|[0-9a-f]{64})$" },
            message: 'must match pattern "' + "^([0-9a-f]{40}|[0-9a-f]{64})$" + '"',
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
          instancePath: instancePath + "/sourceRevision",
          schemaPath: "#/properties/sourceRevision/type",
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
    if (data.body !== undefined) {
      let data6 = data.body;
      if (data6 && typeof data6 == "object" && !Array.isArray(data6)) {
        if (data6.summary === undefined) {
          const err19 = {
            instancePath: instancePath + "/body",
            schemaPath: "#/properties/body/required",
            keyword: "required",
            params: { missingProperty: "summary" },
            message: "must have required property '" + "summary" + "'",
          };
          if (vErrors === null) {
            vErrors = [err19];
          } else {
            vErrors.push(err19);
          }
          errors++;
        }
        if (data6.questions === undefined) {
          const err20 = {
            instancePath: instancePath + "/body",
            schemaPath: "#/properties/body/required",
            keyword: "required",
            params: { missingProperty: "questions" },
            message: "must have required property '" + "questions" + "'",
          };
          if (vErrors === null) {
            vErrors = [err20];
          } else {
            vErrors.push(err20);
          }
          errors++;
        }
        if (data6.directions === undefined) {
          const err21 = {
            instancePath: instancePath + "/body",
            schemaPath: "#/properties/body/required",
            keyword: "required",
            params: { missingProperty: "directions" },
            message: "must have required property '" + "directions" + "'",
          };
          if (vErrors === null) {
            vErrors = [err21];
          } else {
            vErrors.push(err21);
          }
          errors++;
        }
        for (const key1 in data6) {
          if (!(key1 === "summary" || key1 === "questions" || key1 === "directions")) {
            const err22 = {
              instancePath: instancePath + "/body",
              schemaPath: "#/properties/body/additionalProperties",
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
        if (data6.summary !== undefined) {
          let data7 = data6.summary;
          if (typeof data7 === "string") {
            if (func17(data7) > 2000) {
              const err23 = {
                instancePath: instancePath + "/body/summary",
                schemaPath: "#/properties/body/properties/summary/maxLength",
                keyword: "maxLength",
                params: { limit: 2000 },
                message: "must NOT have more than 2000 characters",
              };
              if (vErrors === null) {
                vErrors = [err23];
              } else {
                vErrors.push(err23);
              }
              errors++;
            }
            if (!pattern45.test(data7)) {
              const err24 = {
                instancePath: instancePath + "/body/summary",
                schemaPath: "#/properties/body/properties/summary/pattern",
                keyword: "pattern",
                params: { pattern: "\\S" },
                message: 'must match pattern "' + "\\S" + '"',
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
              instancePath: instancePath + "/body/summary",
              schemaPath: "#/properties/body/properties/summary/type",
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
        if (data6.questions !== undefined) {
          let data8 = data6.questions;
          if (Array.isArray(data8)) {
            if (data8.length > 10) {
              const err26 = {
                instancePath: instancePath + "/body/questions",
                schemaPath: "#/properties/body/properties/questions/maxItems",
                keyword: "maxItems",
                params: { limit: 10 },
                message: "must NOT have more than 10 items",
              };
              if (vErrors === null) {
                vErrors = [err26];
              } else {
                vErrors.push(err26);
              }
              errors++;
            }
            if (data8.length < 1) {
              const err27 = {
                instancePath: instancePath + "/body/questions",
                schemaPath: "#/properties/body/properties/questions/minItems",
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
              if (typeof data9 === "string") {
                if (func17(data9) > 500) {
                  const err28 = {
                    instancePath: instancePath + "/body/questions/" + i0,
                    schemaPath: "#/properties/body/properties/questions/items/maxLength",
                    keyword: "maxLength",
                    params: { limit: 500 },
                    message: "must NOT have more than 500 characters",
                  };
                  if (vErrors === null) {
                    vErrors = [err28];
                  } else {
                    vErrors.push(err28);
                  }
                  errors++;
                }
                if (!pattern45.test(data9)) {
                  const err29 = {
                    instancePath: instancePath + "/body/questions/" + i0,
                    schemaPath: "#/properties/body/properties/questions/items/pattern",
                    keyword: "pattern",
                    params: { pattern: "\\S" },
                    message: 'must match pattern "' + "\\S" + '"',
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
                  instancePath: instancePath + "/body/questions/" + i0,
                  schemaPath: "#/properties/body/properties/questions/items/type",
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
          } else {
            const err31 = {
              instancePath: instancePath + "/body/questions",
              schemaPath: "#/properties/body/properties/questions/type",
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
        if (data6.directions !== undefined) {
          let data10 = data6.directions;
          if (Array.isArray(data10)) {
            if (data10.length > 6) {
              const err32 = {
                instancePath: instancePath + "/body/directions",
                schemaPath: "#/properties/body/properties/directions/maxItems",
                keyword: "maxItems",
                params: { limit: 6 },
                message: "must NOT have more than 6 items",
              };
              if (vErrors === null) {
                vErrors = [err32];
              } else {
                vErrors.push(err32);
              }
              errors++;
            }
            if (data10.length < 2) {
              const err33 = {
                instancePath: instancePath + "/body/directions",
                schemaPath: "#/properties/body/properties/directions/minItems",
                keyword: "minItems",
                params: { limit: 2 },
                message: "must NOT have fewer than 2 items",
              };
              if (vErrors === null) {
                vErrors = [err33];
              } else {
                vErrors.push(err33);
              }
              errors++;
            }
            const len1 = data10.length;
            for (let i1 = 0; i1 < len1; i1++) {
              let data11 = data10[i1];
              if (typeof data11 === "string") {
                if (func17(data11) > 500) {
                  const err34 = {
                    instancePath: instancePath + "/body/directions/" + i1,
                    schemaPath: "#/properties/body/properties/directions/items/maxLength",
                    keyword: "maxLength",
                    params: { limit: 500 },
                    message: "must NOT have more than 500 characters",
                  };
                  if (vErrors === null) {
                    vErrors = [err34];
                  } else {
                    vErrors.push(err34);
                  }
                  errors++;
                }
                if (!pattern45.test(data11)) {
                  const err35 = {
                    instancePath: instancePath + "/body/directions/" + i1,
                    schemaPath: "#/properties/body/properties/directions/items/pattern",
                    keyword: "pattern",
                    params: { pattern: "\\S" },
                    message: 'must match pattern "' + "\\S" + '"',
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
                  instancePath: instancePath + "/body/directions/" + i1,
                  schemaPath: "#/properties/body/properties/directions/items/type",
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
            let i2 = data10.length;
            let j0;
            if (i2 > 1) {
              const indices0 = {};
              for (; i2--; ) {
                let item0 = data10[i2];
                if (typeof item0 !== "string") {
                  continue;
                }
                if (typeof indices0[item0] == "number") {
                  j0 = indices0[item0];
                  const err37 = {
                    instancePath: instancePath + "/body/directions",
                    schemaPath: "#/properties/body/properties/directions/uniqueItems",
                    keyword: "uniqueItems",
                    params: { i: i2, j: j0 },
                    message: "must NOT have duplicate items (items ## " + j0 + " and " + i2 + " are identical)",
                  };
                  if (vErrors === null) {
                    vErrors = [err37];
                  } else {
                    vErrors.push(err37);
                  }
                  errors++;
                  break;
                }
                indices0[item0] = i2;
              }
            }
          } else {
            const err38 = {
              instancePath: instancePath + "/body/directions",
              schemaPath: "#/properties/body/properties/directions/type",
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
          instancePath: instancePath + "/body",
          schemaPath: "#/properties/body/type",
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
      instancePath,
      schemaPath: "#/type",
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
  validate38.errors = vErrors;
  return errors === 0;
}
validate38.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateResearchReport = validate39;
const schema115 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:work:ResearchReport:1",
  title: "ResearchReport",
  description: "The host binds the agent's untrusted last message to its run and the source it read.",
  type: "object",
  additionalProperties: false,
  required: ["kind", "projectId", "itemId", "traversalId", "runId", "sourceRevision", "body"],
  properties: {
    kind: { const: "report" },
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    itemId: { $ref: "urn:factory:common:ItemId:1" },
    traversalId: { $ref: "urn:factory:common:Id:1" },
    runId: { $ref: "urn:factory:common:RunId:1" },
    sourceRevision: { type: "string", pattern: "^([0-9a-f]{40}|[0-9a-f]{64})$" },
    body: {
      type: "object",
      additionalProperties: false,
      required: ["findings", "references", "unverified", "recommendations", "followUps"],
      properties: {
        findings: { type: "string", pattern: "\\S", maxLength: 16000 },
        references: {
          type: "array",
          minItems: 1,
          maxItems: 20,
          items: {
            type: "object",
            additionalProperties: false,
            required: ["path", "line"],
            properties: {
              path: { type: "string", pattern: "^[a-zA-Z0-9._/-]+$", maxLength: 512 },
              line: { type: "integer", minimum: 1, maximum: 10000000 },
            },
          },
        },
        unverified: { type: "string", pattern: "\\S", maxLength: 4000 },
        recommendations: { type: "string", pattern: "\\S", maxLength: 4000 },
        followUps: { type: "string", pattern: "\\S", maxLength: 4000 },
      },
    },
  },
};
const pattern88 = new RegExp("^[a-zA-Z0-9._/-]+$", "u");
function validate39(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:work:ResearchReport:1" */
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
    if (data.traversalId === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "traversalId" },
        message: "must have required property '" + "traversalId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.runId === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "runId" },
        message: "must have required property '" + "runId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.sourceRevision === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "sourceRevision" },
        message: "must have required property '" + "sourceRevision" + "'",
      };
      if (vErrors === null) {
        vErrors = [err5];
      } else {
        vErrors.push(err5);
      }
      errors++;
    }
    if (data.body === undefined) {
      const err6 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "body" },
        message: "must have required property '" + "body" + "'",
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
          key0 === "kind" ||
          key0 === "projectId" ||
          key0 === "itemId" ||
          key0 === "traversalId" ||
          key0 === "runId" ||
          key0 === "sourceRevision" ||
          key0 === "body"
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
    if (data.kind !== undefined) {
      if ("report" !== data.kind) {
        const err8 = {
          instancePath: instancePath + "/kind",
          schemaPath: "#/properties/kind/const",
          keyword: "const",
          params: { allowedValue: "report" },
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
    if (data.projectId !== undefined) {
      let data1 = data.projectId;
      if (typeof data1 === "string") {
        if (!pattern5.test(data1)) {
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
      let data2 = data.itemId;
      if (typeof data2 === "string") {
        if (!pattern5.test(data2)) {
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
      let data3 = data.traversalId;
      if (typeof data3 === "string") {
        if (!pattern5.test(data3)) {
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
    if (data.runId !== undefined) {
      let data4 = data.runId;
      if (typeof data4 === "string") {
        if (!pattern5.test(data4)) {
          const err15 = {
            instancePath: instancePath + "/runId",
            schemaPath: "urn:factory:common:RunId:1/pattern",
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
          instancePath: instancePath + "/runId",
          schemaPath: "urn:factory:common:RunId:1/type",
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
    if (data.sourceRevision !== undefined) {
      let data5 = data.sourceRevision;
      if (typeof data5 === "string") {
        if (!pattern44.test(data5)) {
          const err17 = {
            instancePath: instancePath + "/sourceRevision",
            schemaPath: "#/properties/sourceRevision/pattern",
            keyword: "pattern",
            params: { pattern: "^([0-9a-f]{40}|[0-9a-f]{64})$" },
            message: 'must match pattern "' + "^([0-9a-f]{40}|[0-9a-f]{64})$" + '"',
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
          instancePath: instancePath + "/sourceRevision",
          schemaPath: "#/properties/sourceRevision/type",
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
    if (data.body !== undefined) {
      let data6 = data.body;
      if (data6 && typeof data6 == "object" && !Array.isArray(data6)) {
        if (data6.findings === undefined) {
          const err19 = {
            instancePath: instancePath + "/body",
            schemaPath: "#/properties/body/required",
            keyword: "required",
            params: { missingProperty: "findings" },
            message: "must have required property '" + "findings" + "'",
          };
          if (vErrors === null) {
            vErrors = [err19];
          } else {
            vErrors.push(err19);
          }
          errors++;
        }
        if (data6.references === undefined) {
          const err20 = {
            instancePath: instancePath + "/body",
            schemaPath: "#/properties/body/required",
            keyword: "required",
            params: { missingProperty: "references" },
            message: "must have required property '" + "references" + "'",
          };
          if (vErrors === null) {
            vErrors = [err20];
          } else {
            vErrors.push(err20);
          }
          errors++;
        }
        if (data6.unverified === undefined) {
          const err21 = {
            instancePath: instancePath + "/body",
            schemaPath: "#/properties/body/required",
            keyword: "required",
            params: { missingProperty: "unverified" },
            message: "must have required property '" + "unverified" + "'",
          };
          if (vErrors === null) {
            vErrors = [err21];
          } else {
            vErrors.push(err21);
          }
          errors++;
        }
        if (data6.recommendations === undefined) {
          const err22 = {
            instancePath: instancePath + "/body",
            schemaPath: "#/properties/body/required",
            keyword: "required",
            params: { missingProperty: "recommendations" },
            message: "must have required property '" + "recommendations" + "'",
          };
          if (vErrors === null) {
            vErrors = [err22];
          } else {
            vErrors.push(err22);
          }
          errors++;
        }
        if (data6.followUps === undefined) {
          const err23 = {
            instancePath: instancePath + "/body",
            schemaPath: "#/properties/body/required",
            keyword: "required",
            params: { missingProperty: "followUps" },
            message: "must have required property '" + "followUps" + "'",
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
              key1 === "findings" ||
              key1 === "references" ||
              key1 === "unverified" ||
              key1 === "recommendations" ||
              key1 === "followUps"
            )
          ) {
            const err24 = {
              instancePath: instancePath + "/body",
              schemaPath: "#/properties/body/additionalProperties",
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
        if (data6.findings !== undefined) {
          let data7 = data6.findings;
          if (typeof data7 === "string") {
            if (func17(data7) > 16000) {
              const err25 = {
                instancePath: instancePath + "/body/findings",
                schemaPath: "#/properties/body/properties/findings/maxLength",
                keyword: "maxLength",
                params: { limit: 16000 },
                message: "must NOT have more than 16000 characters",
              };
              if (vErrors === null) {
                vErrors = [err25];
              } else {
                vErrors.push(err25);
              }
              errors++;
            }
            if (!pattern45.test(data7)) {
              const err26 = {
                instancePath: instancePath + "/body/findings",
                schemaPath: "#/properties/body/properties/findings/pattern",
                keyword: "pattern",
                params: { pattern: "\\S" },
                message: 'must match pattern "' + "\\S" + '"',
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
              instancePath: instancePath + "/body/findings",
              schemaPath: "#/properties/body/properties/findings/type",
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
        if (data6.references !== undefined) {
          let data8 = data6.references;
          if (Array.isArray(data8)) {
            if (data8.length > 20) {
              const err28 = {
                instancePath: instancePath + "/body/references",
                schemaPath: "#/properties/body/properties/references/maxItems",
                keyword: "maxItems",
                params: { limit: 20 },
                message: "must NOT have more than 20 items",
              };
              if (vErrors === null) {
                vErrors = [err28];
              } else {
                vErrors.push(err28);
              }
              errors++;
            }
            if (data8.length < 1) {
              const err29 = {
                instancePath: instancePath + "/body/references",
                schemaPath: "#/properties/body/properties/references/minItems",
                keyword: "minItems",
                params: { limit: 1 },
                message: "must NOT have fewer than 1 items",
              };
              if (vErrors === null) {
                vErrors = [err29];
              } else {
                vErrors.push(err29);
              }
              errors++;
            }
            const len0 = data8.length;
            for (let i0 = 0; i0 < len0; i0++) {
              let data9 = data8[i0];
              if (data9 && typeof data9 == "object" && !Array.isArray(data9)) {
                if (data9.path === undefined) {
                  const err30 = {
                    instancePath: instancePath + "/body/references/" + i0,
                    schemaPath: "#/properties/body/properties/references/items/required",
                    keyword: "required",
                    params: { missingProperty: "path" },
                    message: "must have required property '" + "path" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err30];
                  } else {
                    vErrors.push(err30);
                  }
                  errors++;
                }
                if (data9.line === undefined) {
                  const err31 = {
                    instancePath: instancePath + "/body/references/" + i0,
                    schemaPath: "#/properties/body/properties/references/items/required",
                    keyword: "required",
                    params: { missingProperty: "line" },
                    message: "must have required property '" + "line" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err31];
                  } else {
                    vErrors.push(err31);
                  }
                  errors++;
                }
                for (const key2 in data9) {
                  if (!(key2 === "path" || key2 === "line")) {
                    const err32 = {
                      instancePath: instancePath + "/body/references/" + i0,
                      schemaPath: "#/properties/body/properties/references/items/additionalProperties",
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
                if (data9.path !== undefined) {
                  let data10 = data9.path;
                  if (typeof data10 === "string") {
                    if (func17(data10) > 512) {
                      const err33 = {
                        instancePath: instancePath + "/body/references/" + i0 + "/path",
                        schemaPath: "#/properties/body/properties/references/items/properties/path/maxLength",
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
                    if (!pattern88.test(data10)) {
                      const err34 = {
                        instancePath: instancePath + "/body/references/" + i0 + "/path",
                        schemaPath: "#/properties/body/properties/references/items/properties/path/pattern",
                        keyword: "pattern",
                        params: { pattern: "^[a-zA-Z0-9._/-]+$" },
                        message: 'must match pattern "' + "^[a-zA-Z0-9._/-]+$" + '"',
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
                      instancePath: instancePath + "/body/references/" + i0 + "/path",
                      schemaPath: "#/properties/body/properties/references/items/properties/path/type",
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
                if (data9.line !== undefined) {
                  let data11 = data9.line;
                  if (!(typeof data11 == "number" && !(data11 % 1) && !isNaN(data11) && isFinite(data11))) {
                    const err36 = {
                      instancePath: instancePath + "/body/references/" + i0 + "/line",
                      schemaPath: "#/properties/body/properties/references/items/properties/line/type",
                      keyword: "type",
                      params: { type: "integer" },
                      message: "must be integer",
                    };
                    if (vErrors === null) {
                      vErrors = [err36];
                    } else {
                      vErrors.push(err36);
                    }
                    errors++;
                  }
                  if (typeof data11 == "number" && isFinite(data11)) {
                    if (data11 > 10000000 || isNaN(data11)) {
                      const err37 = {
                        instancePath: instancePath + "/body/references/" + i0 + "/line",
                        schemaPath: "#/properties/body/properties/references/items/properties/line/maximum",
                        keyword: "maximum",
                        params: { comparison: "<=", limit: 10000000 },
                        message: "must be <= 10000000",
                      };
                      if (vErrors === null) {
                        vErrors = [err37];
                      } else {
                        vErrors.push(err37);
                      }
                      errors++;
                    }
                    if (data11 < 1 || isNaN(data11)) {
                      const err38 = {
                        instancePath: instancePath + "/body/references/" + i0 + "/line",
                        schemaPath: "#/properties/body/properties/references/items/properties/line/minimum",
                        keyword: "minimum",
                        params: { comparison: ">=", limit: 1 },
                        message: "must be >= 1",
                      };
                      if (vErrors === null) {
                        vErrors = [err38];
                      } else {
                        vErrors.push(err38);
                      }
                      errors++;
                    }
                  }
                }
              } else {
                const err39 = {
                  instancePath: instancePath + "/body/references/" + i0,
                  schemaPath: "#/properties/body/properties/references/items/type",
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
              instancePath: instancePath + "/body/references",
              schemaPath: "#/properties/body/properties/references/type",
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
        if (data6.unverified !== undefined) {
          let data12 = data6.unverified;
          if (typeof data12 === "string") {
            if (func17(data12) > 4000) {
              const err41 = {
                instancePath: instancePath + "/body/unverified",
                schemaPath: "#/properties/body/properties/unverified/maxLength",
                keyword: "maxLength",
                params: { limit: 4000 },
                message: "must NOT have more than 4000 characters",
              };
              if (vErrors === null) {
                vErrors = [err41];
              } else {
                vErrors.push(err41);
              }
              errors++;
            }
            if (!pattern45.test(data12)) {
              const err42 = {
                instancePath: instancePath + "/body/unverified",
                schemaPath: "#/properties/body/properties/unverified/pattern",
                keyword: "pattern",
                params: { pattern: "\\S" },
                message: 'must match pattern "' + "\\S" + '"',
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
              instancePath: instancePath + "/body/unverified",
              schemaPath: "#/properties/body/properties/unverified/type",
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
        if (data6.recommendations !== undefined) {
          let data13 = data6.recommendations;
          if (typeof data13 === "string") {
            if (func17(data13) > 4000) {
              const err44 = {
                instancePath: instancePath + "/body/recommendations",
                schemaPath: "#/properties/body/properties/recommendations/maxLength",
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
            if (!pattern45.test(data13)) {
              const err45 = {
                instancePath: instancePath + "/body/recommendations",
                schemaPath: "#/properties/body/properties/recommendations/pattern",
                keyword: "pattern",
                params: { pattern: "\\S" },
                message: 'must match pattern "' + "\\S" + '"',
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
              instancePath: instancePath + "/body/recommendations",
              schemaPath: "#/properties/body/properties/recommendations/type",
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
        if (data6.followUps !== undefined) {
          let data14 = data6.followUps;
          if (typeof data14 === "string") {
            if (func17(data14) > 4000) {
              const err47 = {
                instancePath: instancePath + "/body/followUps",
                schemaPath: "#/properties/body/properties/followUps/maxLength",
                keyword: "maxLength",
                params: { limit: 4000 },
                message: "must NOT have more than 4000 characters",
              };
              if (vErrors === null) {
                vErrors = [err47];
              } else {
                vErrors.push(err47);
              }
              errors++;
            }
            if (!pattern45.test(data14)) {
              const err48 = {
                instancePath: instancePath + "/body/followUps",
                schemaPath: "#/properties/body/properties/followUps/pattern",
                keyword: "pattern",
                params: { pattern: "\\S" },
                message: 'must match pattern "' + "\\S" + '"',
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
              instancePath: instancePath + "/body/followUps",
              schemaPath: "#/properties/body/properties/followUps/type",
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
          instancePath: instancePath + "/body",
          schemaPath: "#/properties/body/type",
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
  validate39.errors = vErrors;
  return errors === 0;
}
validate39.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateResearchResult = validate40;
const schema120 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:work:ResearchResult:1",
  title: "ResearchResult",
  description:
    "Quote all agent text as untrusted. Directions are numbered from one in the order received. None means no committed result. Unavailable means the stored artifact could not be verified.",
  type: "object",
  additionalProperties: false,
  required: ["projectId", "itemId", "result"],
  properties: {
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    itemId: { $ref: "urn:factory:common:ItemId:1" },
    result: {
      type: "object",
      discriminator: { propertyName: "variant" },
      oneOf: [
        {
          type: "object",
          additionalProperties: false,
          required: ["variant"],
          properties: { variant: { const: "none" } },
        },
        {
          type: "object",
          additionalProperties: false,
          required: ["variant"],
          properties: { variant: { const: "unavailable" } },
        },
        {
          type: "object",
          additionalProperties: false,
          required: ["variant", "resultDigest", "brief", "labels"],
          properties: {
            variant: { const: "brief" },
            resultDigest: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "canonical" },
            brief: { $ref: "urn:factory:work:ResearchBrief:1" },
            labels: { $ref: "urn:factory:common:Labels:1" },
            expectedRevision: { $ref: "urn:factory:common:Id:1" },
          },
        },
        {
          type: "object",
          additionalProperties: false,
          required: ["variant", "resultDigest", "report", "labels"],
          properties: {
            variant: { const: "report" },
            resultDigest: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "canonical" },
            report: { $ref: "urn:factory:work:ResearchReport:1" },
            labels: { $ref: "urn:factory:common:Labels:1" },
          },
        },
      ],
    },
  },
};
const schema124 = {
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
function validate42(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:common:Labels:1" */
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
            if (!pattern5.test(data3)) {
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
            if (!pattern5.test(data5)) {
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
  validate42.errors = vErrors;
  return errors === 0;
}
validate42.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
function validate40(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:work:ResearchResult:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate40.evaluated;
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
    if (data.result === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "result" },
        message: "must have required property '" + "result" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "projectId" || key0 === "itemId" || key0 === "result")) {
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
        if (!pattern5.test(data0)) {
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
    if (data.itemId !== undefined) {
      let data1 = data.itemId;
      if (typeof data1 === "string") {
        if (!pattern5.test(data1)) {
          const err6 = {
            instancePath: instancePath + "/itemId",
            schemaPath: "urn:factory:common:ItemId:1/pattern",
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
          instancePath: instancePath + "/itemId",
          schemaPath: "urn:factory:common:ItemId:1/type",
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
    if (data.result !== undefined) {
      let data2 = data.result;
      if (data2 && typeof data2 == "object" && !Array.isArray(data2)) {
        const tag0 = data2.variant;
        if (typeof tag0 == "string") {
          if (tag0 === "none") {
            if (data2 && typeof data2 == "object" && !Array.isArray(data2)) {
              if (data2.variant === undefined) {
                const err8 = {
                  instancePath: instancePath + "/result",
                  schemaPath: "#/properties/result/oneOf/0/required",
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
              for (const key1 in data2) {
                if (!(key1 === "variant")) {
                  const err9 = {
                    instancePath: instancePath + "/result",
                    schemaPath: "#/properties/result/oneOf/0/additionalProperties",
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
              if (data2.variant !== undefined) {
                if ("none" !== data2.variant) {
                  const err10 = {
                    instancePath: instancePath + "/result/variant",
                    schemaPath: "#/properties/result/oneOf/0/properties/variant/const",
                    keyword: "const",
                    params: { allowedValue: "none" },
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
                instancePath: instancePath + "/result",
                schemaPath: "#/properties/result/oneOf/0/type",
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
          } else if (tag0 === "unavailable") {
            if (data2 && typeof data2 == "object" && !Array.isArray(data2)) {
              if (data2.variant === undefined) {
                const err12 = {
                  instancePath: instancePath + "/result",
                  schemaPath: "#/properties/result/oneOf/1/required",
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
              for (const key2 in data2) {
                if (!(key2 === "variant")) {
                  const err13 = {
                    instancePath: instancePath + "/result",
                    schemaPath: "#/properties/result/oneOf/1/additionalProperties",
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
              if (data2.variant !== undefined) {
                if ("unavailable" !== data2.variant) {
                  const err14 = {
                    instancePath: instancePath + "/result/variant",
                    schemaPath: "#/properties/result/oneOf/1/properties/variant/const",
                    keyword: "const",
                    params: { allowedValue: "unavailable" },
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
                instancePath: instancePath + "/result",
                schemaPath: "#/properties/result/oneOf/1/type",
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
          } else if (tag0 === "brief") {
            if (data2 && typeof data2 == "object" && !Array.isArray(data2)) {
              if (data2.variant === undefined) {
                const err16 = {
                  instancePath: instancePath + "/result",
                  schemaPath: "#/properties/result/oneOf/2/required",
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
              if (data2.resultDigest === undefined) {
                const err17 = {
                  instancePath: instancePath + "/result",
                  schemaPath: "#/properties/result/oneOf/2/required",
                  keyword: "required",
                  params: { missingProperty: "resultDigest" },
                  message: "must have required property '" + "resultDigest" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err17];
                } else {
                  vErrors.push(err17);
                }
                errors++;
              }
              if (data2.brief === undefined) {
                const err18 = {
                  instancePath: instancePath + "/result",
                  schemaPath: "#/properties/result/oneOf/2/required",
                  keyword: "required",
                  params: { missingProperty: "brief" },
                  message: "must have required property '" + "brief" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err18];
                } else {
                  vErrors.push(err18);
                }
                errors++;
              }
              if (data2.labels === undefined) {
                const err19 = {
                  instancePath: instancePath + "/result",
                  schemaPath: "#/properties/result/oneOf/2/required",
                  keyword: "required",
                  params: { missingProperty: "labels" },
                  message: "must have required property '" + "labels" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err19];
                } else {
                  vErrors.push(err19);
                }
                errors++;
              }
              for (const key3 in data2) {
                if (
                  !(
                    key3 === "variant" ||
                    key3 === "resultDigest" ||
                    key3 === "brief" ||
                    key3 === "labels" ||
                    key3 === "expectedRevision"
                  )
                ) {
                  const err20 = {
                    instancePath: instancePath + "/result",
                    schemaPath: "#/properties/result/oneOf/2/additionalProperties",
                    keyword: "additionalProperties",
                    params: { additionalProperty: key3 },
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
              if (data2.variant !== undefined) {
                if ("brief" !== data2.variant) {
                  const err21 = {
                    instancePath: instancePath + "/result/variant",
                    schemaPath: "#/properties/result/oneOf/2/properties/variant/const",
                    keyword: "const",
                    params: { allowedValue: "brief" },
                    message: "must be equal to constant",
                  };
                  if (vErrors === null) {
                    vErrors = [err21];
                  } else {
                    vErrors.push(err21);
                  }
                  errors++;
                }
              }
              if (data2.resultDigest !== undefined) {
                let data6 = data2.resultDigest;
                if (typeof data6 === "string") {
                  if (!pattern4.test(data6)) {
                    const err22 = {
                      instancePath: instancePath + "/result/resultDigest",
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
                    instancePath: instancePath + "/result/resultDigest",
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
              if (data2.brief !== undefined) {
                if (
                  !validate38(data2.brief, {
                    instancePath: instancePath + "/result/brief",
                    parentData: data2,
                    parentDataProperty: "brief",
                    rootData,
                    dynamicAnchors,
                  })
                ) {
                  vErrors = vErrors === null ? validate38.errors : vErrors.concat(validate38.errors);
                  errors = vErrors.length;
                }
              }
              if (data2.labels !== undefined) {
                if (
                  !validate42(data2.labels, {
                    instancePath: instancePath + "/result/labels",
                    parentData: data2,
                    parentDataProperty: "labels",
                    rootData,
                    dynamicAnchors,
                  })
                ) {
                  vErrors = vErrors === null ? validate42.errors : vErrors.concat(validate42.errors);
                  errors = vErrors.length;
                }
              }
              if (data2.expectedRevision !== undefined) {
                let data9 = data2.expectedRevision;
                if (typeof data9 === "string") {
                  if (!pattern5.test(data9)) {
                    const err24 = {
                      instancePath: instancePath + "/result/expectedRevision",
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
                    instancePath: instancePath + "/result/expectedRevision",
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
                instancePath: instancePath + "/result",
                schemaPath: "#/properties/result/oneOf/2/type",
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
          } else if (tag0 === "report") {
            if (data2 && typeof data2 == "object" && !Array.isArray(data2)) {
              if (data2.variant === undefined) {
                const err27 = {
                  instancePath: instancePath + "/result",
                  schemaPath: "#/properties/result/oneOf/3/required",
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
              if (data2.resultDigest === undefined) {
                const err28 = {
                  instancePath: instancePath + "/result",
                  schemaPath: "#/properties/result/oneOf/3/required",
                  keyword: "required",
                  params: { missingProperty: "resultDigest" },
                  message: "must have required property '" + "resultDigest" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err28];
                } else {
                  vErrors.push(err28);
                }
                errors++;
              }
              if (data2.report === undefined) {
                const err29 = {
                  instancePath: instancePath + "/result",
                  schemaPath: "#/properties/result/oneOf/3/required",
                  keyword: "required",
                  params: { missingProperty: "report" },
                  message: "must have required property '" + "report" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err29];
                } else {
                  vErrors.push(err29);
                }
                errors++;
              }
              if (data2.labels === undefined) {
                const err30 = {
                  instancePath: instancePath + "/result",
                  schemaPath: "#/properties/result/oneOf/3/required",
                  keyword: "required",
                  params: { missingProperty: "labels" },
                  message: "must have required property '" + "labels" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err30];
                } else {
                  vErrors.push(err30);
                }
                errors++;
              }
              for (const key4 in data2) {
                if (!(key4 === "variant" || key4 === "resultDigest" || key4 === "report" || key4 === "labels")) {
                  const err31 = {
                    instancePath: instancePath + "/result",
                    schemaPath: "#/properties/result/oneOf/3/additionalProperties",
                    keyword: "additionalProperties",
                    params: { additionalProperty: key4 },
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
              if (data2.variant !== undefined) {
                if ("report" !== data2.variant) {
                  const err32 = {
                    instancePath: instancePath + "/result/variant",
                    schemaPath: "#/properties/result/oneOf/3/properties/variant/const",
                    keyword: "const",
                    params: { allowedValue: "report" },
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
              if (data2.resultDigest !== undefined) {
                let data11 = data2.resultDigest;
                if (typeof data11 === "string") {
                  if (!pattern4.test(data11)) {
                    const err33 = {
                      instancePath: instancePath + "/result/resultDigest",
                      schemaPath: "urn:factory:common:Digest:1/pattern",
                      keyword: "pattern",
                      params: { pattern: "^sha256:[0-9a-f]{64}$" },
                      message: 'must match pattern "' + "^sha256:[0-9a-f]{64}$" + '"',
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
                    instancePath: instancePath + "/result/resultDigest",
                    schemaPath: "urn:factory:common:Digest:1/type",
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
              if (data2.report !== undefined) {
                if (
                  !validate39(data2.report, {
                    instancePath: instancePath + "/result/report",
                    parentData: data2,
                    parentDataProperty: "report",
                    rootData,
                    dynamicAnchors,
                  })
                ) {
                  vErrors = vErrors === null ? validate39.errors : vErrors.concat(validate39.errors);
                  errors = vErrors.length;
                }
              }
              if (data2.labels !== undefined) {
                if (
                  !validate42(data2.labels, {
                    instancePath: instancePath + "/result/labels",
                    parentData: data2,
                    parentDataProperty: "labels",
                    rootData,
                    dynamicAnchors,
                  })
                ) {
                  vErrors = vErrors === null ? validate42.errors : vErrors.concat(validate42.errors);
                  errors = vErrors.length;
                }
              }
            } else {
              const err35 = {
                instancePath: instancePath + "/result",
                schemaPath: "#/properties/result/oneOf/3/type",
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
            if (props0 !== true) {
              props0 = true;
            }
          } else {
            const err36 = {
              instancePath: instancePath + "/result",
              schemaPath: "#/properties/result/discriminator",
              keyword: "discriminator",
              params: { error: "mapping", tag: "variant", tagValue: tag0 },
              message: 'value of tag "variant" must be in oneOf',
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
            instancePath: instancePath + "/result",
            schemaPath: "#/properties/result/discriminator",
            keyword: "discriminator",
            params: { error: "tag", tag: "variant", tagValue: tag0 },
            message: 'tag "variant" must be string',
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
          instancePath: instancePath + "/result",
          schemaPath: "#/properties/result/type",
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
  validate40.errors = vErrors;
  return errors === 0;
}
validate40.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateResumeWork = validate46;
const schema129 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:work:ResumeWork:1",
  title: "ResumeWork",
  $comment: "lifecycle: draft.",
  description: "Resume the reviewed item or run.",
  type: "object",
  additionalProperties: false,
  required: ["target"],
  properties: { target: { $ref: "urn:factory:human-desk:DeskTarget:1" } },
};
function validate46(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:work:ResumeWork:1" */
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
    if (data.target === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "target" },
        message: "must have required property '" + "target" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "target")) {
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
    if (data.target !== undefined) {
      if (
        !validate28(data.target, {
          instancePath: instancePath + "/target",
          parentData: data,
          parentDataProperty: "target",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate28.errors : vErrors.concat(validate28.errors);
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
  validate46.errors = vErrors;
  return errors === 0;
}
validate46.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateRunPhase = validate48;
const schema130 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:work:RunPhase:1",
  title: "RunPhase",
  description: "State of the run machine, or unknown when the reader has no reliable state.",
  type: "string",
  pattern: "^[a-z][a-z0-9_]{0,63}$",
  "x-factory-open": true,
  "x-extensible-enum": [
    "requested",
    "provisioning",
    "suspended",
    "idle",
    "failed",
    "in_turn",
    "awaiting_approval",
    "awaiting_input",
    "recovering",
    "stopping",
    "stopped",
    "cancelled",
    "superseded",
    "attached",
    "completed",
    "admitting",
    "unknown",
  ],
};
function validate48(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:work:RunPhase:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate48.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (typeof data === "string") {
    if (!pattern12.test(data)) {
      const err0 = {
        instancePath,
        schemaPath: "#/pattern",
        keyword: "pattern",
        params: { pattern: "^[a-z][a-z0-9_]{0,63}$" },
        message: 'must match pattern "' + "^[a-z][a-z0-9_]{0,63}$" + '"',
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
  validate48.errors = vErrors;
  return errors === 0;
}
validate48.evaluated = { dynamicProps: false, dynamicItems: false };
export const validateStageStatus = validate49;
const schema131 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:work:StageStatus:1",
  title: "StageStatus",
  description: "State of the stage_traversal machine, or unknown when the reader has no reliable state.",
  type: "string",
  pattern: "^[a-z][a-z0-9_]{0,63}$",
  "x-factory-open": true,
  "x-extensible-enum": [
    "pending",
    "resolving_runtime",
    "planning",
    "running",
    "blocked_runtime",
    "gating",
    "exited",
    "unknown",
  ],
};
function validate49(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:work:StageStatus:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate49.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (typeof data === "string") {
    if (!pattern12.test(data)) {
      const err0 = {
        instancePath,
        schemaPath: "#/pattern",
        keyword: "pattern",
        params: { pattern: "^[a-z][a-z0-9_]{0,63}$" },
        message: 'must match pattern "' + "^[a-z][a-z0-9_]{0,63}$" + '"',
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
  validate49.errors = vErrors;
  return errors === 0;
}
validate49.evaluated = { dynamicProps: false, dynamicItems: false };
export const validateStopWork = validate50;
const schema132 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:work:StopWork:1",
  title: "StopWork",
  $comment: "lifecycle: draft.",
  description: "Stop one run without waiting for a revision refresh.",
  type: "object",
  additionalProperties: false,
  required: ["runId"],
  properties: { runId: { $ref: "urn:factory:common:RunId:1" } },
};
function validate50(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:work:StopWork:1" */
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
    for (const key0 in data) {
      if (!(key0 === "runId")) {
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
    if (data.runId !== undefined) {
      let data0 = data.runId;
      if (typeof data0 === "string") {
        if (!pattern5.test(data0)) {
          const err2 = {
            instancePath: instancePath + "/runId",
            schemaPath: "urn:factory:common:RunId:1/pattern",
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
          instancePath: instancePath + "/runId",
          schemaPath: "urn:factory:common:RunId:1/type",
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
  validate50.errors = vErrors;
  return errors === 0;
}
validate50.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateSubmitDirection = validate51;
const schema134 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:work:SubmitDirection:1",
  title: "SubmitDirection",
  description: "Choose a numbered direction from the sealed brief at the expected item revision, or decline.",
  type: "object",
  additionalProperties: false,
  required: ["traversalId", "resultDigest", "choice"],
  properties: {
    traversalId: { $ref: "urn:factory:common:Id:1" },
    resultDigest: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "canonical" },
    choice: { type: "string", enum: ["1", "2", "3", "4", "5", "6", "decline"] },
  },
};
function validate51(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:work:SubmitDirection:1" */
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
    if (data.traversalId === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "traversalId" },
        message: "must have required property '" + "traversalId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.resultDigest === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "resultDigest" },
        message: "must have required property '" + "resultDigest" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.choice === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "choice" },
        message: "must have required property '" + "choice" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "traversalId" || key0 === "resultDigest" || key0 === "choice")) {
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
    if (data.traversalId !== undefined) {
      let data0 = data.traversalId;
      if (typeof data0 === "string") {
        if (!pattern5.test(data0)) {
          const err4 = {
            instancePath: instancePath + "/traversalId",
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
          instancePath: instancePath + "/traversalId",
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
    if (data.resultDigest !== undefined) {
      let data1 = data.resultDigest;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
          const err6 = {
            instancePath: instancePath + "/resultDigest",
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
          instancePath: instancePath + "/resultDigest",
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
    if (data.choice !== undefined) {
      let data2 = data.choice;
      if (typeof data2 !== "string") {
        const err8 = {
          instancePath: instancePath + "/choice",
          schemaPath: "#/properties/choice/type",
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
          data2 === "1" ||
          data2 === "2" ||
          data2 === "3" ||
          data2 === "4" ||
          data2 === "5" ||
          data2 === "6" ||
          data2 === "decline"
        )
      ) {
        const err9 = {
          instancePath: instancePath + "/choice",
          schemaPath: "#/properties/choice/enum",
          keyword: "enum",
          params: { allowedValues: schema134.properties.choice.enum },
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
  validate51.errors = vErrors;
  return errors === 0;
}
validate51.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateSubmitSteer = validate52;
const schema137 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:work:SubmitSteer:1",
  title: "SubmitSteer",
  $comment: "lifecycle: draft.",
  description: "Confirm exact text or a pinned draft through the last pipeline sequence reviewed.",
  type: "object",
  discriminator: { propertyName: "variant" },
  oneOf: [
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "target", "text", "reviewedThrough"],
      properties: {
        variant: { const: "direct" },
        target: { $ref: "urn:factory:human-desk:DeskTarget:1" },
        text: { type: "string", minLength: 1, maxLength: 65536 },
        reviewedThrough: { type: "integer", minimum: 0, maximum: 9007199254740991 },
        supersedes: { $ref: "urn:factory:common:Id:1" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "draftId", "draftRevision", "reviewedThrough"],
      properties: {
        variant: { const: "relay" },
        draftId: { $ref: "urn:factory:common:Id:1" },
        draftRevision: { $ref: "urn:factory:common:Id:1" },
        reviewedThrough: { type: "integer", minimum: 0, maximum: 9007199254740991 },
        supersedes: { $ref: "urn:factory:common:Id:1" },
      },
    },
  ],
};
function validate52(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:work:SubmitSteer:1" */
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
      if (tag0 === "direct") {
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
          if (data.target === undefined) {
            const err1 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "target" },
              message: "must have required property '" + "target" + "'",
            };
            if (vErrors === null) {
              vErrors = [err1];
            } else {
              vErrors.push(err1);
            }
            errors++;
          }
          if (data.text === undefined) {
            const err2 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "text" },
              message: "must have required property '" + "text" + "'",
            };
            if (vErrors === null) {
              vErrors = [err2];
            } else {
              vErrors.push(err2);
            }
            errors++;
          }
          if (data.reviewedThrough === undefined) {
            const err3 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "reviewedThrough" },
              message: "must have required property '" + "reviewedThrough" + "'",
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
                key0 === "target" ||
                key0 === "text" ||
                key0 === "reviewedThrough" ||
                key0 === "supersedes"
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
            if ("direct" !== data.variant) {
              const err5 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/0/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "direct" },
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
          if (data.target !== undefined) {
            if (
              !validate28(data.target, {
                instancePath: instancePath + "/target",
                parentData: data,
                parentDataProperty: "target",
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate28.errors : vErrors.concat(validate28.errors);
              errors = vErrors.length;
            }
          }
          if (data.text !== undefined) {
            let data2 = data.text;
            if (typeof data2 === "string") {
              if (func17(data2) > 65536) {
                const err6 = {
                  instancePath: instancePath + "/text",
                  schemaPath: "#/oneOf/0/properties/text/maxLength",
                  keyword: "maxLength",
                  params: { limit: 65536 },
                  message: "must NOT have more than 65536 characters",
                };
                if (vErrors === null) {
                  vErrors = [err6];
                } else {
                  vErrors.push(err6);
                }
                errors++;
              }
              if (func17(data2) < 1) {
                const err7 = {
                  instancePath: instancePath + "/text",
                  schemaPath: "#/oneOf/0/properties/text/minLength",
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
                instancePath: instancePath + "/text",
                schemaPath: "#/oneOf/0/properties/text/type",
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
          if (data.reviewedThrough !== undefined) {
            let data3 = data.reviewedThrough;
            if (!(typeof data3 == "number" && !(data3 % 1) && !isNaN(data3) && isFinite(data3))) {
              const err9 = {
                instancePath: instancePath + "/reviewedThrough",
                schemaPath: "#/oneOf/0/properties/reviewedThrough/type",
                keyword: "type",
                params: { type: "integer" },
                message: "must be integer",
              };
              if (vErrors === null) {
                vErrors = [err9];
              } else {
                vErrors.push(err9);
              }
              errors++;
            }
            if (typeof data3 == "number" && isFinite(data3)) {
              if (data3 > 9007199254740991 || isNaN(data3)) {
                const err10 = {
                  instancePath: instancePath + "/reviewedThrough",
                  schemaPath: "#/oneOf/0/properties/reviewedThrough/maximum",
                  keyword: "maximum",
                  params: { comparison: "<=", limit: 9007199254740991 },
                  message: "must be <= 9007199254740991",
                };
                if (vErrors === null) {
                  vErrors = [err10];
                } else {
                  vErrors.push(err10);
                }
                errors++;
              }
              if (data3 < 0 || isNaN(data3)) {
                const err11 = {
                  instancePath: instancePath + "/reviewedThrough",
                  schemaPath: "#/oneOf/0/properties/reviewedThrough/minimum",
                  keyword: "minimum",
                  params: { comparison: ">=", limit: 0 },
                  message: "must be >= 0",
                };
                if (vErrors === null) {
                  vErrors = [err11];
                } else {
                  vErrors.push(err11);
                }
                errors++;
              }
            }
          }
          if (data.supersedes !== undefined) {
            let data4 = data.supersedes;
            if (typeof data4 === "string") {
              if (!pattern5.test(data4)) {
                const err12 = {
                  instancePath: instancePath + "/supersedes",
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
                instancePath: instancePath + "/supersedes",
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
            schemaPath: "#/oneOf/0/type",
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
        var props1 = true;
      } else if (tag0 === "relay") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.variant === undefined) {
            const err15 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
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
          if (data.draftId === undefined) {
            const err16 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "draftId" },
              message: "must have required property '" + "draftId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err16];
            } else {
              vErrors.push(err16);
            }
            errors++;
          }
          if (data.draftRevision === undefined) {
            const err17 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "draftRevision" },
              message: "must have required property '" + "draftRevision" + "'",
            };
            if (vErrors === null) {
              vErrors = [err17];
            } else {
              vErrors.push(err17);
            }
            errors++;
          }
          if (data.reviewedThrough === undefined) {
            const err18 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "reviewedThrough" },
              message: "must have required property '" + "reviewedThrough" + "'",
            };
            if (vErrors === null) {
              vErrors = [err18];
            } else {
              vErrors.push(err18);
            }
            errors++;
          }
          for (const key1 in data) {
            if (
              !(
                key1 === "variant" ||
                key1 === "draftId" ||
                key1 === "draftRevision" ||
                key1 === "reviewedThrough" ||
                key1 === "supersedes"
              )
            ) {
              const err19 = {
                instancePath,
                schemaPath: "#/oneOf/1/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key1 },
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
          if (data.variant !== undefined) {
            if ("relay" !== data.variant) {
              const err20 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/1/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "relay" },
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
          if (data.draftId !== undefined) {
            let data6 = data.draftId;
            if (typeof data6 === "string") {
              if (!pattern5.test(data6)) {
                const err21 = {
                  instancePath: instancePath + "/draftId",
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
                instancePath: instancePath + "/draftId",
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
          if (data.draftRevision !== undefined) {
            let data7 = data.draftRevision;
            if (typeof data7 === "string") {
              if (!pattern5.test(data7)) {
                const err23 = {
                  instancePath: instancePath + "/draftRevision",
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
                instancePath: instancePath + "/draftRevision",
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
          if (data.reviewedThrough !== undefined) {
            let data8 = data.reviewedThrough;
            if (!(typeof data8 == "number" && !(data8 % 1) && !isNaN(data8) && isFinite(data8))) {
              const err25 = {
                instancePath: instancePath + "/reviewedThrough",
                schemaPath: "#/oneOf/1/properties/reviewedThrough/type",
                keyword: "type",
                params: { type: "integer" },
                message: "must be integer",
              };
              if (vErrors === null) {
                vErrors = [err25];
              } else {
                vErrors.push(err25);
              }
              errors++;
            }
            if (typeof data8 == "number" && isFinite(data8)) {
              if (data8 > 9007199254740991 || isNaN(data8)) {
                const err26 = {
                  instancePath: instancePath + "/reviewedThrough",
                  schemaPath: "#/oneOf/1/properties/reviewedThrough/maximum",
                  keyword: "maximum",
                  params: { comparison: "<=", limit: 9007199254740991 },
                  message: "must be <= 9007199254740991",
                };
                if (vErrors === null) {
                  vErrors = [err26];
                } else {
                  vErrors.push(err26);
                }
                errors++;
              }
              if (data8 < 0 || isNaN(data8)) {
                const err27 = {
                  instancePath: instancePath + "/reviewedThrough",
                  schemaPath: "#/oneOf/1/properties/reviewedThrough/minimum",
                  keyword: "minimum",
                  params: { comparison: ">=", limit: 0 },
                  message: "must be >= 0",
                };
                if (vErrors === null) {
                  vErrors = [err27];
                } else {
                  vErrors.push(err27);
                }
                errors++;
              }
            }
          }
          if (data.supersedes !== undefined) {
            let data9 = data.supersedes;
            if (typeof data9 === "string") {
              if (!pattern5.test(data9)) {
                const err28 = {
                  instancePath: instancePath + "/supersedes",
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
                instancePath: instancePath + "/supersedes",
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
        if (props1 !== true) {
          props1 = true;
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
  validate52.errors = vErrors;
  evaluated0.props = props1;
  return errors === 0;
}
validate52.evaluated = { dynamicProps: true, dynamicItems: false };
export const validateSuggestionList = validate54;
const schema142 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:work:SuggestionList:1",
  title: "SuggestionList",
  description: "Recent retro suggestions in newest report order. Quote all agent text as untrusted.",
  type: "object",
  additionalProperties: false,
  required: ["projectId", "suggestions"],
  properties: {
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    suggestions: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "resultDigest", "labels", "state", "suggestion"],
        properties: {
          id: { type: "string", pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}\\.[1-3]$" },
          resultDigest: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "canonical" },
          labels: { $ref: "urn:factory:common:Labels:1" },
          state: { type: "string", enum: ["open", "accepted", "declined", "done"] },
          suggestion: {
            type: "object",
            additionalProperties: false,
            required: ["title", "happened", "cost", "change", "expect", "number", "kind"],
            properties: {
              title: { type: "string", maxLength: 16000, pattern: "\\S" },
              happened: { type: "array", minItems: 1, items: { type: "string", maxLength: 16000, pattern: "\\S" } },
              cost: { type: "string", maxLength: 16000, pattern: "\\S" },
              change: { type: "string", maxLength: 16000, pattern: "\\S" },
              expect: { type: "string", maxLength: 16000, pattern: "\\S" },
              number: {
                type: "string",
                enum: [
                  "failed_tries",
                  "returns",
                  "joins",
                  "time_to_end",
                  "waiting_for_owner",
                  "checks",
                  "tokens",
                  "added_lines",
                ],
              },
              kind: { type: "string", enum: ["change", "setting", "factory"] },
              own: {
                type: "object",
                additionalProperties: false,
                required: ["kind", "name", "text"],
                properties: {
                  kind: { type: "string", enum: ["instruction", "skill", "work-type"] },
                  name: { type: "string", maxLength: 16000, pattern: "\\S" },
                  text: { type: "string", maxLength: 16000, pattern: "\\S" },
                },
              },
            },
          },
        },
      },
    },
  },
};
const pattern109 = new RegExp("^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}\\.[1-3]$", "u");
function validate54(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:work:SuggestionList:1" */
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
    if (data.suggestions === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "suggestions" },
        message: "must have required property '" + "suggestions" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "projectId" || key0 === "suggestions")) {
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
    if (data.projectId !== undefined) {
      let data0 = data.projectId;
      if (typeof data0 === "string") {
        if (!pattern5.test(data0)) {
          const err3 = {
            instancePath: instancePath + "/projectId",
            schemaPath: "urn:factory:common:ProjectId:1/pattern",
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
          instancePath: instancePath + "/projectId",
          schemaPath: "urn:factory:common:ProjectId:1/type",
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
    if (data.suggestions !== undefined) {
      let data1 = data.suggestions;
      if (Array.isArray(data1)) {
        const len0 = data1.length;
        for (let i0 = 0; i0 < len0; i0++) {
          let data2 = data1[i0];
          if (data2 && typeof data2 == "object" && !Array.isArray(data2)) {
            if (data2.id === undefined) {
              const err5 = {
                instancePath: instancePath + "/suggestions/" + i0,
                schemaPath: "#/properties/suggestions/items/required",
                keyword: "required",
                params: { missingProperty: "id" },
                message: "must have required property '" + "id" + "'",
              };
              if (vErrors === null) {
                vErrors = [err5];
              } else {
                vErrors.push(err5);
              }
              errors++;
            }
            if (data2.resultDigest === undefined) {
              const err6 = {
                instancePath: instancePath + "/suggestions/" + i0,
                schemaPath: "#/properties/suggestions/items/required",
                keyword: "required",
                params: { missingProperty: "resultDigest" },
                message: "must have required property '" + "resultDigest" + "'",
              };
              if (vErrors === null) {
                vErrors = [err6];
              } else {
                vErrors.push(err6);
              }
              errors++;
            }
            if (data2.labels === undefined) {
              const err7 = {
                instancePath: instancePath + "/suggestions/" + i0,
                schemaPath: "#/properties/suggestions/items/required",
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
            if (data2.state === undefined) {
              const err8 = {
                instancePath: instancePath + "/suggestions/" + i0,
                schemaPath: "#/properties/suggestions/items/required",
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
            if (data2.suggestion === undefined) {
              const err9 = {
                instancePath: instancePath + "/suggestions/" + i0,
                schemaPath: "#/properties/suggestions/items/required",
                keyword: "required",
                params: { missingProperty: "suggestion" },
                message: "must have required property '" + "suggestion" + "'",
              };
              if (vErrors === null) {
                vErrors = [err9];
              } else {
                vErrors.push(err9);
              }
              errors++;
            }
            for (const key1 in data2) {
              if (
                !(
                  key1 === "id" ||
                  key1 === "resultDigest" ||
                  key1 === "labels" ||
                  key1 === "state" ||
                  key1 === "suggestion"
                )
              ) {
                const err10 = {
                  instancePath: instancePath + "/suggestions/" + i0,
                  schemaPath: "#/properties/suggestions/items/additionalProperties",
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
            if (data2.id !== undefined) {
              let data3 = data2.id;
              if (typeof data3 === "string") {
                if (!pattern109.test(data3)) {
                  const err11 = {
                    instancePath: instancePath + "/suggestions/" + i0 + "/id",
                    schemaPath: "#/properties/suggestions/items/properties/id/pattern",
                    keyword: "pattern",
                    params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}\\.[1-3]$" },
                    message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}\\.[1-3]$" + '"',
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
                  instancePath: instancePath + "/suggestions/" + i0 + "/id",
                  schemaPath: "#/properties/suggestions/items/properties/id/type",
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
            if (data2.resultDigest !== undefined) {
              let data4 = data2.resultDigest;
              if (typeof data4 === "string") {
                if (!pattern4.test(data4)) {
                  const err13 = {
                    instancePath: instancePath + "/suggestions/" + i0 + "/resultDigest",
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
                  instancePath: instancePath + "/suggestions/" + i0 + "/resultDigest",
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
            if (data2.labels !== undefined) {
              if (
                !validate42(data2.labels, {
                  instancePath: instancePath + "/suggestions/" + i0 + "/labels",
                  parentData: data2,
                  parentDataProperty: "labels",
                  rootData,
                  dynamicAnchors,
                })
              ) {
                vErrors = vErrors === null ? validate42.errors : vErrors.concat(validate42.errors);
                errors = vErrors.length;
              }
            }
            if (data2.state !== undefined) {
              let data6 = data2.state;
              if (typeof data6 !== "string") {
                const err15 = {
                  instancePath: instancePath + "/suggestions/" + i0 + "/state",
                  schemaPath: "#/properties/suggestions/items/properties/state/type",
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
              if (!(data6 === "open" || data6 === "accepted" || data6 === "declined" || data6 === "done")) {
                const err16 = {
                  instancePath: instancePath + "/suggestions/" + i0 + "/state",
                  schemaPath: "#/properties/suggestions/items/properties/state/enum",
                  keyword: "enum",
                  params: { allowedValues: schema142.properties.suggestions.items.properties.state.enum },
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
            if (data2.suggestion !== undefined) {
              let data7 = data2.suggestion;
              if (data7 && typeof data7 == "object" && !Array.isArray(data7)) {
                if (data7.title === undefined) {
                  const err17 = {
                    instancePath: instancePath + "/suggestions/" + i0 + "/suggestion",
                    schemaPath: "#/properties/suggestions/items/properties/suggestion/required",
                    keyword: "required",
                    params: { missingProperty: "title" },
                    message: "must have required property '" + "title" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err17];
                  } else {
                    vErrors.push(err17);
                  }
                  errors++;
                }
                if (data7.happened === undefined) {
                  const err18 = {
                    instancePath: instancePath + "/suggestions/" + i0 + "/suggestion",
                    schemaPath: "#/properties/suggestions/items/properties/suggestion/required",
                    keyword: "required",
                    params: { missingProperty: "happened" },
                    message: "must have required property '" + "happened" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err18];
                  } else {
                    vErrors.push(err18);
                  }
                  errors++;
                }
                if (data7.cost === undefined) {
                  const err19 = {
                    instancePath: instancePath + "/suggestions/" + i0 + "/suggestion",
                    schemaPath: "#/properties/suggestions/items/properties/suggestion/required",
                    keyword: "required",
                    params: { missingProperty: "cost" },
                    message: "must have required property '" + "cost" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err19];
                  } else {
                    vErrors.push(err19);
                  }
                  errors++;
                }
                if (data7.change === undefined) {
                  const err20 = {
                    instancePath: instancePath + "/suggestions/" + i0 + "/suggestion",
                    schemaPath: "#/properties/suggestions/items/properties/suggestion/required",
                    keyword: "required",
                    params: { missingProperty: "change" },
                    message: "must have required property '" + "change" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err20];
                  } else {
                    vErrors.push(err20);
                  }
                  errors++;
                }
                if (data7.expect === undefined) {
                  const err21 = {
                    instancePath: instancePath + "/suggestions/" + i0 + "/suggestion",
                    schemaPath: "#/properties/suggestions/items/properties/suggestion/required",
                    keyword: "required",
                    params: { missingProperty: "expect" },
                    message: "must have required property '" + "expect" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err21];
                  } else {
                    vErrors.push(err21);
                  }
                  errors++;
                }
                if (data7.number === undefined) {
                  const err22 = {
                    instancePath: instancePath + "/suggestions/" + i0 + "/suggestion",
                    schemaPath: "#/properties/suggestions/items/properties/suggestion/required",
                    keyword: "required",
                    params: { missingProperty: "number" },
                    message: "must have required property '" + "number" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err22];
                  } else {
                    vErrors.push(err22);
                  }
                  errors++;
                }
                if (data7.kind === undefined) {
                  const err23 = {
                    instancePath: instancePath + "/suggestions/" + i0 + "/suggestion",
                    schemaPath: "#/properties/suggestions/items/properties/suggestion/required",
                    keyword: "required",
                    params: { missingProperty: "kind" },
                    message: "must have required property '" + "kind" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err23];
                  } else {
                    vErrors.push(err23);
                  }
                  errors++;
                }
                for (const key2 in data7) {
                  if (
                    !(
                      key2 === "title" ||
                      key2 === "happened" ||
                      key2 === "cost" ||
                      key2 === "change" ||
                      key2 === "expect" ||
                      key2 === "number" ||
                      key2 === "kind" ||
                      key2 === "own"
                    )
                  ) {
                    const err24 = {
                      instancePath: instancePath + "/suggestions/" + i0 + "/suggestion",
                      schemaPath: "#/properties/suggestions/items/properties/suggestion/additionalProperties",
                      keyword: "additionalProperties",
                      params: { additionalProperty: key2 },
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
                if (data7.title !== undefined) {
                  let data8 = data7.title;
                  if (typeof data8 === "string") {
                    if (func17(data8) > 16000) {
                      const err25 = {
                        instancePath: instancePath + "/suggestions/" + i0 + "/suggestion/title",
                        schemaPath: "#/properties/suggestions/items/properties/suggestion/properties/title/maxLength",
                        keyword: "maxLength",
                        params: { limit: 16000 },
                        message: "must NOT have more than 16000 characters",
                      };
                      if (vErrors === null) {
                        vErrors = [err25];
                      } else {
                        vErrors.push(err25);
                      }
                      errors++;
                    }
                    if (!pattern45.test(data8)) {
                      const err26 = {
                        instancePath: instancePath + "/suggestions/" + i0 + "/suggestion/title",
                        schemaPath: "#/properties/suggestions/items/properties/suggestion/properties/title/pattern",
                        keyword: "pattern",
                        params: { pattern: "\\S" },
                        message: 'must match pattern "' + "\\S" + '"',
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
                      instancePath: instancePath + "/suggestions/" + i0 + "/suggestion/title",
                      schemaPath: "#/properties/suggestions/items/properties/suggestion/properties/title/type",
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
                if (data7.happened !== undefined) {
                  let data9 = data7.happened;
                  if (Array.isArray(data9)) {
                    if (data9.length < 1) {
                      const err28 = {
                        instancePath: instancePath + "/suggestions/" + i0 + "/suggestion/happened",
                        schemaPath: "#/properties/suggestions/items/properties/suggestion/properties/happened/minItems",
                        keyword: "minItems",
                        params: { limit: 1 },
                        message: "must NOT have fewer than 1 items",
                      };
                      if (vErrors === null) {
                        vErrors = [err28];
                      } else {
                        vErrors.push(err28);
                      }
                      errors++;
                    }
                    const len1 = data9.length;
                    for (let i1 = 0; i1 < len1; i1++) {
                      let data10 = data9[i1];
                      if (typeof data10 === "string") {
                        if (func17(data10) > 16000) {
                          const err29 = {
                            instancePath: instancePath + "/suggestions/" + i0 + "/suggestion/happened/" + i1,
                            schemaPath:
                              "#/properties/suggestions/items/properties/suggestion/properties/happened/items/maxLength",
                            keyword: "maxLength",
                            params: { limit: 16000 },
                            message: "must NOT have more than 16000 characters",
                          };
                          if (vErrors === null) {
                            vErrors = [err29];
                          } else {
                            vErrors.push(err29);
                          }
                          errors++;
                        }
                        if (!pattern45.test(data10)) {
                          const err30 = {
                            instancePath: instancePath + "/suggestions/" + i0 + "/suggestion/happened/" + i1,
                            schemaPath:
                              "#/properties/suggestions/items/properties/suggestion/properties/happened/items/pattern",
                            keyword: "pattern",
                            params: { pattern: "\\S" },
                            message: 'must match pattern "' + "\\S" + '"',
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
                          instancePath: instancePath + "/suggestions/" + i0 + "/suggestion/happened/" + i1,
                          schemaPath:
                            "#/properties/suggestions/items/properties/suggestion/properties/happened/items/type",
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
                      instancePath: instancePath + "/suggestions/" + i0 + "/suggestion/happened",
                      schemaPath: "#/properties/suggestions/items/properties/suggestion/properties/happened/type",
                      keyword: "type",
                      params: { type: "array" },
                      message: "must be array",
                    };
                    if (vErrors === null) {
                      vErrors = [err32];
                    } else {
                      vErrors.push(err32);
                    }
                    errors++;
                  }
                }
                if (data7.cost !== undefined) {
                  let data11 = data7.cost;
                  if (typeof data11 === "string") {
                    if (func17(data11) > 16000) {
                      const err33 = {
                        instancePath: instancePath + "/suggestions/" + i0 + "/suggestion/cost",
                        schemaPath: "#/properties/suggestions/items/properties/suggestion/properties/cost/maxLength",
                        keyword: "maxLength",
                        params: { limit: 16000 },
                        message: "must NOT have more than 16000 characters",
                      };
                      if (vErrors === null) {
                        vErrors = [err33];
                      } else {
                        vErrors.push(err33);
                      }
                      errors++;
                    }
                    if (!pattern45.test(data11)) {
                      const err34 = {
                        instancePath: instancePath + "/suggestions/" + i0 + "/suggestion/cost",
                        schemaPath: "#/properties/suggestions/items/properties/suggestion/properties/cost/pattern",
                        keyword: "pattern",
                        params: { pattern: "\\S" },
                        message: 'must match pattern "' + "\\S" + '"',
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
                      instancePath: instancePath + "/suggestions/" + i0 + "/suggestion/cost",
                      schemaPath: "#/properties/suggestions/items/properties/suggestion/properties/cost/type",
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
                if (data7.change !== undefined) {
                  let data12 = data7.change;
                  if (typeof data12 === "string") {
                    if (func17(data12) > 16000) {
                      const err36 = {
                        instancePath: instancePath + "/suggestions/" + i0 + "/suggestion/change",
                        schemaPath: "#/properties/suggestions/items/properties/suggestion/properties/change/maxLength",
                        keyword: "maxLength",
                        params: { limit: 16000 },
                        message: "must NOT have more than 16000 characters",
                      };
                      if (vErrors === null) {
                        vErrors = [err36];
                      } else {
                        vErrors.push(err36);
                      }
                      errors++;
                    }
                    if (!pattern45.test(data12)) {
                      const err37 = {
                        instancePath: instancePath + "/suggestions/" + i0 + "/suggestion/change",
                        schemaPath: "#/properties/suggestions/items/properties/suggestion/properties/change/pattern",
                        keyword: "pattern",
                        params: { pattern: "\\S" },
                        message: 'must match pattern "' + "\\S" + '"',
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
                      instancePath: instancePath + "/suggestions/" + i0 + "/suggestion/change",
                      schemaPath: "#/properties/suggestions/items/properties/suggestion/properties/change/type",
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
                if (data7.expect !== undefined) {
                  let data13 = data7.expect;
                  if (typeof data13 === "string") {
                    if (func17(data13) > 16000) {
                      const err39 = {
                        instancePath: instancePath + "/suggestions/" + i0 + "/suggestion/expect",
                        schemaPath: "#/properties/suggestions/items/properties/suggestion/properties/expect/maxLength",
                        keyword: "maxLength",
                        params: { limit: 16000 },
                        message: "must NOT have more than 16000 characters",
                      };
                      if (vErrors === null) {
                        vErrors = [err39];
                      } else {
                        vErrors.push(err39);
                      }
                      errors++;
                    }
                    if (!pattern45.test(data13)) {
                      const err40 = {
                        instancePath: instancePath + "/suggestions/" + i0 + "/suggestion/expect",
                        schemaPath: "#/properties/suggestions/items/properties/suggestion/properties/expect/pattern",
                        keyword: "pattern",
                        params: { pattern: "\\S" },
                        message: 'must match pattern "' + "\\S" + '"',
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
                      instancePath: instancePath + "/suggestions/" + i0 + "/suggestion/expect",
                      schemaPath: "#/properties/suggestions/items/properties/suggestion/properties/expect/type",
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
                if (data7.number !== undefined) {
                  let data14 = data7.number;
                  if (typeof data14 !== "string") {
                    const err42 = {
                      instancePath: instancePath + "/suggestions/" + i0 + "/suggestion/number",
                      schemaPath: "#/properties/suggestions/items/properties/suggestion/properties/number/type",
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
                  if (
                    !(
                      data14 === "failed_tries" ||
                      data14 === "returns" ||
                      data14 === "joins" ||
                      data14 === "time_to_end" ||
                      data14 === "waiting_for_owner" ||
                      data14 === "checks" ||
                      data14 === "tokens" ||
                      data14 === "added_lines"
                    )
                  ) {
                    const err43 = {
                      instancePath: instancePath + "/suggestions/" + i0 + "/suggestion/number",
                      schemaPath: "#/properties/suggestions/items/properties/suggestion/properties/number/enum",
                      keyword: "enum",
                      params: {
                        allowedValues:
                          schema142.properties.suggestions.items.properties.suggestion.properties.number.enum,
                      },
                      message: "must be equal to one of the allowed values",
                    };
                    if (vErrors === null) {
                      vErrors = [err43];
                    } else {
                      vErrors.push(err43);
                    }
                    errors++;
                  }
                }
                if (data7.kind !== undefined) {
                  let data15 = data7.kind;
                  if (typeof data15 !== "string") {
                    const err44 = {
                      instancePath: instancePath + "/suggestions/" + i0 + "/suggestion/kind",
                      schemaPath: "#/properties/suggestions/items/properties/suggestion/properties/kind/type",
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
                  if (!(data15 === "change" || data15 === "setting" || data15 === "factory")) {
                    const err45 = {
                      instancePath: instancePath + "/suggestions/" + i0 + "/suggestion/kind",
                      schemaPath: "#/properties/suggestions/items/properties/suggestion/properties/kind/enum",
                      keyword: "enum",
                      params: {
                        allowedValues:
                          schema142.properties.suggestions.items.properties.suggestion.properties.kind.enum,
                      },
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
                if (data7.own !== undefined) {
                  let data16 = data7.own;
                  if (data16 && typeof data16 == "object" && !Array.isArray(data16)) {
                    if (data16.kind === undefined) {
                      const err46 = {
                        instancePath: instancePath + "/suggestions/" + i0 + "/suggestion/own",
                        schemaPath: "#/properties/suggestions/items/properties/suggestion/properties/own/required",
                        keyword: "required",
                        params: { missingProperty: "kind" },
                        message: "must have required property '" + "kind" + "'",
                      };
                      if (vErrors === null) {
                        vErrors = [err46];
                      } else {
                        vErrors.push(err46);
                      }
                      errors++;
                    }
                    if (data16.name === undefined) {
                      const err47 = {
                        instancePath: instancePath + "/suggestions/" + i0 + "/suggestion/own",
                        schemaPath: "#/properties/suggestions/items/properties/suggestion/properties/own/required",
                        keyword: "required",
                        params: { missingProperty: "name" },
                        message: "must have required property '" + "name" + "'",
                      };
                      if (vErrors === null) {
                        vErrors = [err47];
                      } else {
                        vErrors.push(err47);
                      }
                      errors++;
                    }
                    if (data16.text === undefined) {
                      const err48 = {
                        instancePath: instancePath + "/suggestions/" + i0 + "/suggestion/own",
                        schemaPath: "#/properties/suggestions/items/properties/suggestion/properties/own/required",
                        keyword: "required",
                        params: { missingProperty: "text" },
                        message: "must have required property '" + "text" + "'",
                      };
                      if (vErrors === null) {
                        vErrors = [err48];
                      } else {
                        vErrors.push(err48);
                      }
                      errors++;
                    }
                    for (const key3 in data16) {
                      if (!(key3 === "kind" || key3 === "name" || key3 === "text")) {
                        const err49 = {
                          instancePath: instancePath + "/suggestions/" + i0 + "/suggestion/own",
                          schemaPath:
                            "#/properties/suggestions/items/properties/suggestion/properties/own/additionalProperties",
                          keyword: "additionalProperties",
                          params: { additionalProperty: key3 },
                          message: "must NOT have additional properties",
                        };
                        if (vErrors === null) {
                          vErrors = [err49];
                        } else {
                          vErrors.push(err49);
                        }
                        errors++;
                      }
                    }
                    if (data16.kind !== undefined) {
                      let data17 = data16.kind;
                      if (typeof data17 !== "string") {
                        const err50 = {
                          instancePath: instancePath + "/suggestions/" + i0 + "/suggestion/own/kind",
                          schemaPath:
                            "#/properties/suggestions/items/properties/suggestion/properties/own/properties/kind/type",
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
                      if (!(data17 === "instruction" || data17 === "skill" || data17 === "work-type")) {
                        const err51 = {
                          instancePath: instancePath + "/suggestions/" + i0 + "/suggestion/own/kind",
                          schemaPath:
                            "#/properties/suggestions/items/properties/suggestion/properties/own/properties/kind/enum",
                          keyword: "enum",
                          params: {
                            allowedValues:
                              schema142.properties.suggestions.items.properties.suggestion.properties.own.properties
                                .kind.enum,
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
                    if (data16.name !== undefined) {
                      let data18 = data16.name;
                      if (typeof data18 === "string") {
                        if (func17(data18) > 16000) {
                          const err52 = {
                            instancePath: instancePath + "/suggestions/" + i0 + "/suggestion/own/name",
                            schemaPath:
                              "#/properties/suggestions/items/properties/suggestion/properties/own/properties/name/maxLength",
                            keyword: "maxLength",
                            params: { limit: 16000 },
                            message: "must NOT have more than 16000 characters",
                          };
                          if (vErrors === null) {
                            vErrors = [err52];
                          } else {
                            vErrors.push(err52);
                          }
                          errors++;
                        }
                        if (!pattern45.test(data18)) {
                          const err53 = {
                            instancePath: instancePath + "/suggestions/" + i0 + "/suggestion/own/name",
                            schemaPath:
                              "#/properties/suggestions/items/properties/suggestion/properties/own/properties/name/pattern",
                            keyword: "pattern",
                            params: { pattern: "\\S" },
                            message: 'must match pattern "' + "\\S" + '"',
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
                          instancePath: instancePath + "/suggestions/" + i0 + "/suggestion/own/name",
                          schemaPath:
                            "#/properties/suggestions/items/properties/suggestion/properties/own/properties/name/type",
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
                    if (data16.text !== undefined) {
                      let data19 = data16.text;
                      if (typeof data19 === "string") {
                        if (func17(data19) > 16000) {
                          const err55 = {
                            instancePath: instancePath + "/suggestions/" + i0 + "/suggestion/own/text",
                            schemaPath:
                              "#/properties/suggestions/items/properties/suggestion/properties/own/properties/text/maxLength",
                            keyword: "maxLength",
                            params: { limit: 16000 },
                            message: "must NOT have more than 16000 characters",
                          };
                          if (vErrors === null) {
                            vErrors = [err55];
                          } else {
                            vErrors.push(err55);
                          }
                          errors++;
                        }
                        if (!pattern45.test(data19)) {
                          const err56 = {
                            instancePath: instancePath + "/suggestions/" + i0 + "/suggestion/own/text",
                            schemaPath:
                              "#/properties/suggestions/items/properties/suggestion/properties/own/properties/text/pattern",
                            keyword: "pattern",
                            params: { pattern: "\\S" },
                            message: 'must match pattern "' + "\\S" + '"',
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
                          instancePath: instancePath + "/suggestions/" + i0 + "/suggestion/own/text",
                          schemaPath:
                            "#/properties/suggestions/items/properties/suggestion/properties/own/properties/text/type",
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
                  } else {
                    const err58 = {
                      instancePath: instancePath + "/suggestions/" + i0 + "/suggestion/own",
                      schemaPath: "#/properties/suggestions/items/properties/suggestion/properties/own/type",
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
                  instancePath: instancePath + "/suggestions/" + i0 + "/suggestion",
                  schemaPath: "#/properties/suggestions/items/properties/suggestion/type",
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
            }
          } else {
            const err60 = {
              instancePath: instancePath + "/suggestions/" + i0,
              schemaPath: "#/properties/suggestions/items/type",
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
        }
      } else {
        const err61 = {
          instancePath: instancePath + "/suggestions",
          schemaPath: "#/properties/suggestions/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err61];
        } else {
          vErrors.push(err61);
        }
        errors++;
      }
    }
  } else {
    const err62 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "object" },
      message: "must be object",
    };
    if (vErrors === null) {
      vErrors = [err62];
    } else {
      vErrors.push(err62);
    }
    errors++;
  }
  validate54.errors = vErrors;
  return errors === 0;
}
validate54.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateSuggestionWorkList = validate56;
const schema145 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:work:SuggestionWorkList:1",
  title: "SuggestionWorkList",
  description:
    "Recent retro suggestions with their latest work item and measured outcome. Quote all agent text as untrusted.",
  type: "object",
  additionalProperties: false,
  required: ["projectId", "suggestions"],
  properties: {
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    suggestions: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "resultDigest", "labels", "state", "suggestion"],
        properties: {
          id: { type: "string", pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}\\.[1-3]$" },
          resultDigest: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "canonical" },
          labels: { $ref: "urn:factory:common:Labels:1" },
          state: { type: "string", enum: ["open", "accepted", "declined", "working", "done", "failed"] },
          itemId: { $ref: "urn:factory:common:ItemId:1" },
          measurement: {
            description: "The selected retro number for the weeks around delivery. Null means it was not measured.",
            type: "object",
            additionalProperties: false,
            required: ["before", "after"],
            properties: {
              before: { type: ["integer", "null"], minimum: 0, maximum: 9007199254740991 },
              after: { type: ["integer", "null"], minimum: 0, maximum: 9007199254740991 },
            },
          },
          suggestion: {
            type: "object",
            additionalProperties: false,
            required: ["title", "happened", "cost", "change", "expect", "number", "kind"],
            properties: {
              title: { type: "string", maxLength: 16000, pattern: "\\S" },
              happened: { type: "array", minItems: 1, items: { type: "string", maxLength: 16000, pattern: "\\S" } },
              cost: { type: "string", maxLength: 16000, pattern: "\\S" },
              change: { type: "string", maxLength: 16000, pattern: "\\S" },
              expect: { type: "string", maxLength: 16000, pattern: "\\S" },
              number: {
                type: "string",
                enum: [
                  "failed_tries",
                  "returns",
                  "joins",
                  "time_to_end",
                  "waiting_for_owner",
                  "checks",
                  "tokens",
                  "added_lines",
                ],
              },
              kind: { type: "string", enum: ["change", "setting", "factory"] },
              own: {
                type: "object",
                additionalProperties: false,
                required: ["kind", "name", "text"],
                properties: {
                  kind: { type: "string", enum: ["instruction", "skill", "work-type"] },
                  name: { type: "string", maxLength: 16000, pattern: "\\S" },
                  text: { type: "string", maxLength: 16000, pattern: "\\S" },
                },
              },
            },
          },
        },
      },
    },
  },
};
function validate56(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:work:SuggestionWorkList:1" */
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
    if (data.suggestions === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "suggestions" },
        message: "must have required property '" + "suggestions" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "projectId" || key0 === "suggestions")) {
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
    if (data.projectId !== undefined) {
      let data0 = data.projectId;
      if (typeof data0 === "string") {
        if (!pattern5.test(data0)) {
          const err3 = {
            instancePath: instancePath + "/projectId",
            schemaPath: "urn:factory:common:ProjectId:1/pattern",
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
          instancePath: instancePath + "/projectId",
          schemaPath: "urn:factory:common:ProjectId:1/type",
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
    if (data.suggestions !== undefined) {
      let data1 = data.suggestions;
      if (Array.isArray(data1)) {
        const len0 = data1.length;
        for (let i0 = 0; i0 < len0; i0++) {
          let data2 = data1[i0];
          if (data2 && typeof data2 == "object" && !Array.isArray(data2)) {
            if (data2.id === undefined) {
              const err5 = {
                instancePath: instancePath + "/suggestions/" + i0,
                schemaPath: "#/properties/suggestions/items/required",
                keyword: "required",
                params: { missingProperty: "id" },
                message: "must have required property '" + "id" + "'",
              };
              if (vErrors === null) {
                vErrors = [err5];
              } else {
                vErrors.push(err5);
              }
              errors++;
            }
            if (data2.resultDigest === undefined) {
              const err6 = {
                instancePath: instancePath + "/suggestions/" + i0,
                schemaPath: "#/properties/suggestions/items/required",
                keyword: "required",
                params: { missingProperty: "resultDigest" },
                message: "must have required property '" + "resultDigest" + "'",
              };
              if (vErrors === null) {
                vErrors = [err6];
              } else {
                vErrors.push(err6);
              }
              errors++;
            }
            if (data2.labels === undefined) {
              const err7 = {
                instancePath: instancePath + "/suggestions/" + i0,
                schemaPath: "#/properties/suggestions/items/required",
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
            if (data2.state === undefined) {
              const err8 = {
                instancePath: instancePath + "/suggestions/" + i0,
                schemaPath: "#/properties/suggestions/items/required",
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
            if (data2.suggestion === undefined) {
              const err9 = {
                instancePath: instancePath + "/suggestions/" + i0,
                schemaPath: "#/properties/suggestions/items/required",
                keyword: "required",
                params: { missingProperty: "suggestion" },
                message: "must have required property '" + "suggestion" + "'",
              };
              if (vErrors === null) {
                vErrors = [err9];
              } else {
                vErrors.push(err9);
              }
              errors++;
            }
            for (const key1 in data2) {
              if (
                !(
                  key1 === "id" ||
                  key1 === "resultDigest" ||
                  key1 === "labels" ||
                  key1 === "state" ||
                  key1 === "itemId" ||
                  key1 === "measurement" ||
                  key1 === "suggestion"
                )
              ) {
                const err10 = {
                  instancePath: instancePath + "/suggestions/" + i0,
                  schemaPath: "#/properties/suggestions/items/additionalProperties",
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
            if (data2.id !== undefined) {
              let data3 = data2.id;
              if (typeof data3 === "string") {
                if (!pattern109.test(data3)) {
                  const err11 = {
                    instancePath: instancePath + "/suggestions/" + i0 + "/id",
                    schemaPath: "#/properties/suggestions/items/properties/id/pattern",
                    keyword: "pattern",
                    params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}\\.[1-3]$" },
                    message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}\\.[1-3]$" + '"',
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
                  instancePath: instancePath + "/suggestions/" + i0 + "/id",
                  schemaPath: "#/properties/suggestions/items/properties/id/type",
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
            if (data2.resultDigest !== undefined) {
              let data4 = data2.resultDigest;
              if (typeof data4 === "string") {
                if (!pattern4.test(data4)) {
                  const err13 = {
                    instancePath: instancePath + "/suggestions/" + i0 + "/resultDigest",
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
                  instancePath: instancePath + "/suggestions/" + i0 + "/resultDigest",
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
            if (data2.labels !== undefined) {
              if (
                !validate42(data2.labels, {
                  instancePath: instancePath + "/suggestions/" + i0 + "/labels",
                  parentData: data2,
                  parentDataProperty: "labels",
                  rootData,
                  dynamicAnchors,
                })
              ) {
                vErrors = vErrors === null ? validate42.errors : vErrors.concat(validate42.errors);
                errors = vErrors.length;
              }
            }
            if (data2.state !== undefined) {
              let data6 = data2.state;
              if (typeof data6 !== "string") {
                const err15 = {
                  instancePath: instancePath + "/suggestions/" + i0 + "/state",
                  schemaPath: "#/properties/suggestions/items/properties/state/type",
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
              if (
                !(
                  data6 === "open" ||
                  data6 === "accepted" ||
                  data6 === "declined" ||
                  data6 === "working" ||
                  data6 === "done" ||
                  data6 === "failed"
                )
              ) {
                const err16 = {
                  instancePath: instancePath + "/suggestions/" + i0 + "/state",
                  schemaPath: "#/properties/suggestions/items/properties/state/enum",
                  keyword: "enum",
                  params: { allowedValues: schema145.properties.suggestions.items.properties.state.enum },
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
            if (data2.itemId !== undefined) {
              let data7 = data2.itemId;
              if (typeof data7 === "string") {
                if (!pattern5.test(data7)) {
                  const err17 = {
                    instancePath: instancePath + "/suggestions/" + i0 + "/itemId",
                    schemaPath: "urn:factory:common:ItemId:1/pattern",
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
                  instancePath: instancePath + "/suggestions/" + i0 + "/itemId",
                  schemaPath: "urn:factory:common:ItemId:1/type",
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
            if (data2.measurement !== undefined) {
              let data8 = data2.measurement;
              if (data8 && typeof data8 == "object" && !Array.isArray(data8)) {
                if (data8.before === undefined) {
                  const err19 = {
                    instancePath: instancePath + "/suggestions/" + i0 + "/measurement",
                    schemaPath: "#/properties/suggestions/items/properties/measurement/required",
                    keyword: "required",
                    params: { missingProperty: "before" },
                    message: "must have required property '" + "before" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err19];
                  } else {
                    vErrors.push(err19);
                  }
                  errors++;
                }
                if (data8.after === undefined) {
                  const err20 = {
                    instancePath: instancePath + "/suggestions/" + i0 + "/measurement",
                    schemaPath: "#/properties/suggestions/items/properties/measurement/required",
                    keyword: "required",
                    params: { missingProperty: "after" },
                    message: "must have required property '" + "after" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err20];
                  } else {
                    vErrors.push(err20);
                  }
                  errors++;
                }
                for (const key2 in data8) {
                  if (!(key2 === "before" || key2 === "after")) {
                    const err21 = {
                      instancePath: instancePath + "/suggestions/" + i0 + "/measurement",
                      schemaPath: "#/properties/suggestions/items/properties/measurement/additionalProperties",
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
                if (data8.before !== undefined) {
                  let data9 = data8.before;
                  if (
                    !(typeof data9 == "number" && !(data9 % 1) && !isNaN(data9) && isFinite(data9)) &&
                    data9 !== null
                  ) {
                    const err22 = {
                      instancePath: instancePath + "/suggestions/" + i0 + "/measurement/before",
                      schemaPath: "#/properties/suggestions/items/properties/measurement/properties/before/type",
                      keyword: "type",
                      params: {
                        type: schema145.properties.suggestions.items.properties.measurement.properties.before.type,
                      },
                      message: "must be integer,null",
                    };
                    if (vErrors === null) {
                      vErrors = [err22];
                    } else {
                      vErrors.push(err22);
                    }
                    errors++;
                  }
                  if (typeof data9 == "number" && isFinite(data9)) {
                    if (data9 > 9007199254740991 || isNaN(data9)) {
                      const err23 = {
                        instancePath: instancePath + "/suggestions/" + i0 + "/measurement/before",
                        schemaPath: "#/properties/suggestions/items/properties/measurement/properties/before/maximum",
                        keyword: "maximum",
                        params: { comparison: "<=", limit: 9007199254740991 },
                        message: "must be <= 9007199254740991",
                      };
                      if (vErrors === null) {
                        vErrors = [err23];
                      } else {
                        vErrors.push(err23);
                      }
                      errors++;
                    }
                    if (data9 < 0 || isNaN(data9)) {
                      const err24 = {
                        instancePath: instancePath + "/suggestions/" + i0 + "/measurement/before",
                        schemaPath: "#/properties/suggestions/items/properties/measurement/properties/before/minimum",
                        keyword: "minimum",
                        params: { comparison: ">=", limit: 0 },
                        message: "must be >= 0",
                      };
                      if (vErrors === null) {
                        vErrors = [err24];
                      } else {
                        vErrors.push(err24);
                      }
                      errors++;
                    }
                  }
                }
                if (data8.after !== undefined) {
                  let data10 = data8.after;
                  if (
                    !(typeof data10 == "number" && !(data10 % 1) && !isNaN(data10) && isFinite(data10)) &&
                    data10 !== null
                  ) {
                    const err25 = {
                      instancePath: instancePath + "/suggestions/" + i0 + "/measurement/after",
                      schemaPath: "#/properties/suggestions/items/properties/measurement/properties/after/type",
                      keyword: "type",
                      params: {
                        type: schema145.properties.suggestions.items.properties.measurement.properties.after.type,
                      },
                      message: "must be integer,null",
                    };
                    if (vErrors === null) {
                      vErrors = [err25];
                    } else {
                      vErrors.push(err25);
                    }
                    errors++;
                  }
                  if (typeof data10 == "number" && isFinite(data10)) {
                    if (data10 > 9007199254740991 || isNaN(data10)) {
                      const err26 = {
                        instancePath: instancePath + "/suggestions/" + i0 + "/measurement/after",
                        schemaPath: "#/properties/suggestions/items/properties/measurement/properties/after/maximum",
                        keyword: "maximum",
                        params: { comparison: "<=", limit: 9007199254740991 },
                        message: "must be <= 9007199254740991",
                      };
                      if (vErrors === null) {
                        vErrors = [err26];
                      } else {
                        vErrors.push(err26);
                      }
                      errors++;
                    }
                    if (data10 < 0 || isNaN(data10)) {
                      const err27 = {
                        instancePath: instancePath + "/suggestions/" + i0 + "/measurement/after",
                        schemaPath: "#/properties/suggestions/items/properties/measurement/properties/after/minimum",
                        keyword: "minimum",
                        params: { comparison: ">=", limit: 0 },
                        message: "must be >= 0",
                      };
                      if (vErrors === null) {
                        vErrors = [err27];
                      } else {
                        vErrors.push(err27);
                      }
                      errors++;
                    }
                  }
                }
              } else {
                const err28 = {
                  instancePath: instancePath + "/suggestions/" + i0 + "/measurement",
                  schemaPath: "#/properties/suggestions/items/properties/measurement/type",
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
            }
            if (data2.suggestion !== undefined) {
              let data11 = data2.suggestion;
              if (data11 && typeof data11 == "object" && !Array.isArray(data11)) {
                if (data11.title === undefined) {
                  const err29 = {
                    instancePath: instancePath + "/suggestions/" + i0 + "/suggestion",
                    schemaPath: "#/properties/suggestions/items/properties/suggestion/required",
                    keyword: "required",
                    params: { missingProperty: "title" },
                    message: "must have required property '" + "title" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err29];
                  } else {
                    vErrors.push(err29);
                  }
                  errors++;
                }
                if (data11.happened === undefined) {
                  const err30 = {
                    instancePath: instancePath + "/suggestions/" + i0 + "/suggestion",
                    schemaPath: "#/properties/suggestions/items/properties/suggestion/required",
                    keyword: "required",
                    params: { missingProperty: "happened" },
                    message: "must have required property '" + "happened" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err30];
                  } else {
                    vErrors.push(err30);
                  }
                  errors++;
                }
                if (data11.cost === undefined) {
                  const err31 = {
                    instancePath: instancePath + "/suggestions/" + i0 + "/suggestion",
                    schemaPath: "#/properties/suggestions/items/properties/suggestion/required",
                    keyword: "required",
                    params: { missingProperty: "cost" },
                    message: "must have required property '" + "cost" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err31];
                  } else {
                    vErrors.push(err31);
                  }
                  errors++;
                }
                if (data11.change === undefined) {
                  const err32 = {
                    instancePath: instancePath + "/suggestions/" + i0 + "/suggestion",
                    schemaPath: "#/properties/suggestions/items/properties/suggestion/required",
                    keyword: "required",
                    params: { missingProperty: "change" },
                    message: "must have required property '" + "change" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err32];
                  } else {
                    vErrors.push(err32);
                  }
                  errors++;
                }
                if (data11.expect === undefined) {
                  const err33 = {
                    instancePath: instancePath + "/suggestions/" + i0 + "/suggestion",
                    schemaPath: "#/properties/suggestions/items/properties/suggestion/required",
                    keyword: "required",
                    params: { missingProperty: "expect" },
                    message: "must have required property '" + "expect" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err33];
                  } else {
                    vErrors.push(err33);
                  }
                  errors++;
                }
                if (data11.number === undefined) {
                  const err34 = {
                    instancePath: instancePath + "/suggestions/" + i0 + "/suggestion",
                    schemaPath: "#/properties/suggestions/items/properties/suggestion/required",
                    keyword: "required",
                    params: { missingProperty: "number" },
                    message: "must have required property '" + "number" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err34];
                  } else {
                    vErrors.push(err34);
                  }
                  errors++;
                }
                if (data11.kind === undefined) {
                  const err35 = {
                    instancePath: instancePath + "/suggestions/" + i0 + "/suggestion",
                    schemaPath: "#/properties/suggestions/items/properties/suggestion/required",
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
                for (const key3 in data11) {
                  if (
                    !(
                      key3 === "title" ||
                      key3 === "happened" ||
                      key3 === "cost" ||
                      key3 === "change" ||
                      key3 === "expect" ||
                      key3 === "number" ||
                      key3 === "kind" ||
                      key3 === "own"
                    )
                  ) {
                    const err36 = {
                      instancePath: instancePath + "/suggestions/" + i0 + "/suggestion",
                      schemaPath: "#/properties/suggestions/items/properties/suggestion/additionalProperties",
                      keyword: "additionalProperties",
                      params: { additionalProperty: key3 },
                      message: "must NOT have additional properties",
                    };
                    if (vErrors === null) {
                      vErrors = [err36];
                    } else {
                      vErrors.push(err36);
                    }
                    errors++;
                  }
                }
                if (data11.title !== undefined) {
                  let data12 = data11.title;
                  if (typeof data12 === "string") {
                    if (func17(data12) > 16000) {
                      const err37 = {
                        instancePath: instancePath + "/suggestions/" + i0 + "/suggestion/title",
                        schemaPath: "#/properties/suggestions/items/properties/suggestion/properties/title/maxLength",
                        keyword: "maxLength",
                        params: { limit: 16000 },
                        message: "must NOT have more than 16000 characters",
                      };
                      if (vErrors === null) {
                        vErrors = [err37];
                      } else {
                        vErrors.push(err37);
                      }
                      errors++;
                    }
                    if (!pattern45.test(data12)) {
                      const err38 = {
                        instancePath: instancePath + "/suggestions/" + i0 + "/suggestion/title",
                        schemaPath: "#/properties/suggestions/items/properties/suggestion/properties/title/pattern",
                        keyword: "pattern",
                        params: { pattern: "\\S" },
                        message: 'must match pattern "' + "\\S" + '"',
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
                      instancePath: instancePath + "/suggestions/" + i0 + "/suggestion/title",
                      schemaPath: "#/properties/suggestions/items/properties/suggestion/properties/title/type",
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
                if (data11.happened !== undefined) {
                  let data13 = data11.happened;
                  if (Array.isArray(data13)) {
                    if (data13.length < 1) {
                      const err40 = {
                        instancePath: instancePath + "/suggestions/" + i0 + "/suggestion/happened",
                        schemaPath: "#/properties/suggestions/items/properties/suggestion/properties/happened/minItems",
                        keyword: "minItems",
                        params: { limit: 1 },
                        message: "must NOT have fewer than 1 items",
                      };
                      if (vErrors === null) {
                        vErrors = [err40];
                      } else {
                        vErrors.push(err40);
                      }
                      errors++;
                    }
                    const len1 = data13.length;
                    for (let i1 = 0; i1 < len1; i1++) {
                      let data14 = data13[i1];
                      if (typeof data14 === "string") {
                        if (func17(data14) > 16000) {
                          const err41 = {
                            instancePath: instancePath + "/suggestions/" + i0 + "/suggestion/happened/" + i1,
                            schemaPath:
                              "#/properties/suggestions/items/properties/suggestion/properties/happened/items/maxLength",
                            keyword: "maxLength",
                            params: { limit: 16000 },
                            message: "must NOT have more than 16000 characters",
                          };
                          if (vErrors === null) {
                            vErrors = [err41];
                          } else {
                            vErrors.push(err41);
                          }
                          errors++;
                        }
                        if (!pattern45.test(data14)) {
                          const err42 = {
                            instancePath: instancePath + "/suggestions/" + i0 + "/suggestion/happened/" + i1,
                            schemaPath:
                              "#/properties/suggestions/items/properties/suggestion/properties/happened/items/pattern",
                            keyword: "pattern",
                            params: { pattern: "\\S" },
                            message: 'must match pattern "' + "\\S" + '"',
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
                          instancePath: instancePath + "/suggestions/" + i0 + "/suggestion/happened/" + i1,
                          schemaPath:
                            "#/properties/suggestions/items/properties/suggestion/properties/happened/items/type",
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
                  } else {
                    const err44 = {
                      instancePath: instancePath + "/suggestions/" + i0 + "/suggestion/happened",
                      schemaPath: "#/properties/suggestions/items/properties/suggestion/properties/happened/type",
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
                if (data11.cost !== undefined) {
                  let data15 = data11.cost;
                  if (typeof data15 === "string") {
                    if (func17(data15) > 16000) {
                      const err45 = {
                        instancePath: instancePath + "/suggestions/" + i0 + "/suggestion/cost",
                        schemaPath: "#/properties/suggestions/items/properties/suggestion/properties/cost/maxLength",
                        keyword: "maxLength",
                        params: { limit: 16000 },
                        message: "must NOT have more than 16000 characters",
                      };
                      if (vErrors === null) {
                        vErrors = [err45];
                      } else {
                        vErrors.push(err45);
                      }
                      errors++;
                    }
                    if (!pattern45.test(data15)) {
                      const err46 = {
                        instancePath: instancePath + "/suggestions/" + i0 + "/suggestion/cost",
                        schemaPath: "#/properties/suggestions/items/properties/suggestion/properties/cost/pattern",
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
                      instancePath: instancePath + "/suggestions/" + i0 + "/suggestion/cost",
                      schemaPath: "#/properties/suggestions/items/properties/suggestion/properties/cost/type",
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
                if (data11.change !== undefined) {
                  let data16 = data11.change;
                  if (typeof data16 === "string") {
                    if (func17(data16) > 16000) {
                      const err48 = {
                        instancePath: instancePath + "/suggestions/" + i0 + "/suggestion/change",
                        schemaPath: "#/properties/suggestions/items/properties/suggestion/properties/change/maxLength",
                        keyword: "maxLength",
                        params: { limit: 16000 },
                        message: "must NOT have more than 16000 characters",
                      };
                      if (vErrors === null) {
                        vErrors = [err48];
                      } else {
                        vErrors.push(err48);
                      }
                      errors++;
                    }
                    if (!pattern45.test(data16)) {
                      const err49 = {
                        instancePath: instancePath + "/suggestions/" + i0 + "/suggestion/change",
                        schemaPath: "#/properties/suggestions/items/properties/suggestion/properties/change/pattern",
                        keyword: "pattern",
                        params: { pattern: "\\S" },
                        message: 'must match pattern "' + "\\S" + '"',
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
                      instancePath: instancePath + "/suggestions/" + i0 + "/suggestion/change",
                      schemaPath: "#/properties/suggestions/items/properties/suggestion/properties/change/type",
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
                if (data11.expect !== undefined) {
                  let data17 = data11.expect;
                  if (typeof data17 === "string") {
                    if (func17(data17) > 16000) {
                      const err51 = {
                        instancePath: instancePath + "/suggestions/" + i0 + "/suggestion/expect",
                        schemaPath: "#/properties/suggestions/items/properties/suggestion/properties/expect/maxLength",
                        keyword: "maxLength",
                        params: { limit: 16000 },
                        message: "must NOT have more than 16000 characters",
                      };
                      if (vErrors === null) {
                        vErrors = [err51];
                      } else {
                        vErrors.push(err51);
                      }
                      errors++;
                    }
                    if (!pattern45.test(data17)) {
                      const err52 = {
                        instancePath: instancePath + "/suggestions/" + i0 + "/suggestion/expect",
                        schemaPath: "#/properties/suggestions/items/properties/suggestion/properties/expect/pattern",
                        keyword: "pattern",
                        params: { pattern: "\\S" },
                        message: 'must match pattern "' + "\\S" + '"',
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
                      instancePath: instancePath + "/suggestions/" + i0 + "/suggestion/expect",
                      schemaPath: "#/properties/suggestions/items/properties/suggestion/properties/expect/type",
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
                if (data11.number !== undefined) {
                  let data18 = data11.number;
                  if (typeof data18 !== "string") {
                    const err54 = {
                      instancePath: instancePath + "/suggestions/" + i0 + "/suggestion/number",
                      schemaPath: "#/properties/suggestions/items/properties/suggestion/properties/number/type",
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
                  if (
                    !(
                      data18 === "failed_tries" ||
                      data18 === "returns" ||
                      data18 === "joins" ||
                      data18 === "time_to_end" ||
                      data18 === "waiting_for_owner" ||
                      data18 === "checks" ||
                      data18 === "tokens" ||
                      data18 === "added_lines"
                    )
                  ) {
                    const err55 = {
                      instancePath: instancePath + "/suggestions/" + i0 + "/suggestion/number",
                      schemaPath: "#/properties/suggestions/items/properties/suggestion/properties/number/enum",
                      keyword: "enum",
                      params: {
                        allowedValues:
                          schema145.properties.suggestions.items.properties.suggestion.properties.number.enum,
                      },
                      message: "must be equal to one of the allowed values",
                    };
                    if (vErrors === null) {
                      vErrors = [err55];
                    } else {
                      vErrors.push(err55);
                    }
                    errors++;
                  }
                }
                if (data11.kind !== undefined) {
                  let data19 = data11.kind;
                  if (typeof data19 !== "string") {
                    const err56 = {
                      instancePath: instancePath + "/suggestions/" + i0 + "/suggestion/kind",
                      schemaPath: "#/properties/suggestions/items/properties/suggestion/properties/kind/type",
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
                  if (!(data19 === "change" || data19 === "setting" || data19 === "factory")) {
                    const err57 = {
                      instancePath: instancePath + "/suggestions/" + i0 + "/suggestion/kind",
                      schemaPath: "#/properties/suggestions/items/properties/suggestion/properties/kind/enum",
                      keyword: "enum",
                      params: {
                        allowedValues:
                          schema145.properties.suggestions.items.properties.suggestion.properties.kind.enum,
                      },
                      message: "must be equal to one of the allowed values",
                    };
                    if (vErrors === null) {
                      vErrors = [err57];
                    } else {
                      vErrors.push(err57);
                    }
                    errors++;
                  }
                }
                if (data11.own !== undefined) {
                  let data20 = data11.own;
                  if (data20 && typeof data20 == "object" && !Array.isArray(data20)) {
                    if (data20.kind === undefined) {
                      const err58 = {
                        instancePath: instancePath + "/suggestions/" + i0 + "/suggestion/own",
                        schemaPath: "#/properties/suggestions/items/properties/suggestion/properties/own/required",
                        keyword: "required",
                        params: { missingProperty: "kind" },
                        message: "must have required property '" + "kind" + "'",
                      };
                      if (vErrors === null) {
                        vErrors = [err58];
                      } else {
                        vErrors.push(err58);
                      }
                      errors++;
                    }
                    if (data20.name === undefined) {
                      const err59 = {
                        instancePath: instancePath + "/suggestions/" + i0 + "/suggestion/own",
                        schemaPath: "#/properties/suggestions/items/properties/suggestion/properties/own/required",
                        keyword: "required",
                        params: { missingProperty: "name" },
                        message: "must have required property '" + "name" + "'",
                      };
                      if (vErrors === null) {
                        vErrors = [err59];
                      } else {
                        vErrors.push(err59);
                      }
                      errors++;
                    }
                    if (data20.text === undefined) {
                      const err60 = {
                        instancePath: instancePath + "/suggestions/" + i0 + "/suggestion/own",
                        schemaPath: "#/properties/suggestions/items/properties/suggestion/properties/own/required",
                        keyword: "required",
                        params: { missingProperty: "text" },
                        message: "must have required property '" + "text" + "'",
                      };
                      if (vErrors === null) {
                        vErrors = [err60];
                      } else {
                        vErrors.push(err60);
                      }
                      errors++;
                    }
                    for (const key4 in data20) {
                      if (!(key4 === "kind" || key4 === "name" || key4 === "text")) {
                        const err61 = {
                          instancePath: instancePath + "/suggestions/" + i0 + "/suggestion/own",
                          schemaPath:
                            "#/properties/suggestions/items/properties/suggestion/properties/own/additionalProperties",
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
                    if (data20.kind !== undefined) {
                      let data21 = data20.kind;
                      if (typeof data21 !== "string") {
                        const err62 = {
                          instancePath: instancePath + "/suggestions/" + i0 + "/suggestion/own/kind",
                          schemaPath:
                            "#/properties/suggestions/items/properties/suggestion/properties/own/properties/kind/type",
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
                      if (!(data21 === "instruction" || data21 === "skill" || data21 === "work-type")) {
                        const err63 = {
                          instancePath: instancePath + "/suggestions/" + i0 + "/suggestion/own/kind",
                          schemaPath:
                            "#/properties/suggestions/items/properties/suggestion/properties/own/properties/kind/enum",
                          keyword: "enum",
                          params: {
                            allowedValues:
                              schema145.properties.suggestions.items.properties.suggestion.properties.own.properties
                                .kind.enum,
                          },
                          message: "must be equal to one of the allowed values",
                        };
                        if (vErrors === null) {
                          vErrors = [err63];
                        } else {
                          vErrors.push(err63);
                        }
                        errors++;
                      }
                    }
                    if (data20.name !== undefined) {
                      let data22 = data20.name;
                      if (typeof data22 === "string") {
                        if (func17(data22) > 16000) {
                          const err64 = {
                            instancePath: instancePath + "/suggestions/" + i0 + "/suggestion/own/name",
                            schemaPath:
                              "#/properties/suggestions/items/properties/suggestion/properties/own/properties/name/maxLength",
                            keyword: "maxLength",
                            params: { limit: 16000 },
                            message: "must NOT have more than 16000 characters",
                          };
                          if (vErrors === null) {
                            vErrors = [err64];
                          } else {
                            vErrors.push(err64);
                          }
                          errors++;
                        }
                        if (!pattern45.test(data22)) {
                          const err65 = {
                            instancePath: instancePath + "/suggestions/" + i0 + "/suggestion/own/name",
                            schemaPath:
                              "#/properties/suggestions/items/properties/suggestion/properties/own/properties/name/pattern",
                            keyword: "pattern",
                            params: { pattern: "\\S" },
                            message: 'must match pattern "' + "\\S" + '"',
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
                          instancePath: instancePath + "/suggestions/" + i0 + "/suggestion/own/name",
                          schemaPath:
                            "#/properties/suggestions/items/properties/suggestion/properties/own/properties/name/type",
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
                    if (data20.text !== undefined) {
                      let data23 = data20.text;
                      if (typeof data23 === "string") {
                        if (func17(data23) > 16000) {
                          const err67 = {
                            instancePath: instancePath + "/suggestions/" + i0 + "/suggestion/own/text",
                            schemaPath:
                              "#/properties/suggestions/items/properties/suggestion/properties/own/properties/text/maxLength",
                            keyword: "maxLength",
                            params: { limit: 16000 },
                            message: "must NOT have more than 16000 characters",
                          };
                          if (vErrors === null) {
                            vErrors = [err67];
                          } else {
                            vErrors.push(err67);
                          }
                          errors++;
                        }
                        if (!pattern45.test(data23)) {
                          const err68 = {
                            instancePath: instancePath + "/suggestions/" + i0 + "/suggestion/own/text",
                            schemaPath:
                              "#/properties/suggestions/items/properties/suggestion/properties/own/properties/text/pattern",
                            keyword: "pattern",
                            params: { pattern: "\\S" },
                            message: 'must match pattern "' + "\\S" + '"',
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
                          instancePath: instancePath + "/suggestions/" + i0 + "/suggestion/own/text",
                          schemaPath:
                            "#/properties/suggestions/items/properties/suggestion/properties/own/properties/text/type",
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
                  } else {
                    const err70 = {
                      instancePath: instancePath + "/suggestions/" + i0 + "/suggestion/own",
                      schemaPath: "#/properties/suggestions/items/properties/suggestion/properties/own/type",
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
                }
              } else {
                const err71 = {
                  instancePath: instancePath + "/suggestions/" + i0 + "/suggestion",
                  schemaPath: "#/properties/suggestions/items/properties/suggestion/type",
                  keyword: "type",
                  params: { type: "object" },
                  message: "must be object",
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
              instancePath: instancePath + "/suggestions/" + i0,
              schemaPath: "#/properties/suggestions/items/type",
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
          instancePath: instancePath + "/suggestions",
          schemaPath: "#/properties/suggestions/type",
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
  validate56.errors = vErrors;
  return errors === 0;
}
validate56.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateTaskStatus = validate58;
const schema149 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:work:TaskStatus:1",
  title: "TaskStatus",
  description: "State of the task machine, or unknown when the reader has no reliable state.",
  type: "string",
  pattern: "^[a-z][a-z0-9_]{0,63}$",
  "x-factory-open": true,
  "x-extensible-enum": [
    "pending",
    "ready",
    "running",
    "waiting_capacity",
    "waiting_lease",
    "waiting_answer",
    "waiting_approval",
    "waiting_human_step",
    "waiting_linked_item",
    "waiting_quota",
    "waiting_credential",
    "done",
    "failed",
    "cancelled",
    "unknown",
  ],
};
function validate58(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:work:TaskStatus:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate58.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (typeof data === "string") {
    if (!pattern12.test(data)) {
      const err0 = {
        instancePath,
        schemaPath: "#/pattern",
        keyword: "pattern",
        params: { pattern: "^[a-z][a-z0-9_]{0,63}$" },
        message: 'must match pattern "' + "^[a-z][a-z0-9_]{0,63}$" + '"',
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
  validate58.errors = vErrors;
  return errors === 0;
}
validate58.evaluated = { dynamicProps: false, dynamicItems: false };
export const validateWorkDefinition = validate59;
const schema150 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:work:WorkDefinition:1",
  title: "WorkDefinition",
  description:
    "A work-type pack's declarative definition: stages (with any verification hold) and the edges between them (with caps), required outputs, human checkpoints, permitted effect classes, completion predicates, termination outcomes, linked-item admission rules, lineage rules and the transition limit. Predicates and edge targets are closed unions, so an unknown predicate fails the schema. The pack validator (the work-* rules in src/rules-work.ts) rejects missing references; invalid edges (an onCap chain that never reaches an uncapped edge, a spawn edge with no route_spawn rule); unreachable stages; no successful termination within limits.maxTransitions; a required output or checkpoint no completion predicate checks; and any path to a successful termination that bypasses the stage of a required output or checkpoint.",
  type: "object",
  additionalProperties: false,
  required: [
    "schemaVersion",
    "typeId",
    "version",
    "initialStage",
    "stages",
    "edges",
    "requiredOutputs",
    "humanCheckpoints",
    "permittedEffectClasses",
    "completionPredicates",
    "terminationOutcomes",
    "linkedAdmissionRules",
    "lineageRules",
    "limits",
  ],
  properties: {
    schemaVersion: { type: "integer", minimum: 1, maximum: 9007199254740991 },
    typeId: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
    version: { type: "string", pattern: "^[0-9A-Za-z][0-9A-Za-z.+_-]{0,63}$" },
    initialStage: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
    stages: {
      type: "array",
      minItems: 1,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["stageId"],
        properties: {
          stageId: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
          verificationHold: {
            description:
              "The stage keeps its resource leased while it waits for verification, for at most maxWaitHoldMs; a hold without that bound is invalid.",
            type: "object",
            additionalProperties: false,
            required: ["maxWaitHoldMs"],
            properties: { maxWaitHoldMs: { type: "integer", minimum: 1, maximum: 9007199254740991 } },
          },
        },
      },
    },
    edges: {
      description:
        "Routes out of a stage on an exit outcome. A capped edge names the edge taken above its cap (onCap), never a silent skip. A spawn edge starts a linked item; a task edge is a detour inside the stage.",
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["edgeId", "from", "onOutcome", "to"],
        properties: {
          edgeId: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
          from: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
          onOutcome: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
          to: {
            type: "object",
            discriminator: { propertyName: "variant" },
            oneOf: [
              {
                type: "object",
                additionalProperties: false,
                required: ["variant", "stageId"],
                properties: {
                  variant: { const: "stage" },
                  stageId: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                },
              },
              {
                type: "object",
                additionalProperties: false,
                required: ["variant", "outcomeId"],
                properties: {
                  variant: { const: "terminate" },
                  outcomeId: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                },
              },
              {
                type: "object",
                additionalProperties: false,
                required: ["variant", "typeId"],
                properties: {
                  variant: { const: "spawn" },
                  typeId: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                },
              },
              {
                type: "object",
                additionalProperties: false,
                required: ["variant", "role"],
                properties: {
                  variant: { const: "task" },
                  role: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                },
              },
            ],
          },
          cap: { type: "integer", minimum: 1, maximum: 9007199254740991 },
          onCap: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
        },
      },
    },
    requiredOutputs: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["outputId", "stageId"],
        properties: {
          outputId: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
          stageId: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
        },
      },
    },
    humanCheckpoints: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["checkpointId", "stageId"],
        properties: {
          checkpointId: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
          stageId: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
        },
      },
    },
    permittedEffectClasses: {
      type: "array",
      items: { type: "string", pattern: "^[a-z][a-z0-9_]{0,63}$" },
      uniqueItems: true,
      "x-factory-set": true,
    },
    completionPredicates: {
      description: "What must hold, with committed evidence, before the item completes successfully.",
      type: "array",
      uniqueItems: true,
      "x-factory-set": true,
      items: {
        type: "object",
        discriminator: { propertyName: "variant" },
        oneOf: [
          {
            type: "object",
            additionalProperties: false,
            required: ["variant", "outputId"],
            properties: {
              variant: { const: "output_committed" },
              outputId: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
            },
          },
          {
            type: "object",
            additionalProperties: false,
            required: ["variant", "checkpointId"],
            properties: {
              variant: { const: "checkpoint_passed" },
              checkpointId: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
            },
          },
        ],
      },
    },
    terminationOutcomes: {
      type: "array",
      minItems: 1,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["outcomeId", "successful"],
        properties: {
          outcomeId: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
          successful: { type: "boolean" },
        },
      },
    },
    linkedAdmissionRules: {
      description:
        "How linked items are admitted. A route spawn is automatic and bound to its spawn edge; a proposed follow-up is admitted only when the owner accepts it.",
      type: "array",
      uniqueItems: true,
      "x-factory-set": true,
      items: {
        type: "object",
        discriminator: { propertyName: "variant" },
        oneOf: [
          {
            type: "object",
            additionalProperties: false,
            required: ["variant", "typeId", "edgeId"],
            properties: {
              variant: { const: "route_spawn" },
              typeId: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
              edgeId: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
            },
          },
          {
            type: "object",
            additionalProperties: false,
            required: ["variant", "typeId"],
            properties: {
              variant: { const: "proposed_follow_up" },
              typeId: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
            },
          },
        ],
      },
    },
    limits: {
      type: "object",
      additionalProperties: false,
      required: ["maxTransitions"],
      properties: {
        maxTransitions: {
          description: "The most stage transitions an item may take before it escalates.",
          type: "integer",
          minimum: 1,
          maximum: 9007199254740991,
        },
      },
    },
    lineageRules: {
      description: "Every spawn consumes one level of lineage depth; references and dependency links consume none.",
      type: "object",
      additionalProperties: false,
      required: ["maximumDepth"],
      properties: { maximumDepth: { type: "integer", minimum: 0, maximum: 9007199254740991 } },
    },
  },
};
const pattern130 = new RegExp("^[a-z][a-z0-9_-]{0,63}$", "u");
const pattern131 = new RegExp("^[0-9A-Za-z][0-9A-Za-z.+_-]{0,63}$", "u");
function validate59(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:work:WorkDefinition:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate59.evaluated;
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
    if (data.typeId === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "typeId" },
        message: "must have required property '" + "typeId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.version === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "version" },
        message: "must have required property '" + "version" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.initialStage === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "initialStage" },
        message: "must have required property '" + "initialStage" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.stages === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "stages" },
        message: "must have required property '" + "stages" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.edges === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "edges" },
        message: "must have required property '" + "edges" + "'",
      };
      if (vErrors === null) {
        vErrors = [err5];
      } else {
        vErrors.push(err5);
      }
      errors++;
    }
    if (data.requiredOutputs === undefined) {
      const err6 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "requiredOutputs" },
        message: "must have required property '" + "requiredOutputs" + "'",
      };
      if (vErrors === null) {
        vErrors = [err6];
      } else {
        vErrors.push(err6);
      }
      errors++;
    }
    if (data.humanCheckpoints === undefined) {
      const err7 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "humanCheckpoints" },
        message: "must have required property '" + "humanCheckpoints" + "'",
      };
      if (vErrors === null) {
        vErrors = [err7];
      } else {
        vErrors.push(err7);
      }
      errors++;
    }
    if (data.permittedEffectClasses === undefined) {
      const err8 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "permittedEffectClasses" },
        message: "must have required property '" + "permittedEffectClasses" + "'",
      };
      if (vErrors === null) {
        vErrors = [err8];
      } else {
        vErrors.push(err8);
      }
      errors++;
    }
    if (data.completionPredicates === undefined) {
      const err9 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "completionPredicates" },
        message: "must have required property '" + "completionPredicates" + "'",
      };
      if (vErrors === null) {
        vErrors = [err9];
      } else {
        vErrors.push(err9);
      }
      errors++;
    }
    if (data.terminationOutcomes === undefined) {
      const err10 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "terminationOutcomes" },
        message: "must have required property '" + "terminationOutcomes" + "'",
      };
      if (vErrors === null) {
        vErrors = [err10];
      } else {
        vErrors.push(err10);
      }
      errors++;
    }
    if (data.linkedAdmissionRules === undefined) {
      const err11 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "linkedAdmissionRules" },
        message: "must have required property '" + "linkedAdmissionRules" + "'",
      };
      if (vErrors === null) {
        vErrors = [err11];
      } else {
        vErrors.push(err11);
      }
      errors++;
    }
    if (data.lineageRules === undefined) {
      const err12 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "lineageRules" },
        message: "must have required property '" + "lineageRules" + "'",
      };
      if (vErrors === null) {
        vErrors = [err12];
      } else {
        vErrors.push(err12);
      }
      errors++;
    }
    if (data.limits === undefined) {
      const err13 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "limits" },
        message: "must have required property '" + "limits" + "'",
      };
      if (vErrors === null) {
        vErrors = [err13];
      } else {
        vErrors.push(err13);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!func1.call(schema150.properties, key0)) {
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
    if (data.schemaVersion !== undefined) {
      let data0 = data.schemaVersion;
      if (!(typeof data0 == "number" && !(data0 % 1) && !isNaN(data0) && isFinite(data0))) {
        const err15 = {
          instancePath: instancePath + "/schemaVersion",
          schemaPath: "#/properties/schemaVersion/type",
          keyword: "type",
          params: { type: "integer" },
          message: "must be integer",
        };
        if (vErrors === null) {
          vErrors = [err15];
        } else {
          vErrors.push(err15);
        }
        errors++;
      }
      if (typeof data0 == "number" && isFinite(data0)) {
        if (data0 > 9007199254740991 || isNaN(data0)) {
          const err16 = {
            instancePath: instancePath + "/schemaVersion",
            schemaPath: "#/properties/schemaVersion/maximum",
            keyword: "maximum",
            params: { comparison: "<=", limit: 9007199254740991 },
            message: "must be <= 9007199254740991",
          };
          if (vErrors === null) {
            vErrors = [err16];
          } else {
            vErrors.push(err16);
          }
          errors++;
        }
        if (data0 < 1 || isNaN(data0)) {
          const err17 = {
            instancePath: instancePath + "/schemaVersion",
            schemaPath: "#/properties/schemaVersion/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 1 },
            message: "must be >= 1",
          };
          if (vErrors === null) {
            vErrors = [err17];
          } else {
            vErrors.push(err17);
          }
          errors++;
        }
      }
    }
    if (data.typeId !== undefined) {
      let data1 = data.typeId;
      if (typeof data1 === "string") {
        if (!pattern130.test(data1)) {
          const err18 = {
            instancePath: instancePath + "/typeId",
            schemaPath: "#/properties/typeId/pattern",
            keyword: "pattern",
            params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
            message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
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
          instancePath: instancePath + "/typeId",
          schemaPath: "#/properties/typeId/type",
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
    if (data.version !== undefined) {
      let data2 = data.version;
      if (typeof data2 === "string") {
        if (!pattern131.test(data2)) {
          const err20 = {
            instancePath: instancePath + "/version",
            schemaPath: "#/properties/version/pattern",
            keyword: "pattern",
            params: { pattern: "^[0-9A-Za-z][0-9A-Za-z.+_-]{0,63}$" },
            message: 'must match pattern "' + "^[0-9A-Za-z][0-9A-Za-z.+_-]{0,63}$" + '"',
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
          instancePath: instancePath + "/version",
          schemaPath: "#/properties/version/type",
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
    if (data.initialStage !== undefined) {
      let data3 = data.initialStage;
      if (typeof data3 === "string") {
        if (!pattern130.test(data3)) {
          const err22 = {
            instancePath: instancePath + "/initialStage",
            schemaPath: "#/properties/initialStage/pattern",
            keyword: "pattern",
            params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
            message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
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
          instancePath: instancePath + "/initialStage",
          schemaPath: "#/properties/initialStage/type",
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
    if (data.stages !== undefined) {
      let data4 = data.stages;
      if (Array.isArray(data4)) {
        if (data4.length < 1) {
          const err24 = {
            instancePath: instancePath + "/stages",
            schemaPath: "#/properties/stages/minItems",
            keyword: "minItems",
            params: { limit: 1 },
            message: "must NOT have fewer than 1 items",
          };
          if (vErrors === null) {
            vErrors = [err24];
          } else {
            vErrors.push(err24);
          }
          errors++;
        }
        const len0 = data4.length;
        for (let i0 = 0; i0 < len0; i0++) {
          let data5 = data4[i0];
          if (data5 && typeof data5 == "object" && !Array.isArray(data5)) {
            if (data5.stageId === undefined) {
              const err25 = {
                instancePath: instancePath + "/stages/" + i0,
                schemaPath: "#/properties/stages/items/required",
                keyword: "required",
                params: { missingProperty: "stageId" },
                message: "must have required property '" + "stageId" + "'",
              };
              if (vErrors === null) {
                vErrors = [err25];
              } else {
                vErrors.push(err25);
              }
              errors++;
            }
            for (const key1 in data5) {
              if (!(key1 === "stageId" || key1 === "verificationHold")) {
                const err26 = {
                  instancePath: instancePath + "/stages/" + i0,
                  schemaPath: "#/properties/stages/items/additionalProperties",
                  keyword: "additionalProperties",
                  params: { additionalProperty: key1 },
                  message: "must NOT have additional properties",
                };
                if (vErrors === null) {
                  vErrors = [err26];
                } else {
                  vErrors.push(err26);
                }
                errors++;
              }
            }
            if (data5.stageId !== undefined) {
              let data6 = data5.stageId;
              if (typeof data6 === "string") {
                if (!pattern130.test(data6)) {
                  const err27 = {
                    instancePath: instancePath + "/stages/" + i0 + "/stageId",
                    schemaPath: "#/properties/stages/items/properties/stageId/pattern",
                    keyword: "pattern",
                    params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                    message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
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
                  instancePath: instancePath + "/stages/" + i0 + "/stageId",
                  schemaPath: "#/properties/stages/items/properties/stageId/type",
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
            if (data5.verificationHold !== undefined) {
              let data7 = data5.verificationHold;
              if (data7 && typeof data7 == "object" && !Array.isArray(data7)) {
                if (data7.maxWaitHoldMs === undefined) {
                  const err29 = {
                    instancePath: instancePath + "/stages/" + i0 + "/verificationHold",
                    schemaPath: "#/properties/stages/items/properties/verificationHold/required",
                    keyword: "required",
                    params: { missingProperty: "maxWaitHoldMs" },
                    message: "must have required property '" + "maxWaitHoldMs" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err29];
                  } else {
                    vErrors.push(err29);
                  }
                  errors++;
                }
                for (const key2 in data7) {
                  if (!(key2 === "maxWaitHoldMs")) {
                    const err30 = {
                      instancePath: instancePath + "/stages/" + i0 + "/verificationHold",
                      schemaPath: "#/properties/stages/items/properties/verificationHold/additionalProperties",
                      keyword: "additionalProperties",
                      params: { additionalProperty: key2 },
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
                if (data7.maxWaitHoldMs !== undefined) {
                  let data8 = data7.maxWaitHoldMs;
                  if (!(typeof data8 == "number" && !(data8 % 1) && !isNaN(data8) && isFinite(data8))) {
                    const err31 = {
                      instancePath: instancePath + "/stages/" + i0 + "/verificationHold/maxWaitHoldMs",
                      schemaPath: "#/properties/stages/items/properties/verificationHold/properties/maxWaitHoldMs/type",
                      keyword: "type",
                      params: { type: "integer" },
                      message: "must be integer",
                    };
                    if (vErrors === null) {
                      vErrors = [err31];
                    } else {
                      vErrors.push(err31);
                    }
                    errors++;
                  }
                  if (typeof data8 == "number" && isFinite(data8)) {
                    if (data8 > 9007199254740991 || isNaN(data8)) {
                      const err32 = {
                        instancePath: instancePath + "/stages/" + i0 + "/verificationHold/maxWaitHoldMs",
                        schemaPath:
                          "#/properties/stages/items/properties/verificationHold/properties/maxWaitHoldMs/maximum",
                        keyword: "maximum",
                        params: { comparison: "<=", limit: 9007199254740991 },
                        message: "must be <= 9007199254740991",
                      };
                      if (vErrors === null) {
                        vErrors = [err32];
                      } else {
                        vErrors.push(err32);
                      }
                      errors++;
                    }
                    if (data8 < 1 || isNaN(data8)) {
                      const err33 = {
                        instancePath: instancePath + "/stages/" + i0 + "/verificationHold/maxWaitHoldMs",
                        schemaPath:
                          "#/properties/stages/items/properties/verificationHold/properties/maxWaitHoldMs/minimum",
                        keyword: "minimum",
                        params: { comparison: ">=", limit: 1 },
                        message: "must be >= 1",
                      };
                      if (vErrors === null) {
                        vErrors = [err33];
                      } else {
                        vErrors.push(err33);
                      }
                      errors++;
                    }
                  }
                }
              } else {
                const err34 = {
                  instancePath: instancePath + "/stages/" + i0 + "/verificationHold",
                  schemaPath: "#/properties/stages/items/properties/verificationHold/type",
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
              instancePath: instancePath + "/stages/" + i0,
              schemaPath: "#/properties/stages/items/type",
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
          instancePath: instancePath + "/stages",
          schemaPath: "#/properties/stages/type",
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
    if (data.edges !== undefined) {
      let data9 = data.edges;
      if (Array.isArray(data9)) {
        const len1 = data9.length;
        for (let i1 = 0; i1 < len1; i1++) {
          let data10 = data9[i1];
          if (data10 && typeof data10 == "object" && !Array.isArray(data10)) {
            if (data10.edgeId === undefined) {
              const err37 = {
                instancePath: instancePath + "/edges/" + i1,
                schemaPath: "#/properties/edges/items/required",
                keyword: "required",
                params: { missingProperty: "edgeId" },
                message: "must have required property '" + "edgeId" + "'",
              };
              if (vErrors === null) {
                vErrors = [err37];
              } else {
                vErrors.push(err37);
              }
              errors++;
            }
            if (data10.from === undefined) {
              const err38 = {
                instancePath: instancePath + "/edges/" + i1,
                schemaPath: "#/properties/edges/items/required",
                keyword: "required",
                params: { missingProperty: "from" },
                message: "must have required property '" + "from" + "'",
              };
              if (vErrors === null) {
                vErrors = [err38];
              } else {
                vErrors.push(err38);
              }
              errors++;
            }
            if (data10.onOutcome === undefined) {
              const err39 = {
                instancePath: instancePath + "/edges/" + i1,
                schemaPath: "#/properties/edges/items/required",
                keyword: "required",
                params: { missingProperty: "onOutcome" },
                message: "must have required property '" + "onOutcome" + "'",
              };
              if (vErrors === null) {
                vErrors = [err39];
              } else {
                vErrors.push(err39);
              }
              errors++;
            }
            if (data10.to === undefined) {
              const err40 = {
                instancePath: instancePath + "/edges/" + i1,
                schemaPath: "#/properties/edges/items/required",
                keyword: "required",
                params: { missingProperty: "to" },
                message: "must have required property '" + "to" + "'",
              };
              if (vErrors === null) {
                vErrors = [err40];
              } else {
                vErrors.push(err40);
              }
              errors++;
            }
            for (const key3 in data10) {
              if (
                !(
                  key3 === "edgeId" ||
                  key3 === "from" ||
                  key3 === "onOutcome" ||
                  key3 === "to" ||
                  key3 === "cap" ||
                  key3 === "onCap"
                )
              ) {
                const err41 = {
                  instancePath: instancePath + "/edges/" + i1,
                  schemaPath: "#/properties/edges/items/additionalProperties",
                  keyword: "additionalProperties",
                  params: { additionalProperty: key3 },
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
            if (data10.edgeId !== undefined) {
              let data11 = data10.edgeId;
              if (typeof data11 === "string") {
                if (!pattern130.test(data11)) {
                  const err42 = {
                    instancePath: instancePath + "/edges/" + i1 + "/edgeId",
                    schemaPath: "#/properties/edges/items/properties/edgeId/pattern",
                    keyword: "pattern",
                    params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                    message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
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
                  instancePath: instancePath + "/edges/" + i1 + "/edgeId",
                  schemaPath: "#/properties/edges/items/properties/edgeId/type",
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
            if (data10.from !== undefined) {
              let data12 = data10.from;
              if (typeof data12 === "string") {
                if (!pattern130.test(data12)) {
                  const err44 = {
                    instancePath: instancePath + "/edges/" + i1 + "/from",
                    schemaPath: "#/properties/edges/items/properties/from/pattern",
                    keyword: "pattern",
                    params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                    message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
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
                  instancePath: instancePath + "/edges/" + i1 + "/from",
                  schemaPath: "#/properties/edges/items/properties/from/type",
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
            if (data10.onOutcome !== undefined) {
              let data13 = data10.onOutcome;
              if (typeof data13 === "string") {
                if (!pattern130.test(data13)) {
                  const err46 = {
                    instancePath: instancePath + "/edges/" + i1 + "/onOutcome",
                    schemaPath: "#/properties/edges/items/properties/onOutcome/pattern",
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
                  instancePath: instancePath + "/edges/" + i1 + "/onOutcome",
                  schemaPath: "#/properties/edges/items/properties/onOutcome/type",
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
            if (data10.to !== undefined) {
              let data14 = data10.to;
              if (data14 && typeof data14 == "object" && !Array.isArray(data14)) {
                const tag0 = data14.variant;
                if (typeof tag0 == "string") {
                  if (tag0 === "stage") {
                    if (data14 && typeof data14 == "object" && !Array.isArray(data14)) {
                      if (data14.variant === undefined) {
                        const err48 = {
                          instancePath: instancePath + "/edges/" + i1 + "/to",
                          schemaPath: "#/properties/edges/items/properties/to/oneOf/0/required",
                          keyword: "required",
                          params: { missingProperty: "variant" },
                          message: "must have required property '" + "variant" + "'",
                        };
                        if (vErrors === null) {
                          vErrors = [err48];
                        } else {
                          vErrors.push(err48);
                        }
                        errors++;
                      }
                      if (data14.stageId === undefined) {
                        const err49 = {
                          instancePath: instancePath + "/edges/" + i1 + "/to",
                          schemaPath: "#/properties/edges/items/properties/to/oneOf/0/required",
                          keyword: "required",
                          params: { missingProperty: "stageId" },
                          message: "must have required property '" + "stageId" + "'",
                        };
                        if (vErrors === null) {
                          vErrors = [err49];
                        } else {
                          vErrors.push(err49);
                        }
                        errors++;
                      }
                      for (const key4 in data14) {
                        if (!(key4 === "variant" || key4 === "stageId")) {
                          const err50 = {
                            instancePath: instancePath + "/edges/" + i1 + "/to",
                            schemaPath: "#/properties/edges/items/properties/to/oneOf/0/additionalProperties",
                            keyword: "additionalProperties",
                            params: { additionalProperty: key4 },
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
                      if (data14.variant !== undefined) {
                        if ("stage" !== data14.variant) {
                          const err51 = {
                            instancePath: instancePath + "/edges/" + i1 + "/to/variant",
                            schemaPath: "#/properties/edges/items/properties/to/oneOf/0/properties/variant/const",
                            keyword: "const",
                            params: { allowedValue: "stage" },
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
                      if (data14.stageId !== undefined) {
                        let data16 = data14.stageId;
                        if (typeof data16 === "string") {
                          if (!pattern130.test(data16)) {
                            const err52 = {
                              instancePath: instancePath + "/edges/" + i1 + "/to/stageId",
                              schemaPath: "#/properties/edges/items/properties/to/oneOf/0/properties/stageId/pattern",
                              keyword: "pattern",
                              params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                              message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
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
                            instancePath: instancePath + "/edges/" + i1 + "/to/stageId",
                            schemaPath: "#/properties/edges/items/properties/to/oneOf/0/properties/stageId/type",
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
                    } else {
                      const err54 = {
                        instancePath: instancePath + "/edges/" + i1 + "/to",
                        schemaPath: "#/properties/edges/items/properties/to/oneOf/0/type",
                        keyword: "type",
                        params: { type: "object" },
                        message: "must be object",
                      };
                      if (vErrors === null) {
                        vErrors = [err54];
                      } else {
                        vErrors.push(err54);
                      }
                      errors++;
                    }
                    var props0 = true;
                  } else if (tag0 === "terminate") {
                    if (data14 && typeof data14 == "object" && !Array.isArray(data14)) {
                      if (data14.variant === undefined) {
                        const err55 = {
                          instancePath: instancePath + "/edges/" + i1 + "/to",
                          schemaPath: "#/properties/edges/items/properties/to/oneOf/1/required",
                          keyword: "required",
                          params: { missingProperty: "variant" },
                          message: "must have required property '" + "variant" + "'",
                        };
                        if (vErrors === null) {
                          vErrors = [err55];
                        } else {
                          vErrors.push(err55);
                        }
                        errors++;
                      }
                      if (data14.outcomeId === undefined) {
                        const err56 = {
                          instancePath: instancePath + "/edges/" + i1 + "/to",
                          schemaPath: "#/properties/edges/items/properties/to/oneOf/1/required",
                          keyword: "required",
                          params: { missingProperty: "outcomeId" },
                          message: "must have required property '" + "outcomeId" + "'",
                        };
                        if (vErrors === null) {
                          vErrors = [err56];
                        } else {
                          vErrors.push(err56);
                        }
                        errors++;
                      }
                      for (const key5 in data14) {
                        if (!(key5 === "variant" || key5 === "outcomeId")) {
                          const err57 = {
                            instancePath: instancePath + "/edges/" + i1 + "/to",
                            schemaPath: "#/properties/edges/items/properties/to/oneOf/1/additionalProperties",
                            keyword: "additionalProperties",
                            params: { additionalProperty: key5 },
                            message: "must NOT have additional properties",
                          };
                          if (vErrors === null) {
                            vErrors = [err57];
                          } else {
                            vErrors.push(err57);
                          }
                          errors++;
                        }
                      }
                      if (data14.variant !== undefined) {
                        if ("terminate" !== data14.variant) {
                          const err58 = {
                            instancePath: instancePath + "/edges/" + i1 + "/to/variant",
                            schemaPath: "#/properties/edges/items/properties/to/oneOf/1/properties/variant/const",
                            keyword: "const",
                            params: { allowedValue: "terminate" },
                            message: "must be equal to constant",
                          };
                          if (vErrors === null) {
                            vErrors = [err58];
                          } else {
                            vErrors.push(err58);
                          }
                          errors++;
                        }
                      }
                      if (data14.outcomeId !== undefined) {
                        let data18 = data14.outcomeId;
                        if (typeof data18 === "string") {
                          if (!pattern130.test(data18)) {
                            const err59 = {
                              instancePath: instancePath + "/edges/" + i1 + "/to/outcomeId",
                              schemaPath: "#/properties/edges/items/properties/to/oneOf/1/properties/outcomeId/pattern",
                              keyword: "pattern",
                              params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                              message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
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
                            instancePath: instancePath + "/edges/" + i1 + "/to/outcomeId",
                            schemaPath: "#/properties/edges/items/properties/to/oneOf/1/properties/outcomeId/type",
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
                    } else {
                      const err61 = {
                        instancePath: instancePath + "/edges/" + i1 + "/to",
                        schemaPath: "#/properties/edges/items/properties/to/oneOf/1/type",
                        keyword: "type",
                        params: { type: "object" },
                        message: "must be object",
                      };
                      if (vErrors === null) {
                        vErrors = [err61];
                      } else {
                        vErrors.push(err61);
                      }
                      errors++;
                    }
                    if (props0 !== true) {
                      props0 = true;
                    }
                  } else if (tag0 === "spawn") {
                    if (data14 && typeof data14 == "object" && !Array.isArray(data14)) {
                      if (data14.variant === undefined) {
                        const err62 = {
                          instancePath: instancePath + "/edges/" + i1 + "/to",
                          schemaPath: "#/properties/edges/items/properties/to/oneOf/2/required",
                          keyword: "required",
                          params: { missingProperty: "variant" },
                          message: "must have required property '" + "variant" + "'",
                        };
                        if (vErrors === null) {
                          vErrors = [err62];
                        } else {
                          vErrors.push(err62);
                        }
                        errors++;
                      }
                      if (data14.typeId === undefined) {
                        const err63 = {
                          instancePath: instancePath + "/edges/" + i1 + "/to",
                          schemaPath: "#/properties/edges/items/properties/to/oneOf/2/required",
                          keyword: "required",
                          params: { missingProperty: "typeId" },
                          message: "must have required property '" + "typeId" + "'",
                        };
                        if (vErrors === null) {
                          vErrors = [err63];
                        } else {
                          vErrors.push(err63);
                        }
                        errors++;
                      }
                      for (const key6 in data14) {
                        if (!(key6 === "variant" || key6 === "typeId")) {
                          const err64 = {
                            instancePath: instancePath + "/edges/" + i1 + "/to",
                            schemaPath: "#/properties/edges/items/properties/to/oneOf/2/additionalProperties",
                            keyword: "additionalProperties",
                            params: { additionalProperty: key6 },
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
                      if (data14.variant !== undefined) {
                        if ("spawn" !== data14.variant) {
                          const err65 = {
                            instancePath: instancePath + "/edges/" + i1 + "/to/variant",
                            schemaPath: "#/properties/edges/items/properties/to/oneOf/2/properties/variant/const",
                            keyword: "const",
                            params: { allowedValue: "spawn" },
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
                      if (data14.typeId !== undefined) {
                        let data20 = data14.typeId;
                        if (typeof data20 === "string") {
                          if (!pattern130.test(data20)) {
                            const err66 = {
                              instancePath: instancePath + "/edges/" + i1 + "/to/typeId",
                              schemaPath: "#/properties/edges/items/properties/to/oneOf/2/properties/typeId/pattern",
                              keyword: "pattern",
                              params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                              message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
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
                            instancePath: instancePath + "/edges/" + i1 + "/to/typeId",
                            schemaPath: "#/properties/edges/items/properties/to/oneOf/2/properties/typeId/type",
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
                        instancePath: instancePath + "/edges/" + i1 + "/to",
                        schemaPath: "#/properties/edges/items/properties/to/oneOf/2/type",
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
                    if (props0 !== true) {
                      props0 = true;
                    }
                  } else if (tag0 === "task") {
                    if (data14 && typeof data14 == "object" && !Array.isArray(data14)) {
                      if (data14.variant === undefined) {
                        const err69 = {
                          instancePath: instancePath + "/edges/" + i1 + "/to",
                          schemaPath: "#/properties/edges/items/properties/to/oneOf/3/required",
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
                      if (data14.role === undefined) {
                        const err70 = {
                          instancePath: instancePath + "/edges/" + i1 + "/to",
                          schemaPath: "#/properties/edges/items/properties/to/oneOf/3/required",
                          keyword: "required",
                          params: { missingProperty: "role" },
                          message: "must have required property '" + "role" + "'",
                        };
                        if (vErrors === null) {
                          vErrors = [err70];
                        } else {
                          vErrors.push(err70);
                        }
                        errors++;
                      }
                      for (const key7 in data14) {
                        if (!(key7 === "variant" || key7 === "role")) {
                          const err71 = {
                            instancePath: instancePath + "/edges/" + i1 + "/to",
                            schemaPath: "#/properties/edges/items/properties/to/oneOf/3/additionalProperties",
                            keyword: "additionalProperties",
                            params: { additionalProperty: key7 },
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
                      if (data14.variant !== undefined) {
                        if ("task" !== data14.variant) {
                          const err72 = {
                            instancePath: instancePath + "/edges/" + i1 + "/to/variant",
                            schemaPath: "#/properties/edges/items/properties/to/oneOf/3/properties/variant/const",
                            keyword: "const",
                            params: { allowedValue: "task" },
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
                      if (data14.role !== undefined) {
                        let data22 = data14.role;
                        if (typeof data22 === "string") {
                          if (!pattern130.test(data22)) {
                            const err73 = {
                              instancePath: instancePath + "/edges/" + i1 + "/to/role",
                              schemaPath: "#/properties/edges/items/properties/to/oneOf/3/properties/role/pattern",
                              keyword: "pattern",
                              params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                              message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
                            };
                            if (vErrors === null) {
                              vErrors = [err73];
                            } else {
                              vErrors.push(err73);
                            }
                            errors++;
                          }
                        } else {
                          const err74 = {
                            instancePath: instancePath + "/edges/" + i1 + "/to/role",
                            schemaPath: "#/properties/edges/items/properties/to/oneOf/3/properties/role/type",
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
                      }
                    } else {
                      const err75 = {
                        instancePath: instancePath + "/edges/" + i1 + "/to",
                        schemaPath: "#/properties/edges/items/properties/to/oneOf/3/type",
                        keyword: "type",
                        params: { type: "object" },
                        message: "must be object",
                      };
                      if (vErrors === null) {
                        vErrors = [err75];
                      } else {
                        vErrors.push(err75);
                      }
                      errors++;
                    }
                    if (props0 !== true) {
                      props0 = true;
                    }
                  } else {
                    const err76 = {
                      instancePath: instancePath + "/edges/" + i1 + "/to",
                      schemaPath: "#/properties/edges/items/properties/to/discriminator",
                      keyword: "discriminator",
                      params: { error: "mapping", tag: "variant", tagValue: tag0 },
                      message: 'value of tag "variant" must be in oneOf',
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
                    instancePath: instancePath + "/edges/" + i1 + "/to",
                    schemaPath: "#/properties/edges/items/properties/to/discriminator",
                    keyword: "discriminator",
                    params: { error: "tag", tag: "variant", tagValue: tag0 },
                    message: 'tag "variant" must be string',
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
                  instancePath: instancePath + "/edges/" + i1 + "/to",
                  schemaPath: "#/properties/edges/items/properties/to/type",
                  keyword: "type",
                  params: { type: "object" },
                  message: "must be object",
                };
                if (vErrors === null) {
                  vErrors = [err78];
                } else {
                  vErrors.push(err78);
                }
                errors++;
              }
            }
            if (data10.cap !== undefined) {
              let data23 = data10.cap;
              if (!(typeof data23 == "number" && !(data23 % 1) && !isNaN(data23) && isFinite(data23))) {
                const err79 = {
                  instancePath: instancePath + "/edges/" + i1 + "/cap",
                  schemaPath: "#/properties/edges/items/properties/cap/type",
                  keyword: "type",
                  params: { type: "integer" },
                  message: "must be integer",
                };
                if (vErrors === null) {
                  vErrors = [err79];
                } else {
                  vErrors.push(err79);
                }
                errors++;
              }
              if (typeof data23 == "number" && isFinite(data23)) {
                if (data23 > 9007199254740991 || isNaN(data23)) {
                  const err80 = {
                    instancePath: instancePath + "/edges/" + i1 + "/cap",
                    schemaPath: "#/properties/edges/items/properties/cap/maximum",
                    keyword: "maximum",
                    params: { comparison: "<=", limit: 9007199254740991 },
                    message: "must be <= 9007199254740991",
                  };
                  if (vErrors === null) {
                    vErrors = [err80];
                  } else {
                    vErrors.push(err80);
                  }
                  errors++;
                }
                if (data23 < 1 || isNaN(data23)) {
                  const err81 = {
                    instancePath: instancePath + "/edges/" + i1 + "/cap",
                    schemaPath: "#/properties/edges/items/properties/cap/minimum",
                    keyword: "minimum",
                    params: { comparison: ">=", limit: 1 },
                    message: "must be >= 1",
                  };
                  if (vErrors === null) {
                    vErrors = [err81];
                  } else {
                    vErrors.push(err81);
                  }
                  errors++;
                }
              }
            }
            if (data10.onCap !== undefined) {
              let data24 = data10.onCap;
              if (typeof data24 === "string") {
                if (!pattern130.test(data24)) {
                  const err82 = {
                    instancePath: instancePath + "/edges/" + i1 + "/onCap",
                    schemaPath: "#/properties/edges/items/properties/onCap/pattern",
                    keyword: "pattern",
                    params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                    message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
                  };
                  if (vErrors === null) {
                    vErrors = [err82];
                  } else {
                    vErrors.push(err82);
                  }
                  errors++;
                }
              } else {
                const err83 = {
                  instancePath: instancePath + "/edges/" + i1 + "/onCap",
                  schemaPath: "#/properties/edges/items/properties/onCap/type",
                  keyword: "type",
                  params: { type: "string" },
                  message: "must be string",
                };
                if (vErrors === null) {
                  vErrors = [err83];
                } else {
                  vErrors.push(err83);
                }
                errors++;
              }
            }
          } else {
            const err84 = {
              instancePath: instancePath + "/edges/" + i1,
              schemaPath: "#/properties/edges/items/type",
              keyword: "type",
              params: { type: "object" },
              message: "must be object",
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
          instancePath: instancePath + "/edges",
          schemaPath: "#/properties/edges/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err85];
        } else {
          vErrors.push(err85);
        }
        errors++;
      }
    }
    if (data.requiredOutputs !== undefined) {
      let data25 = data.requiredOutputs;
      if (Array.isArray(data25)) {
        const len2 = data25.length;
        for (let i2 = 0; i2 < len2; i2++) {
          let data26 = data25[i2];
          if (data26 && typeof data26 == "object" && !Array.isArray(data26)) {
            if (data26.outputId === undefined) {
              const err86 = {
                instancePath: instancePath + "/requiredOutputs/" + i2,
                schemaPath: "#/properties/requiredOutputs/items/required",
                keyword: "required",
                params: { missingProperty: "outputId" },
                message: "must have required property '" + "outputId" + "'",
              };
              if (vErrors === null) {
                vErrors = [err86];
              } else {
                vErrors.push(err86);
              }
              errors++;
            }
            if (data26.stageId === undefined) {
              const err87 = {
                instancePath: instancePath + "/requiredOutputs/" + i2,
                schemaPath: "#/properties/requiredOutputs/items/required",
                keyword: "required",
                params: { missingProperty: "stageId" },
                message: "must have required property '" + "stageId" + "'",
              };
              if (vErrors === null) {
                vErrors = [err87];
              } else {
                vErrors.push(err87);
              }
              errors++;
            }
            for (const key8 in data26) {
              if (!(key8 === "outputId" || key8 === "stageId")) {
                const err88 = {
                  instancePath: instancePath + "/requiredOutputs/" + i2,
                  schemaPath: "#/properties/requiredOutputs/items/additionalProperties",
                  keyword: "additionalProperties",
                  params: { additionalProperty: key8 },
                  message: "must NOT have additional properties",
                };
                if (vErrors === null) {
                  vErrors = [err88];
                } else {
                  vErrors.push(err88);
                }
                errors++;
              }
            }
            if (data26.outputId !== undefined) {
              let data27 = data26.outputId;
              if (typeof data27 === "string") {
                if (!pattern130.test(data27)) {
                  const err89 = {
                    instancePath: instancePath + "/requiredOutputs/" + i2 + "/outputId",
                    schemaPath: "#/properties/requiredOutputs/items/properties/outputId/pattern",
                    keyword: "pattern",
                    params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                    message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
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
                  instancePath: instancePath + "/requiredOutputs/" + i2 + "/outputId",
                  schemaPath: "#/properties/requiredOutputs/items/properties/outputId/type",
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
            if (data26.stageId !== undefined) {
              let data28 = data26.stageId;
              if (typeof data28 === "string") {
                if (!pattern130.test(data28)) {
                  const err91 = {
                    instancePath: instancePath + "/requiredOutputs/" + i2 + "/stageId",
                    schemaPath: "#/properties/requiredOutputs/items/properties/stageId/pattern",
                    keyword: "pattern",
                    params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                    message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
                  };
                  if (vErrors === null) {
                    vErrors = [err91];
                  } else {
                    vErrors.push(err91);
                  }
                  errors++;
                }
              } else {
                const err92 = {
                  instancePath: instancePath + "/requiredOutputs/" + i2 + "/stageId",
                  schemaPath: "#/properties/requiredOutputs/items/properties/stageId/type",
                  keyword: "type",
                  params: { type: "string" },
                  message: "must be string",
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
              instancePath: instancePath + "/requiredOutputs/" + i2,
              schemaPath: "#/properties/requiredOutputs/items/type",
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
        }
      } else {
        const err94 = {
          instancePath: instancePath + "/requiredOutputs",
          schemaPath: "#/properties/requiredOutputs/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err94];
        } else {
          vErrors.push(err94);
        }
        errors++;
      }
    }
    if (data.humanCheckpoints !== undefined) {
      let data29 = data.humanCheckpoints;
      if (Array.isArray(data29)) {
        const len3 = data29.length;
        for (let i3 = 0; i3 < len3; i3++) {
          let data30 = data29[i3];
          if (data30 && typeof data30 == "object" && !Array.isArray(data30)) {
            if (data30.checkpointId === undefined) {
              const err95 = {
                instancePath: instancePath + "/humanCheckpoints/" + i3,
                schemaPath: "#/properties/humanCheckpoints/items/required",
                keyword: "required",
                params: { missingProperty: "checkpointId" },
                message: "must have required property '" + "checkpointId" + "'",
              };
              if (vErrors === null) {
                vErrors = [err95];
              } else {
                vErrors.push(err95);
              }
              errors++;
            }
            if (data30.stageId === undefined) {
              const err96 = {
                instancePath: instancePath + "/humanCheckpoints/" + i3,
                schemaPath: "#/properties/humanCheckpoints/items/required",
                keyword: "required",
                params: { missingProperty: "stageId" },
                message: "must have required property '" + "stageId" + "'",
              };
              if (vErrors === null) {
                vErrors = [err96];
              } else {
                vErrors.push(err96);
              }
              errors++;
            }
            for (const key9 in data30) {
              if (!(key9 === "checkpointId" || key9 === "stageId")) {
                const err97 = {
                  instancePath: instancePath + "/humanCheckpoints/" + i3,
                  schemaPath: "#/properties/humanCheckpoints/items/additionalProperties",
                  keyword: "additionalProperties",
                  params: { additionalProperty: key9 },
                  message: "must NOT have additional properties",
                };
                if (vErrors === null) {
                  vErrors = [err97];
                } else {
                  vErrors.push(err97);
                }
                errors++;
              }
            }
            if (data30.checkpointId !== undefined) {
              let data31 = data30.checkpointId;
              if (typeof data31 === "string") {
                if (!pattern130.test(data31)) {
                  const err98 = {
                    instancePath: instancePath + "/humanCheckpoints/" + i3 + "/checkpointId",
                    schemaPath: "#/properties/humanCheckpoints/items/properties/checkpointId/pattern",
                    keyword: "pattern",
                    params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                    message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
                  };
                  if (vErrors === null) {
                    vErrors = [err98];
                  } else {
                    vErrors.push(err98);
                  }
                  errors++;
                }
              } else {
                const err99 = {
                  instancePath: instancePath + "/humanCheckpoints/" + i3 + "/checkpointId",
                  schemaPath: "#/properties/humanCheckpoints/items/properties/checkpointId/type",
                  keyword: "type",
                  params: { type: "string" },
                  message: "must be string",
                };
                if (vErrors === null) {
                  vErrors = [err99];
                } else {
                  vErrors.push(err99);
                }
                errors++;
              }
            }
            if (data30.stageId !== undefined) {
              let data32 = data30.stageId;
              if (typeof data32 === "string") {
                if (!pattern130.test(data32)) {
                  const err100 = {
                    instancePath: instancePath + "/humanCheckpoints/" + i3 + "/stageId",
                    schemaPath: "#/properties/humanCheckpoints/items/properties/stageId/pattern",
                    keyword: "pattern",
                    params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                    message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
                  };
                  if (vErrors === null) {
                    vErrors = [err100];
                  } else {
                    vErrors.push(err100);
                  }
                  errors++;
                }
              } else {
                const err101 = {
                  instancePath: instancePath + "/humanCheckpoints/" + i3 + "/stageId",
                  schemaPath: "#/properties/humanCheckpoints/items/properties/stageId/type",
                  keyword: "type",
                  params: { type: "string" },
                  message: "must be string",
                };
                if (vErrors === null) {
                  vErrors = [err101];
                } else {
                  vErrors.push(err101);
                }
                errors++;
              }
            }
          } else {
            const err102 = {
              instancePath: instancePath + "/humanCheckpoints/" + i3,
              schemaPath: "#/properties/humanCheckpoints/items/type",
              keyword: "type",
              params: { type: "object" },
              message: "must be object",
            };
            if (vErrors === null) {
              vErrors = [err102];
            } else {
              vErrors.push(err102);
            }
            errors++;
          }
        }
      } else {
        const err103 = {
          instancePath: instancePath + "/humanCheckpoints",
          schemaPath: "#/properties/humanCheckpoints/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err103];
        } else {
          vErrors.push(err103);
        }
        errors++;
      }
    }
    if (data.permittedEffectClasses !== undefined) {
      let data33 = data.permittedEffectClasses;
      if (Array.isArray(data33)) {
        const len4 = data33.length;
        for (let i4 = 0; i4 < len4; i4++) {
          let data34 = data33[i4];
          if (typeof data34 === "string") {
            if (!pattern12.test(data34)) {
              const err104 = {
                instancePath: instancePath + "/permittedEffectClasses/" + i4,
                schemaPath: "#/properties/permittedEffectClasses/items/pattern",
                keyword: "pattern",
                params: { pattern: "^[a-z][a-z0-9_]{0,63}$" },
                message: 'must match pattern "' + "^[a-z][a-z0-9_]{0,63}$" + '"',
              };
              if (vErrors === null) {
                vErrors = [err104];
              } else {
                vErrors.push(err104);
              }
              errors++;
            }
          } else {
            const err105 = {
              instancePath: instancePath + "/permittedEffectClasses/" + i4,
              schemaPath: "#/properties/permittedEffectClasses/items/type",
              keyword: "type",
              params: { type: "string" },
              message: "must be string",
            };
            if (vErrors === null) {
              vErrors = [err105];
            } else {
              vErrors.push(err105);
            }
            errors++;
          }
        }
        let i5 = data33.length;
        let j0;
        if (i5 > 1) {
          const indices0 = {};
          for (; i5--; ) {
            let item0 = data33[i5];
            if (typeof item0 !== "string") {
              continue;
            }
            if (typeof indices0[item0] == "number") {
              j0 = indices0[item0];
              const err106 = {
                instancePath: instancePath + "/permittedEffectClasses",
                schemaPath: "#/properties/permittedEffectClasses/uniqueItems",
                keyword: "uniqueItems",
                params: { i: i5, j: j0 },
                message: "must NOT have duplicate items (items ## " + j0 + " and " + i5 + " are identical)",
              };
              if (vErrors === null) {
                vErrors = [err106];
              } else {
                vErrors.push(err106);
              }
              errors++;
              break;
            }
            indices0[item0] = i5;
          }
        }
      } else {
        const err107 = {
          instancePath: instancePath + "/permittedEffectClasses",
          schemaPath: "#/properties/permittedEffectClasses/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err107];
        } else {
          vErrors.push(err107);
        }
        errors++;
      }
    }
    if (data.completionPredicates !== undefined) {
      let data35 = data.completionPredicates;
      if (Array.isArray(data35)) {
        const len5 = data35.length;
        for (let i6 = 0; i6 < len5; i6++) {
          let data36 = data35[i6];
          if (data36 && typeof data36 == "object" && !Array.isArray(data36)) {
            const tag1 = data36.variant;
            if (typeof tag1 == "string") {
              if (tag1 === "output_committed") {
                if (data36 && typeof data36 == "object" && !Array.isArray(data36)) {
                  if (data36.variant === undefined) {
                    const err108 = {
                      instancePath: instancePath + "/completionPredicates/" + i6,
                      schemaPath: "#/properties/completionPredicates/items/oneOf/0/required",
                      keyword: "required",
                      params: { missingProperty: "variant" },
                      message: "must have required property '" + "variant" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err108];
                    } else {
                      vErrors.push(err108);
                    }
                    errors++;
                  }
                  if (data36.outputId === undefined) {
                    const err109 = {
                      instancePath: instancePath + "/completionPredicates/" + i6,
                      schemaPath: "#/properties/completionPredicates/items/oneOf/0/required",
                      keyword: "required",
                      params: { missingProperty: "outputId" },
                      message: "must have required property '" + "outputId" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err109];
                    } else {
                      vErrors.push(err109);
                    }
                    errors++;
                  }
                  for (const key10 in data36) {
                    if (!(key10 === "variant" || key10 === "outputId")) {
                      const err110 = {
                        instancePath: instancePath + "/completionPredicates/" + i6,
                        schemaPath: "#/properties/completionPredicates/items/oneOf/0/additionalProperties",
                        keyword: "additionalProperties",
                        params: { additionalProperty: key10 },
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
                  if (data36.variant !== undefined) {
                    if ("output_committed" !== data36.variant) {
                      const err111 = {
                        instancePath: instancePath + "/completionPredicates/" + i6 + "/variant",
                        schemaPath: "#/properties/completionPredicates/items/oneOf/0/properties/variant/const",
                        keyword: "const",
                        params: { allowedValue: "output_committed" },
                        message: "must be equal to constant",
                      };
                      if (vErrors === null) {
                        vErrors = [err111];
                      } else {
                        vErrors.push(err111);
                      }
                      errors++;
                    }
                  }
                  if (data36.outputId !== undefined) {
                    let data38 = data36.outputId;
                    if (typeof data38 === "string") {
                      if (!pattern130.test(data38)) {
                        const err112 = {
                          instancePath: instancePath + "/completionPredicates/" + i6 + "/outputId",
                          schemaPath: "#/properties/completionPredicates/items/oneOf/0/properties/outputId/pattern",
                          keyword: "pattern",
                          params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                          message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
                        };
                        if (vErrors === null) {
                          vErrors = [err112];
                        } else {
                          vErrors.push(err112);
                        }
                        errors++;
                      }
                    } else {
                      const err113 = {
                        instancePath: instancePath + "/completionPredicates/" + i6 + "/outputId",
                        schemaPath: "#/properties/completionPredicates/items/oneOf/0/properties/outputId/type",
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
                  }
                } else {
                  const err114 = {
                    instancePath: instancePath + "/completionPredicates/" + i6,
                    schemaPath: "#/properties/completionPredicates/items/oneOf/0/type",
                    keyword: "type",
                    params: { type: "object" },
                    message: "must be object",
                  };
                  if (vErrors === null) {
                    vErrors = [err114];
                  } else {
                    vErrors.push(err114);
                  }
                  errors++;
                }
                var props1 = true;
              } else if (tag1 === "checkpoint_passed") {
                if (data36 && typeof data36 == "object" && !Array.isArray(data36)) {
                  if (data36.variant === undefined) {
                    const err115 = {
                      instancePath: instancePath + "/completionPredicates/" + i6,
                      schemaPath: "#/properties/completionPredicates/items/oneOf/1/required",
                      keyword: "required",
                      params: { missingProperty: "variant" },
                      message: "must have required property '" + "variant" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err115];
                    } else {
                      vErrors.push(err115);
                    }
                    errors++;
                  }
                  if (data36.checkpointId === undefined) {
                    const err116 = {
                      instancePath: instancePath + "/completionPredicates/" + i6,
                      schemaPath: "#/properties/completionPredicates/items/oneOf/1/required",
                      keyword: "required",
                      params: { missingProperty: "checkpointId" },
                      message: "must have required property '" + "checkpointId" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err116];
                    } else {
                      vErrors.push(err116);
                    }
                    errors++;
                  }
                  for (const key11 in data36) {
                    if (!(key11 === "variant" || key11 === "checkpointId")) {
                      const err117 = {
                        instancePath: instancePath + "/completionPredicates/" + i6,
                        schemaPath: "#/properties/completionPredicates/items/oneOf/1/additionalProperties",
                        keyword: "additionalProperties",
                        params: { additionalProperty: key11 },
                        message: "must NOT have additional properties",
                      };
                      if (vErrors === null) {
                        vErrors = [err117];
                      } else {
                        vErrors.push(err117);
                      }
                      errors++;
                    }
                  }
                  if (data36.variant !== undefined) {
                    if ("checkpoint_passed" !== data36.variant) {
                      const err118 = {
                        instancePath: instancePath + "/completionPredicates/" + i6 + "/variant",
                        schemaPath: "#/properties/completionPredicates/items/oneOf/1/properties/variant/const",
                        keyword: "const",
                        params: { allowedValue: "checkpoint_passed" },
                        message: "must be equal to constant",
                      };
                      if (vErrors === null) {
                        vErrors = [err118];
                      } else {
                        vErrors.push(err118);
                      }
                      errors++;
                    }
                  }
                  if (data36.checkpointId !== undefined) {
                    let data40 = data36.checkpointId;
                    if (typeof data40 === "string") {
                      if (!pattern130.test(data40)) {
                        const err119 = {
                          instancePath: instancePath + "/completionPredicates/" + i6 + "/checkpointId",
                          schemaPath: "#/properties/completionPredicates/items/oneOf/1/properties/checkpointId/pattern",
                          keyword: "pattern",
                          params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                          message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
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
                        instancePath: instancePath + "/completionPredicates/" + i6 + "/checkpointId",
                        schemaPath: "#/properties/completionPredicates/items/oneOf/1/properties/checkpointId/type",
                        keyword: "type",
                        params: { type: "string" },
                        message: "must be string",
                      };
                      if (vErrors === null) {
                        vErrors = [err120];
                      } else {
                        vErrors.push(err120);
                      }
                      errors++;
                    }
                  }
                } else {
                  const err121 = {
                    instancePath: instancePath + "/completionPredicates/" + i6,
                    schemaPath: "#/properties/completionPredicates/items/oneOf/1/type",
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
                if (props1 !== true) {
                  props1 = true;
                }
              } else {
                const err122 = {
                  instancePath: instancePath + "/completionPredicates/" + i6,
                  schemaPath: "#/properties/completionPredicates/items/discriminator",
                  keyword: "discriminator",
                  params: { error: "mapping", tag: "variant", tagValue: tag1 },
                  message: 'value of tag "variant" must be in oneOf',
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
                instancePath: instancePath + "/completionPredicates/" + i6,
                schemaPath: "#/properties/completionPredicates/items/discriminator",
                keyword: "discriminator",
                params: { error: "tag", tag: "variant", tagValue: tag1 },
                message: 'tag "variant" must be string',
              };
              if (vErrors === null) {
                vErrors = [err123];
              } else {
                vErrors.push(err123);
              }
              errors++;
            }
          } else {
            const err124 = {
              instancePath: instancePath + "/completionPredicates/" + i6,
              schemaPath: "#/properties/completionPredicates/items/type",
              keyword: "type",
              params: { type: "object" },
              message: "must be object",
            };
            if (vErrors === null) {
              vErrors = [err124];
            } else {
              vErrors.push(err124);
            }
            errors++;
          }
        }
        let i7 = data35.length;
        let j1;
        if (i7 > 1) {
          outer0: for (; i7--; ) {
            for (j1 = i7; j1--; ) {
              if (func0(data35[i7], data35[j1])) {
                const err125 = {
                  instancePath: instancePath + "/completionPredicates",
                  schemaPath: "#/properties/completionPredicates/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i7, j: j1 },
                  message: "must NOT have duplicate items (items ## " + j1 + " and " + i7 + " are identical)",
                };
                if (vErrors === null) {
                  vErrors = [err125];
                } else {
                  vErrors.push(err125);
                }
                errors++;
                break outer0;
              }
            }
          }
        }
      } else {
        const err126 = {
          instancePath: instancePath + "/completionPredicates",
          schemaPath: "#/properties/completionPredicates/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err126];
        } else {
          vErrors.push(err126);
        }
        errors++;
      }
    }
    if (data.terminationOutcomes !== undefined) {
      let data41 = data.terminationOutcomes;
      if (Array.isArray(data41)) {
        if (data41.length < 1) {
          const err127 = {
            instancePath: instancePath + "/terminationOutcomes",
            schemaPath: "#/properties/terminationOutcomes/minItems",
            keyword: "minItems",
            params: { limit: 1 },
            message: "must NOT have fewer than 1 items",
          };
          if (vErrors === null) {
            vErrors = [err127];
          } else {
            vErrors.push(err127);
          }
          errors++;
        }
        const len6 = data41.length;
        for (let i8 = 0; i8 < len6; i8++) {
          let data42 = data41[i8];
          if (data42 && typeof data42 == "object" && !Array.isArray(data42)) {
            if (data42.outcomeId === undefined) {
              const err128 = {
                instancePath: instancePath + "/terminationOutcomes/" + i8,
                schemaPath: "#/properties/terminationOutcomes/items/required",
                keyword: "required",
                params: { missingProperty: "outcomeId" },
                message: "must have required property '" + "outcomeId" + "'",
              };
              if (vErrors === null) {
                vErrors = [err128];
              } else {
                vErrors.push(err128);
              }
              errors++;
            }
            if (data42.successful === undefined) {
              const err129 = {
                instancePath: instancePath + "/terminationOutcomes/" + i8,
                schemaPath: "#/properties/terminationOutcomes/items/required",
                keyword: "required",
                params: { missingProperty: "successful" },
                message: "must have required property '" + "successful" + "'",
              };
              if (vErrors === null) {
                vErrors = [err129];
              } else {
                vErrors.push(err129);
              }
              errors++;
            }
            for (const key12 in data42) {
              if (!(key12 === "outcomeId" || key12 === "successful")) {
                const err130 = {
                  instancePath: instancePath + "/terminationOutcomes/" + i8,
                  schemaPath: "#/properties/terminationOutcomes/items/additionalProperties",
                  keyword: "additionalProperties",
                  params: { additionalProperty: key12 },
                  message: "must NOT have additional properties",
                };
                if (vErrors === null) {
                  vErrors = [err130];
                } else {
                  vErrors.push(err130);
                }
                errors++;
              }
            }
            if (data42.outcomeId !== undefined) {
              let data43 = data42.outcomeId;
              if (typeof data43 === "string") {
                if (!pattern130.test(data43)) {
                  const err131 = {
                    instancePath: instancePath + "/terminationOutcomes/" + i8 + "/outcomeId",
                    schemaPath: "#/properties/terminationOutcomes/items/properties/outcomeId/pattern",
                    keyword: "pattern",
                    params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                    message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
                  };
                  if (vErrors === null) {
                    vErrors = [err131];
                  } else {
                    vErrors.push(err131);
                  }
                  errors++;
                }
              } else {
                const err132 = {
                  instancePath: instancePath + "/terminationOutcomes/" + i8 + "/outcomeId",
                  schemaPath: "#/properties/terminationOutcomes/items/properties/outcomeId/type",
                  keyword: "type",
                  params: { type: "string" },
                  message: "must be string",
                };
                if (vErrors === null) {
                  vErrors = [err132];
                } else {
                  vErrors.push(err132);
                }
                errors++;
              }
            }
            if (data42.successful !== undefined) {
              if (typeof data42.successful !== "boolean") {
                const err133 = {
                  instancePath: instancePath + "/terminationOutcomes/" + i8 + "/successful",
                  schemaPath: "#/properties/terminationOutcomes/items/properties/successful/type",
                  keyword: "type",
                  params: { type: "boolean" },
                  message: "must be boolean",
                };
                if (vErrors === null) {
                  vErrors = [err133];
                } else {
                  vErrors.push(err133);
                }
                errors++;
              }
            }
          } else {
            const err134 = {
              instancePath: instancePath + "/terminationOutcomes/" + i8,
              schemaPath: "#/properties/terminationOutcomes/items/type",
              keyword: "type",
              params: { type: "object" },
              message: "must be object",
            };
            if (vErrors === null) {
              vErrors = [err134];
            } else {
              vErrors.push(err134);
            }
            errors++;
          }
        }
      } else {
        const err135 = {
          instancePath: instancePath + "/terminationOutcomes",
          schemaPath: "#/properties/terminationOutcomes/type",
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
    if (data.linkedAdmissionRules !== undefined) {
      let data45 = data.linkedAdmissionRules;
      if (Array.isArray(data45)) {
        const len7 = data45.length;
        for (let i9 = 0; i9 < len7; i9++) {
          let data46 = data45[i9];
          if (data46 && typeof data46 == "object" && !Array.isArray(data46)) {
            const tag2 = data46.variant;
            if (typeof tag2 == "string") {
              if (tag2 === "route_spawn") {
                if (data46 && typeof data46 == "object" && !Array.isArray(data46)) {
                  if (data46.variant === undefined) {
                    const err136 = {
                      instancePath: instancePath + "/linkedAdmissionRules/" + i9,
                      schemaPath: "#/properties/linkedAdmissionRules/items/oneOf/0/required",
                      keyword: "required",
                      params: { missingProperty: "variant" },
                      message: "must have required property '" + "variant" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err136];
                    } else {
                      vErrors.push(err136);
                    }
                    errors++;
                  }
                  if (data46.typeId === undefined) {
                    const err137 = {
                      instancePath: instancePath + "/linkedAdmissionRules/" + i9,
                      schemaPath: "#/properties/linkedAdmissionRules/items/oneOf/0/required",
                      keyword: "required",
                      params: { missingProperty: "typeId" },
                      message: "must have required property '" + "typeId" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err137];
                    } else {
                      vErrors.push(err137);
                    }
                    errors++;
                  }
                  if (data46.edgeId === undefined) {
                    const err138 = {
                      instancePath: instancePath + "/linkedAdmissionRules/" + i9,
                      schemaPath: "#/properties/linkedAdmissionRules/items/oneOf/0/required",
                      keyword: "required",
                      params: { missingProperty: "edgeId" },
                      message: "must have required property '" + "edgeId" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err138];
                    } else {
                      vErrors.push(err138);
                    }
                    errors++;
                  }
                  for (const key13 in data46) {
                    if (!(key13 === "variant" || key13 === "typeId" || key13 === "edgeId")) {
                      const err139 = {
                        instancePath: instancePath + "/linkedAdmissionRules/" + i9,
                        schemaPath: "#/properties/linkedAdmissionRules/items/oneOf/0/additionalProperties",
                        keyword: "additionalProperties",
                        params: { additionalProperty: key13 },
                        message: "must NOT have additional properties",
                      };
                      if (vErrors === null) {
                        vErrors = [err139];
                      } else {
                        vErrors.push(err139);
                      }
                      errors++;
                    }
                  }
                  if (data46.variant !== undefined) {
                    if ("route_spawn" !== data46.variant) {
                      const err140 = {
                        instancePath: instancePath + "/linkedAdmissionRules/" + i9 + "/variant",
                        schemaPath: "#/properties/linkedAdmissionRules/items/oneOf/0/properties/variant/const",
                        keyword: "const",
                        params: { allowedValue: "route_spawn" },
                        message: "must be equal to constant",
                      };
                      if (vErrors === null) {
                        vErrors = [err140];
                      } else {
                        vErrors.push(err140);
                      }
                      errors++;
                    }
                  }
                  if (data46.typeId !== undefined) {
                    let data48 = data46.typeId;
                    if (typeof data48 === "string") {
                      if (!pattern130.test(data48)) {
                        const err141 = {
                          instancePath: instancePath + "/linkedAdmissionRules/" + i9 + "/typeId",
                          schemaPath: "#/properties/linkedAdmissionRules/items/oneOf/0/properties/typeId/pattern",
                          keyword: "pattern",
                          params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                          message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
                        };
                        if (vErrors === null) {
                          vErrors = [err141];
                        } else {
                          vErrors.push(err141);
                        }
                        errors++;
                      }
                    } else {
                      const err142 = {
                        instancePath: instancePath + "/linkedAdmissionRules/" + i9 + "/typeId",
                        schemaPath: "#/properties/linkedAdmissionRules/items/oneOf/0/properties/typeId/type",
                        keyword: "type",
                        params: { type: "string" },
                        message: "must be string",
                      };
                      if (vErrors === null) {
                        vErrors = [err142];
                      } else {
                        vErrors.push(err142);
                      }
                      errors++;
                    }
                  }
                  if (data46.edgeId !== undefined) {
                    let data49 = data46.edgeId;
                    if (typeof data49 === "string") {
                      if (!pattern130.test(data49)) {
                        const err143 = {
                          instancePath: instancePath + "/linkedAdmissionRules/" + i9 + "/edgeId",
                          schemaPath: "#/properties/linkedAdmissionRules/items/oneOf/0/properties/edgeId/pattern",
                          keyword: "pattern",
                          params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                          message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
                        };
                        if (vErrors === null) {
                          vErrors = [err143];
                        } else {
                          vErrors.push(err143);
                        }
                        errors++;
                      }
                    } else {
                      const err144 = {
                        instancePath: instancePath + "/linkedAdmissionRules/" + i9 + "/edgeId",
                        schemaPath: "#/properties/linkedAdmissionRules/items/oneOf/0/properties/edgeId/type",
                        keyword: "type",
                        params: { type: "string" },
                        message: "must be string",
                      };
                      if (vErrors === null) {
                        vErrors = [err144];
                      } else {
                        vErrors.push(err144);
                      }
                      errors++;
                    }
                  }
                } else {
                  const err145 = {
                    instancePath: instancePath + "/linkedAdmissionRules/" + i9,
                    schemaPath: "#/properties/linkedAdmissionRules/items/oneOf/0/type",
                    keyword: "type",
                    params: { type: "object" },
                    message: "must be object",
                  };
                  if (vErrors === null) {
                    vErrors = [err145];
                  } else {
                    vErrors.push(err145);
                  }
                  errors++;
                }
                var props2 = true;
              } else if (tag2 === "proposed_follow_up") {
                if (data46 && typeof data46 == "object" && !Array.isArray(data46)) {
                  if (data46.variant === undefined) {
                    const err146 = {
                      instancePath: instancePath + "/linkedAdmissionRules/" + i9,
                      schemaPath: "#/properties/linkedAdmissionRules/items/oneOf/1/required",
                      keyword: "required",
                      params: { missingProperty: "variant" },
                      message: "must have required property '" + "variant" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err146];
                    } else {
                      vErrors.push(err146);
                    }
                    errors++;
                  }
                  if (data46.typeId === undefined) {
                    const err147 = {
                      instancePath: instancePath + "/linkedAdmissionRules/" + i9,
                      schemaPath: "#/properties/linkedAdmissionRules/items/oneOf/1/required",
                      keyword: "required",
                      params: { missingProperty: "typeId" },
                      message: "must have required property '" + "typeId" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err147];
                    } else {
                      vErrors.push(err147);
                    }
                    errors++;
                  }
                  for (const key14 in data46) {
                    if (!(key14 === "variant" || key14 === "typeId")) {
                      const err148 = {
                        instancePath: instancePath + "/linkedAdmissionRules/" + i9,
                        schemaPath: "#/properties/linkedAdmissionRules/items/oneOf/1/additionalProperties",
                        keyword: "additionalProperties",
                        params: { additionalProperty: key14 },
                        message: "must NOT have additional properties",
                      };
                      if (vErrors === null) {
                        vErrors = [err148];
                      } else {
                        vErrors.push(err148);
                      }
                      errors++;
                    }
                  }
                  if (data46.variant !== undefined) {
                    if ("proposed_follow_up" !== data46.variant) {
                      const err149 = {
                        instancePath: instancePath + "/linkedAdmissionRules/" + i9 + "/variant",
                        schemaPath: "#/properties/linkedAdmissionRules/items/oneOf/1/properties/variant/const",
                        keyword: "const",
                        params: { allowedValue: "proposed_follow_up" },
                        message: "must be equal to constant",
                      };
                      if (vErrors === null) {
                        vErrors = [err149];
                      } else {
                        vErrors.push(err149);
                      }
                      errors++;
                    }
                  }
                  if (data46.typeId !== undefined) {
                    let data51 = data46.typeId;
                    if (typeof data51 === "string") {
                      if (!pattern130.test(data51)) {
                        const err150 = {
                          instancePath: instancePath + "/linkedAdmissionRules/" + i9 + "/typeId",
                          schemaPath: "#/properties/linkedAdmissionRules/items/oneOf/1/properties/typeId/pattern",
                          keyword: "pattern",
                          params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                          message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
                        };
                        if (vErrors === null) {
                          vErrors = [err150];
                        } else {
                          vErrors.push(err150);
                        }
                        errors++;
                      }
                    } else {
                      const err151 = {
                        instancePath: instancePath + "/linkedAdmissionRules/" + i9 + "/typeId",
                        schemaPath: "#/properties/linkedAdmissionRules/items/oneOf/1/properties/typeId/type",
                        keyword: "type",
                        params: { type: "string" },
                        message: "must be string",
                      };
                      if (vErrors === null) {
                        vErrors = [err151];
                      } else {
                        vErrors.push(err151);
                      }
                      errors++;
                    }
                  }
                } else {
                  const err152 = {
                    instancePath: instancePath + "/linkedAdmissionRules/" + i9,
                    schemaPath: "#/properties/linkedAdmissionRules/items/oneOf/1/type",
                    keyword: "type",
                    params: { type: "object" },
                    message: "must be object",
                  };
                  if (vErrors === null) {
                    vErrors = [err152];
                  } else {
                    vErrors.push(err152);
                  }
                  errors++;
                }
                if (props2 !== true) {
                  props2 = true;
                }
              } else {
                const err153 = {
                  instancePath: instancePath + "/linkedAdmissionRules/" + i9,
                  schemaPath: "#/properties/linkedAdmissionRules/items/discriminator",
                  keyword: "discriminator",
                  params: { error: "mapping", tag: "variant", tagValue: tag2 },
                  message: 'value of tag "variant" must be in oneOf',
                };
                if (vErrors === null) {
                  vErrors = [err153];
                } else {
                  vErrors.push(err153);
                }
                errors++;
              }
            } else {
              const err154 = {
                instancePath: instancePath + "/linkedAdmissionRules/" + i9,
                schemaPath: "#/properties/linkedAdmissionRules/items/discriminator",
                keyword: "discriminator",
                params: { error: "tag", tag: "variant", tagValue: tag2 },
                message: 'tag "variant" must be string',
              };
              if (vErrors === null) {
                vErrors = [err154];
              } else {
                vErrors.push(err154);
              }
              errors++;
            }
          } else {
            const err155 = {
              instancePath: instancePath + "/linkedAdmissionRules/" + i9,
              schemaPath: "#/properties/linkedAdmissionRules/items/type",
              keyword: "type",
              params: { type: "object" },
              message: "must be object",
            };
            if (vErrors === null) {
              vErrors = [err155];
            } else {
              vErrors.push(err155);
            }
            errors++;
          }
        }
        let i10 = data45.length;
        let j2;
        if (i10 > 1) {
          outer1: for (; i10--; ) {
            for (j2 = i10; j2--; ) {
              if (func0(data45[i10], data45[j2])) {
                const err156 = {
                  instancePath: instancePath + "/linkedAdmissionRules",
                  schemaPath: "#/properties/linkedAdmissionRules/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i10, j: j2 },
                  message: "must NOT have duplicate items (items ## " + j2 + " and " + i10 + " are identical)",
                };
                if (vErrors === null) {
                  vErrors = [err156];
                } else {
                  vErrors.push(err156);
                }
                errors++;
                break outer1;
              }
            }
          }
        }
      } else {
        const err157 = {
          instancePath: instancePath + "/linkedAdmissionRules",
          schemaPath: "#/properties/linkedAdmissionRules/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err157];
        } else {
          vErrors.push(err157);
        }
        errors++;
      }
    }
    if (data.limits !== undefined) {
      let data52 = data.limits;
      if (data52 && typeof data52 == "object" && !Array.isArray(data52)) {
        if (data52.maxTransitions === undefined) {
          const err158 = {
            instancePath: instancePath + "/limits",
            schemaPath: "#/properties/limits/required",
            keyword: "required",
            params: { missingProperty: "maxTransitions" },
            message: "must have required property '" + "maxTransitions" + "'",
          };
          if (vErrors === null) {
            vErrors = [err158];
          } else {
            vErrors.push(err158);
          }
          errors++;
        }
        for (const key15 in data52) {
          if (!(key15 === "maxTransitions")) {
            const err159 = {
              instancePath: instancePath + "/limits",
              schemaPath: "#/properties/limits/additionalProperties",
              keyword: "additionalProperties",
              params: { additionalProperty: key15 },
              message: "must NOT have additional properties",
            };
            if (vErrors === null) {
              vErrors = [err159];
            } else {
              vErrors.push(err159);
            }
            errors++;
          }
        }
        if (data52.maxTransitions !== undefined) {
          let data53 = data52.maxTransitions;
          if (!(typeof data53 == "number" && !(data53 % 1) && !isNaN(data53) && isFinite(data53))) {
            const err160 = {
              instancePath: instancePath + "/limits/maxTransitions",
              schemaPath: "#/properties/limits/properties/maxTransitions/type",
              keyword: "type",
              params: { type: "integer" },
              message: "must be integer",
            };
            if (vErrors === null) {
              vErrors = [err160];
            } else {
              vErrors.push(err160);
            }
            errors++;
          }
          if (typeof data53 == "number" && isFinite(data53)) {
            if (data53 > 9007199254740991 || isNaN(data53)) {
              const err161 = {
                instancePath: instancePath + "/limits/maxTransitions",
                schemaPath: "#/properties/limits/properties/maxTransitions/maximum",
                keyword: "maximum",
                params: { comparison: "<=", limit: 9007199254740991 },
                message: "must be <= 9007199254740991",
              };
              if (vErrors === null) {
                vErrors = [err161];
              } else {
                vErrors.push(err161);
              }
              errors++;
            }
            if (data53 < 1 || isNaN(data53)) {
              const err162 = {
                instancePath: instancePath + "/limits/maxTransitions",
                schemaPath: "#/properties/limits/properties/maxTransitions/minimum",
                keyword: "minimum",
                params: { comparison: ">=", limit: 1 },
                message: "must be >= 1",
              };
              if (vErrors === null) {
                vErrors = [err162];
              } else {
                vErrors.push(err162);
              }
              errors++;
            }
          }
        }
      } else {
        const err163 = {
          instancePath: instancePath + "/limits",
          schemaPath: "#/properties/limits/type",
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
    if (data.lineageRules !== undefined) {
      let data54 = data.lineageRules;
      if (data54 && typeof data54 == "object" && !Array.isArray(data54)) {
        if (data54.maximumDepth === undefined) {
          const err164 = {
            instancePath: instancePath + "/lineageRules",
            schemaPath: "#/properties/lineageRules/required",
            keyword: "required",
            params: { missingProperty: "maximumDepth" },
            message: "must have required property '" + "maximumDepth" + "'",
          };
          if (vErrors === null) {
            vErrors = [err164];
          } else {
            vErrors.push(err164);
          }
          errors++;
        }
        for (const key16 in data54) {
          if (!(key16 === "maximumDepth")) {
            const err165 = {
              instancePath: instancePath + "/lineageRules",
              schemaPath: "#/properties/lineageRules/additionalProperties",
              keyword: "additionalProperties",
              params: { additionalProperty: key16 },
              message: "must NOT have additional properties",
            };
            if (vErrors === null) {
              vErrors = [err165];
            } else {
              vErrors.push(err165);
            }
            errors++;
          }
        }
        if (data54.maximumDepth !== undefined) {
          let data55 = data54.maximumDepth;
          if (!(typeof data55 == "number" && !(data55 % 1) && !isNaN(data55) && isFinite(data55))) {
            const err166 = {
              instancePath: instancePath + "/lineageRules/maximumDepth",
              schemaPath: "#/properties/lineageRules/properties/maximumDepth/type",
              keyword: "type",
              params: { type: "integer" },
              message: "must be integer",
            };
            if (vErrors === null) {
              vErrors = [err166];
            } else {
              vErrors.push(err166);
            }
            errors++;
          }
          if (typeof data55 == "number" && isFinite(data55)) {
            if (data55 > 9007199254740991 || isNaN(data55)) {
              const err167 = {
                instancePath: instancePath + "/lineageRules/maximumDepth",
                schemaPath: "#/properties/lineageRules/properties/maximumDepth/maximum",
                keyword: "maximum",
                params: { comparison: "<=", limit: 9007199254740991 },
                message: "must be <= 9007199254740991",
              };
              if (vErrors === null) {
                vErrors = [err167];
              } else {
                vErrors.push(err167);
              }
              errors++;
            }
            if (data55 < 0 || isNaN(data55)) {
              const err168 = {
                instancePath: instancePath + "/lineageRules/maximumDepth",
                schemaPath: "#/properties/lineageRules/properties/maximumDepth/minimum",
                keyword: "minimum",
                params: { comparison: ">=", limit: 0 },
                message: "must be >= 0",
              };
              if (vErrors === null) {
                vErrors = [err168];
              } else {
                vErrors.push(err168);
              }
              errors++;
            }
          }
        }
      } else {
        const err169 = {
          instancePath: instancePath + "/lineageRules",
          schemaPath: "#/properties/lineageRules/type",
          keyword: "type",
          params: { type: "object" },
          message: "must be object",
        };
        if (vErrors === null) {
          vErrors = [err169];
        } else {
          vErrors.push(err169);
        }
        errors++;
      }
    }
  } else {
    const err170 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "object" },
      message: "must be object",
    };
    if (vErrors === null) {
      vErrors = [err170];
    } else {
      vErrors.push(err170);
    }
    errors++;
  }
  validate59.errors = vErrors;
  return errors === 0;
}
validate59.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateWorkList = validate60;
const schema151 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:work:WorkList:1",
  title: "WorkList",
  description:
    "The items that tickets of the project have started, the newest start first. The place of an item never changes, so pages neither repeat nor skip one. All rows of a page come from the same moment. next is there when older items follow.",
  type: "object",
  additionalProperties: false,
  required: ["projectId", "items"],
  properties: {
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    items: {
      type: "array",
      maxItems: 100,
      items: {
        description: "One item, as its status, reason and progress reads tell it.",
        type: "object",
        additionalProperties: false,
        required: ["ticket", "startedAt", "status", "reason", "progress"],
        properties: {
          ticket: {
            description:
              "The ticket as it was read at the start. Its labels apply to the title, too. title is absent for an item that was started before titles were kept.",
            type: "object",
            additionalProperties: false,
            required: ["key", "labels"],
            properties: {
              key: { $ref: "urn:factory:common:Id:1" },
              title: { type: "string", minLength: 1, maxLength: 500 },
              labels: { $ref: "urn:factory:common:Labels:1" },
            },
          },
          startedAt: { $ref: "urn:factory:common:Instant:1" },
          status: { $ref: "urn:factory:work:WorkStatus:1" },
          reason: { $ref: "urn:factory:work:WorkReason:1" },
          progress: { $ref: "urn:factory:work:WorkProgress:1" },
        },
      },
    },
    next: { type: "string", pattern: "^[A-Za-z0-9_-]{1,512}$" },
  },
};
const pattern188 = new RegExp("^[A-Za-z0-9_-]{1,512}$", "u");
const schema155 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:work:WorkStatus:1",
  title: "WorkStatus",
  description:
    "The reader's view of one item. Include only authorized records and identifiers. Filter before limiting each list. omitted counts only additional rows the reader may see and is zero unless the list contains the full 200 rows. Use the unknown variant when coverage cannot be established. A known empty list establishes absence in this view. Missing optional facts are unknown or inapplicable. Neither absence nor a wait establishes completion. Include revision exactly when status is known. Take revision from the same item read as status and stage and use it as Command.expectedRevision. lastTransitionAt gives the time of the last item transition when known.",
  type: "object",
  additionalProperties: false,
  required: ["projectId", "itemId", "status", "tasks", "openSteers", "spend"],
  properties: {
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    itemId: { $ref: "urn:factory:common:ItemId:1" },
    revision: { $ref: "urn:factory:common:Id:1" },
    status: { $ref: "urn:factory:work:ItemStatus:1" },
    pauseReason: {
      description: "Why the item is paused, when known.",
      type: "string",
      pattern: "^[a-z][a-z0-9_]{0,63}$",
      "x-factory-open": true,
      "x-extensible-enum": ["human", "checkin_stop"],
    },
    workTypeId: { $ref: "urn:factory:common:Id:1" },
    lastTransitionAt: { $ref: "urn:factory:common:Instant:1" },
    stage: {
      description: "Current traversal when known. A return to a stage has its own sequence.",
      type: "object",
      additionalProperties: false,
      required: ["stageId", "traversalSeq", "state"],
      properties: {
        stageId: { $ref: "urn:factory:common:Id:1" },
        traversalSeq: { type: "integer", minimum: 0, maximum: 9007199254740991 },
        state: { $ref: "urn:factory:work:StageStatus:1" },
        outcome: {
          description: "Result of the traversal, when known.",
          type: "string",
          pattern: "^[a-z][a-z0-9_]{0,63}$",
          "x-factory-open": true,
          "x-extensible-enum": ["passed", "failed"],
        },
        failureReason: {
          description: "Why the traversal failed, when known.",
          type: "string",
          pattern: "^[a-z][a-z0-9_]{0,63}$",
          "x-factory-open": true,
          "x-extensible-enum": ["task_failed_after_retries", "over_max_tasks", "cyclic"],
        },
      },
    },
    tasks: {
      description:
        "One row per visible assignment in the traversal. Task state names the wait, including a linked-item wait without disclosing its target. The run is the one held by the task, possibly retained for reuse. Its phase independently reports run waits.",
      type: "object",
      discriminator: { propertyName: "variant" },
      oneOf: [
        {
          type: "object",
          additionalProperties: false,
          required: ["variant"],
          properties: { variant: { const: "unknown" } },
        },
        {
          type: "object",
          additionalProperties: false,
          required: ["variant", "items", "omitted"],
          properties: {
            variant: { const: "known" },
            items: {
              type: "array",
              maxItems: 200,
              items: {
                type: "object",
                additionalProperties: false,
                required: ["assignmentId", "state"],
                properties: {
                  assignmentId: { $ref: "urn:factory:common:AssignmentId:1" },
                  state: { $ref: "urn:factory:work:TaskStatus:1" },
                  failureReason: {
                    description: "Why the assignment failed, when known.",
                    type: "string",
                    pattern: "^[a-z][a-z0-9_]{0,63}$",
                    "x-factory-open": true,
                    "x-extensible-enum": ["failed_after_retries", "linked_unresolved"],
                  },
                  run: {
                    type: "object",
                    additionalProperties: false,
                    required: ["runId", "phase"],
                    properties: {
                      runId: { $ref: "urn:factory:common:RunId:1" },
                      phase: { $ref: "urn:factory:work:RunPhase:1" },
                      failureReason: {
                        description: "Why the run failed, when known.",
                        type: "string",
                        pattern: "^[a-z][a-z0-9_]{0,63}$",
                        "x-factory-open": true,
                        "x-extensible-enum": ["auth_isolation_unsupported", "provision_failed", "recovery_exhausted"],
                      },
                      interruptKind: {
                        description: "Pending disposition of a stopping run, when known.",
                        type: "string",
                        pattern: "^[a-z][a-z0-9_]{0,63}$",
                        "x-factory-open": true,
                        "x-extensible-enum": ["stop", "cancel", "fence"],
                      },
                    },
                  },
                },
              },
            },
            omitted: { type: "integer", minimum: 0, maximum: 9007199254740991 },
          },
        },
      ],
    },
    openSteers: {
      description: "Visible open steer messages, identified once each without their bodies or recipients.",
      type: "object",
      discriminator: { propertyName: "variant" },
      oneOf: [
        {
          type: "object",
          additionalProperties: false,
          required: ["variant"],
          properties: { variant: { const: "unknown" } },
        },
        {
          type: "object",
          additionalProperties: false,
          required: ["variant", "items", "omitted", "reviewedThrough"],
          properties: {
            variant: { const: "known" },
            reviewedThrough: {
              description:
                "Pipeline message sequence through which this view was reviewed. Take it from the same pipeline read as items. Each visible steer sequence is distinct and at most reviewedThrough.",
              type: "integer",
              minimum: 0,
              maximum: 9007199254740991,
            },
            items: {
              type: "array",
              maxItems: 200,
              items: {
                type: "object",
                additionalProperties: false,
                required: ["messageId", "createdAt", "sequence"],
                properties: {
                  messageId: { $ref: "urn:factory:common:Id:1" },
                  createdAt: { $ref: "urn:factory:common:Instant:1" },
                  sequence: { type: "integer", minimum: 0, maximum: 9007199254740991 },
                },
              },
            },
            omitted: { type: "integer", minimum: 0, maximum: 9007199254740991 },
          },
        },
      ],
    },
    spend: {
      description:
        "Measured totals by currency from this item's own complete SpendRollup. Use known when usage access and direct measurement of the full cost are established, with an empty list for measured zero. Otherwise use unknown. The spend read carries the detailed breakdown and any gaps.",
      type: "object",
      discriminator: { propertyName: "variant" },
      oneOf: [
        {
          type: "object",
          additionalProperties: false,
          required: ["variant"],
          properties: { variant: { const: "unknown" } },
        },
        {
          type: "object",
          additionalProperties: false,
          required: ["variant", "totalsByCurrency"],
          properties: {
            variant: { const: "known" },
            totalsByCurrency: { type: "array", maxItems: 200, items: { $ref: "urn:factory:usage:SpendTotal:1" } },
          },
        },
      ],
    },
  },
};
const schema164 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:AssignmentId:1",
  title: "AssignmentId",
  description: "An assignment of a work item to an agent (kernel AssignmentId).",
  type: "string",
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
  "x-factory-brand": "AssignmentId",
};
const schema170 = {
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
const schema171 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:Money:1",
  title: "Money",
  description: "An exact decimal amount with its currency or unit; never a binary floating-point number.",
  type: "object",
  additionalProperties: false,
  required: ["amount", "currency"],
  properties: { amount: { type: "string", pattern: "^-?\\d+(\\.\\d+)?$" }, currency: { type: "string", minLength: 1 } },
};
const schema172 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:usage:MeasurementQuality:1",
  title: "MeasurementQuality",
  description:
    "The one shared measurement-quality enum. measured is a verified direct measurement; reported is a provider or harness assertion with no independent measurement; estimated is an inferred quantity. Quality, availability and freshness are independent.",
  type: "string",
  enum: ["measured", "reported", "estimated"],
};
const pattern176 = new RegExp("^-?\\d+(\\.\\d+)?$", "u");
function validate63(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:usage:SpendTotal:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate63.evaluated;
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
            if (!pattern176.test(data1)) {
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
            if (func17(data2) < 1) {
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
          params: { allowedValues: schema172.enum },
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
  validate63.errors = vErrors;
  return errors === 0;
}
validate63.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
function validate62(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:work:WorkStatus:1" */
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
    if (data.tasks === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "tasks" },
        message: "must have required property '" + "tasks" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.openSteers === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "openSteers" },
        message: "must have required property '" + "openSteers" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.spend === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "spend" },
        message: "must have required property '" + "spend" + "'",
      };
      if (vErrors === null) {
        vErrors = [err5];
      } else {
        vErrors.push(err5);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!func1.call(schema155.properties, key0)) {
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
        if (!pattern5.test(data0)) {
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
        if (!pattern5.test(data1)) {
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
    if (data.revision !== undefined) {
      let data2 = data.revision;
      if (typeof data2 === "string") {
        if (!pattern5.test(data2)) {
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
    if (data.status !== undefined) {
      let data3 = data.status;
      if (typeof data3 === "string") {
        if (!pattern12.test(data3)) {
          const err13 = {
            instancePath: instancePath + "/status",
            schemaPath: "urn:factory:work:ItemStatus:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[a-z][a-z0-9_]{0,63}$" },
            message: 'must match pattern "' + "^[a-z][a-z0-9_]{0,63}$" + '"',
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
          instancePath: instancePath + "/status",
          schemaPath: "urn:factory:work:ItemStatus:1/type",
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
    if (data.pauseReason !== undefined) {
      let data4 = data.pauseReason;
      if (typeof data4 === "string") {
        if (!pattern12.test(data4)) {
          const err15 = {
            instancePath: instancePath + "/pauseReason",
            schemaPath: "#/properties/pauseReason/pattern",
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
          instancePath: instancePath + "/pauseReason",
          schemaPath: "#/properties/pauseReason/type",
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
    if (data.workTypeId !== undefined) {
      let data5 = data.workTypeId;
      if (typeof data5 === "string") {
        if (!pattern5.test(data5)) {
          const err17 = {
            instancePath: instancePath + "/workTypeId",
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
          instancePath: instancePath + "/workTypeId",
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
    if (data.lastTransitionAt !== undefined) {
      let data6 = data.lastTransitionAt;
      if (typeof data6 === "string") {
        if (!pattern56.test(data6)) {
          const err19 = {
            instancePath: instancePath + "/lastTransitionAt",
            schemaPath: "urn:factory:common:Instant:1/pattern",
            keyword: "pattern",
            params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
            message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err19];
          } else {
            vErrors.push(err19);
          }
          errors++;
        }
        if (!formats0(data6)) {
          const err20 = {
            instancePath: instancePath + "/lastTransitionAt",
            schemaPath: "urn:factory:common:Instant:1/format",
            keyword: "format",
            params: { format: "date-time" },
            message: 'must match format "' + "date-time" + '"',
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
          instancePath: instancePath + "/lastTransitionAt",
          schemaPath: "urn:factory:common:Instant:1/type",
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
    if (data.stage !== undefined) {
      let data7 = data.stage;
      if (data7 && typeof data7 == "object" && !Array.isArray(data7)) {
        if (data7.stageId === undefined) {
          const err22 = {
            instancePath: instancePath + "/stage",
            schemaPath: "#/properties/stage/required",
            keyword: "required",
            params: { missingProperty: "stageId" },
            message: "must have required property '" + "stageId" + "'",
          };
          if (vErrors === null) {
            vErrors = [err22];
          } else {
            vErrors.push(err22);
          }
          errors++;
        }
        if (data7.traversalSeq === undefined) {
          const err23 = {
            instancePath: instancePath + "/stage",
            schemaPath: "#/properties/stage/required",
            keyword: "required",
            params: { missingProperty: "traversalSeq" },
            message: "must have required property '" + "traversalSeq" + "'",
          };
          if (vErrors === null) {
            vErrors = [err23];
          } else {
            vErrors.push(err23);
          }
          errors++;
        }
        if (data7.state === undefined) {
          const err24 = {
            instancePath: instancePath + "/stage",
            schemaPath: "#/properties/stage/required",
            keyword: "required",
            params: { missingProperty: "state" },
            message: "must have required property '" + "state" + "'",
          };
          if (vErrors === null) {
            vErrors = [err24];
          } else {
            vErrors.push(err24);
          }
          errors++;
        }
        for (const key1 in data7) {
          if (
            !(
              key1 === "stageId" ||
              key1 === "traversalSeq" ||
              key1 === "state" ||
              key1 === "outcome" ||
              key1 === "failureReason"
            )
          ) {
            const err25 = {
              instancePath: instancePath + "/stage",
              schemaPath: "#/properties/stage/additionalProperties",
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
        if (data7.stageId !== undefined) {
          let data8 = data7.stageId;
          if (typeof data8 === "string") {
            if (!pattern5.test(data8)) {
              const err26 = {
                instancePath: instancePath + "/stage/stageId",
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
              instancePath: instancePath + "/stage/stageId",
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
        if (data7.traversalSeq !== undefined) {
          let data9 = data7.traversalSeq;
          if (!(typeof data9 == "number" && !(data9 % 1) && !isNaN(data9) && isFinite(data9))) {
            const err28 = {
              instancePath: instancePath + "/stage/traversalSeq",
              schemaPath: "#/properties/stage/properties/traversalSeq/type",
              keyword: "type",
              params: { type: "integer" },
              message: "must be integer",
            };
            if (vErrors === null) {
              vErrors = [err28];
            } else {
              vErrors.push(err28);
            }
            errors++;
          }
          if (typeof data9 == "number" && isFinite(data9)) {
            if (data9 > 9007199254740991 || isNaN(data9)) {
              const err29 = {
                instancePath: instancePath + "/stage/traversalSeq",
                schemaPath: "#/properties/stage/properties/traversalSeq/maximum",
                keyword: "maximum",
                params: { comparison: "<=", limit: 9007199254740991 },
                message: "must be <= 9007199254740991",
              };
              if (vErrors === null) {
                vErrors = [err29];
              } else {
                vErrors.push(err29);
              }
              errors++;
            }
            if (data9 < 0 || isNaN(data9)) {
              const err30 = {
                instancePath: instancePath + "/stage/traversalSeq",
                schemaPath: "#/properties/stage/properties/traversalSeq/minimum",
                keyword: "minimum",
                params: { comparison: ">=", limit: 0 },
                message: "must be >= 0",
              };
              if (vErrors === null) {
                vErrors = [err30];
              } else {
                vErrors.push(err30);
              }
              errors++;
            }
          }
        }
        if (data7.state !== undefined) {
          let data10 = data7.state;
          if (typeof data10 === "string") {
            if (!pattern12.test(data10)) {
              const err31 = {
                instancePath: instancePath + "/stage/state",
                schemaPath: "urn:factory:work:StageStatus:1/pattern",
                keyword: "pattern",
                params: { pattern: "^[a-z][a-z0-9_]{0,63}$" },
                message: 'must match pattern "' + "^[a-z][a-z0-9_]{0,63}$" + '"',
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
              instancePath: instancePath + "/stage/state",
              schemaPath: "urn:factory:work:StageStatus:1/type",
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
        if (data7.outcome !== undefined) {
          let data11 = data7.outcome;
          if (typeof data11 === "string") {
            if (!pattern12.test(data11)) {
              const err33 = {
                instancePath: instancePath + "/stage/outcome",
                schemaPath: "#/properties/stage/properties/outcome/pattern",
                keyword: "pattern",
                params: { pattern: "^[a-z][a-z0-9_]{0,63}$" },
                message: 'must match pattern "' + "^[a-z][a-z0-9_]{0,63}$" + '"',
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
              instancePath: instancePath + "/stage/outcome",
              schemaPath: "#/properties/stage/properties/outcome/type",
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
        if (data7.failureReason !== undefined) {
          let data12 = data7.failureReason;
          if (typeof data12 === "string") {
            if (!pattern12.test(data12)) {
              const err35 = {
                instancePath: instancePath + "/stage/failureReason",
                schemaPath: "#/properties/stage/properties/failureReason/pattern",
                keyword: "pattern",
                params: { pattern: "^[a-z][a-z0-9_]{0,63}$" },
                message: 'must match pattern "' + "^[a-z][a-z0-9_]{0,63}$" + '"',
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
              instancePath: instancePath + "/stage/failureReason",
              schemaPath: "#/properties/stage/properties/failureReason/type",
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
          instancePath: instancePath + "/stage",
          schemaPath: "#/properties/stage/type",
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
    if (data.tasks !== undefined) {
      let data13 = data.tasks;
      if (data13 && typeof data13 == "object" && !Array.isArray(data13)) {
        const tag0 = data13.variant;
        if (typeof tag0 == "string") {
          if (tag0 === "unknown") {
            if (data13 && typeof data13 == "object" && !Array.isArray(data13)) {
              if (data13.variant === undefined) {
                const err38 = {
                  instancePath: instancePath + "/tasks",
                  schemaPath: "#/properties/tasks/oneOf/0/required",
                  keyword: "required",
                  params: { missingProperty: "variant" },
                  message: "must have required property '" + "variant" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err38];
                } else {
                  vErrors.push(err38);
                }
                errors++;
              }
              for (const key2 in data13) {
                if (!(key2 === "variant")) {
                  const err39 = {
                    instancePath: instancePath + "/tasks",
                    schemaPath: "#/properties/tasks/oneOf/0/additionalProperties",
                    keyword: "additionalProperties",
                    params: { additionalProperty: key2 },
                    message: "must NOT have additional properties",
                  };
                  if (vErrors === null) {
                    vErrors = [err39];
                  } else {
                    vErrors.push(err39);
                  }
                  errors++;
                }
              }
              if (data13.variant !== undefined) {
                if ("unknown" !== data13.variant) {
                  const err40 = {
                    instancePath: instancePath + "/tasks/variant",
                    schemaPath: "#/properties/tasks/oneOf/0/properties/variant/const",
                    keyword: "const",
                    params: { allowedValue: "unknown" },
                    message: "must be equal to constant",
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
                instancePath: instancePath + "/tasks",
                schemaPath: "#/properties/tasks/oneOf/0/type",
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
            var props0 = true;
          } else if (tag0 === "known") {
            if (data13 && typeof data13 == "object" && !Array.isArray(data13)) {
              if (data13.variant === undefined) {
                const err42 = {
                  instancePath: instancePath + "/tasks",
                  schemaPath: "#/properties/tasks/oneOf/1/required",
                  keyword: "required",
                  params: { missingProperty: "variant" },
                  message: "must have required property '" + "variant" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err42];
                } else {
                  vErrors.push(err42);
                }
                errors++;
              }
              if (data13.items === undefined) {
                const err43 = {
                  instancePath: instancePath + "/tasks",
                  schemaPath: "#/properties/tasks/oneOf/1/required",
                  keyword: "required",
                  params: { missingProperty: "items" },
                  message: "must have required property '" + "items" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err43];
                } else {
                  vErrors.push(err43);
                }
                errors++;
              }
              if (data13.omitted === undefined) {
                const err44 = {
                  instancePath: instancePath + "/tasks",
                  schemaPath: "#/properties/tasks/oneOf/1/required",
                  keyword: "required",
                  params: { missingProperty: "omitted" },
                  message: "must have required property '" + "omitted" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err44];
                } else {
                  vErrors.push(err44);
                }
                errors++;
              }
              for (const key3 in data13) {
                if (!(key3 === "variant" || key3 === "items" || key3 === "omitted")) {
                  const err45 = {
                    instancePath: instancePath + "/tasks",
                    schemaPath: "#/properties/tasks/oneOf/1/additionalProperties",
                    keyword: "additionalProperties",
                    params: { additionalProperty: key3 },
                    message: "must NOT have additional properties",
                  };
                  if (vErrors === null) {
                    vErrors = [err45];
                  } else {
                    vErrors.push(err45);
                  }
                  errors++;
                }
              }
              if (data13.variant !== undefined) {
                if ("known" !== data13.variant) {
                  const err46 = {
                    instancePath: instancePath + "/tasks/variant",
                    schemaPath: "#/properties/tasks/oneOf/1/properties/variant/const",
                    keyword: "const",
                    params: { allowedValue: "known" },
                    message: "must be equal to constant",
                  };
                  if (vErrors === null) {
                    vErrors = [err46];
                  } else {
                    vErrors.push(err46);
                  }
                  errors++;
                }
              }
              if (data13.items !== undefined) {
                let data16 = data13.items;
                if (Array.isArray(data16)) {
                  if (data16.length > 200) {
                    const err47 = {
                      instancePath: instancePath + "/tasks/items",
                      schemaPath: "#/properties/tasks/oneOf/1/properties/items/maxItems",
                      keyword: "maxItems",
                      params: { limit: 200 },
                      message: "must NOT have more than 200 items",
                    };
                    if (vErrors === null) {
                      vErrors = [err47];
                    } else {
                      vErrors.push(err47);
                    }
                    errors++;
                  }
                  const len0 = data16.length;
                  for (let i0 = 0; i0 < len0; i0++) {
                    let data17 = data16[i0];
                    if (data17 && typeof data17 == "object" && !Array.isArray(data17)) {
                      if (data17.assignmentId === undefined) {
                        const err48 = {
                          instancePath: instancePath + "/tasks/items/" + i0,
                          schemaPath: "#/properties/tasks/oneOf/1/properties/items/items/required",
                          keyword: "required",
                          params: { missingProperty: "assignmentId" },
                          message: "must have required property '" + "assignmentId" + "'",
                        };
                        if (vErrors === null) {
                          vErrors = [err48];
                        } else {
                          vErrors.push(err48);
                        }
                        errors++;
                      }
                      if (data17.state === undefined) {
                        const err49 = {
                          instancePath: instancePath + "/tasks/items/" + i0,
                          schemaPath: "#/properties/tasks/oneOf/1/properties/items/items/required",
                          keyword: "required",
                          params: { missingProperty: "state" },
                          message: "must have required property '" + "state" + "'",
                        };
                        if (vErrors === null) {
                          vErrors = [err49];
                        } else {
                          vErrors.push(err49);
                        }
                        errors++;
                      }
                      for (const key4 in data17) {
                        if (
                          !(key4 === "assignmentId" || key4 === "state" || key4 === "failureReason" || key4 === "run")
                        ) {
                          const err50 = {
                            instancePath: instancePath + "/tasks/items/" + i0,
                            schemaPath: "#/properties/tasks/oneOf/1/properties/items/items/additionalProperties",
                            keyword: "additionalProperties",
                            params: { additionalProperty: key4 },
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
                      if (data17.assignmentId !== undefined) {
                        let data18 = data17.assignmentId;
                        if (typeof data18 === "string") {
                          if (!pattern5.test(data18)) {
                            const err51 = {
                              instancePath: instancePath + "/tasks/items/" + i0 + "/assignmentId",
                              schemaPath: "urn:factory:common:AssignmentId:1/pattern",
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
                            instancePath: instancePath + "/tasks/items/" + i0 + "/assignmentId",
                            schemaPath: "urn:factory:common:AssignmentId:1/type",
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
                      if (data17.state !== undefined) {
                        let data19 = data17.state;
                        if (typeof data19 === "string") {
                          if (!pattern12.test(data19)) {
                            const err53 = {
                              instancePath: instancePath + "/tasks/items/" + i0 + "/state",
                              schemaPath: "urn:factory:work:TaskStatus:1/pattern",
                              keyword: "pattern",
                              params: { pattern: "^[a-z][a-z0-9_]{0,63}$" },
                              message: 'must match pattern "' + "^[a-z][a-z0-9_]{0,63}$" + '"',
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
                            instancePath: instancePath + "/tasks/items/" + i0 + "/state",
                            schemaPath: "urn:factory:work:TaskStatus:1/type",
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
                      if (data17.failureReason !== undefined) {
                        let data20 = data17.failureReason;
                        if (typeof data20 === "string") {
                          if (!pattern12.test(data20)) {
                            const err55 = {
                              instancePath: instancePath + "/tasks/items/" + i0 + "/failureReason",
                              schemaPath:
                                "#/properties/tasks/oneOf/1/properties/items/items/properties/failureReason/pattern",
                              keyword: "pattern",
                              params: { pattern: "^[a-z][a-z0-9_]{0,63}$" },
                              message: 'must match pattern "' + "^[a-z][a-z0-9_]{0,63}$" + '"',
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
                            instancePath: instancePath + "/tasks/items/" + i0 + "/failureReason",
                            schemaPath:
                              "#/properties/tasks/oneOf/1/properties/items/items/properties/failureReason/type",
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
                      if (data17.run !== undefined) {
                        let data21 = data17.run;
                        if (data21 && typeof data21 == "object" && !Array.isArray(data21)) {
                          if (data21.runId === undefined) {
                            const err57 = {
                              instancePath: instancePath + "/tasks/items/" + i0 + "/run",
                              schemaPath: "#/properties/tasks/oneOf/1/properties/items/items/properties/run/required",
                              keyword: "required",
                              params: { missingProperty: "runId" },
                              message: "must have required property '" + "runId" + "'",
                            };
                            if (vErrors === null) {
                              vErrors = [err57];
                            } else {
                              vErrors.push(err57);
                            }
                            errors++;
                          }
                          if (data21.phase === undefined) {
                            const err58 = {
                              instancePath: instancePath + "/tasks/items/" + i0 + "/run",
                              schemaPath: "#/properties/tasks/oneOf/1/properties/items/items/properties/run/required",
                              keyword: "required",
                              params: { missingProperty: "phase" },
                              message: "must have required property '" + "phase" + "'",
                            };
                            if (vErrors === null) {
                              vErrors = [err58];
                            } else {
                              vErrors.push(err58);
                            }
                            errors++;
                          }
                          for (const key5 in data21) {
                            if (
                              !(
                                key5 === "runId" ||
                                key5 === "phase" ||
                                key5 === "failureReason" ||
                                key5 === "interruptKind"
                              )
                            ) {
                              const err59 = {
                                instancePath: instancePath + "/tasks/items/" + i0 + "/run",
                                schemaPath:
                                  "#/properties/tasks/oneOf/1/properties/items/items/properties/run/additionalProperties",
                                keyword: "additionalProperties",
                                params: { additionalProperty: key5 },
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
                          if (data21.runId !== undefined) {
                            let data22 = data21.runId;
                            if (typeof data22 === "string") {
                              if (!pattern5.test(data22)) {
                                const err60 = {
                                  instancePath: instancePath + "/tasks/items/" + i0 + "/run/runId",
                                  schemaPath: "urn:factory:common:RunId:1/pattern",
                                  keyword: "pattern",
                                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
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
                                instancePath: instancePath + "/tasks/items/" + i0 + "/run/runId",
                                schemaPath: "urn:factory:common:RunId:1/type",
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
                          if (data21.phase !== undefined) {
                            let data23 = data21.phase;
                            if (typeof data23 === "string") {
                              if (!pattern12.test(data23)) {
                                const err62 = {
                                  instancePath: instancePath + "/tasks/items/" + i0 + "/run/phase",
                                  schemaPath: "urn:factory:work:RunPhase:1/pattern",
                                  keyword: "pattern",
                                  params: { pattern: "^[a-z][a-z0-9_]{0,63}$" },
                                  message: 'must match pattern "' + "^[a-z][a-z0-9_]{0,63}$" + '"',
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
                                instancePath: instancePath + "/tasks/items/" + i0 + "/run/phase",
                                schemaPath: "urn:factory:work:RunPhase:1/type",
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
                          if (data21.failureReason !== undefined) {
                            let data24 = data21.failureReason;
                            if (typeof data24 === "string") {
                              if (!pattern12.test(data24)) {
                                const err64 = {
                                  instancePath: instancePath + "/tasks/items/" + i0 + "/run/failureReason",
                                  schemaPath:
                                    "#/properties/tasks/oneOf/1/properties/items/items/properties/run/properties/failureReason/pattern",
                                  keyword: "pattern",
                                  params: { pattern: "^[a-z][a-z0-9_]{0,63}$" },
                                  message: 'must match pattern "' + "^[a-z][a-z0-9_]{0,63}$" + '"',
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
                                instancePath: instancePath + "/tasks/items/" + i0 + "/run/failureReason",
                                schemaPath:
                                  "#/properties/tasks/oneOf/1/properties/items/items/properties/run/properties/failureReason/type",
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
                          if (data21.interruptKind !== undefined) {
                            let data25 = data21.interruptKind;
                            if (typeof data25 === "string") {
                              if (!pattern12.test(data25)) {
                                const err66 = {
                                  instancePath: instancePath + "/tasks/items/" + i0 + "/run/interruptKind",
                                  schemaPath:
                                    "#/properties/tasks/oneOf/1/properties/items/items/properties/run/properties/interruptKind/pattern",
                                  keyword: "pattern",
                                  params: { pattern: "^[a-z][a-z0-9_]{0,63}$" },
                                  message: 'must match pattern "' + "^[a-z][a-z0-9_]{0,63}$" + '"',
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
                                instancePath: instancePath + "/tasks/items/" + i0 + "/run/interruptKind",
                                schemaPath:
                                  "#/properties/tasks/oneOf/1/properties/items/items/properties/run/properties/interruptKind/type",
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
                            instancePath: instancePath + "/tasks/items/" + i0 + "/run",
                            schemaPath: "#/properties/tasks/oneOf/1/properties/items/items/properties/run/type",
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
                        instancePath: instancePath + "/tasks/items/" + i0,
                        schemaPath: "#/properties/tasks/oneOf/1/properties/items/items/type",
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
                    instancePath: instancePath + "/tasks/items",
                    schemaPath: "#/properties/tasks/oneOf/1/properties/items/type",
                    keyword: "type",
                    params: { type: "array" },
                    message: "must be array",
                  };
                  if (vErrors === null) {
                    vErrors = [err70];
                  } else {
                    vErrors.push(err70);
                  }
                  errors++;
                }
              }
              if (data13.omitted !== undefined) {
                let data26 = data13.omitted;
                if (!(typeof data26 == "number" && !(data26 % 1) && !isNaN(data26) && isFinite(data26))) {
                  const err71 = {
                    instancePath: instancePath + "/tasks/omitted",
                    schemaPath: "#/properties/tasks/oneOf/1/properties/omitted/type",
                    keyword: "type",
                    params: { type: "integer" },
                    message: "must be integer",
                  };
                  if (vErrors === null) {
                    vErrors = [err71];
                  } else {
                    vErrors.push(err71);
                  }
                  errors++;
                }
                if (typeof data26 == "number" && isFinite(data26)) {
                  if (data26 > 9007199254740991 || isNaN(data26)) {
                    const err72 = {
                      instancePath: instancePath + "/tasks/omitted",
                      schemaPath: "#/properties/tasks/oneOf/1/properties/omitted/maximum",
                      keyword: "maximum",
                      params: { comparison: "<=", limit: 9007199254740991 },
                      message: "must be <= 9007199254740991",
                    };
                    if (vErrors === null) {
                      vErrors = [err72];
                    } else {
                      vErrors.push(err72);
                    }
                    errors++;
                  }
                  if (data26 < 0 || isNaN(data26)) {
                    const err73 = {
                      instancePath: instancePath + "/tasks/omitted",
                      schemaPath: "#/properties/tasks/oneOf/1/properties/omitted/minimum",
                      keyword: "minimum",
                      params: { comparison: ">=", limit: 0 },
                      message: "must be >= 0",
                    };
                    if (vErrors === null) {
                      vErrors = [err73];
                    } else {
                      vErrors.push(err73);
                    }
                    errors++;
                  }
                }
              }
            } else {
              const err74 = {
                instancePath: instancePath + "/tasks",
                schemaPath: "#/properties/tasks/oneOf/1/type",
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
          } else {
            const err75 = {
              instancePath: instancePath + "/tasks",
              schemaPath: "#/properties/tasks/discriminator",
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
            instancePath: instancePath + "/tasks",
            schemaPath: "#/properties/tasks/discriminator",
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
          instancePath: instancePath + "/tasks",
          schemaPath: "#/properties/tasks/type",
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
    }
    if (data.openSteers !== undefined) {
      let data27 = data.openSteers;
      if (data27 && typeof data27 == "object" && !Array.isArray(data27)) {
        const tag1 = data27.variant;
        if (typeof tag1 == "string") {
          if (tag1 === "unknown") {
            if (data27 && typeof data27 == "object" && !Array.isArray(data27)) {
              if (data27.variant === undefined) {
                const err78 = {
                  instancePath: instancePath + "/openSteers",
                  schemaPath: "#/properties/openSteers/oneOf/0/required",
                  keyword: "required",
                  params: { missingProperty: "variant" },
                  message: "must have required property '" + "variant" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err78];
                } else {
                  vErrors.push(err78);
                }
                errors++;
              }
              for (const key6 in data27) {
                if (!(key6 === "variant")) {
                  const err79 = {
                    instancePath: instancePath + "/openSteers",
                    schemaPath: "#/properties/openSteers/oneOf/0/additionalProperties",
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
              if (data27.variant !== undefined) {
                if ("unknown" !== data27.variant) {
                  const err80 = {
                    instancePath: instancePath + "/openSteers/variant",
                    schemaPath: "#/properties/openSteers/oneOf/0/properties/variant/const",
                    keyword: "const",
                    params: { allowedValue: "unknown" },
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
            } else {
              const err81 = {
                instancePath: instancePath + "/openSteers",
                schemaPath: "#/properties/openSteers/oneOf/0/type",
                keyword: "type",
                params: { type: "object" },
                message: "must be object",
              };
              if (vErrors === null) {
                vErrors = [err81];
              } else {
                vErrors.push(err81);
              }
              errors++;
            }
            var props1 = true;
          } else if (tag1 === "known") {
            if (data27 && typeof data27 == "object" && !Array.isArray(data27)) {
              if (data27.variant === undefined) {
                const err82 = {
                  instancePath: instancePath + "/openSteers",
                  schemaPath: "#/properties/openSteers/oneOf/1/required",
                  keyword: "required",
                  params: { missingProperty: "variant" },
                  message: "must have required property '" + "variant" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err82];
                } else {
                  vErrors.push(err82);
                }
                errors++;
              }
              if (data27.items === undefined) {
                const err83 = {
                  instancePath: instancePath + "/openSteers",
                  schemaPath: "#/properties/openSteers/oneOf/1/required",
                  keyword: "required",
                  params: { missingProperty: "items" },
                  message: "must have required property '" + "items" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err83];
                } else {
                  vErrors.push(err83);
                }
                errors++;
              }
              if (data27.omitted === undefined) {
                const err84 = {
                  instancePath: instancePath + "/openSteers",
                  schemaPath: "#/properties/openSteers/oneOf/1/required",
                  keyword: "required",
                  params: { missingProperty: "omitted" },
                  message: "must have required property '" + "omitted" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err84];
                } else {
                  vErrors.push(err84);
                }
                errors++;
              }
              if (data27.reviewedThrough === undefined) {
                const err85 = {
                  instancePath: instancePath + "/openSteers",
                  schemaPath: "#/properties/openSteers/oneOf/1/required",
                  keyword: "required",
                  params: { missingProperty: "reviewedThrough" },
                  message: "must have required property '" + "reviewedThrough" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err85];
                } else {
                  vErrors.push(err85);
                }
                errors++;
              }
              for (const key7 in data27) {
                if (!(key7 === "variant" || key7 === "reviewedThrough" || key7 === "items" || key7 === "omitted")) {
                  const err86 = {
                    instancePath: instancePath + "/openSteers",
                    schemaPath: "#/properties/openSteers/oneOf/1/additionalProperties",
                    keyword: "additionalProperties",
                    params: { additionalProperty: key7 },
                    message: "must NOT have additional properties",
                  };
                  if (vErrors === null) {
                    vErrors = [err86];
                  } else {
                    vErrors.push(err86);
                  }
                  errors++;
                }
              }
              if (data27.variant !== undefined) {
                if ("known" !== data27.variant) {
                  const err87 = {
                    instancePath: instancePath + "/openSteers/variant",
                    schemaPath: "#/properties/openSteers/oneOf/1/properties/variant/const",
                    keyword: "const",
                    params: { allowedValue: "known" },
                    message: "must be equal to constant",
                  };
                  if (vErrors === null) {
                    vErrors = [err87];
                  } else {
                    vErrors.push(err87);
                  }
                  errors++;
                }
              }
              if (data27.reviewedThrough !== undefined) {
                let data30 = data27.reviewedThrough;
                if (!(typeof data30 == "number" && !(data30 % 1) && !isNaN(data30) && isFinite(data30))) {
                  const err88 = {
                    instancePath: instancePath + "/openSteers/reviewedThrough",
                    schemaPath: "#/properties/openSteers/oneOf/1/properties/reviewedThrough/type",
                    keyword: "type",
                    params: { type: "integer" },
                    message: "must be integer",
                  };
                  if (vErrors === null) {
                    vErrors = [err88];
                  } else {
                    vErrors.push(err88);
                  }
                  errors++;
                }
                if (typeof data30 == "number" && isFinite(data30)) {
                  if (data30 > 9007199254740991 || isNaN(data30)) {
                    const err89 = {
                      instancePath: instancePath + "/openSteers/reviewedThrough",
                      schemaPath: "#/properties/openSteers/oneOf/1/properties/reviewedThrough/maximum",
                      keyword: "maximum",
                      params: { comparison: "<=", limit: 9007199254740991 },
                      message: "must be <= 9007199254740991",
                    };
                    if (vErrors === null) {
                      vErrors = [err89];
                    } else {
                      vErrors.push(err89);
                    }
                    errors++;
                  }
                  if (data30 < 0 || isNaN(data30)) {
                    const err90 = {
                      instancePath: instancePath + "/openSteers/reviewedThrough",
                      schemaPath: "#/properties/openSteers/oneOf/1/properties/reviewedThrough/minimum",
                      keyword: "minimum",
                      params: { comparison: ">=", limit: 0 },
                      message: "must be >= 0",
                    };
                    if (vErrors === null) {
                      vErrors = [err90];
                    } else {
                      vErrors.push(err90);
                    }
                    errors++;
                  }
                }
              }
              if (data27.items !== undefined) {
                let data31 = data27.items;
                if (Array.isArray(data31)) {
                  if (data31.length > 200) {
                    const err91 = {
                      instancePath: instancePath + "/openSteers/items",
                      schemaPath: "#/properties/openSteers/oneOf/1/properties/items/maxItems",
                      keyword: "maxItems",
                      params: { limit: 200 },
                      message: "must NOT have more than 200 items",
                    };
                    if (vErrors === null) {
                      vErrors = [err91];
                    } else {
                      vErrors.push(err91);
                    }
                    errors++;
                  }
                  const len1 = data31.length;
                  for (let i1 = 0; i1 < len1; i1++) {
                    let data32 = data31[i1];
                    if (data32 && typeof data32 == "object" && !Array.isArray(data32)) {
                      if (data32.messageId === undefined) {
                        const err92 = {
                          instancePath: instancePath + "/openSteers/items/" + i1,
                          schemaPath: "#/properties/openSteers/oneOf/1/properties/items/items/required",
                          keyword: "required",
                          params: { missingProperty: "messageId" },
                          message: "must have required property '" + "messageId" + "'",
                        };
                        if (vErrors === null) {
                          vErrors = [err92];
                        } else {
                          vErrors.push(err92);
                        }
                        errors++;
                      }
                      if (data32.createdAt === undefined) {
                        const err93 = {
                          instancePath: instancePath + "/openSteers/items/" + i1,
                          schemaPath: "#/properties/openSteers/oneOf/1/properties/items/items/required",
                          keyword: "required",
                          params: { missingProperty: "createdAt" },
                          message: "must have required property '" + "createdAt" + "'",
                        };
                        if (vErrors === null) {
                          vErrors = [err93];
                        } else {
                          vErrors.push(err93);
                        }
                        errors++;
                      }
                      if (data32.sequence === undefined) {
                        const err94 = {
                          instancePath: instancePath + "/openSteers/items/" + i1,
                          schemaPath: "#/properties/openSteers/oneOf/1/properties/items/items/required",
                          keyword: "required",
                          params: { missingProperty: "sequence" },
                          message: "must have required property '" + "sequence" + "'",
                        };
                        if (vErrors === null) {
                          vErrors = [err94];
                        } else {
                          vErrors.push(err94);
                        }
                        errors++;
                      }
                      for (const key8 in data32) {
                        if (!(key8 === "messageId" || key8 === "createdAt" || key8 === "sequence")) {
                          const err95 = {
                            instancePath: instancePath + "/openSteers/items/" + i1,
                            schemaPath: "#/properties/openSteers/oneOf/1/properties/items/items/additionalProperties",
                            keyword: "additionalProperties",
                            params: { additionalProperty: key8 },
                            message: "must NOT have additional properties",
                          };
                          if (vErrors === null) {
                            vErrors = [err95];
                          } else {
                            vErrors.push(err95);
                          }
                          errors++;
                        }
                      }
                      if (data32.messageId !== undefined) {
                        let data33 = data32.messageId;
                        if (typeof data33 === "string") {
                          if (!pattern5.test(data33)) {
                            const err96 = {
                              instancePath: instancePath + "/openSteers/items/" + i1 + "/messageId",
                              schemaPath: "urn:factory:common:Id:1/pattern",
                              keyword: "pattern",
                              params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                              message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                            };
                            if (vErrors === null) {
                              vErrors = [err96];
                            } else {
                              vErrors.push(err96);
                            }
                            errors++;
                          }
                        } else {
                          const err97 = {
                            instancePath: instancePath + "/openSteers/items/" + i1 + "/messageId",
                            schemaPath: "urn:factory:common:Id:1/type",
                            keyword: "type",
                            params: { type: "string" },
                            message: "must be string",
                          };
                          if (vErrors === null) {
                            vErrors = [err97];
                          } else {
                            vErrors.push(err97);
                          }
                          errors++;
                        }
                      }
                      if (data32.createdAt !== undefined) {
                        let data34 = data32.createdAt;
                        if (typeof data34 === "string") {
                          if (!pattern56.test(data34)) {
                            const err98 = {
                              instancePath: instancePath + "/openSteers/items/" + i1 + "/createdAt",
                              schemaPath: "urn:factory:common:Instant:1/pattern",
                              keyword: "pattern",
                              params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
                              message:
                                'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
                            };
                            if (vErrors === null) {
                              vErrors = [err98];
                            } else {
                              vErrors.push(err98);
                            }
                            errors++;
                          }
                          if (!formats0(data34)) {
                            const err99 = {
                              instancePath: instancePath + "/openSteers/items/" + i1 + "/createdAt",
                              schemaPath: "urn:factory:common:Instant:1/format",
                              keyword: "format",
                              params: { format: "date-time" },
                              message: 'must match format "' + "date-time" + '"',
                            };
                            if (vErrors === null) {
                              vErrors = [err99];
                            } else {
                              vErrors.push(err99);
                            }
                            errors++;
                          }
                        } else {
                          const err100 = {
                            instancePath: instancePath + "/openSteers/items/" + i1 + "/createdAt",
                            schemaPath: "urn:factory:common:Instant:1/type",
                            keyword: "type",
                            params: { type: "string" },
                            message: "must be string",
                          };
                          if (vErrors === null) {
                            vErrors = [err100];
                          } else {
                            vErrors.push(err100);
                          }
                          errors++;
                        }
                      }
                      if (data32.sequence !== undefined) {
                        let data35 = data32.sequence;
                        if (!(typeof data35 == "number" && !(data35 % 1) && !isNaN(data35) && isFinite(data35))) {
                          const err101 = {
                            instancePath: instancePath + "/openSteers/items/" + i1 + "/sequence",
                            schemaPath:
                              "#/properties/openSteers/oneOf/1/properties/items/items/properties/sequence/type",
                            keyword: "type",
                            params: { type: "integer" },
                            message: "must be integer",
                          };
                          if (vErrors === null) {
                            vErrors = [err101];
                          } else {
                            vErrors.push(err101);
                          }
                          errors++;
                        }
                        if (typeof data35 == "number" && isFinite(data35)) {
                          if (data35 > 9007199254740991 || isNaN(data35)) {
                            const err102 = {
                              instancePath: instancePath + "/openSteers/items/" + i1 + "/sequence",
                              schemaPath:
                                "#/properties/openSteers/oneOf/1/properties/items/items/properties/sequence/maximum",
                              keyword: "maximum",
                              params: { comparison: "<=", limit: 9007199254740991 },
                              message: "must be <= 9007199254740991",
                            };
                            if (vErrors === null) {
                              vErrors = [err102];
                            } else {
                              vErrors.push(err102);
                            }
                            errors++;
                          }
                          if (data35 < 0 || isNaN(data35)) {
                            const err103 = {
                              instancePath: instancePath + "/openSteers/items/" + i1 + "/sequence",
                              schemaPath:
                                "#/properties/openSteers/oneOf/1/properties/items/items/properties/sequence/minimum",
                              keyword: "minimum",
                              params: { comparison: ">=", limit: 0 },
                              message: "must be >= 0",
                            };
                            if (vErrors === null) {
                              vErrors = [err103];
                            } else {
                              vErrors.push(err103);
                            }
                            errors++;
                          }
                        }
                      }
                    } else {
                      const err104 = {
                        instancePath: instancePath + "/openSteers/items/" + i1,
                        schemaPath: "#/properties/openSteers/oneOf/1/properties/items/items/type",
                        keyword: "type",
                        params: { type: "object" },
                        message: "must be object",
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
                    instancePath: instancePath + "/openSteers/items",
                    schemaPath: "#/properties/openSteers/oneOf/1/properties/items/type",
                    keyword: "type",
                    params: { type: "array" },
                    message: "must be array",
                  };
                  if (vErrors === null) {
                    vErrors = [err105];
                  } else {
                    vErrors.push(err105);
                  }
                  errors++;
                }
              }
              if (data27.omitted !== undefined) {
                let data36 = data27.omitted;
                if (!(typeof data36 == "number" && !(data36 % 1) && !isNaN(data36) && isFinite(data36))) {
                  const err106 = {
                    instancePath: instancePath + "/openSteers/omitted",
                    schemaPath: "#/properties/openSteers/oneOf/1/properties/omitted/type",
                    keyword: "type",
                    params: { type: "integer" },
                    message: "must be integer",
                  };
                  if (vErrors === null) {
                    vErrors = [err106];
                  } else {
                    vErrors.push(err106);
                  }
                  errors++;
                }
                if (typeof data36 == "number" && isFinite(data36)) {
                  if (data36 > 9007199254740991 || isNaN(data36)) {
                    const err107 = {
                      instancePath: instancePath + "/openSteers/omitted",
                      schemaPath: "#/properties/openSteers/oneOf/1/properties/omitted/maximum",
                      keyword: "maximum",
                      params: { comparison: "<=", limit: 9007199254740991 },
                      message: "must be <= 9007199254740991",
                    };
                    if (vErrors === null) {
                      vErrors = [err107];
                    } else {
                      vErrors.push(err107);
                    }
                    errors++;
                  }
                  if (data36 < 0 || isNaN(data36)) {
                    const err108 = {
                      instancePath: instancePath + "/openSteers/omitted",
                      schemaPath: "#/properties/openSteers/oneOf/1/properties/omitted/minimum",
                      keyword: "minimum",
                      params: { comparison: ">=", limit: 0 },
                      message: "must be >= 0",
                    };
                    if (vErrors === null) {
                      vErrors = [err108];
                    } else {
                      vErrors.push(err108);
                    }
                    errors++;
                  }
                }
              }
            } else {
              const err109 = {
                instancePath: instancePath + "/openSteers",
                schemaPath: "#/properties/openSteers/oneOf/1/type",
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
            if (props1 !== true) {
              props1 = true;
            }
          } else {
            const err110 = {
              instancePath: instancePath + "/openSteers",
              schemaPath: "#/properties/openSteers/discriminator",
              keyword: "discriminator",
              params: { error: "mapping", tag: "variant", tagValue: tag1 },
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
            instancePath: instancePath + "/openSteers",
            schemaPath: "#/properties/openSteers/discriminator",
            keyword: "discriminator",
            params: { error: "tag", tag: "variant", tagValue: tag1 },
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
          instancePath: instancePath + "/openSteers",
          schemaPath: "#/properties/openSteers/type",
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
    if (data.spend !== undefined) {
      let data37 = data.spend;
      if (data37 && typeof data37 == "object" && !Array.isArray(data37)) {
        const tag2 = data37.variant;
        if (typeof tag2 == "string") {
          if (tag2 === "unknown") {
            if (data37 && typeof data37 == "object" && !Array.isArray(data37)) {
              if (data37.variant === undefined) {
                const err113 = {
                  instancePath: instancePath + "/spend",
                  schemaPath: "#/properties/spend/oneOf/0/required",
                  keyword: "required",
                  params: { missingProperty: "variant" },
                  message: "must have required property '" + "variant" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err113];
                } else {
                  vErrors.push(err113);
                }
                errors++;
              }
              for (const key9 in data37) {
                if (!(key9 === "variant")) {
                  const err114 = {
                    instancePath: instancePath + "/spend",
                    schemaPath: "#/properties/spend/oneOf/0/additionalProperties",
                    keyword: "additionalProperties",
                    params: { additionalProperty: key9 },
                    message: "must NOT have additional properties",
                  };
                  if (vErrors === null) {
                    vErrors = [err114];
                  } else {
                    vErrors.push(err114);
                  }
                  errors++;
                }
              }
              if (data37.variant !== undefined) {
                if ("unknown" !== data37.variant) {
                  const err115 = {
                    instancePath: instancePath + "/spend/variant",
                    schemaPath: "#/properties/spend/oneOf/0/properties/variant/const",
                    keyword: "const",
                    params: { allowedValue: "unknown" },
                    message: "must be equal to constant",
                  };
                  if (vErrors === null) {
                    vErrors = [err115];
                  } else {
                    vErrors.push(err115);
                  }
                  errors++;
                }
              }
            } else {
              const err116 = {
                instancePath: instancePath + "/spend",
                schemaPath: "#/properties/spend/oneOf/0/type",
                keyword: "type",
                params: { type: "object" },
                message: "must be object",
              };
              if (vErrors === null) {
                vErrors = [err116];
              } else {
                vErrors.push(err116);
              }
              errors++;
            }
            var props2 = true;
          } else if (tag2 === "known") {
            if (data37 && typeof data37 == "object" && !Array.isArray(data37)) {
              if (data37.variant === undefined) {
                const err117 = {
                  instancePath: instancePath + "/spend",
                  schemaPath: "#/properties/spend/oneOf/1/required",
                  keyword: "required",
                  params: { missingProperty: "variant" },
                  message: "must have required property '" + "variant" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err117];
                } else {
                  vErrors.push(err117);
                }
                errors++;
              }
              if (data37.totalsByCurrency === undefined) {
                const err118 = {
                  instancePath: instancePath + "/spend",
                  schemaPath: "#/properties/spend/oneOf/1/required",
                  keyword: "required",
                  params: { missingProperty: "totalsByCurrency" },
                  message: "must have required property '" + "totalsByCurrency" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err118];
                } else {
                  vErrors.push(err118);
                }
                errors++;
              }
              for (const key10 in data37) {
                if (!(key10 === "variant" || key10 === "totalsByCurrency")) {
                  const err119 = {
                    instancePath: instancePath + "/spend",
                    schemaPath: "#/properties/spend/oneOf/1/additionalProperties",
                    keyword: "additionalProperties",
                    params: { additionalProperty: key10 },
                    message: "must NOT have additional properties",
                  };
                  if (vErrors === null) {
                    vErrors = [err119];
                  } else {
                    vErrors.push(err119);
                  }
                  errors++;
                }
              }
              if (data37.variant !== undefined) {
                if ("known" !== data37.variant) {
                  const err120 = {
                    instancePath: instancePath + "/spend/variant",
                    schemaPath: "#/properties/spend/oneOf/1/properties/variant/const",
                    keyword: "const",
                    params: { allowedValue: "known" },
                    message: "must be equal to constant",
                  };
                  if (vErrors === null) {
                    vErrors = [err120];
                  } else {
                    vErrors.push(err120);
                  }
                  errors++;
                }
              }
              if (data37.totalsByCurrency !== undefined) {
                let data40 = data37.totalsByCurrency;
                if (Array.isArray(data40)) {
                  if (data40.length > 200) {
                    const err121 = {
                      instancePath: instancePath + "/spend/totalsByCurrency",
                      schemaPath: "#/properties/spend/oneOf/1/properties/totalsByCurrency/maxItems",
                      keyword: "maxItems",
                      params: { limit: 200 },
                      message: "must NOT have more than 200 items",
                    };
                    if (vErrors === null) {
                      vErrors = [err121];
                    } else {
                      vErrors.push(err121);
                    }
                    errors++;
                  }
                  const len2 = data40.length;
                  for (let i2 = 0; i2 < len2; i2++) {
                    if (
                      !validate63(data40[i2], {
                        instancePath: instancePath + "/spend/totalsByCurrency/" + i2,
                        parentData: data40,
                        parentDataProperty: i2,
                        rootData,
                        dynamicAnchors,
                      })
                    ) {
                      vErrors = vErrors === null ? validate63.errors : vErrors.concat(validate63.errors);
                      errors = vErrors.length;
                    }
                  }
                } else {
                  const err122 = {
                    instancePath: instancePath + "/spend/totalsByCurrency",
                    schemaPath: "#/properties/spend/oneOf/1/properties/totalsByCurrency/type",
                    keyword: "type",
                    params: { type: "array" },
                    message: "must be array",
                  };
                  if (vErrors === null) {
                    vErrors = [err122];
                  } else {
                    vErrors.push(err122);
                  }
                  errors++;
                }
              }
            } else {
              const err123 = {
                instancePath: instancePath + "/spend",
                schemaPath: "#/properties/spend/oneOf/1/type",
                keyword: "type",
                params: { type: "object" },
                message: "must be object",
              };
              if (vErrors === null) {
                vErrors = [err123];
              } else {
                vErrors.push(err123);
              }
              errors++;
            }
            if (props2 !== true) {
              props2 = true;
            }
          } else {
            const err124 = {
              instancePath: instancePath + "/spend",
              schemaPath: "#/properties/spend/discriminator",
              keyword: "discriminator",
              params: { error: "mapping", tag: "variant", tagValue: tag2 },
              message: 'value of tag "variant" must be in oneOf',
            };
            if (vErrors === null) {
              vErrors = [err124];
            } else {
              vErrors.push(err124);
            }
            errors++;
          }
        } else {
          const err125 = {
            instancePath: instancePath + "/spend",
            schemaPath: "#/properties/spend/discriminator",
            keyword: "discriminator",
            params: { error: "tag", tag: "variant", tagValue: tag2 },
            message: 'tag "variant" must be string',
          };
          if (vErrors === null) {
            vErrors = [err125];
          } else {
            vErrors.push(err125);
          }
          errors++;
        }
      } else {
        const err126 = {
          instancePath: instancePath + "/spend",
          schemaPath: "#/properties/spend/type",
          keyword: "type",
          params: { type: "object" },
          message: "must be object",
        };
        if (vErrors === null) {
          vErrors = [err126];
        } else {
          vErrors.push(err126);
        }
        errors++;
      }
    }
  } else {
    const err127 = {
      instancePath,
      schemaPath: "#/type",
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
  validate62.errors = vErrors;
  return errors === 0;
}
validate62.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
const schema173 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:work:WorkReason:1",
  title: "WorkReason",
  description:
    "Why an item ended, or until when it waits for CI. Both are absent while neither applies. endReason is a code such as ci_failed. Show an unknown code as it is. The item ends at ciWaitUntil unless CI finished before.",
  type: "object",
  additionalProperties: false,
  required: ["projectId", "itemId"],
  properties: {
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    itemId: { $ref: "urn:factory:common:ItemId:1" },
    endReason: { $ref: "urn:factory:common:Id:1" },
    ciWaitUntil: { $ref: "urn:factory:common:Instant:1" },
  },
};
function validate66(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:work:WorkReason:1" */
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
    for (const key0 in data) {
      if (!(key0 === "projectId" || key0 === "itemId" || key0 === "endReason" || key0 === "ciWaitUntil")) {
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
    if (data.projectId !== undefined) {
      let data0 = data.projectId;
      if (typeof data0 === "string") {
        if (!pattern5.test(data0)) {
          const err3 = {
            instancePath: instancePath + "/projectId",
            schemaPath: "urn:factory:common:ProjectId:1/pattern",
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
          instancePath: instancePath + "/projectId",
          schemaPath: "urn:factory:common:ProjectId:1/type",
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
    if (data.itemId !== undefined) {
      let data1 = data.itemId;
      if (typeof data1 === "string") {
        if (!pattern5.test(data1)) {
          const err5 = {
            instancePath: instancePath + "/itemId",
            schemaPath: "urn:factory:common:ItemId:1/pattern",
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
          instancePath: instancePath + "/itemId",
          schemaPath: "urn:factory:common:ItemId:1/type",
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
    if (data.endReason !== undefined) {
      let data2 = data.endReason;
      if (typeof data2 === "string") {
        if (!pattern5.test(data2)) {
          const err7 = {
            instancePath: instancePath + "/endReason",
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
          instancePath: instancePath + "/endReason",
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
    if (data.ciWaitUntil !== undefined) {
      let data3 = data.ciWaitUntil;
      if (typeof data3 === "string") {
        if (!pattern56.test(data3)) {
          const err9 = {
            instancePath: instancePath + "/ciWaitUntil",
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
            instancePath: instancePath + "/ciWaitUntil",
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
          instancePath: instancePath + "/ciWaitUntil",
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
  } else {
    const err12 = {
      instancePath,
      schemaPath: "#/type",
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
  validate66.errors = vErrors;
  return errors === 0;
}
validate66.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
const schema178 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:work:WorkProgress:1",
  title: "WorkProgress",
  description:
    "Where the change of an item stands on the code host, and what an item that has not ended waits for. All of it is read from the factory's own records, never from text that an agent wrote.",
  type: "object",
  additionalProperties: false,
  required: ["projectId", "itemId", "pullRequest"],
  properties: {
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    itemId: { $ref: "urn:factory:common:ItemId:1" },
    pullRequest: {
      description:
        "none means that the factory has opened no pull request for the item and knows of none. unknown means that its records can't tell, such as after a call whose answer was lost. mergeRevision is the commit that the merge made. It is absent while no merge is recorded.",
      type: "object",
      discriminator: { propertyName: "variant" },
      oneOf: [
        {
          type: "object",
          additionalProperties: false,
          required: ["variant"],
          properties: { variant: { const: "none" } },
        },
        {
          type: "object",
          additionalProperties: false,
          required: ["variant"],
          properties: { variant: { const: "unknown" } },
        },
        {
          type: "object",
          additionalProperties: false,
          required: ["variant", "repository", "number"],
          properties: {
            variant: { const: "known" },
            repository: {
              description: "The owner and the name of the repository.",
              type: "string",
              minLength: 3,
              maxLength: 256,
              pattern: "^[A-Za-z0-9._-]+/[A-Za-z0-9._-]+$",
            },
            number: { type: "integer", minimum: 1, maximum: 9007199254740991 },
            url: {
              description: "Absent when the address of the code host is not known.",
              type: "string",
              format: "uri",
              maxLength: 2048,
              pattern: "^https://",
            },
            mergeRevision: { $ref: "urn:factory:common:Id:1" },
          },
        },
      ],
    },
    waitsFor: {
      description:
        "What the item waits for, when that is recorded. Absence does not mean that it waits for nothing. An approval that waits for its owner is in the inbox. reason is a code such as ci_never_started. It says what is missing when that is more than a check that still runs. Show an unknown code as it is.",
      type: "object",
      additionalProperties: false,
      required: ["kind"],
      properties: {
        kind: {
          description:
            "run_slot is a free slot for the next run, checks are those on the pull request, and code_host is a host that can't be read at the moment. approval is one given without the owner that no longer counts, after a step under it was begun, so the rest up to the merge is held. There may be no pull request yet.",
          type: "string",
          pattern: "^[a-z][a-z0-9_]{0,63}$",
          "x-factory-open": true,
          "x-extensible-enum": ["run_slot", "checks", "code_host", "approval"],
        },
        reason: { $ref: "urn:factory:common:Id:1" },
      },
    },
  },
};
const pattern183 = new RegExp("^[A-Za-z0-9._-]+/[A-Za-z0-9._-]+$", "u");
const pattern184 = new RegExp("^https://", "u");
const formats10 = req2.uri;
function validate68(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:work:WorkProgress:1" */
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
    if (data.pullRequest === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "pullRequest" },
        message: "must have required property '" + "pullRequest" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "projectId" || key0 === "itemId" || key0 === "pullRequest" || key0 === "waitsFor")) {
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
        if (!pattern5.test(data0)) {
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
    if (data.itemId !== undefined) {
      let data1 = data.itemId;
      if (typeof data1 === "string") {
        if (!pattern5.test(data1)) {
          const err6 = {
            instancePath: instancePath + "/itemId",
            schemaPath: "urn:factory:common:ItemId:1/pattern",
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
          instancePath: instancePath + "/itemId",
          schemaPath: "urn:factory:common:ItemId:1/type",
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
    if (data.pullRequest !== undefined) {
      let data2 = data.pullRequest;
      if (data2 && typeof data2 == "object" && !Array.isArray(data2)) {
        const tag0 = data2.variant;
        if (typeof tag0 == "string") {
          if (tag0 === "none") {
            if (data2 && typeof data2 == "object" && !Array.isArray(data2)) {
              if (data2.variant === undefined) {
                const err8 = {
                  instancePath: instancePath + "/pullRequest",
                  schemaPath: "#/properties/pullRequest/oneOf/0/required",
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
              for (const key1 in data2) {
                if (!(key1 === "variant")) {
                  const err9 = {
                    instancePath: instancePath + "/pullRequest",
                    schemaPath: "#/properties/pullRequest/oneOf/0/additionalProperties",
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
              if (data2.variant !== undefined) {
                if ("none" !== data2.variant) {
                  const err10 = {
                    instancePath: instancePath + "/pullRequest/variant",
                    schemaPath: "#/properties/pullRequest/oneOf/0/properties/variant/const",
                    keyword: "const",
                    params: { allowedValue: "none" },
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
                instancePath: instancePath + "/pullRequest",
                schemaPath: "#/properties/pullRequest/oneOf/0/type",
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
          } else if (tag0 === "unknown") {
            if (data2 && typeof data2 == "object" && !Array.isArray(data2)) {
              if (data2.variant === undefined) {
                const err12 = {
                  instancePath: instancePath + "/pullRequest",
                  schemaPath: "#/properties/pullRequest/oneOf/1/required",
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
              for (const key2 in data2) {
                if (!(key2 === "variant")) {
                  const err13 = {
                    instancePath: instancePath + "/pullRequest",
                    schemaPath: "#/properties/pullRequest/oneOf/1/additionalProperties",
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
              if (data2.variant !== undefined) {
                if ("unknown" !== data2.variant) {
                  const err14 = {
                    instancePath: instancePath + "/pullRequest/variant",
                    schemaPath: "#/properties/pullRequest/oneOf/1/properties/variant/const",
                    keyword: "const",
                    params: { allowedValue: "unknown" },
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
                instancePath: instancePath + "/pullRequest",
                schemaPath: "#/properties/pullRequest/oneOf/1/type",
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
          } else if (tag0 === "known") {
            if (data2 && typeof data2 == "object" && !Array.isArray(data2)) {
              if (data2.variant === undefined) {
                const err16 = {
                  instancePath: instancePath + "/pullRequest",
                  schemaPath: "#/properties/pullRequest/oneOf/2/required",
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
              if (data2.repository === undefined) {
                const err17 = {
                  instancePath: instancePath + "/pullRequest",
                  schemaPath: "#/properties/pullRequest/oneOf/2/required",
                  keyword: "required",
                  params: { missingProperty: "repository" },
                  message: "must have required property '" + "repository" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err17];
                } else {
                  vErrors.push(err17);
                }
                errors++;
              }
              if (data2.number === undefined) {
                const err18 = {
                  instancePath: instancePath + "/pullRequest",
                  schemaPath: "#/properties/pullRequest/oneOf/2/required",
                  keyword: "required",
                  params: { missingProperty: "number" },
                  message: "must have required property '" + "number" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err18];
                } else {
                  vErrors.push(err18);
                }
                errors++;
              }
              for (const key3 in data2) {
                if (
                  !(
                    key3 === "variant" ||
                    key3 === "repository" ||
                    key3 === "number" ||
                    key3 === "url" ||
                    key3 === "mergeRevision"
                  )
                ) {
                  const err19 = {
                    instancePath: instancePath + "/pullRequest",
                    schemaPath: "#/properties/pullRequest/oneOf/2/additionalProperties",
                    keyword: "additionalProperties",
                    params: { additionalProperty: key3 },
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
                if ("known" !== data2.variant) {
                  const err20 = {
                    instancePath: instancePath + "/pullRequest/variant",
                    schemaPath: "#/properties/pullRequest/oneOf/2/properties/variant/const",
                    keyword: "const",
                    params: { allowedValue: "known" },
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
              if (data2.repository !== undefined) {
                let data6 = data2.repository;
                if (typeof data6 === "string") {
                  if (func17(data6) > 256) {
                    const err21 = {
                      instancePath: instancePath + "/pullRequest/repository",
                      schemaPath: "#/properties/pullRequest/oneOf/2/properties/repository/maxLength",
                      keyword: "maxLength",
                      params: { limit: 256 },
                      message: "must NOT have more than 256 characters",
                    };
                    if (vErrors === null) {
                      vErrors = [err21];
                    } else {
                      vErrors.push(err21);
                    }
                    errors++;
                  }
                  if (func17(data6) < 3) {
                    const err22 = {
                      instancePath: instancePath + "/pullRequest/repository",
                      schemaPath: "#/properties/pullRequest/oneOf/2/properties/repository/minLength",
                      keyword: "minLength",
                      params: { limit: 3 },
                      message: "must NOT have fewer than 3 characters",
                    };
                    if (vErrors === null) {
                      vErrors = [err22];
                    } else {
                      vErrors.push(err22);
                    }
                    errors++;
                  }
                  if (!pattern183.test(data6)) {
                    const err23 = {
                      instancePath: instancePath + "/pullRequest/repository",
                      schemaPath: "#/properties/pullRequest/oneOf/2/properties/repository/pattern",
                      keyword: "pattern",
                      params: { pattern: "^[A-Za-z0-9._-]+/[A-Za-z0-9._-]+$" },
                      message: 'must match pattern "' + "^[A-Za-z0-9._-]+/[A-Za-z0-9._-]+$" + '"',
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
                    instancePath: instancePath + "/pullRequest/repository",
                    schemaPath: "#/properties/pullRequest/oneOf/2/properties/repository/type",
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
              if (data2.number !== undefined) {
                let data7 = data2.number;
                if (!(typeof data7 == "number" && !(data7 % 1) && !isNaN(data7) && isFinite(data7))) {
                  const err25 = {
                    instancePath: instancePath + "/pullRequest/number",
                    schemaPath: "#/properties/pullRequest/oneOf/2/properties/number/type",
                    keyword: "type",
                    params: { type: "integer" },
                    message: "must be integer",
                  };
                  if (vErrors === null) {
                    vErrors = [err25];
                  } else {
                    vErrors.push(err25);
                  }
                  errors++;
                }
                if (typeof data7 == "number" && isFinite(data7)) {
                  if (data7 > 9007199254740991 || isNaN(data7)) {
                    const err26 = {
                      instancePath: instancePath + "/pullRequest/number",
                      schemaPath: "#/properties/pullRequest/oneOf/2/properties/number/maximum",
                      keyword: "maximum",
                      params: { comparison: "<=", limit: 9007199254740991 },
                      message: "must be <= 9007199254740991",
                    };
                    if (vErrors === null) {
                      vErrors = [err26];
                    } else {
                      vErrors.push(err26);
                    }
                    errors++;
                  }
                  if (data7 < 1 || isNaN(data7)) {
                    const err27 = {
                      instancePath: instancePath + "/pullRequest/number",
                      schemaPath: "#/properties/pullRequest/oneOf/2/properties/number/minimum",
                      keyword: "minimum",
                      params: { comparison: ">=", limit: 1 },
                      message: "must be >= 1",
                    };
                    if (vErrors === null) {
                      vErrors = [err27];
                    } else {
                      vErrors.push(err27);
                    }
                    errors++;
                  }
                }
              }
              if (data2.url !== undefined) {
                let data8 = data2.url;
                if (typeof data8 === "string") {
                  if (func17(data8) > 2048) {
                    const err28 = {
                      instancePath: instancePath + "/pullRequest/url",
                      schemaPath: "#/properties/pullRequest/oneOf/2/properties/url/maxLength",
                      keyword: "maxLength",
                      params: { limit: 2048 },
                      message: "must NOT have more than 2048 characters",
                    };
                    if (vErrors === null) {
                      vErrors = [err28];
                    } else {
                      vErrors.push(err28);
                    }
                    errors++;
                  }
                  if (!pattern184.test(data8)) {
                    const err29 = {
                      instancePath: instancePath + "/pullRequest/url",
                      schemaPath: "#/properties/pullRequest/oneOf/2/properties/url/pattern",
                      keyword: "pattern",
                      params: { pattern: "^https://" },
                      message: 'must match pattern "' + "^https://" + '"',
                    };
                    if (vErrors === null) {
                      vErrors = [err29];
                    } else {
                      vErrors.push(err29);
                    }
                    errors++;
                  }
                  if (!formats10(data8)) {
                    const err30 = {
                      instancePath: instancePath + "/pullRequest/url",
                      schemaPath: "#/properties/pullRequest/oneOf/2/properties/url/format",
                      keyword: "format",
                      params: { format: "uri" },
                      message: 'must match format "' + "uri" + '"',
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
                    instancePath: instancePath + "/pullRequest/url",
                    schemaPath: "#/properties/pullRequest/oneOf/2/properties/url/type",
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
              if (data2.mergeRevision !== undefined) {
                let data9 = data2.mergeRevision;
                if (typeof data9 === "string") {
                  if (!pattern5.test(data9)) {
                    const err32 = {
                      instancePath: instancePath + "/pullRequest/mergeRevision",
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
                    instancePath: instancePath + "/pullRequest/mergeRevision",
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
                instancePath: instancePath + "/pullRequest",
                schemaPath: "#/properties/pullRequest/oneOf/2/type",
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
            if (props0 !== true) {
              props0 = true;
            }
          } else {
            const err35 = {
              instancePath: instancePath + "/pullRequest",
              schemaPath: "#/properties/pullRequest/discriminator",
              keyword: "discriminator",
              params: { error: "mapping", tag: "variant", tagValue: tag0 },
              message: 'value of tag "variant" must be in oneOf',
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
            instancePath: instancePath + "/pullRequest",
            schemaPath: "#/properties/pullRequest/discriminator",
            keyword: "discriminator",
            params: { error: "tag", tag: "variant", tagValue: tag0 },
            message: 'tag "variant" must be string',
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
          instancePath: instancePath + "/pullRequest",
          schemaPath: "#/properties/pullRequest/type",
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
    if (data.waitsFor !== undefined) {
      let data10 = data.waitsFor;
      if (data10 && typeof data10 == "object" && !Array.isArray(data10)) {
        if (data10.kind === undefined) {
          const err38 = {
            instancePath: instancePath + "/waitsFor",
            schemaPath: "#/properties/waitsFor/required",
            keyword: "required",
            params: { missingProperty: "kind" },
            message: "must have required property '" + "kind" + "'",
          };
          if (vErrors === null) {
            vErrors = [err38];
          } else {
            vErrors.push(err38);
          }
          errors++;
        }
        for (const key4 in data10) {
          if (!(key4 === "kind" || key4 === "reason")) {
            const err39 = {
              instancePath: instancePath + "/waitsFor",
              schemaPath: "#/properties/waitsFor/additionalProperties",
              keyword: "additionalProperties",
              params: { additionalProperty: key4 },
              message: "must NOT have additional properties",
            };
            if (vErrors === null) {
              vErrors = [err39];
            } else {
              vErrors.push(err39);
            }
            errors++;
          }
        }
        if (data10.kind !== undefined) {
          let data11 = data10.kind;
          if (typeof data11 === "string") {
            if (!pattern12.test(data11)) {
              const err40 = {
                instancePath: instancePath + "/waitsFor/kind",
                schemaPath: "#/properties/waitsFor/properties/kind/pattern",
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
              instancePath: instancePath + "/waitsFor/kind",
              schemaPath: "#/properties/waitsFor/properties/kind/type",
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
        if (data10.reason !== undefined) {
          let data12 = data10.reason;
          if (typeof data12 === "string") {
            if (!pattern5.test(data12)) {
              const err42 = {
                instancePath: instancePath + "/waitsFor/reason",
                schemaPath: "urn:factory:common:Id:1/pattern",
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
              instancePath: instancePath + "/waitsFor/reason",
              schemaPath: "urn:factory:common:Id:1/type",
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
      } else {
        const err44 = {
          instancePath: instancePath + "/waitsFor",
          schemaPath: "#/properties/waitsFor/type",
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
    }
  } else {
    const err45 = {
      instancePath,
      schemaPath: "#/type",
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
  validate68.errors = vErrors;
  return errors === 0;
}
validate68.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
function validate60(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:work:WorkList:1" */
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
    if (data.items === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "items" },
        message: "must have required property '" + "items" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "projectId" || key0 === "items" || key0 === "next")) {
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
    if (data.projectId !== undefined) {
      let data0 = data.projectId;
      if (typeof data0 === "string") {
        if (!pattern5.test(data0)) {
          const err3 = {
            instancePath: instancePath + "/projectId",
            schemaPath: "urn:factory:common:ProjectId:1/pattern",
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
          instancePath: instancePath + "/projectId",
          schemaPath: "urn:factory:common:ProjectId:1/type",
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
    if (data.items !== undefined) {
      let data1 = data.items;
      if (Array.isArray(data1)) {
        if (data1.length > 100) {
          const err5 = {
            instancePath: instancePath + "/items",
            schemaPath: "#/properties/items/maxItems",
            keyword: "maxItems",
            params: { limit: 100 },
            message: "must NOT have more than 100 items",
          };
          if (vErrors === null) {
            vErrors = [err5];
          } else {
            vErrors.push(err5);
          }
          errors++;
        }
        const len0 = data1.length;
        for (let i0 = 0; i0 < len0; i0++) {
          let data2 = data1[i0];
          if (data2 && typeof data2 == "object" && !Array.isArray(data2)) {
            if (data2.ticket === undefined) {
              const err6 = {
                instancePath: instancePath + "/items/" + i0,
                schemaPath: "#/properties/items/items/required",
                keyword: "required",
                params: { missingProperty: "ticket" },
                message: "must have required property '" + "ticket" + "'",
              };
              if (vErrors === null) {
                vErrors = [err6];
              } else {
                vErrors.push(err6);
              }
              errors++;
            }
            if (data2.startedAt === undefined) {
              const err7 = {
                instancePath: instancePath + "/items/" + i0,
                schemaPath: "#/properties/items/items/required",
                keyword: "required",
                params: { missingProperty: "startedAt" },
                message: "must have required property '" + "startedAt" + "'",
              };
              if (vErrors === null) {
                vErrors = [err7];
              } else {
                vErrors.push(err7);
              }
              errors++;
            }
            if (data2.status === undefined) {
              const err8 = {
                instancePath: instancePath + "/items/" + i0,
                schemaPath: "#/properties/items/items/required",
                keyword: "required",
                params: { missingProperty: "status" },
                message: "must have required property '" + "status" + "'",
              };
              if (vErrors === null) {
                vErrors = [err8];
              } else {
                vErrors.push(err8);
              }
              errors++;
            }
            if (data2.reason === undefined) {
              const err9 = {
                instancePath: instancePath + "/items/" + i0,
                schemaPath: "#/properties/items/items/required",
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
            if (data2.progress === undefined) {
              const err10 = {
                instancePath: instancePath + "/items/" + i0,
                schemaPath: "#/properties/items/items/required",
                keyword: "required",
                params: { missingProperty: "progress" },
                message: "must have required property '" + "progress" + "'",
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
                !(
                  key1 === "ticket" ||
                  key1 === "startedAt" ||
                  key1 === "status" ||
                  key1 === "reason" ||
                  key1 === "progress"
                )
              ) {
                const err11 = {
                  instancePath: instancePath + "/items/" + i0,
                  schemaPath: "#/properties/items/items/additionalProperties",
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
            if (data2.ticket !== undefined) {
              let data3 = data2.ticket;
              if (data3 && typeof data3 == "object" && !Array.isArray(data3)) {
                if (data3.key === undefined) {
                  const err12 = {
                    instancePath: instancePath + "/items/" + i0 + "/ticket",
                    schemaPath: "#/properties/items/items/properties/ticket/required",
                    keyword: "required",
                    params: { missingProperty: "key" },
                    message: "must have required property '" + "key" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err12];
                  } else {
                    vErrors.push(err12);
                  }
                  errors++;
                }
                if (data3.labels === undefined) {
                  const err13 = {
                    instancePath: instancePath + "/items/" + i0 + "/ticket",
                    schemaPath: "#/properties/items/items/properties/ticket/required",
                    keyword: "required",
                    params: { missingProperty: "labels" },
                    message: "must have required property '" + "labels" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err13];
                  } else {
                    vErrors.push(err13);
                  }
                  errors++;
                }
                for (const key2 in data3) {
                  if (!(key2 === "key" || key2 === "title" || key2 === "labels")) {
                    const err14 = {
                      instancePath: instancePath + "/items/" + i0 + "/ticket",
                      schemaPath: "#/properties/items/items/properties/ticket/additionalProperties",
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
                if (data3.key !== undefined) {
                  let data4 = data3.key;
                  if (typeof data4 === "string") {
                    if (!pattern5.test(data4)) {
                      const err15 = {
                        instancePath: instancePath + "/items/" + i0 + "/ticket/key",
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
                      instancePath: instancePath + "/items/" + i0 + "/ticket/key",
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
                if (data3.title !== undefined) {
                  let data5 = data3.title;
                  if (typeof data5 === "string") {
                    if (func17(data5) > 500) {
                      const err17 = {
                        instancePath: instancePath + "/items/" + i0 + "/ticket/title",
                        schemaPath: "#/properties/items/items/properties/ticket/properties/title/maxLength",
                        keyword: "maxLength",
                        params: { limit: 500 },
                        message: "must NOT have more than 500 characters",
                      };
                      if (vErrors === null) {
                        vErrors = [err17];
                      } else {
                        vErrors.push(err17);
                      }
                      errors++;
                    }
                    if (func17(data5) < 1) {
                      const err18 = {
                        instancePath: instancePath + "/items/" + i0 + "/ticket/title",
                        schemaPath: "#/properties/items/items/properties/ticket/properties/title/minLength",
                        keyword: "minLength",
                        params: { limit: 1 },
                        message: "must NOT have fewer than 1 characters",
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
                      instancePath: instancePath + "/items/" + i0 + "/ticket/title",
                      schemaPath: "#/properties/items/items/properties/ticket/properties/title/type",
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
                if (data3.labels !== undefined) {
                  if (
                    !validate42(data3.labels, {
                      instancePath: instancePath + "/items/" + i0 + "/ticket/labels",
                      parentData: data3,
                      parentDataProperty: "labels",
                      rootData,
                      dynamicAnchors,
                    })
                  ) {
                    vErrors = vErrors === null ? validate42.errors : vErrors.concat(validate42.errors);
                    errors = vErrors.length;
                  }
                }
              } else {
                const err20 = {
                  instancePath: instancePath + "/items/" + i0 + "/ticket",
                  schemaPath: "#/properties/items/items/properties/ticket/type",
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
            if (data2.startedAt !== undefined) {
              let data7 = data2.startedAt;
              if (typeof data7 === "string") {
                if (!pattern56.test(data7)) {
                  const err21 = {
                    instancePath: instancePath + "/items/" + i0 + "/startedAt",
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
                if (!formats0(data7)) {
                  const err22 = {
                    instancePath: instancePath + "/items/" + i0 + "/startedAt",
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
                  instancePath: instancePath + "/items/" + i0 + "/startedAt",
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
            if (data2.status !== undefined) {
              if (
                !validate62(data2.status, {
                  instancePath: instancePath + "/items/" + i0 + "/status",
                  parentData: data2,
                  parentDataProperty: "status",
                  rootData,
                  dynamicAnchors,
                })
              ) {
                vErrors = vErrors === null ? validate62.errors : vErrors.concat(validate62.errors);
                errors = vErrors.length;
              }
            }
            if (data2.reason !== undefined) {
              if (
                !validate66(data2.reason, {
                  instancePath: instancePath + "/items/" + i0 + "/reason",
                  parentData: data2,
                  parentDataProperty: "reason",
                  rootData,
                  dynamicAnchors,
                })
              ) {
                vErrors = vErrors === null ? validate66.errors : vErrors.concat(validate66.errors);
                errors = vErrors.length;
              }
            }
            if (data2.progress !== undefined) {
              if (
                !validate68(data2.progress, {
                  instancePath: instancePath + "/items/" + i0 + "/progress",
                  parentData: data2,
                  parentDataProperty: "progress",
                  rootData,
                  dynamicAnchors,
                })
              ) {
                vErrors = vErrors === null ? validate68.errors : vErrors.concat(validate68.errors);
                errors = vErrors.length;
              }
            }
          } else {
            const err24 = {
              instancePath: instancePath + "/items/" + i0,
              schemaPath: "#/properties/items/items/type",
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
          instancePath: instancePath + "/items",
          schemaPath: "#/properties/items/type",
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
    if (data.next !== undefined) {
      let data11 = data.next;
      if (typeof data11 === "string") {
        if (!pattern188.test(data11)) {
          const err26 = {
            instancePath: instancePath + "/next",
            schemaPath: "#/properties/next/pattern",
            keyword: "pattern",
            params: { pattern: "^[A-Za-z0-9_-]{1,512}$" },
            message: 'must match pattern "' + "^[A-Za-z0-9_-]{1,512}$" + '"',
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
          instancePath: instancePath + "/next",
          schemaPath: "#/properties/next/type",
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
  validate60.errors = vErrors;
  return errors === 0;
}
validate60.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateWorkListInput = validate70;
const schema183 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:work:WorkListInput:1",
  title: "WorkListInput",
  description: "Page through the items of a project. Page size defaults to 25. A cursor comes from the page before.",
  type: "object",
  additionalProperties: false,
  properties: {
    limit: { type: "integer", minimum: 1, maximum: 100 },
    cursor: { type: "string", pattern: "^[A-Za-z0-9_-]{1,512}$" },
  },
};
function validate70(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:work:WorkListInput:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate70.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (data && typeof data == "object" && !Array.isArray(data)) {
    for (const key0 in data) {
      if (!(key0 === "limit" || key0 === "cursor")) {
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
    if (data.limit !== undefined) {
      let data0 = data.limit;
      if (!(typeof data0 == "number" && !(data0 % 1) && !isNaN(data0) && isFinite(data0))) {
        const err1 = {
          instancePath: instancePath + "/limit",
          schemaPath: "#/properties/limit/type",
          keyword: "type",
          params: { type: "integer" },
          message: "must be integer",
        };
        if (vErrors === null) {
          vErrors = [err1];
        } else {
          vErrors.push(err1);
        }
        errors++;
      }
      if (typeof data0 == "number" && isFinite(data0)) {
        if (data0 > 100 || isNaN(data0)) {
          const err2 = {
            instancePath: instancePath + "/limit",
            schemaPath: "#/properties/limit/maximum",
            keyword: "maximum",
            params: { comparison: "<=", limit: 100 },
            message: "must be <= 100",
          };
          if (vErrors === null) {
            vErrors = [err2];
          } else {
            vErrors.push(err2);
          }
          errors++;
        }
        if (data0 < 1 || isNaN(data0)) {
          const err3 = {
            instancePath: instancePath + "/limit",
            schemaPath: "#/properties/limit/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 1 },
            message: "must be >= 1",
          };
          if (vErrors === null) {
            vErrors = [err3];
          } else {
            vErrors.push(err3);
          }
          errors++;
        }
      }
    }
    if (data.cursor !== undefined) {
      let data1 = data.cursor;
      if (typeof data1 === "string") {
        if (!pattern188.test(data1)) {
          const err4 = {
            instancePath: instancePath + "/cursor",
            schemaPath: "#/properties/cursor/pattern",
            keyword: "pattern",
            params: { pattern: "^[A-Za-z0-9_-]{1,512}$" },
            message: 'must match pattern "' + "^[A-Za-z0-9_-]{1,512}$" + '"',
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
          instancePath: instancePath + "/cursor",
          schemaPath: "#/properties/cursor/type",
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
  validate70.errors = vErrors;
  return errors === 0;
}
validate70.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateWorkPath = validate71;
const schema184 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:work:WorkPath:1",
  title: "WorkPath",
  $comment: "lifecycle: draft.",
  description:
    "Stage visits in entry order. Start includes the queue wait. A null time or stage means it wasn't recorded or is unknown. An open visit has no end. Checkpoints are untrusted agent statements, never proof of progress. Quote them as plain text with controls escaped. earlierChangeResult is present once an outcome has been recorded for the retry.",
  type: "object",
  additionalProperties: false,
  required: ["projectId", "itemId", "passes"],
  properties: {
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    itemId: { $ref: "urn:factory:common:ItemId:1" },
    earlierChange: {
      description:
        "This try was started with the finished change of the one before, after a clash with the target branch or an objection to the joined commit. If the change could not be applied, the try began from the target branch alone.",
      const: true,
    },
    earlierChangeResult: { $ref: "urn:factory:session:EarlierChangeResult:1" },
    passes: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["traversalId", "stageId", "startedAt", "endedAt", "checkpoints"],
        properties: {
          traversalId: { $ref: "urn:factory:common:Id:1" },
          stageId: { type: ["string", "null"], pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
          startedAt: {
            type: ["string", "null"],
            format: "date-time",
            pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$",
          },
          endedAt: {
            type: ["string", "null"],
            format: "date-time",
            pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$",
          },
          checkpoints: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["runId", "logicalTurnSeq", "number", "recordedAt", "step"],
              properties: {
                runId: { $ref: "urn:factory:common:RunId:1" },
                logicalTurnSeq: { $ref: "urn:factory:common:TurnSeq:1" },
                number: { type: "integer", minimum: 1, maximum: 40, description: "One-based within the run." },
                recordedAt: { $ref: "urn:factory:common:Instant:1" },
                step: { $ref: "urn:factory:tools:CheckpointInput:1" },
              },
            },
          },
        },
      },
    },
  },
};
const schema187 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:session:EarlierChangeResult:1",
  title: "EarlierChangeResult",
  $comment: "lifecycle: draft.",
  description:
    "The result of applying an earlier try's finished change in a prepared workspace. Reasons are fixed phrases that carry no Git output.",
  type: "object",
  discriminator: { propertyName: "variant" },
  oneOf: [
    {
      type: "object",
      additionalProperties: false,
      required: ["variant"],
      properties: { variant: { const: "applied" } },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "reason"],
      properties: {
        variant: { const: "not_applied" },
        reason: {
          type: "string",
          enum: [
            "change unavailable",
            "does not match index",
            "does not exist in index",
            "already exists in",
            "patch does not apply",
            "corrupt patch",
            "the command did not run",
            "time_limit",
            "output_limit",
            "cancelled",
            "container_lost",
            "another reason",
          ],
        },
      },
    },
  ],
};
const schema190 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:TurnSeq:1",
  title: "TurnSeq",
  description: "The sequence number of a logical turn within its assignment (kernel TurnSeq).",
  type: "integer",
  minimum: 0,
  maximum: 9007199254740991,
  "x-factory-brand": "TurnSeq",
};
const schema192 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:tools:CheckpointInput:1",
  title: "CheckpointInput",
  $comment: "lifecycle: draft.",
  description: "Untrusted progress in plain words for the owner. Never include credentials.",
  type: "object",
  additionalProperties: false,
  required: ["now"],
  properties: {
    now: { type: "string", minLength: 1, maxLength: 120, pattern: "\\S" },
    next: { type: "array", maxItems: 6, items: { type: "string", minLength: 1, maxLength: 120, pattern: "\\S" } },
  },
};
function validate71(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:work:WorkPath:1" */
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
    if (data.passes === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "passes" },
        message: "must have required property '" + "passes" + "'",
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
          key0 === "projectId" ||
          key0 === "itemId" ||
          key0 === "earlierChange" ||
          key0 === "earlierChangeResult" ||
          key0 === "passes"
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
    if (data.projectId !== undefined) {
      let data0 = data.projectId;
      if (typeof data0 === "string") {
        if (!pattern5.test(data0)) {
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
    if (data.itemId !== undefined) {
      let data1 = data.itemId;
      if (typeof data1 === "string") {
        if (!pattern5.test(data1)) {
          const err6 = {
            instancePath: instancePath + "/itemId",
            schemaPath: "urn:factory:common:ItemId:1/pattern",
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
          instancePath: instancePath + "/itemId",
          schemaPath: "urn:factory:common:ItemId:1/type",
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
    if (data.earlierChange !== undefined) {
      if (true !== data.earlierChange) {
        const err8 = {
          instancePath: instancePath + "/earlierChange",
          schemaPath: "#/properties/earlierChange/const",
          keyword: "const",
          params: { allowedValue: true },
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
    if (data.earlierChangeResult !== undefined) {
      let data3 = data.earlierChangeResult;
      if (data3 && typeof data3 == "object" && !Array.isArray(data3)) {
        const tag0 = data3.variant;
        if (typeof tag0 == "string") {
          if (tag0 === "applied") {
            if (data3 && typeof data3 == "object" && !Array.isArray(data3)) {
              if (data3.variant === undefined) {
                const err9 = {
                  instancePath: instancePath + "/earlierChangeResult",
                  schemaPath: "urn:factory:session:EarlierChangeResult:1/oneOf/0/required",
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
              for (const key1 in data3) {
                if (!(key1 === "variant")) {
                  const err10 = {
                    instancePath: instancePath + "/earlierChangeResult",
                    schemaPath: "urn:factory:session:EarlierChangeResult:1/oneOf/0/additionalProperties",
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
              if (data3.variant !== undefined) {
                if ("applied" !== data3.variant) {
                  const err11 = {
                    instancePath: instancePath + "/earlierChangeResult/variant",
                    schemaPath: "urn:factory:session:EarlierChangeResult:1/oneOf/0/properties/variant/const",
                    keyword: "const",
                    params: { allowedValue: "applied" },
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
                instancePath: instancePath + "/earlierChangeResult",
                schemaPath: "urn:factory:session:EarlierChangeResult:1/oneOf/0/type",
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
          } else if (tag0 === "not_applied") {
            if (data3 && typeof data3 == "object" && !Array.isArray(data3)) {
              if (data3.variant === undefined) {
                const err13 = {
                  instancePath: instancePath + "/earlierChangeResult",
                  schemaPath: "urn:factory:session:EarlierChangeResult:1/oneOf/1/required",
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
              if (data3.reason === undefined) {
                const err14 = {
                  instancePath: instancePath + "/earlierChangeResult",
                  schemaPath: "urn:factory:session:EarlierChangeResult:1/oneOf/1/required",
                  keyword: "required",
                  params: { missingProperty: "reason" },
                  message: "must have required property '" + "reason" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err14];
                } else {
                  vErrors.push(err14);
                }
                errors++;
              }
              for (const key2 in data3) {
                if (!(key2 === "variant" || key2 === "reason")) {
                  const err15 = {
                    instancePath: instancePath + "/earlierChangeResult",
                    schemaPath: "urn:factory:session:EarlierChangeResult:1/oneOf/1/additionalProperties",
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
              if (data3.variant !== undefined) {
                if ("not_applied" !== data3.variant) {
                  const err16 = {
                    instancePath: instancePath + "/earlierChangeResult/variant",
                    schemaPath: "urn:factory:session:EarlierChangeResult:1/oneOf/1/properties/variant/const",
                    keyword: "const",
                    params: { allowedValue: "not_applied" },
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
              if (data3.reason !== undefined) {
                let data6 = data3.reason;
                if (typeof data6 !== "string") {
                  const err17 = {
                    instancePath: instancePath + "/earlierChangeResult/reason",
                    schemaPath: "urn:factory:session:EarlierChangeResult:1/oneOf/1/properties/reason/type",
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
                if (
                  !(
                    data6 === "change unavailable" ||
                    data6 === "does not match index" ||
                    data6 === "does not exist in index" ||
                    data6 === "already exists in" ||
                    data6 === "patch does not apply" ||
                    data6 === "corrupt patch" ||
                    data6 === "the command did not run" ||
                    data6 === "time_limit" ||
                    data6 === "output_limit" ||
                    data6 === "cancelled" ||
                    data6 === "container_lost" ||
                    data6 === "another reason"
                  )
                ) {
                  const err18 = {
                    instancePath: instancePath + "/earlierChangeResult/reason",
                    schemaPath: "urn:factory:session:EarlierChangeResult:1/oneOf/1/properties/reason/enum",
                    keyword: "enum",
                    params: { allowedValues: schema187.oneOf[1].properties.reason.enum },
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
            } else {
              const err19 = {
                instancePath: instancePath + "/earlierChangeResult",
                schemaPath: "urn:factory:session:EarlierChangeResult:1/oneOf/1/type",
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
          } else {
            const err20 = {
              instancePath: instancePath + "/earlierChangeResult",
              schemaPath: "urn:factory:session:EarlierChangeResult:1/discriminator",
              keyword: "discriminator",
              params: { error: "mapping", tag: "variant", tagValue: tag0 },
              message: 'value of tag "variant" must be in oneOf',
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
            instancePath: instancePath + "/earlierChangeResult",
            schemaPath: "urn:factory:session:EarlierChangeResult:1/discriminator",
            keyword: "discriminator",
            params: { error: "tag", tag: "variant", tagValue: tag0 },
            message: 'tag "variant" must be string',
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
          instancePath: instancePath + "/earlierChangeResult",
          schemaPath: "urn:factory:session:EarlierChangeResult:1/type",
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
    if (data.passes !== undefined) {
      let data7 = data.passes;
      if (Array.isArray(data7)) {
        const len0 = data7.length;
        for (let i0 = 0; i0 < len0; i0++) {
          let data8 = data7[i0];
          if (data8 && typeof data8 == "object" && !Array.isArray(data8)) {
            if (data8.traversalId === undefined) {
              const err23 = {
                instancePath: instancePath + "/passes/" + i0,
                schemaPath: "#/properties/passes/items/required",
                keyword: "required",
                params: { missingProperty: "traversalId" },
                message: "must have required property '" + "traversalId" + "'",
              };
              if (vErrors === null) {
                vErrors = [err23];
              } else {
                vErrors.push(err23);
              }
              errors++;
            }
            if (data8.stageId === undefined) {
              const err24 = {
                instancePath: instancePath + "/passes/" + i0,
                schemaPath: "#/properties/passes/items/required",
                keyword: "required",
                params: { missingProperty: "stageId" },
                message: "must have required property '" + "stageId" + "'",
              };
              if (vErrors === null) {
                vErrors = [err24];
              } else {
                vErrors.push(err24);
              }
              errors++;
            }
            if (data8.startedAt === undefined) {
              const err25 = {
                instancePath: instancePath + "/passes/" + i0,
                schemaPath: "#/properties/passes/items/required",
                keyword: "required",
                params: { missingProperty: "startedAt" },
                message: "must have required property '" + "startedAt" + "'",
              };
              if (vErrors === null) {
                vErrors = [err25];
              } else {
                vErrors.push(err25);
              }
              errors++;
            }
            if (data8.endedAt === undefined) {
              const err26 = {
                instancePath: instancePath + "/passes/" + i0,
                schemaPath: "#/properties/passes/items/required",
                keyword: "required",
                params: { missingProperty: "endedAt" },
                message: "must have required property '" + "endedAt" + "'",
              };
              if (vErrors === null) {
                vErrors = [err26];
              } else {
                vErrors.push(err26);
              }
              errors++;
            }
            if (data8.checkpoints === undefined) {
              const err27 = {
                instancePath: instancePath + "/passes/" + i0,
                schemaPath: "#/properties/passes/items/required",
                keyword: "required",
                params: { missingProperty: "checkpoints" },
                message: "must have required property '" + "checkpoints" + "'",
              };
              if (vErrors === null) {
                vErrors = [err27];
              } else {
                vErrors.push(err27);
              }
              errors++;
            }
            for (const key3 in data8) {
              if (
                !(
                  key3 === "traversalId" ||
                  key3 === "stageId" ||
                  key3 === "startedAt" ||
                  key3 === "endedAt" ||
                  key3 === "checkpoints"
                )
              ) {
                const err28 = {
                  instancePath: instancePath + "/passes/" + i0,
                  schemaPath: "#/properties/passes/items/additionalProperties",
                  keyword: "additionalProperties",
                  params: { additionalProperty: key3 },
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
            if (data8.traversalId !== undefined) {
              let data9 = data8.traversalId;
              if (typeof data9 === "string") {
                if (!pattern5.test(data9)) {
                  const err29 = {
                    instancePath: instancePath + "/passes/" + i0 + "/traversalId",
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
                  instancePath: instancePath + "/passes/" + i0 + "/traversalId",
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
            if (data8.stageId !== undefined) {
              let data10 = data8.stageId;
              if (typeof data10 !== "string" && data10 !== null) {
                const err31 = {
                  instancePath: instancePath + "/passes/" + i0 + "/stageId",
                  schemaPath: "#/properties/passes/items/properties/stageId/type",
                  keyword: "type",
                  params: { type: schema184.properties.passes.items.properties.stageId.type },
                  message: "must be string,null",
                };
                if (vErrors === null) {
                  vErrors = [err31];
                } else {
                  vErrors.push(err31);
                }
                errors++;
              }
              if (typeof data10 === "string") {
                if (!pattern5.test(data10)) {
                  const err32 = {
                    instancePath: instancePath + "/passes/" + i0 + "/stageId",
                    schemaPath: "#/properties/passes/items/properties/stageId/pattern",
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
              }
            }
            if (data8.startedAt !== undefined) {
              let data11 = data8.startedAt;
              if (typeof data11 !== "string" && data11 !== null) {
                const err33 = {
                  instancePath: instancePath + "/passes/" + i0 + "/startedAt",
                  schemaPath: "#/properties/passes/items/properties/startedAt/type",
                  keyword: "type",
                  params: { type: schema184.properties.passes.items.properties.startedAt.type },
                  message: "must be string,null",
                };
                if (vErrors === null) {
                  vErrors = [err33];
                } else {
                  vErrors.push(err33);
                }
                errors++;
              }
              if (typeof data11 === "string") {
                if (!pattern56.test(data11)) {
                  const err34 = {
                    instancePath: instancePath + "/passes/" + i0 + "/startedAt",
                    schemaPath: "#/properties/passes/items/properties/startedAt/pattern",
                    keyword: "pattern",
                    params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
                    message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
                  };
                  if (vErrors === null) {
                    vErrors = [err34];
                  } else {
                    vErrors.push(err34);
                  }
                  errors++;
                }
                if (!formats0(data11)) {
                  const err35 = {
                    instancePath: instancePath + "/passes/" + i0 + "/startedAt",
                    schemaPath: "#/properties/passes/items/properties/startedAt/format",
                    keyword: "format",
                    params: { format: "date-time" },
                    message: 'must match format "' + "date-time" + '"',
                  };
                  if (vErrors === null) {
                    vErrors = [err35];
                  } else {
                    vErrors.push(err35);
                  }
                  errors++;
                }
              }
            }
            if (data8.endedAt !== undefined) {
              let data12 = data8.endedAt;
              if (typeof data12 !== "string" && data12 !== null) {
                const err36 = {
                  instancePath: instancePath + "/passes/" + i0 + "/endedAt",
                  schemaPath: "#/properties/passes/items/properties/endedAt/type",
                  keyword: "type",
                  params: { type: schema184.properties.passes.items.properties.endedAt.type },
                  message: "must be string,null",
                };
                if (vErrors === null) {
                  vErrors = [err36];
                } else {
                  vErrors.push(err36);
                }
                errors++;
              }
              if (typeof data12 === "string") {
                if (!pattern56.test(data12)) {
                  const err37 = {
                    instancePath: instancePath + "/passes/" + i0 + "/endedAt",
                    schemaPath: "#/properties/passes/items/properties/endedAt/pattern",
                    keyword: "pattern",
                    params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
                    message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
                  };
                  if (vErrors === null) {
                    vErrors = [err37];
                  } else {
                    vErrors.push(err37);
                  }
                  errors++;
                }
                if (!formats0(data12)) {
                  const err38 = {
                    instancePath: instancePath + "/passes/" + i0 + "/endedAt",
                    schemaPath: "#/properties/passes/items/properties/endedAt/format",
                    keyword: "format",
                    params: { format: "date-time" },
                    message: 'must match format "' + "date-time" + '"',
                  };
                  if (vErrors === null) {
                    vErrors = [err38];
                  } else {
                    vErrors.push(err38);
                  }
                  errors++;
                }
              }
            }
            if (data8.checkpoints !== undefined) {
              let data13 = data8.checkpoints;
              if (Array.isArray(data13)) {
                const len1 = data13.length;
                for (let i1 = 0; i1 < len1; i1++) {
                  let data14 = data13[i1];
                  if (data14 && typeof data14 == "object" && !Array.isArray(data14)) {
                    if (data14.runId === undefined) {
                      const err39 = {
                        instancePath: instancePath + "/passes/" + i0 + "/checkpoints/" + i1,
                        schemaPath: "#/properties/passes/items/properties/checkpoints/items/required",
                        keyword: "required",
                        params: { missingProperty: "runId" },
                        message: "must have required property '" + "runId" + "'",
                      };
                      if (vErrors === null) {
                        vErrors = [err39];
                      } else {
                        vErrors.push(err39);
                      }
                      errors++;
                    }
                    if (data14.logicalTurnSeq === undefined) {
                      const err40 = {
                        instancePath: instancePath + "/passes/" + i0 + "/checkpoints/" + i1,
                        schemaPath: "#/properties/passes/items/properties/checkpoints/items/required",
                        keyword: "required",
                        params: { missingProperty: "logicalTurnSeq" },
                        message: "must have required property '" + "logicalTurnSeq" + "'",
                      };
                      if (vErrors === null) {
                        vErrors = [err40];
                      } else {
                        vErrors.push(err40);
                      }
                      errors++;
                    }
                    if (data14.number === undefined) {
                      const err41 = {
                        instancePath: instancePath + "/passes/" + i0 + "/checkpoints/" + i1,
                        schemaPath: "#/properties/passes/items/properties/checkpoints/items/required",
                        keyword: "required",
                        params: { missingProperty: "number" },
                        message: "must have required property '" + "number" + "'",
                      };
                      if (vErrors === null) {
                        vErrors = [err41];
                      } else {
                        vErrors.push(err41);
                      }
                      errors++;
                    }
                    if (data14.recordedAt === undefined) {
                      const err42 = {
                        instancePath: instancePath + "/passes/" + i0 + "/checkpoints/" + i1,
                        schemaPath: "#/properties/passes/items/properties/checkpoints/items/required",
                        keyword: "required",
                        params: { missingProperty: "recordedAt" },
                        message: "must have required property '" + "recordedAt" + "'",
                      };
                      if (vErrors === null) {
                        vErrors = [err42];
                      } else {
                        vErrors.push(err42);
                      }
                      errors++;
                    }
                    if (data14.step === undefined) {
                      const err43 = {
                        instancePath: instancePath + "/passes/" + i0 + "/checkpoints/" + i1,
                        schemaPath: "#/properties/passes/items/properties/checkpoints/items/required",
                        keyword: "required",
                        params: { missingProperty: "step" },
                        message: "must have required property '" + "step" + "'",
                      };
                      if (vErrors === null) {
                        vErrors = [err43];
                      } else {
                        vErrors.push(err43);
                      }
                      errors++;
                    }
                    for (const key4 in data14) {
                      if (
                        !(
                          key4 === "runId" ||
                          key4 === "logicalTurnSeq" ||
                          key4 === "number" ||
                          key4 === "recordedAt" ||
                          key4 === "step"
                        )
                      ) {
                        const err44 = {
                          instancePath: instancePath + "/passes/" + i0 + "/checkpoints/" + i1,
                          schemaPath: "#/properties/passes/items/properties/checkpoints/items/additionalProperties",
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
                    if (data14.runId !== undefined) {
                      let data15 = data14.runId;
                      if (typeof data15 === "string") {
                        if (!pattern5.test(data15)) {
                          const err45 = {
                            instancePath: instancePath + "/passes/" + i0 + "/checkpoints/" + i1 + "/runId",
                            schemaPath: "urn:factory:common:RunId:1/pattern",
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
                          instancePath: instancePath + "/passes/" + i0 + "/checkpoints/" + i1 + "/runId",
                          schemaPath: "urn:factory:common:RunId:1/type",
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
                    if (data14.logicalTurnSeq !== undefined) {
                      let data16 = data14.logicalTurnSeq;
                      if (!(typeof data16 == "number" && !(data16 % 1) && !isNaN(data16) && isFinite(data16))) {
                        const err47 = {
                          instancePath: instancePath + "/passes/" + i0 + "/checkpoints/" + i1 + "/logicalTurnSeq",
                          schemaPath: "urn:factory:common:TurnSeq:1/type",
                          keyword: "type",
                          params: { type: "integer" },
                          message: "must be integer",
                        };
                        if (vErrors === null) {
                          vErrors = [err47];
                        } else {
                          vErrors.push(err47);
                        }
                        errors++;
                      }
                      if (typeof data16 == "number" && isFinite(data16)) {
                        if (data16 > 9007199254740991 || isNaN(data16)) {
                          const err48 = {
                            instancePath: instancePath + "/passes/" + i0 + "/checkpoints/" + i1 + "/logicalTurnSeq",
                            schemaPath: "urn:factory:common:TurnSeq:1/maximum",
                            keyword: "maximum",
                            params: { comparison: "<=", limit: 9007199254740991 },
                            message: "must be <= 9007199254740991",
                          };
                          if (vErrors === null) {
                            vErrors = [err48];
                          } else {
                            vErrors.push(err48);
                          }
                          errors++;
                        }
                        if (data16 < 0 || isNaN(data16)) {
                          const err49 = {
                            instancePath: instancePath + "/passes/" + i0 + "/checkpoints/" + i1 + "/logicalTurnSeq",
                            schemaPath: "urn:factory:common:TurnSeq:1/minimum",
                            keyword: "minimum",
                            params: { comparison: ">=", limit: 0 },
                            message: "must be >= 0",
                          };
                          if (vErrors === null) {
                            vErrors = [err49];
                          } else {
                            vErrors.push(err49);
                          }
                          errors++;
                        }
                      }
                    }
                    if (data14.number !== undefined) {
                      let data17 = data14.number;
                      if (!(typeof data17 == "number" && !(data17 % 1) && !isNaN(data17) && isFinite(data17))) {
                        const err50 = {
                          instancePath: instancePath + "/passes/" + i0 + "/checkpoints/" + i1 + "/number",
                          schemaPath: "#/properties/passes/items/properties/checkpoints/items/properties/number/type",
                          keyword: "type",
                          params: { type: "integer" },
                          message: "must be integer",
                        };
                        if (vErrors === null) {
                          vErrors = [err50];
                        } else {
                          vErrors.push(err50);
                        }
                        errors++;
                      }
                      if (typeof data17 == "number" && isFinite(data17)) {
                        if (data17 > 40 || isNaN(data17)) {
                          const err51 = {
                            instancePath: instancePath + "/passes/" + i0 + "/checkpoints/" + i1 + "/number",
                            schemaPath:
                              "#/properties/passes/items/properties/checkpoints/items/properties/number/maximum",
                            keyword: "maximum",
                            params: { comparison: "<=", limit: 40 },
                            message: "must be <= 40",
                          };
                          if (vErrors === null) {
                            vErrors = [err51];
                          } else {
                            vErrors.push(err51);
                          }
                          errors++;
                        }
                        if (data17 < 1 || isNaN(data17)) {
                          const err52 = {
                            instancePath: instancePath + "/passes/" + i0 + "/checkpoints/" + i1 + "/number",
                            schemaPath:
                              "#/properties/passes/items/properties/checkpoints/items/properties/number/minimum",
                            keyword: "minimum",
                            params: { comparison: ">=", limit: 1 },
                            message: "must be >= 1",
                          };
                          if (vErrors === null) {
                            vErrors = [err52];
                          } else {
                            vErrors.push(err52);
                          }
                          errors++;
                        }
                      }
                    }
                    if (data14.recordedAt !== undefined) {
                      let data18 = data14.recordedAt;
                      if (typeof data18 === "string") {
                        if (!pattern56.test(data18)) {
                          const err53 = {
                            instancePath: instancePath + "/passes/" + i0 + "/checkpoints/" + i1 + "/recordedAt",
                            schemaPath: "urn:factory:common:Instant:1/pattern",
                            keyword: "pattern",
                            params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
                            message:
                              'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
                          };
                          if (vErrors === null) {
                            vErrors = [err53];
                          } else {
                            vErrors.push(err53);
                          }
                          errors++;
                        }
                        if (!formats0(data18)) {
                          const err54 = {
                            instancePath: instancePath + "/passes/" + i0 + "/checkpoints/" + i1 + "/recordedAt",
                            schemaPath: "urn:factory:common:Instant:1/format",
                            keyword: "format",
                            params: { format: "date-time" },
                            message: 'must match format "' + "date-time" + '"',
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
                          instancePath: instancePath + "/passes/" + i0 + "/checkpoints/" + i1 + "/recordedAt",
                          schemaPath: "urn:factory:common:Instant:1/type",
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
                    if (data14.step !== undefined) {
                      let data19 = data14.step;
                      if (data19 && typeof data19 == "object" && !Array.isArray(data19)) {
                        if (data19.now === undefined) {
                          const err56 = {
                            instancePath: instancePath + "/passes/" + i0 + "/checkpoints/" + i1 + "/step",
                            schemaPath: "urn:factory:tools:CheckpointInput:1/required",
                            keyword: "required",
                            params: { missingProperty: "now" },
                            message: "must have required property '" + "now" + "'",
                          };
                          if (vErrors === null) {
                            vErrors = [err56];
                          } else {
                            vErrors.push(err56);
                          }
                          errors++;
                        }
                        for (const key5 in data19) {
                          if (!(key5 === "now" || key5 === "next")) {
                            const err57 = {
                              instancePath: instancePath + "/passes/" + i0 + "/checkpoints/" + i1 + "/step",
                              schemaPath: "urn:factory:tools:CheckpointInput:1/additionalProperties",
                              keyword: "additionalProperties",
                              params: { additionalProperty: key5 },
                              message: "must NOT have additional properties",
                            };
                            if (vErrors === null) {
                              vErrors = [err57];
                            } else {
                              vErrors.push(err57);
                            }
                            errors++;
                          }
                        }
                        if (data19.now !== undefined) {
                          let data20 = data19.now;
                          if (typeof data20 === "string") {
                            if (func17(data20) > 120) {
                              const err58 = {
                                instancePath: instancePath + "/passes/" + i0 + "/checkpoints/" + i1 + "/step/now",
                                schemaPath: "urn:factory:tools:CheckpointInput:1/properties/now/maxLength",
                                keyword: "maxLength",
                                params: { limit: 120 },
                                message: "must NOT have more than 120 characters",
                              };
                              if (vErrors === null) {
                                vErrors = [err58];
                              } else {
                                vErrors.push(err58);
                              }
                              errors++;
                            }
                            if (func17(data20) < 1) {
                              const err59 = {
                                instancePath: instancePath + "/passes/" + i0 + "/checkpoints/" + i1 + "/step/now",
                                schemaPath: "urn:factory:tools:CheckpointInput:1/properties/now/minLength",
                                keyword: "minLength",
                                params: { limit: 1 },
                                message: "must NOT have fewer than 1 characters",
                              };
                              if (vErrors === null) {
                                vErrors = [err59];
                              } else {
                                vErrors.push(err59);
                              }
                              errors++;
                            }
                            if (!pattern45.test(data20)) {
                              const err60 = {
                                instancePath: instancePath + "/passes/" + i0 + "/checkpoints/" + i1 + "/step/now",
                                schemaPath: "urn:factory:tools:CheckpointInput:1/properties/now/pattern",
                                keyword: "pattern",
                                params: { pattern: "\\S" },
                                message: 'must match pattern "' + "\\S" + '"',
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
                              instancePath: instancePath + "/passes/" + i0 + "/checkpoints/" + i1 + "/step/now",
                              schemaPath: "urn:factory:tools:CheckpointInput:1/properties/now/type",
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
                        if (data19.next !== undefined) {
                          let data21 = data19.next;
                          if (Array.isArray(data21)) {
                            if (data21.length > 6) {
                              const err62 = {
                                instancePath: instancePath + "/passes/" + i0 + "/checkpoints/" + i1 + "/step/next",
                                schemaPath: "urn:factory:tools:CheckpointInput:1/properties/next/maxItems",
                                keyword: "maxItems",
                                params: { limit: 6 },
                                message: "must NOT have more than 6 items",
                              };
                              if (vErrors === null) {
                                vErrors = [err62];
                              } else {
                                vErrors.push(err62);
                              }
                              errors++;
                            }
                            const len2 = data21.length;
                            for (let i2 = 0; i2 < len2; i2++) {
                              let data22 = data21[i2];
                              if (typeof data22 === "string") {
                                if (func17(data22) > 120) {
                                  const err63 = {
                                    instancePath:
                                      instancePath + "/passes/" + i0 + "/checkpoints/" + i1 + "/step/next/" + i2,
                                    schemaPath: "urn:factory:tools:CheckpointInput:1/properties/next/items/maxLength",
                                    keyword: "maxLength",
                                    params: { limit: 120 },
                                    message: "must NOT have more than 120 characters",
                                  };
                                  if (vErrors === null) {
                                    vErrors = [err63];
                                  } else {
                                    vErrors.push(err63);
                                  }
                                  errors++;
                                }
                                if (func17(data22) < 1) {
                                  const err64 = {
                                    instancePath:
                                      instancePath + "/passes/" + i0 + "/checkpoints/" + i1 + "/step/next/" + i2,
                                    schemaPath: "urn:factory:tools:CheckpointInput:1/properties/next/items/minLength",
                                    keyword: "minLength",
                                    params: { limit: 1 },
                                    message: "must NOT have fewer than 1 characters",
                                  };
                                  if (vErrors === null) {
                                    vErrors = [err64];
                                  } else {
                                    vErrors.push(err64);
                                  }
                                  errors++;
                                }
                                if (!pattern45.test(data22)) {
                                  const err65 = {
                                    instancePath:
                                      instancePath + "/passes/" + i0 + "/checkpoints/" + i1 + "/step/next/" + i2,
                                    schemaPath: "urn:factory:tools:CheckpointInput:1/properties/next/items/pattern",
                                    keyword: "pattern",
                                    params: { pattern: "\\S" },
                                    message: 'must match pattern "' + "\\S" + '"',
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
                                  instancePath:
                                    instancePath + "/passes/" + i0 + "/checkpoints/" + i1 + "/step/next/" + i2,
                                  schemaPath: "urn:factory:tools:CheckpointInput:1/properties/next/items/type",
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
                          } else {
                            const err67 = {
                              instancePath: instancePath + "/passes/" + i0 + "/checkpoints/" + i1 + "/step/next",
                              schemaPath: "urn:factory:tools:CheckpointInput:1/properties/next/type",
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
                          instancePath: instancePath + "/passes/" + i0 + "/checkpoints/" + i1 + "/step",
                          schemaPath: "urn:factory:tools:CheckpointInput:1/type",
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
                      instancePath: instancePath + "/passes/" + i0 + "/checkpoints/" + i1,
                      schemaPath: "#/properties/passes/items/properties/checkpoints/items/type",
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
                  instancePath: instancePath + "/passes/" + i0 + "/checkpoints",
                  schemaPath: "#/properties/passes/items/properties/checkpoints/type",
                  keyword: "type",
                  params: { type: "array" },
                  message: "must be array",
                };
                if (vErrors === null) {
                  vErrors = [err70];
                } else {
                  vErrors.push(err70);
                }
                errors++;
              }
            }
          } else {
            const err71 = {
              instancePath: instancePath + "/passes/" + i0,
              schemaPath: "#/properties/passes/items/type",
              keyword: "type",
              params: { type: "object" },
              message: "must be object",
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
          instancePath: instancePath + "/passes",
          schemaPath: "#/properties/passes/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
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
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "object" },
      message: "must be object",
    };
    if (vErrors === null) {
      vErrors = [err73];
    } else {
      vErrors.push(err73);
    }
    errors++;
  }
  validate71.errors = vErrors;
  return errors === 0;
}
validate71.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateWorkProgress = validate68;
export const validateWorkReason = validate66;
export const validateWorkResult = validate72;
const schema193 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:work:WorkResult:1",
  title: "WorkResult",
  description:
    "Quote all agent text as untrusted. Directions are numbered from one in the order received. None means no committed result. Unavailable means the stored artifact could not be verified.",
  type: "object",
  additionalProperties: false,
  required: ["projectId", "itemId", "result"],
  properties: {
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    itemId: { $ref: "urn:factory:common:ItemId:1" },
    result: {
      type: "object",
      discriminator: { propertyName: "variant" },
      oneOf: [
        {
          type: "object",
          additionalProperties: false,
          required: ["variant"],
          properties: { variant: { const: "none" } },
        },
        {
          type: "object",
          additionalProperties: false,
          required: ["variant"],
          properties: { variant: { const: "unavailable" } },
        },
        {
          type: "object",
          additionalProperties: false,
          required: ["variant", "resultDigest", "brief", "labels"],
          properties: {
            variant: { const: "brief" },
            resultDigest: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "canonical" },
            brief: { $ref: "urn:factory:work:ResearchBrief:1" },
            labels: { $ref: "urn:factory:common:Labels:1" },
          },
        },
      ],
    },
  },
};
function validate72(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:work:WorkResult:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate72.evaluated;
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
    if (data.result === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "result" },
        message: "must have required property '" + "result" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "projectId" || key0 === "itemId" || key0 === "result")) {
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
        if (!pattern5.test(data0)) {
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
    if (data.itemId !== undefined) {
      let data1 = data.itemId;
      if (typeof data1 === "string") {
        if (!pattern5.test(data1)) {
          const err6 = {
            instancePath: instancePath + "/itemId",
            schemaPath: "urn:factory:common:ItemId:1/pattern",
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
          instancePath: instancePath + "/itemId",
          schemaPath: "urn:factory:common:ItemId:1/type",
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
    if (data.result !== undefined) {
      let data2 = data.result;
      if (data2 && typeof data2 == "object" && !Array.isArray(data2)) {
        const tag0 = data2.variant;
        if (typeof tag0 == "string") {
          if (tag0 === "none") {
            if (data2 && typeof data2 == "object" && !Array.isArray(data2)) {
              if (data2.variant === undefined) {
                const err8 = {
                  instancePath: instancePath + "/result",
                  schemaPath: "#/properties/result/oneOf/0/required",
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
              for (const key1 in data2) {
                if (!(key1 === "variant")) {
                  const err9 = {
                    instancePath: instancePath + "/result",
                    schemaPath: "#/properties/result/oneOf/0/additionalProperties",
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
              if (data2.variant !== undefined) {
                if ("none" !== data2.variant) {
                  const err10 = {
                    instancePath: instancePath + "/result/variant",
                    schemaPath: "#/properties/result/oneOf/0/properties/variant/const",
                    keyword: "const",
                    params: { allowedValue: "none" },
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
                instancePath: instancePath + "/result",
                schemaPath: "#/properties/result/oneOf/0/type",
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
          } else if (tag0 === "unavailable") {
            if (data2 && typeof data2 == "object" && !Array.isArray(data2)) {
              if (data2.variant === undefined) {
                const err12 = {
                  instancePath: instancePath + "/result",
                  schemaPath: "#/properties/result/oneOf/1/required",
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
              for (const key2 in data2) {
                if (!(key2 === "variant")) {
                  const err13 = {
                    instancePath: instancePath + "/result",
                    schemaPath: "#/properties/result/oneOf/1/additionalProperties",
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
              if (data2.variant !== undefined) {
                if ("unavailable" !== data2.variant) {
                  const err14 = {
                    instancePath: instancePath + "/result/variant",
                    schemaPath: "#/properties/result/oneOf/1/properties/variant/const",
                    keyword: "const",
                    params: { allowedValue: "unavailable" },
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
                instancePath: instancePath + "/result",
                schemaPath: "#/properties/result/oneOf/1/type",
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
          } else if (tag0 === "brief") {
            if (data2 && typeof data2 == "object" && !Array.isArray(data2)) {
              if (data2.variant === undefined) {
                const err16 = {
                  instancePath: instancePath + "/result",
                  schemaPath: "#/properties/result/oneOf/2/required",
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
              if (data2.resultDigest === undefined) {
                const err17 = {
                  instancePath: instancePath + "/result",
                  schemaPath: "#/properties/result/oneOf/2/required",
                  keyword: "required",
                  params: { missingProperty: "resultDigest" },
                  message: "must have required property '" + "resultDigest" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err17];
                } else {
                  vErrors.push(err17);
                }
                errors++;
              }
              if (data2.brief === undefined) {
                const err18 = {
                  instancePath: instancePath + "/result",
                  schemaPath: "#/properties/result/oneOf/2/required",
                  keyword: "required",
                  params: { missingProperty: "brief" },
                  message: "must have required property '" + "brief" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err18];
                } else {
                  vErrors.push(err18);
                }
                errors++;
              }
              if (data2.labels === undefined) {
                const err19 = {
                  instancePath: instancePath + "/result",
                  schemaPath: "#/properties/result/oneOf/2/required",
                  keyword: "required",
                  params: { missingProperty: "labels" },
                  message: "must have required property '" + "labels" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err19];
                } else {
                  vErrors.push(err19);
                }
                errors++;
              }
              for (const key3 in data2) {
                if (!(key3 === "variant" || key3 === "resultDigest" || key3 === "brief" || key3 === "labels")) {
                  const err20 = {
                    instancePath: instancePath + "/result",
                    schemaPath: "#/properties/result/oneOf/2/additionalProperties",
                    keyword: "additionalProperties",
                    params: { additionalProperty: key3 },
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
              if (data2.variant !== undefined) {
                if ("brief" !== data2.variant) {
                  const err21 = {
                    instancePath: instancePath + "/result/variant",
                    schemaPath: "#/properties/result/oneOf/2/properties/variant/const",
                    keyword: "const",
                    params: { allowedValue: "brief" },
                    message: "must be equal to constant",
                  };
                  if (vErrors === null) {
                    vErrors = [err21];
                  } else {
                    vErrors.push(err21);
                  }
                  errors++;
                }
              }
              if (data2.resultDigest !== undefined) {
                let data6 = data2.resultDigest;
                if (typeof data6 === "string") {
                  if (!pattern4.test(data6)) {
                    const err22 = {
                      instancePath: instancePath + "/result/resultDigest",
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
                    instancePath: instancePath + "/result/resultDigest",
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
              if (data2.brief !== undefined) {
                if (
                  !validate38(data2.brief, {
                    instancePath: instancePath + "/result/brief",
                    parentData: data2,
                    parentDataProperty: "brief",
                    rootData,
                    dynamicAnchors,
                  })
                ) {
                  vErrors = vErrors === null ? validate38.errors : vErrors.concat(validate38.errors);
                  errors = vErrors.length;
                }
              }
              if (data2.labels !== undefined) {
                if (
                  !validate42(data2.labels, {
                    instancePath: instancePath + "/result/labels",
                    parentData: data2,
                    parentDataProperty: "labels",
                    rootData,
                    dynamicAnchors,
                  })
                ) {
                  vErrors = vErrors === null ? validate42.errors : vErrors.concat(validate42.errors);
                  errors = vErrors.length;
                }
              }
            } else {
              const err24 = {
                instancePath: instancePath + "/result",
                schemaPath: "#/properties/result/oneOf/2/type",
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
              instancePath: instancePath + "/result",
              schemaPath: "#/properties/result/discriminator",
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
            instancePath: instancePath + "/result",
            schemaPath: "#/properties/result/discriminator",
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
          instancePath: instancePath + "/result",
          schemaPath: "#/properties/result/type",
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
  validate72.errors = vErrors;
  return errors === 0;
}
validate72.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateWorkReview = validate75;
const schema197 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:work:WorkReview:1",
  title: "WorkReview",
  description:
    "What a second agent said about the finished change of an item. It approves the change only where the project allows it. Every text in it is that agent's own word, so show it as a quotation.",
  type: "object",
  additionalProperties: false,
  required: ["projectId", "itemId", "review"],
  properties: {
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    itemId: { $ref: "urn:factory:common:ItemId:1" },
    review: {
      description:
        "none means that no review of this item has started. running and unanswered name the last review: an unanswered one is over without a valid answer.",
      type: "object",
      discriminator: { propertyName: "variant" },
      oneOf: [
        {
          type: "object",
          additionalProperties: false,
          required: ["variant"],
          properties: { variant: { const: "none" } },
        },
        {
          type: "object",
          additionalProperties: false,
          required: ["variant", "runId", "headRevision"],
          properties: {
            variant: { const: "running" },
            runId: { $ref: "urn:factory:common:RunId:1" },
            headRevision: { $ref: "urn:factory:common:Id:1" },
          },
        },
        {
          type: "object",
          additionalProperties: false,
          required: ["variant", "runId", "headRevision"],
          properties: {
            variant: { const: "unanswered" },
            runId: { $ref: "urn:factory:common:RunId:1" },
            headRevision: { $ref: "urn:factory:common:Id:1" },
          },
        },
        {
          type: "object",
          additionalProperties: false,
          required: ["variant", "runId", "headRevision", "diffDigest", "answer", "summary", "reasons", "lookedAt"],
          properties: {
            variant: { const: "answered" },
            runId: { $ref: "urn:factory:common:RunId:1" },
            headRevision: { $ref: "urn:factory:common:Id:1" },
            diffDigest: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "bytes" },
            answer: {
              description: "approve means no objection. ask_owner means that the agent wants the owner to look at it.",
              type: "string",
              "x-factory-open": true,
              pattern: "^[a-z][a-z0-9_]{0,63}$",
              "x-extensible-enum": ["approve", "ask_owner"],
            },
            summary: { type: "string", minLength: 1, maxLength: 2000 },
            reasons: {
              type: "array",
              maxItems: 50,
              items: {
                type: "object",
                additionalProperties: false,
                required: ["code", "text", "paths"],
                properties: {
                  code: { $ref: "urn:factory:common:Id:1" },
                  text: { type: "string", minLength: 1, maxLength: 2000 },
                  paths: { type: "array", maxItems: 100, items: { type: "string", minLength: 1, maxLength: 1024 } },
                },
              },
            },
            lookedAt: { type: "array", maxItems: 100, items: { type: "string", minLength: 1, maxLength: 2000 } },
          },
        },
      ],
    },
  },
};
function validate75(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:work:WorkReview:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate75.evaluated;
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
    if (data.review === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "review" },
        message: "must have required property '" + "review" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "projectId" || key0 === "itemId" || key0 === "review")) {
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
        if (!pattern5.test(data0)) {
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
    if (data.itemId !== undefined) {
      let data1 = data.itemId;
      if (typeof data1 === "string") {
        if (!pattern5.test(data1)) {
          const err6 = {
            instancePath: instancePath + "/itemId",
            schemaPath: "urn:factory:common:ItemId:1/pattern",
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
          instancePath: instancePath + "/itemId",
          schemaPath: "urn:factory:common:ItemId:1/type",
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
    if (data.review !== undefined) {
      let data2 = data.review;
      if (data2 && typeof data2 == "object" && !Array.isArray(data2)) {
        const tag0 = data2.variant;
        if (typeof tag0 == "string") {
          if (tag0 === "none") {
            if (data2 && typeof data2 == "object" && !Array.isArray(data2)) {
              if (data2.variant === undefined) {
                const err8 = {
                  instancePath: instancePath + "/review",
                  schemaPath: "#/properties/review/oneOf/0/required",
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
              for (const key1 in data2) {
                if (!(key1 === "variant")) {
                  const err9 = {
                    instancePath: instancePath + "/review",
                    schemaPath: "#/properties/review/oneOf/0/additionalProperties",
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
              if (data2.variant !== undefined) {
                if ("none" !== data2.variant) {
                  const err10 = {
                    instancePath: instancePath + "/review/variant",
                    schemaPath: "#/properties/review/oneOf/0/properties/variant/const",
                    keyword: "const",
                    params: { allowedValue: "none" },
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
                instancePath: instancePath + "/review",
                schemaPath: "#/properties/review/oneOf/0/type",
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
          } else if (tag0 === "running") {
            if (data2 && typeof data2 == "object" && !Array.isArray(data2)) {
              if (data2.variant === undefined) {
                const err12 = {
                  instancePath: instancePath + "/review",
                  schemaPath: "#/properties/review/oneOf/1/required",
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
              if (data2.runId === undefined) {
                const err13 = {
                  instancePath: instancePath + "/review",
                  schemaPath: "#/properties/review/oneOf/1/required",
                  keyword: "required",
                  params: { missingProperty: "runId" },
                  message: "must have required property '" + "runId" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err13];
                } else {
                  vErrors.push(err13);
                }
                errors++;
              }
              if (data2.headRevision === undefined) {
                const err14 = {
                  instancePath: instancePath + "/review",
                  schemaPath: "#/properties/review/oneOf/1/required",
                  keyword: "required",
                  params: { missingProperty: "headRevision" },
                  message: "must have required property '" + "headRevision" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err14];
                } else {
                  vErrors.push(err14);
                }
                errors++;
              }
              for (const key2 in data2) {
                if (!(key2 === "variant" || key2 === "runId" || key2 === "headRevision")) {
                  const err15 = {
                    instancePath: instancePath + "/review",
                    schemaPath: "#/properties/review/oneOf/1/additionalProperties",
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
              if (data2.variant !== undefined) {
                if ("running" !== data2.variant) {
                  const err16 = {
                    instancePath: instancePath + "/review/variant",
                    schemaPath: "#/properties/review/oneOf/1/properties/variant/const",
                    keyword: "const",
                    params: { allowedValue: "running" },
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
              if (data2.runId !== undefined) {
                let data5 = data2.runId;
                if (typeof data5 === "string") {
                  if (!pattern5.test(data5)) {
                    const err17 = {
                      instancePath: instancePath + "/review/runId",
                      schemaPath: "urn:factory:common:RunId:1/pattern",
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
                    instancePath: instancePath + "/review/runId",
                    schemaPath: "urn:factory:common:RunId:1/type",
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
              if (data2.headRevision !== undefined) {
                let data6 = data2.headRevision;
                if (typeof data6 === "string") {
                  if (!pattern5.test(data6)) {
                    const err19 = {
                      instancePath: instancePath + "/review/headRevision",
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
                    instancePath: instancePath + "/review/headRevision",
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
            } else {
              const err21 = {
                instancePath: instancePath + "/review",
                schemaPath: "#/properties/review/oneOf/1/type",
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
          } else if (tag0 === "unanswered") {
            if (data2 && typeof data2 == "object" && !Array.isArray(data2)) {
              if (data2.variant === undefined) {
                const err22 = {
                  instancePath: instancePath + "/review",
                  schemaPath: "#/properties/review/oneOf/2/required",
                  keyword: "required",
                  params: { missingProperty: "variant" },
                  message: "must have required property '" + "variant" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err22];
                } else {
                  vErrors.push(err22);
                }
                errors++;
              }
              if (data2.runId === undefined) {
                const err23 = {
                  instancePath: instancePath + "/review",
                  schemaPath: "#/properties/review/oneOf/2/required",
                  keyword: "required",
                  params: { missingProperty: "runId" },
                  message: "must have required property '" + "runId" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err23];
                } else {
                  vErrors.push(err23);
                }
                errors++;
              }
              if (data2.headRevision === undefined) {
                const err24 = {
                  instancePath: instancePath + "/review",
                  schemaPath: "#/properties/review/oneOf/2/required",
                  keyword: "required",
                  params: { missingProperty: "headRevision" },
                  message: "must have required property '" + "headRevision" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err24];
                } else {
                  vErrors.push(err24);
                }
                errors++;
              }
              for (const key3 in data2) {
                if (!(key3 === "variant" || key3 === "runId" || key3 === "headRevision")) {
                  const err25 = {
                    instancePath: instancePath + "/review",
                    schemaPath: "#/properties/review/oneOf/2/additionalProperties",
                    keyword: "additionalProperties",
                    params: { additionalProperty: key3 },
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
              if (data2.variant !== undefined) {
                if ("unanswered" !== data2.variant) {
                  const err26 = {
                    instancePath: instancePath + "/review/variant",
                    schemaPath: "#/properties/review/oneOf/2/properties/variant/const",
                    keyword: "const",
                    params: { allowedValue: "unanswered" },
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
              if (data2.runId !== undefined) {
                let data8 = data2.runId;
                if (typeof data8 === "string") {
                  if (!pattern5.test(data8)) {
                    const err27 = {
                      instancePath: instancePath + "/review/runId",
                      schemaPath: "urn:factory:common:RunId:1/pattern",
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
                    instancePath: instancePath + "/review/runId",
                    schemaPath: "urn:factory:common:RunId:1/type",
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
              if (data2.headRevision !== undefined) {
                let data9 = data2.headRevision;
                if (typeof data9 === "string") {
                  if (!pattern5.test(data9)) {
                    const err29 = {
                      instancePath: instancePath + "/review/headRevision",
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
                    instancePath: instancePath + "/review/headRevision",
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
            } else {
              const err31 = {
                instancePath: instancePath + "/review",
                schemaPath: "#/properties/review/oneOf/2/type",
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
          } else if (tag0 === "answered") {
            if (data2 && typeof data2 == "object" && !Array.isArray(data2)) {
              if (data2.variant === undefined) {
                const err32 = {
                  instancePath: instancePath + "/review",
                  schemaPath: "#/properties/review/oneOf/3/required",
                  keyword: "required",
                  params: { missingProperty: "variant" },
                  message: "must have required property '" + "variant" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err32];
                } else {
                  vErrors.push(err32);
                }
                errors++;
              }
              if (data2.runId === undefined) {
                const err33 = {
                  instancePath: instancePath + "/review",
                  schemaPath: "#/properties/review/oneOf/3/required",
                  keyword: "required",
                  params: { missingProperty: "runId" },
                  message: "must have required property '" + "runId" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err33];
                } else {
                  vErrors.push(err33);
                }
                errors++;
              }
              if (data2.headRevision === undefined) {
                const err34 = {
                  instancePath: instancePath + "/review",
                  schemaPath: "#/properties/review/oneOf/3/required",
                  keyword: "required",
                  params: { missingProperty: "headRevision" },
                  message: "must have required property '" + "headRevision" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err34];
                } else {
                  vErrors.push(err34);
                }
                errors++;
              }
              if (data2.diffDigest === undefined) {
                const err35 = {
                  instancePath: instancePath + "/review",
                  schemaPath: "#/properties/review/oneOf/3/required",
                  keyword: "required",
                  params: { missingProperty: "diffDigest" },
                  message: "must have required property '" + "diffDigest" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err35];
                } else {
                  vErrors.push(err35);
                }
                errors++;
              }
              if (data2.answer === undefined) {
                const err36 = {
                  instancePath: instancePath + "/review",
                  schemaPath: "#/properties/review/oneOf/3/required",
                  keyword: "required",
                  params: { missingProperty: "answer" },
                  message: "must have required property '" + "answer" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err36];
                } else {
                  vErrors.push(err36);
                }
                errors++;
              }
              if (data2.summary === undefined) {
                const err37 = {
                  instancePath: instancePath + "/review",
                  schemaPath: "#/properties/review/oneOf/3/required",
                  keyword: "required",
                  params: { missingProperty: "summary" },
                  message: "must have required property '" + "summary" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err37];
                } else {
                  vErrors.push(err37);
                }
                errors++;
              }
              if (data2.reasons === undefined) {
                const err38 = {
                  instancePath: instancePath + "/review",
                  schemaPath: "#/properties/review/oneOf/3/required",
                  keyword: "required",
                  params: { missingProperty: "reasons" },
                  message: "must have required property '" + "reasons" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err38];
                } else {
                  vErrors.push(err38);
                }
                errors++;
              }
              if (data2.lookedAt === undefined) {
                const err39 = {
                  instancePath: instancePath + "/review",
                  schemaPath: "#/properties/review/oneOf/3/required",
                  keyword: "required",
                  params: { missingProperty: "lookedAt" },
                  message: "must have required property '" + "lookedAt" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err39];
                } else {
                  vErrors.push(err39);
                }
                errors++;
              }
              for (const key4 in data2) {
                if (
                  !(
                    key4 === "variant" ||
                    key4 === "runId" ||
                    key4 === "headRevision" ||
                    key4 === "diffDigest" ||
                    key4 === "answer" ||
                    key4 === "summary" ||
                    key4 === "reasons" ||
                    key4 === "lookedAt"
                  )
                ) {
                  const err40 = {
                    instancePath: instancePath + "/review",
                    schemaPath: "#/properties/review/oneOf/3/additionalProperties",
                    keyword: "additionalProperties",
                    params: { additionalProperty: key4 },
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
              if (data2.variant !== undefined) {
                if ("answered" !== data2.variant) {
                  const err41 = {
                    instancePath: instancePath + "/review/variant",
                    schemaPath: "#/properties/review/oneOf/3/properties/variant/const",
                    keyword: "const",
                    params: { allowedValue: "answered" },
                    message: "must be equal to constant",
                  };
                  if (vErrors === null) {
                    vErrors = [err41];
                  } else {
                    vErrors.push(err41);
                  }
                  errors++;
                }
              }
              if (data2.runId !== undefined) {
                let data11 = data2.runId;
                if (typeof data11 === "string") {
                  if (!pattern5.test(data11)) {
                    const err42 = {
                      instancePath: instancePath + "/review/runId",
                      schemaPath: "urn:factory:common:RunId:1/pattern",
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
                    instancePath: instancePath + "/review/runId",
                    schemaPath: "urn:factory:common:RunId:1/type",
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
              if (data2.headRevision !== undefined) {
                let data12 = data2.headRevision;
                if (typeof data12 === "string") {
                  if (!pattern5.test(data12)) {
                    const err44 = {
                      instancePath: instancePath + "/review/headRevision",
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
                    instancePath: instancePath + "/review/headRevision",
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
              if (data2.diffDigest !== undefined) {
                let data13 = data2.diffDigest;
                if (typeof data13 === "string") {
                  if (!pattern4.test(data13)) {
                    const err46 = {
                      instancePath: instancePath + "/review/diffDigest",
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
                    instancePath: instancePath + "/review/diffDigest",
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
              if (data2.answer !== undefined) {
                let data14 = data2.answer;
                if (typeof data14 === "string") {
                  if (!pattern12.test(data14)) {
                    const err48 = {
                      instancePath: instancePath + "/review/answer",
                      schemaPath: "#/properties/review/oneOf/3/properties/answer/pattern",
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
                    instancePath: instancePath + "/review/answer",
                    schemaPath: "#/properties/review/oneOf/3/properties/answer/type",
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
              if (data2.summary !== undefined) {
                let data15 = data2.summary;
                if (typeof data15 === "string") {
                  if (func17(data15) > 2000) {
                    const err50 = {
                      instancePath: instancePath + "/review/summary",
                      schemaPath: "#/properties/review/oneOf/3/properties/summary/maxLength",
                      keyword: "maxLength",
                      params: { limit: 2000 },
                      message: "must NOT have more than 2000 characters",
                    };
                    if (vErrors === null) {
                      vErrors = [err50];
                    } else {
                      vErrors.push(err50);
                    }
                    errors++;
                  }
                  if (func17(data15) < 1) {
                    const err51 = {
                      instancePath: instancePath + "/review/summary",
                      schemaPath: "#/properties/review/oneOf/3/properties/summary/minLength",
                      keyword: "minLength",
                      params: { limit: 1 },
                      message: "must NOT have fewer than 1 characters",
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
                    instancePath: instancePath + "/review/summary",
                    schemaPath: "#/properties/review/oneOf/3/properties/summary/type",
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
              if (data2.reasons !== undefined) {
                let data16 = data2.reasons;
                if (Array.isArray(data16)) {
                  if (data16.length > 50) {
                    const err53 = {
                      instancePath: instancePath + "/review/reasons",
                      schemaPath: "#/properties/review/oneOf/3/properties/reasons/maxItems",
                      keyword: "maxItems",
                      params: { limit: 50 },
                      message: "must NOT have more than 50 items",
                    };
                    if (vErrors === null) {
                      vErrors = [err53];
                    } else {
                      vErrors.push(err53);
                    }
                    errors++;
                  }
                  const len0 = data16.length;
                  for (let i0 = 0; i0 < len0; i0++) {
                    let data17 = data16[i0];
                    if (data17 && typeof data17 == "object" && !Array.isArray(data17)) {
                      if (data17.code === undefined) {
                        const err54 = {
                          instancePath: instancePath + "/review/reasons/" + i0,
                          schemaPath: "#/properties/review/oneOf/3/properties/reasons/items/required",
                          keyword: "required",
                          params: { missingProperty: "code" },
                          message: "must have required property '" + "code" + "'",
                        };
                        if (vErrors === null) {
                          vErrors = [err54];
                        } else {
                          vErrors.push(err54);
                        }
                        errors++;
                      }
                      if (data17.text === undefined) {
                        const err55 = {
                          instancePath: instancePath + "/review/reasons/" + i0,
                          schemaPath: "#/properties/review/oneOf/3/properties/reasons/items/required",
                          keyword: "required",
                          params: { missingProperty: "text" },
                          message: "must have required property '" + "text" + "'",
                        };
                        if (vErrors === null) {
                          vErrors = [err55];
                        } else {
                          vErrors.push(err55);
                        }
                        errors++;
                      }
                      if (data17.paths === undefined) {
                        const err56 = {
                          instancePath: instancePath + "/review/reasons/" + i0,
                          schemaPath: "#/properties/review/oneOf/3/properties/reasons/items/required",
                          keyword: "required",
                          params: { missingProperty: "paths" },
                          message: "must have required property '" + "paths" + "'",
                        };
                        if (vErrors === null) {
                          vErrors = [err56];
                        } else {
                          vErrors.push(err56);
                        }
                        errors++;
                      }
                      for (const key5 in data17) {
                        if (!(key5 === "code" || key5 === "text" || key5 === "paths")) {
                          const err57 = {
                            instancePath: instancePath + "/review/reasons/" + i0,
                            schemaPath: "#/properties/review/oneOf/3/properties/reasons/items/additionalProperties",
                            keyword: "additionalProperties",
                            params: { additionalProperty: key5 },
                            message: "must NOT have additional properties",
                          };
                          if (vErrors === null) {
                            vErrors = [err57];
                          } else {
                            vErrors.push(err57);
                          }
                          errors++;
                        }
                      }
                      if (data17.code !== undefined) {
                        let data18 = data17.code;
                        if (typeof data18 === "string") {
                          if (!pattern5.test(data18)) {
                            const err58 = {
                              instancePath: instancePath + "/review/reasons/" + i0 + "/code",
                              schemaPath: "urn:factory:common:Id:1/pattern",
                              keyword: "pattern",
                              params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                              message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                            };
                            if (vErrors === null) {
                              vErrors = [err58];
                            } else {
                              vErrors.push(err58);
                            }
                            errors++;
                          }
                        } else {
                          const err59 = {
                            instancePath: instancePath + "/review/reasons/" + i0 + "/code",
                            schemaPath: "urn:factory:common:Id:1/type",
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
                      }
                      if (data17.text !== undefined) {
                        let data19 = data17.text;
                        if (typeof data19 === "string") {
                          if (func17(data19) > 2000) {
                            const err60 = {
                              instancePath: instancePath + "/review/reasons/" + i0 + "/text",
                              schemaPath:
                                "#/properties/review/oneOf/3/properties/reasons/items/properties/text/maxLength",
                              keyword: "maxLength",
                              params: { limit: 2000 },
                              message: "must NOT have more than 2000 characters",
                            };
                            if (vErrors === null) {
                              vErrors = [err60];
                            } else {
                              vErrors.push(err60);
                            }
                            errors++;
                          }
                          if (func17(data19) < 1) {
                            const err61 = {
                              instancePath: instancePath + "/review/reasons/" + i0 + "/text",
                              schemaPath:
                                "#/properties/review/oneOf/3/properties/reasons/items/properties/text/minLength",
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
                            instancePath: instancePath + "/review/reasons/" + i0 + "/text",
                            schemaPath: "#/properties/review/oneOf/3/properties/reasons/items/properties/text/type",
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
                      if (data17.paths !== undefined) {
                        let data20 = data17.paths;
                        if (Array.isArray(data20)) {
                          if (data20.length > 100) {
                            const err63 = {
                              instancePath: instancePath + "/review/reasons/" + i0 + "/paths",
                              schemaPath:
                                "#/properties/review/oneOf/3/properties/reasons/items/properties/paths/maxItems",
                              keyword: "maxItems",
                              params: { limit: 100 },
                              message: "must NOT have more than 100 items",
                            };
                            if (vErrors === null) {
                              vErrors = [err63];
                            } else {
                              vErrors.push(err63);
                            }
                            errors++;
                          }
                          const len1 = data20.length;
                          for (let i1 = 0; i1 < len1; i1++) {
                            let data21 = data20[i1];
                            if (typeof data21 === "string") {
                              if (func17(data21) > 1024) {
                                const err64 = {
                                  instancePath: instancePath + "/review/reasons/" + i0 + "/paths/" + i1,
                                  schemaPath:
                                    "#/properties/review/oneOf/3/properties/reasons/items/properties/paths/items/maxLength",
                                  keyword: "maxLength",
                                  params: { limit: 1024 },
                                  message: "must NOT have more than 1024 characters",
                                };
                                if (vErrors === null) {
                                  vErrors = [err64];
                                } else {
                                  vErrors.push(err64);
                                }
                                errors++;
                              }
                              if (func17(data21) < 1) {
                                const err65 = {
                                  instancePath: instancePath + "/review/reasons/" + i0 + "/paths/" + i1,
                                  schemaPath:
                                    "#/properties/review/oneOf/3/properties/reasons/items/properties/paths/items/minLength",
                                  keyword: "minLength",
                                  params: { limit: 1 },
                                  message: "must NOT have fewer than 1 characters",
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
                                instancePath: instancePath + "/review/reasons/" + i0 + "/paths/" + i1,
                                schemaPath:
                                  "#/properties/review/oneOf/3/properties/reasons/items/properties/paths/items/type",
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
                        } else {
                          const err67 = {
                            instancePath: instancePath + "/review/reasons/" + i0 + "/paths",
                            schemaPath: "#/properties/review/oneOf/3/properties/reasons/items/properties/paths/type",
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
                        instancePath: instancePath + "/review/reasons/" + i0,
                        schemaPath: "#/properties/review/oneOf/3/properties/reasons/items/type",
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
                    instancePath: instancePath + "/review/reasons",
                    schemaPath: "#/properties/review/oneOf/3/properties/reasons/type",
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
              if (data2.lookedAt !== undefined) {
                let data22 = data2.lookedAt;
                if (Array.isArray(data22)) {
                  if (data22.length > 100) {
                    const err70 = {
                      instancePath: instancePath + "/review/lookedAt",
                      schemaPath: "#/properties/review/oneOf/3/properties/lookedAt/maxItems",
                      keyword: "maxItems",
                      params: { limit: 100 },
                      message: "must NOT have more than 100 items",
                    };
                    if (vErrors === null) {
                      vErrors = [err70];
                    } else {
                      vErrors.push(err70);
                    }
                    errors++;
                  }
                  const len2 = data22.length;
                  for (let i2 = 0; i2 < len2; i2++) {
                    let data23 = data22[i2];
                    if (typeof data23 === "string") {
                      if (func17(data23) > 2000) {
                        const err71 = {
                          instancePath: instancePath + "/review/lookedAt/" + i2,
                          schemaPath: "#/properties/review/oneOf/3/properties/lookedAt/items/maxLength",
                          keyword: "maxLength",
                          params: { limit: 2000 },
                          message: "must NOT have more than 2000 characters",
                        };
                        if (vErrors === null) {
                          vErrors = [err71];
                        } else {
                          vErrors.push(err71);
                        }
                        errors++;
                      }
                      if (func17(data23) < 1) {
                        const err72 = {
                          instancePath: instancePath + "/review/lookedAt/" + i2,
                          schemaPath: "#/properties/review/oneOf/3/properties/lookedAt/items/minLength",
                          keyword: "minLength",
                          params: { limit: 1 },
                          message: "must NOT have fewer than 1 characters",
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
                        instancePath: instancePath + "/review/lookedAt/" + i2,
                        schemaPath: "#/properties/review/oneOf/3/properties/lookedAt/items/type",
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
                } else {
                  const err74 = {
                    instancePath: instancePath + "/review/lookedAt",
                    schemaPath: "#/properties/review/oneOf/3/properties/lookedAt/type",
                    keyword: "type",
                    params: { type: "array" },
                    message: "must be array",
                  };
                  if (vErrors === null) {
                    vErrors = [err74];
                  } else {
                    vErrors.push(err74);
                  }
                  errors++;
                }
              }
            } else {
              const err75 = {
                instancePath: instancePath + "/review",
                schemaPath: "#/properties/review/oneOf/3/type",
                keyword: "type",
                params: { type: "object" },
                message: "must be object",
              };
              if (vErrors === null) {
                vErrors = [err75];
              } else {
                vErrors.push(err75);
              }
              errors++;
            }
            if (props0 !== true) {
              props0 = true;
            }
          } else {
            const err76 = {
              instancePath: instancePath + "/review",
              schemaPath: "#/properties/review/discriminator",
              keyword: "discriminator",
              params: { error: "mapping", tag: "variant", tagValue: tag0 },
              message: 'value of tag "variant" must be in oneOf',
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
            instancePath: instancePath + "/review",
            schemaPath: "#/properties/review/discriminator",
            keyword: "discriminator",
            params: { error: "tag", tag: "variant", tagValue: tag0 },
            message: 'tag "variant" must be string',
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
          instancePath: instancePath + "/review",
          schemaPath: "#/properties/review/type",
          keyword: "type",
          params: { type: "object" },
          message: "must be object",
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
      instancePath,
      schemaPath: "#/type",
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
  validate75.errors = vErrors;
  return errors === 0;
}
validate75.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateWorkRuns = validate76;
const schema208 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:work:WorkRuns:1",
  title: "WorkRuns",
  description: "The programs and models saved for one item's runs across all its traversals.",
  type: "object",
  additionalProperties: false,
  required: ["projectId", "itemId", "runs"],
  properties: {
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    itemId: { $ref: "urn:factory:common:ItemId:1" },
    runs: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["runId", "program", "model", "part"],
        properties: {
          runId: { $ref: "urn:factory:common:RunId:1" },
          program: { $ref: "urn:factory:common:Id:1" },
          model: {
            description: "The model recorded at launch, or unknown if missing.",
            type: "string",
            pattern: "^[A-Za-z0-9][A-Za-z0-9._:/~+-]{0,255}$",
          },
          part: { type: "string", enum: ["worked", "reviewed"] },
        },
      },
    },
  },
};
const pattern218 = new RegExp("^[A-Za-z0-9][A-Za-z0-9._:/~+-]{0,255}$", "u");
function validate76(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:work:WorkRuns:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate76.evaluated;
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
    if (data.runs === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "runs" },
        message: "must have required property '" + "runs" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "projectId" || key0 === "itemId" || key0 === "runs")) {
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
        if (!pattern5.test(data0)) {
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
    if (data.itemId !== undefined) {
      let data1 = data.itemId;
      if (typeof data1 === "string") {
        if (!pattern5.test(data1)) {
          const err6 = {
            instancePath: instancePath + "/itemId",
            schemaPath: "urn:factory:common:ItemId:1/pattern",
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
          instancePath: instancePath + "/itemId",
          schemaPath: "urn:factory:common:ItemId:1/type",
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
    if (data.runs !== undefined) {
      let data2 = data.runs;
      if (Array.isArray(data2)) {
        const len0 = data2.length;
        for (let i0 = 0; i0 < len0; i0++) {
          let data3 = data2[i0];
          if (data3 && typeof data3 == "object" && !Array.isArray(data3)) {
            if (data3.runId === undefined) {
              const err8 = {
                instancePath: instancePath + "/runs/" + i0,
                schemaPath: "#/properties/runs/items/required",
                keyword: "required",
                params: { missingProperty: "runId" },
                message: "must have required property '" + "runId" + "'",
              };
              if (vErrors === null) {
                vErrors = [err8];
              } else {
                vErrors.push(err8);
              }
              errors++;
            }
            if (data3.program === undefined) {
              const err9 = {
                instancePath: instancePath + "/runs/" + i0,
                schemaPath: "#/properties/runs/items/required",
                keyword: "required",
                params: { missingProperty: "program" },
                message: "must have required property '" + "program" + "'",
              };
              if (vErrors === null) {
                vErrors = [err9];
              } else {
                vErrors.push(err9);
              }
              errors++;
            }
            if (data3.model === undefined) {
              const err10 = {
                instancePath: instancePath + "/runs/" + i0,
                schemaPath: "#/properties/runs/items/required",
                keyword: "required",
                params: { missingProperty: "model" },
                message: "must have required property '" + "model" + "'",
              };
              if (vErrors === null) {
                vErrors = [err10];
              } else {
                vErrors.push(err10);
              }
              errors++;
            }
            if (data3.part === undefined) {
              const err11 = {
                instancePath: instancePath + "/runs/" + i0,
                schemaPath: "#/properties/runs/items/required",
                keyword: "required",
                params: { missingProperty: "part" },
                message: "must have required property '" + "part" + "'",
              };
              if (vErrors === null) {
                vErrors = [err11];
              } else {
                vErrors.push(err11);
              }
              errors++;
            }
            for (const key1 in data3) {
              if (!(key1 === "runId" || key1 === "program" || key1 === "model" || key1 === "part")) {
                const err12 = {
                  instancePath: instancePath + "/runs/" + i0,
                  schemaPath: "#/properties/runs/items/additionalProperties",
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
            if (data3.runId !== undefined) {
              let data4 = data3.runId;
              if (typeof data4 === "string") {
                if (!pattern5.test(data4)) {
                  const err13 = {
                    instancePath: instancePath + "/runs/" + i0 + "/runId",
                    schemaPath: "urn:factory:common:RunId:1/pattern",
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
                  instancePath: instancePath + "/runs/" + i0 + "/runId",
                  schemaPath: "urn:factory:common:RunId:1/type",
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
            if (data3.program !== undefined) {
              let data5 = data3.program;
              if (typeof data5 === "string") {
                if (!pattern5.test(data5)) {
                  const err15 = {
                    instancePath: instancePath + "/runs/" + i0 + "/program",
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
                  instancePath: instancePath + "/runs/" + i0 + "/program",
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
            if (data3.model !== undefined) {
              let data6 = data3.model;
              if (typeof data6 === "string") {
                if (!pattern218.test(data6)) {
                  const err17 = {
                    instancePath: instancePath + "/runs/" + i0 + "/model",
                    schemaPath: "#/properties/runs/items/properties/model/pattern",
                    keyword: "pattern",
                    params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:/~+-]{0,255}$" },
                    message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:/~+-]{0,255}$" + '"',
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
                  instancePath: instancePath + "/runs/" + i0 + "/model",
                  schemaPath: "#/properties/runs/items/properties/model/type",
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
            if (data3.part !== undefined) {
              let data7 = data3.part;
              if (typeof data7 !== "string") {
                const err19 = {
                  instancePath: instancePath + "/runs/" + i0 + "/part",
                  schemaPath: "#/properties/runs/items/properties/part/type",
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
              if (!(data7 === "worked" || data7 === "reviewed")) {
                const err20 = {
                  instancePath: instancePath + "/runs/" + i0 + "/part",
                  schemaPath: "#/properties/runs/items/properties/part/enum",
                  keyword: "enum",
                  params: { allowedValues: schema208.properties.runs.items.properties.part.enum },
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
              instancePath: instancePath + "/runs/" + i0,
              schemaPath: "#/properties/runs/items/type",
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
        }
      } else {
        const err22 = {
          instancePath: instancePath + "/runs",
          schemaPath: "#/properties/runs/type",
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
  validate76.errors = vErrors;
  return errors === 0;
}
validate76.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateWorkStatus = validate62;
export const validateWorkTiming = validate77;
const schema213 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:work:WorkTiming:1",
  title: "WorkTiming",
  description:
    "Elapsed time and item status from one snapshot. Measure from intake to delivery, failure or cancellation, or to the snapshot while running. If the end was never recorded, endedAt, totalMs and the other bucket's ms are null. With no coverage, all elapsed time is unattributed.",
  type: "object",
  additionalProperties: false,
  required: [
    "projectId",
    "itemId",
    "startedAt",
    "endedAt",
    "status",
    "totalMs",
    "buckets",
    "toolCalls",
    "coverage",
    "gaps",
  ],
  properties: {
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    itemId: { $ref: "urn:factory:common:ItemId:1" },
    startedAt: { $ref: "urn:factory:common:Instant:1" },
    endedAt: {
      description: "Null while running or when the end time is unknown.",
      type: ["string", "null"],
      format: "date-time",
      pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$",
    },
    status: { $ref: "urn:factory:work:ItemStatus:1" },
    totalMs: { type: ["integer", "null"], minimum: 0, maximum: 9007199254740991 },
    buckets: {
      description:
        "The buckets divide totalMs without overlap. Each kind occurs at most once. Model time is estimated. Count unfamiliar kinds as other.",
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["kind", "ms"],
        properties: {
          kind: {
            type: "string",
            pattern: "^[a-z][a-z0-9_]{0,63}$",
            "x-factory-open": true,
            "x-extensible-enum": ["slot", "approval", "preparation", "model", "tool", "ci", "other"],
          },
          ms: { type: ["integer", "null"], minimum: 0, maximum: 9007199254740991 },
        },
      },
    },
    toolCalls: { type: "integer", minimum: 0, maximum: 9007199254740991 },
    coverage: { type: "string", enum: ["none", "partial", "complete"] },
    gaps: {
      type: "array",
      uniqueItems: true,
      items: { type: "string", enum: ["clock", "missing_sample", "incomplete", "conflict", "ambiguous_lineage"] },
    },
  },
};
function validate77(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:work:WorkTiming:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate77.evaluated;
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
    if (data.startedAt === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "startedAt" },
        message: "must have required property '" + "startedAt" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.endedAt === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "endedAt" },
        message: "must have required property '" + "endedAt" + "'",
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
    if (data.totalMs === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "totalMs" },
        message: "must have required property '" + "totalMs" + "'",
      };
      if (vErrors === null) {
        vErrors = [err5];
      } else {
        vErrors.push(err5);
      }
      errors++;
    }
    if (data.buckets === undefined) {
      const err6 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "buckets" },
        message: "must have required property '" + "buckets" + "'",
      };
      if (vErrors === null) {
        vErrors = [err6];
      } else {
        vErrors.push(err6);
      }
      errors++;
    }
    if (data.toolCalls === undefined) {
      const err7 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "toolCalls" },
        message: "must have required property '" + "toolCalls" + "'",
      };
      if (vErrors === null) {
        vErrors = [err7];
      } else {
        vErrors.push(err7);
      }
      errors++;
    }
    if (data.coverage === undefined) {
      const err8 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "coverage" },
        message: "must have required property '" + "coverage" + "'",
      };
      if (vErrors === null) {
        vErrors = [err8];
      } else {
        vErrors.push(err8);
      }
      errors++;
    }
    if (data.gaps === undefined) {
      const err9 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "gaps" },
        message: "must have required property '" + "gaps" + "'",
      };
      if (vErrors === null) {
        vErrors = [err9];
      } else {
        vErrors.push(err9);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!func1.call(schema213.properties, key0)) {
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
    if (data.projectId !== undefined) {
      let data0 = data.projectId;
      if (typeof data0 === "string") {
        if (!pattern5.test(data0)) {
          const err11 = {
            instancePath: instancePath + "/projectId",
            schemaPath: "urn:factory:common:ProjectId:1/pattern",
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
          instancePath: instancePath + "/projectId",
          schemaPath: "urn:factory:common:ProjectId:1/type",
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
    if (data.itemId !== undefined) {
      let data1 = data.itemId;
      if (typeof data1 === "string") {
        if (!pattern5.test(data1)) {
          const err13 = {
            instancePath: instancePath + "/itemId",
            schemaPath: "urn:factory:common:ItemId:1/pattern",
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
          instancePath: instancePath + "/itemId",
          schemaPath: "urn:factory:common:ItemId:1/type",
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
    if (data.startedAt !== undefined) {
      let data2 = data.startedAt;
      if (typeof data2 === "string") {
        if (!pattern56.test(data2)) {
          const err15 = {
            instancePath: instancePath + "/startedAt",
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
        if (!formats0(data2)) {
          const err16 = {
            instancePath: instancePath + "/startedAt",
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
          instancePath: instancePath + "/startedAt",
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
    if (data.endedAt !== undefined) {
      let data3 = data.endedAt;
      if (typeof data3 !== "string" && data3 !== null) {
        const err18 = {
          instancePath: instancePath + "/endedAt",
          schemaPath: "#/properties/endedAt/type",
          keyword: "type",
          params: { type: schema213.properties.endedAt.type },
          message: "must be string,null",
        };
        if (vErrors === null) {
          vErrors = [err18];
        } else {
          vErrors.push(err18);
        }
        errors++;
      }
      if (typeof data3 === "string") {
        if (!pattern56.test(data3)) {
          const err19 = {
            instancePath: instancePath + "/endedAt",
            schemaPath: "#/properties/endedAt/pattern",
            keyword: "pattern",
            params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
            message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err19];
          } else {
            vErrors.push(err19);
          }
          errors++;
        }
        if (!formats0(data3)) {
          const err20 = {
            instancePath: instancePath + "/endedAt",
            schemaPath: "#/properties/endedAt/format",
            keyword: "format",
            params: { format: "date-time" },
            message: 'must match format "' + "date-time" + '"',
          };
          if (vErrors === null) {
            vErrors = [err20];
          } else {
            vErrors.push(err20);
          }
          errors++;
        }
      }
    }
    if (data.status !== undefined) {
      let data4 = data.status;
      if (typeof data4 === "string") {
        if (!pattern12.test(data4)) {
          const err21 = {
            instancePath: instancePath + "/status",
            schemaPath: "urn:factory:work:ItemStatus:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[a-z][a-z0-9_]{0,63}$" },
            message: 'must match pattern "' + "^[a-z][a-z0-9_]{0,63}$" + '"',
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
          instancePath: instancePath + "/status",
          schemaPath: "urn:factory:work:ItemStatus:1/type",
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
    if (data.totalMs !== undefined) {
      let data5 = data.totalMs;
      if (!(typeof data5 == "number" && !(data5 % 1) && !isNaN(data5) && isFinite(data5)) && data5 !== null) {
        const err23 = {
          instancePath: instancePath + "/totalMs",
          schemaPath: "#/properties/totalMs/type",
          keyword: "type",
          params: { type: schema213.properties.totalMs.type },
          message: "must be integer,null",
        };
        if (vErrors === null) {
          vErrors = [err23];
        } else {
          vErrors.push(err23);
        }
        errors++;
      }
      if (typeof data5 == "number" && isFinite(data5)) {
        if (data5 > 9007199254740991 || isNaN(data5)) {
          const err24 = {
            instancePath: instancePath + "/totalMs",
            schemaPath: "#/properties/totalMs/maximum",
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
        if (data5 < 0 || isNaN(data5)) {
          const err25 = {
            instancePath: instancePath + "/totalMs",
            schemaPath: "#/properties/totalMs/minimum",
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
    if (data.buckets !== undefined) {
      let data6 = data.buckets;
      if (Array.isArray(data6)) {
        const len0 = data6.length;
        for (let i0 = 0; i0 < len0; i0++) {
          let data7 = data6[i0];
          if (data7 && typeof data7 == "object" && !Array.isArray(data7)) {
            if (data7.kind === undefined) {
              const err26 = {
                instancePath: instancePath + "/buckets/" + i0,
                schemaPath: "#/properties/buckets/items/required",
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
            if (data7.ms === undefined) {
              const err27 = {
                instancePath: instancePath + "/buckets/" + i0,
                schemaPath: "#/properties/buckets/items/required",
                keyword: "required",
                params: { missingProperty: "ms" },
                message: "must have required property '" + "ms" + "'",
              };
              if (vErrors === null) {
                vErrors = [err27];
              } else {
                vErrors.push(err27);
              }
              errors++;
            }
            for (const key1 in data7) {
              if (!(key1 === "kind" || key1 === "ms")) {
                const err28 = {
                  instancePath: instancePath + "/buckets/" + i0,
                  schemaPath: "#/properties/buckets/items/additionalProperties",
                  keyword: "additionalProperties",
                  params: { additionalProperty: key1 },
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
            if (data7.kind !== undefined) {
              let data8 = data7.kind;
              if (typeof data8 === "string") {
                if (!pattern12.test(data8)) {
                  const err29 = {
                    instancePath: instancePath + "/buckets/" + i0 + "/kind",
                    schemaPath: "#/properties/buckets/items/properties/kind/pattern",
                    keyword: "pattern",
                    params: { pattern: "^[a-z][a-z0-9_]{0,63}$" },
                    message: 'must match pattern "' + "^[a-z][a-z0-9_]{0,63}$" + '"',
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
                  instancePath: instancePath + "/buckets/" + i0 + "/kind",
                  schemaPath: "#/properties/buckets/items/properties/kind/type",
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
            if (data7.ms !== undefined) {
              let data9 = data7.ms;
              if (!(typeof data9 == "number" && !(data9 % 1) && !isNaN(data9) && isFinite(data9)) && data9 !== null) {
                const err31 = {
                  instancePath: instancePath + "/buckets/" + i0 + "/ms",
                  schemaPath: "#/properties/buckets/items/properties/ms/type",
                  keyword: "type",
                  params: { type: schema213.properties.buckets.items.properties.ms.type },
                  message: "must be integer,null",
                };
                if (vErrors === null) {
                  vErrors = [err31];
                } else {
                  vErrors.push(err31);
                }
                errors++;
              }
              if (typeof data9 == "number" && isFinite(data9)) {
                if (data9 > 9007199254740991 || isNaN(data9)) {
                  const err32 = {
                    instancePath: instancePath + "/buckets/" + i0 + "/ms",
                    schemaPath: "#/properties/buckets/items/properties/ms/maximum",
                    keyword: "maximum",
                    params: { comparison: "<=", limit: 9007199254740991 },
                    message: "must be <= 9007199254740991",
                  };
                  if (vErrors === null) {
                    vErrors = [err32];
                  } else {
                    vErrors.push(err32);
                  }
                  errors++;
                }
                if (data9 < 0 || isNaN(data9)) {
                  const err33 = {
                    instancePath: instancePath + "/buckets/" + i0 + "/ms",
                    schemaPath: "#/properties/buckets/items/properties/ms/minimum",
                    keyword: "minimum",
                    params: { comparison: ">=", limit: 0 },
                    message: "must be >= 0",
                  };
                  if (vErrors === null) {
                    vErrors = [err33];
                  } else {
                    vErrors.push(err33);
                  }
                  errors++;
                }
              }
            }
          } else {
            const err34 = {
              instancePath: instancePath + "/buckets/" + i0,
              schemaPath: "#/properties/buckets/items/type",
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
          instancePath: instancePath + "/buckets",
          schemaPath: "#/properties/buckets/type",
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
    if (data.toolCalls !== undefined) {
      let data10 = data.toolCalls;
      if (!(typeof data10 == "number" && !(data10 % 1) && !isNaN(data10) && isFinite(data10))) {
        const err36 = {
          instancePath: instancePath + "/toolCalls",
          schemaPath: "#/properties/toolCalls/type",
          keyword: "type",
          params: { type: "integer" },
          message: "must be integer",
        };
        if (vErrors === null) {
          vErrors = [err36];
        } else {
          vErrors.push(err36);
        }
        errors++;
      }
      if (typeof data10 == "number" && isFinite(data10)) {
        if (data10 > 9007199254740991 || isNaN(data10)) {
          const err37 = {
            instancePath: instancePath + "/toolCalls",
            schemaPath: "#/properties/toolCalls/maximum",
            keyword: "maximum",
            params: { comparison: "<=", limit: 9007199254740991 },
            message: "must be <= 9007199254740991",
          };
          if (vErrors === null) {
            vErrors = [err37];
          } else {
            vErrors.push(err37);
          }
          errors++;
        }
        if (data10 < 0 || isNaN(data10)) {
          const err38 = {
            instancePath: instancePath + "/toolCalls",
            schemaPath: "#/properties/toolCalls/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 0 },
            message: "must be >= 0",
          };
          if (vErrors === null) {
            vErrors = [err38];
          } else {
            vErrors.push(err38);
          }
          errors++;
        }
      }
    }
    if (data.coverage !== undefined) {
      let data11 = data.coverage;
      if (typeof data11 !== "string") {
        const err39 = {
          instancePath: instancePath + "/coverage",
          schemaPath: "#/properties/coverage/type",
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
      if (!(data11 === "none" || data11 === "partial" || data11 === "complete")) {
        const err40 = {
          instancePath: instancePath + "/coverage",
          schemaPath: "#/properties/coverage/enum",
          keyword: "enum",
          params: { allowedValues: schema213.properties.coverage.enum },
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
    if (data.gaps !== undefined) {
      let data12 = data.gaps;
      if (Array.isArray(data12)) {
        const len1 = data12.length;
        for (let i1 = 0; i1 < len1; i1++) {
          let data13 = data12[i1];
          if (typeof data13 !== "string") {
            const err41 = {
              instancePath: instancePath + "/gaps/" + i1,
              schemaPath: "#/properties/gaps/items/type",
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
              data13 === "clock" ||
              data13 === "missing_sample" ||
              data13 === "incomplete" ||
              data13 === "conflict" ||
              data13 === "ambiguous_lineage"
            )
          ) {
            const err42 = {
              instancePath: instancePath + "/gaps/" + i1,
              schemaPath: "#/properties/gaps/items/enum",
              keyword: "enum",
              params: { allowedValues: schema213.properties.gaps.items.enum },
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
        let i2 = data12.length;
        let j0;
        if (i2 > 1) {
          const indices0 = {};
          for (; i2--; ) {
            let item0 = data12[i2];
            if (typeof item0 !== "string") {
              continue;
            }
            if (typeof indices0[item0] == "number") {
              j0 = indices0[item0];
              const err43 = {
                instancePath: instancePath + "/gaps",
                schemaPath: "#/properties/gaps/uniqueItems",
                keyword: "uniqueItems",
                params: { i: i2, j: j0 },
                message: "must NOT have duplicate items (items ## " + j0 + " and " + i2 + " are identical)",
              };
              if (vErrors === null) {
                vErrors = [err43];
              } else {
                vErrors.push(err43);
              }
              errors++;
              break;
            }
            indices0[item0] = i2;
          }
        }
      } else {
        const err44 = {
          instancePath: instancePath + "/gaps",
          schemaPath: "#/properties/gaps/type",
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
  } else {
    const err45 = {
      instancePath,
      schemaPath: "#/type",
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
  validate77.errors = vErrors;
  return errors === 0;
}
validate77.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
