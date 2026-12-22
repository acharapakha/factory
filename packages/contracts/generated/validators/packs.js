import * as req0__ns from "ajv/dist/runtime/equal.js";

const req0 = req0__ns.default ?? req0__ns;

import * as req1__ns from "ajv/dist/runtime/ucs2length.js";

const req1 = req1__ns.default ?? req1__ns;
("use strict");
export const validateCommonPackDefaults = validate20;
const schema31 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:packs:CommonPackDefaults:1",
  title: "CommonPackDefaults",
  description: "Shared session defaults and the policy floor supplied by the core pack.",
  type: "object",
  additionalProperties: false,
  required: [
    "schemaVersion",
    "commonSkills",
    "commonTools",
    "hardDenyFloor",
    "defaultPolicyPreset",
    "defaultSkillsSource",
    "defaultTrustSources",
  ],
  properties: {
    schemaVersion: { const: 1 },
    commonSkills: {
      type: "array",
      uniqueItems: true,
      "x-factory-set": true,
      items: { $ref: "urn:factory:common:Id:1" },
    },
    commonTools: {
      type: "array",
      uniqueItems: true,
      "x-factory-set": true,
      items: { type: "string", pattern: "^[a-z][a-z0-9_]{0,63}$" },
    },
    hardDenyFloor: {
      type: "array",
      minItems: 1,
      uniqueItems: true,
      "x-factory-set": true,
      items: { $ref: "urn:factory:common:Id:1" },
    },
    defaultPolicyPreset: { type: "string", enum: ["observe", "restricted", "supervised", "standard"] },
    defaultSkillsSource: { $ref: "urn:factory:common:Id:1" },
    defaultTrustSources: {
      type: "array",
      uniqueItems: true,
      "x-factory-set": true,
      items: { $ref: "urn:factory:common:Id:1" },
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
const pattern4 = new RegExp("^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$", "u");
const pattern5 = new RegExp("^[a-z][a-z0-9_]{0,63}$", "u");
const func0 = req0.default;
function validate20(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:packs:CommonPackDefaults:1" */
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
    if (data.commonSkills === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "commonSkills" },
        message: "must have required property '" + "commonSkills" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.commonTools === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "commonTools" },
        message: "must have required property '" + "commonTools" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.hardDenyFloor === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "hardDenyFloor" },
        message: "must have required property '" + "hardDenyFloor" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.defaultPolicyPreset === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "defaultPolicyPreset" },
        message: "must have required property '" + "defaultPolicyPreset" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.defaultSkillsSource === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "defaultSkillsSource" },
        message: "must have required property '" + "defaultSkillsSource" + "'",
      };
      if (vErrors === null) {
        vErrors = [err5];
      } else {
        vErrors.push(err5);
      }
      errors++;
    }
    if (data.defaultTrustSources === undefined) {
      const err6 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "defaultTrustSources" },
        message: "must have required property '" + "defaultTrustSources" + "'",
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
          key0 === "schemaVersion" ||
          key0 === "commonSkills" ||
          key0 === "commonTools" ||
          key0 === "hardDenyFloor" ||
          key0 === "defaultPolicyPreset" ||
          key0 === "defaultSkillsSource" ||
          key0 === "defaultTrustSources"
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
    if (data.schemaVersion !== undefined) {
      if (1 !== data.schemaVersion) {
        const err8 = {
          instancePath: instancePath + "/schemaVersion",
          schemaPath: "#/properties/schemaVersion/const",
          keyword: "const",
          params: { allowedValue: 1 },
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
    if (data.commonSkills !== undefined) {
      let data1 = data.commonSkills;
      if (Array.isArray(data1)) {
        const len0 = data1.length;
        for (let i0 = 0; i0 < len0; i0++) {
          let data2 = data1[i0];
          if (typeof data2 === "string") {
            if (!pattern4.test(data2)) {
              const err9 = {
                instancePath: instancePath + "/commonSkills/" + i0,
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
              instancePath: instancePath + "/commonSkills/" + i0,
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
        let i1 = data1.length;
        let j0;
        if (i1 > 1) {
          outer0: for (; i1--; ) {
            for (j0 = i1; j0--; ) {
              if (func0(data1[i1], data1[j0])) {
                const err11 = {
                  instancePath: instancePath + "/commonSkills",
                  schemaPath: "#/properties/commonSkills/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i1, j: j0 },
                  message: "must NOT have duplicate items (items ## " + j0 + " and " + i1 + " are identical)",
                };
                if (vErrors === null) {
                  vErrors = [err11];
                } else {
                  vErrors.push(err11);
                }
                errors++;
                break outer0;
              }
            }
          }
        }
      } else {
        const err12 = {
          instancePath: instancePath + "/commonSkills",
          schemaPath: "#/properties/commonSkills/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err12];
        } else {
          vErrors.push(err12);
        }
        errors++;
      }
    }
    if (data.commonTools !== undefined) {
      let data3 = data.commonTools;
      if (Array.isArray(data3)) {
        const len1 = data3.length;
        for (let i2 = 0; i2 < len1; i2++) {
          let data4 = data3[i2];
          if (typeof data4 === "string") {
            if (!pattern5.test(data4)) {
              const err13 = {
                instancePath: instancePath + "/commonTools/" + i2,
                schemaPath: "#/properties/commonTools/items/pattern",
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
              instancePath: instancePath + "/commonTools/" + i2,
              schemaPath: "#/properties/commonTools/items/type",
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
        let i3 = data3.length;
        let j1;
        if (i3 > 1) {
          const indices0 = {};
          for (; i3--; ) {
            let item0 = data3[i3];
            if (typeof item0 !== "string") {
              continue;
            }
            if (typeof indices0[item0] == "number") {
              j1 = indices0[item0];
              const err15 = {
                instancePath: instancePath + "/commonTools",
                schemaPath: "#/properties/commonTools/uniqueItems",
                keyword: "uniqueItems",
                params: { i: i3, j: j1 },
                message: "must NOT have duplicate items (items ## " + j1 + " and " + i3 + " are identical)",
              };
              if (vErrors === null) {
                vErrors = [err15];
              } else {
                vErrors.push(err15);
              }
              errors++;
              break;
            }
            indices0[item0] = i3;
          }
        }
      } else {
        const err16 = {
          instancePath: instancePath + "/commonTools",
          schemaPath: "#/properties/commonTools/type",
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
    if (data.hardDenyFloor !== undefined) {
      let data5 = data.hardDenyFloor;
      if (Array.isArray(data5)) {
        if (data5.length < 1) {
          const err17 = {
            instancePath: instancePath + "/hardDenyFloor",
            schemaPath: "#/properties/hardDenyFloor/minItems",
            keyword: "minItems",
            params: { limit: 1 },
            message: "must NOT have fewer than 1 items",
          };
          if (vErrors === null) {
            vErrors = [err17];
          } else {
            vErrors.push(err17);
          }
          errors++;
        }
        const len2 = data5.length;
        for (let i4 = 0; i4 < len2; i4++) {
          let data6 = data5[i4];
          if (typeof data6 === "string") {
            if (!pattern4.test(data6)) {
              const err18 = {
                instancePath: instancePath + "/hardDenyFloor/" + i4,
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
              instancePath: instancePath + "/hardDenyFloor/" + i4,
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
        let i5 = data5.length;
        let j2;
        if (i5 > 1) {
          outer1: for (; i5--; ) {
            for (j2 = i5; j2--; ) {
              if (func0(data5[i5], data5[j2])) {
                const err20 = {
                  instancePath: instancePath + "/hardDenyFloor",
                  schemaPath: "#/properties/hardDenyFloor/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i5, j: j2 },
                  message: "must NOT have duplicate items (items ## " + j2 + " and " + i5 + " are identical)",
                };
                if (vErrors === null) {
                  vErrors = [err20];
                } else {
                  vErrors.push(err20);
                }
                errors++;
                break outer1;
              }
            }
          }
        }
      } else {
        const err21 = {
          instancePath: instancePath + "/hardDenyFloor",
          schemaPath: "#/properties/hardDenyFloor/type",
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
    if (data.defaultPolicyPreset !== undefined) {
      let data7 = data.defaultPolicyPreset;
      if (typeof data7 !== "string") {
        const err22 = {
          instancePath: instancePath + "/defaultPolicyPreset",
          schemaPath: "#/properties/defaultPolicyPreset/type",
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
      if (!(data7 === "observe" || data7 === "restricted" || data7 === "supervised" || data7 === "standard")) {
        const err23 = {
          instancePath: instancePath + "/defaultPolicyPreset",
          schemaPath: "#/properties/defaultPolicyPreset/enum",
          keyword: "enum",
          params: { allowedValues: schema31.properties.defaultPolicyPreset.enum },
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
    if (data.defaultSkillsSource !== undefined) {
      let data8 = data.defaultSkillsSource;
      if (typeof data8 === "string") {
        if (!pattern4.test(data8)) {
          const err24 = {
            instancePath: instancePath + "/defaultSkillsSource",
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
          instancePath: instancePath + "/defaultSkillsSource",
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
    if (data.defaultTrustSources !== undefined) {
      let data9 = data.defaultTrustSources;
      if (Array.isArray(data9)) {
        const len3 = data9.length;
        for (let i6 = 0; i6 < len3; i6++) {
          let data10 = data9[i6];
          if (typeof data10 === "string") {
            if (!pattern4.test(data10)) {
              const err26 = {
                instancePath: instancePath + "/defaultTrustSources/" + i6,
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
              instancePath: instancePath + "/defaultTrustSources/" + i6,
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
        let i7 = data9.length;
        let j3;
        if (i7 > 1) {
          outer2: for (; i7--; ) {
            for (j3 = i7; j3--; ) {
              if (func0(data9[i7], data9[j3])) {
                const err28 = {
                  instancePath: instancePath + "/defaultTrustSources",
                  schemaPath: "#/properties/defaultTrustSources/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i7, j: j3 },
                  message: "must NOT have duplicate items (items ## " + j3 + " and " + i7 + " are identical)",
                };
                if (vErrors === null) {
                  vErrors = [err28];
                } else {
                  vErrors.push(err28);
                }
                errors++;
                break outer2;
              }
            }
          }
        }
      } else {
        const err29 = {
          instancePath: instancePath + "/defaultTrustSources",
          schemaPath: "#/properties/defaultTrustSources/type",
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
  } else {
    const err30 = {
      instancePath,
      schemaPath: "#/type",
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
  validate20.errors = vErrors;
  return errors === 0;
}
validate20.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validatePackManifest = validate21;
const schema36 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:packs:PackManifest:1",
  title: "PackManifest",
  description: "The pack identity, core compatibility requirement and relative paths to its data.",
  type: "object",
  additionalProperties: false,
  required: ["schemaVersion", "packId", "version", "kind", "description", "contents"],
  properties: {
    schemaVersion: { const: 1 },
    packId: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
    version: {
      type: "string",
      pattern:
        "^(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)(-(0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*)(\\.(0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*))*)?(\\+[0-9A-Za-z-]+(\\.[0-9A-Za-z-]+)*)?$",
    },
    kind: { type: "string", enum: ["core", "work_type"] },
    description: { type: "string", minLength: 1 },
    requiresCorePack: {
      description: "Required only for a work-type pack.",
      type: "string",
      pattern:
        "^[~^]?(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)(-(0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*)(\\.(0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*))*)?(\\+[0-9A-Za-z-]+(\\.[0-9A-Za-z-]+)*)?$",
    },
    contents: {
      type: "object",
      additionalProperties: false,
      required: ["workTypes"],
      properties: {
        commonDefaults: { type: "string", pattern: "^[a-z0-9][a-z0-9_-]*(/[a-z0-9_-]+)*\\.yaml$" },
        roles: {
          type: "array",
          uniqueItems: true,
          "x-factory-set": true,
          items: { type: "string", pattern: "^[a-z0-9][a-z0-9_-]*(/[a-z0-9_-]+)*\\.yaml$" },
        },
        policyPresets: {
          type: "array",
          uniqueItems: true,
          "x-factory-set": true,
          items: { type: "string", pattern: "^[a-z0-9][a-z0-9_-]*(/[a-z0-9_-]+)*\\.yaml$" },
        },
        workTypes: {
          type: "array",
          minItems: 1,
          uniqueItems: true,
          "x-factory-set": true,
          items: { type: "string", pattern: "^[a-z0-9][a-z0-9_-]*(/[a-z0-9_-]+)*\\.yaml$" },
        },
      },
    },
  },
};
const pattern9 = new RegExp("^[a-z][a-z0-9_-]{0,63}$", "u");
const pattern10 = new RegExp(
  "^(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)(-(0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*)(\\.(0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*))*)?(\\+[0-9A-Za-z-]+(\\.[0-9A-Za-z-]+)*)?$",
  "u",
);
const pattern11 = new RegExp(
  "^[~^]?(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)(-(0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*)(\\.(0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*))*)?(\\+[0-9A-Za-z-]+(\\.[0-9A-Za-z-]+)*)?$",
  "u",
);
const pattern12 = new RegExp("^[a-z0-9][a-z0-9_-]*(/[a-z0-9_-]+)*\\.yaml$", "u");
const func4 = req1.default;
function validate21(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:packs:PackManifest:1" */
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
    if (data.packId === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "packId" },
        message: "must have required property '" + "packId" + "'",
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
    if (data.description === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "description" },
        message: "must have required property '" + "description" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.contents === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "contents" },
        message: "must have required property '" + "contents" + "'",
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
          key0 === "schemaVersion" ||
          key0 === "packId" ||
          key0 === "version" ||
          key0 === "kind" ||
          key0 === "description" ||
          key0 === "requiresCorePack" ||
          key0 === "contents"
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
    if (data.schemaVersion !== undefined) {
      if (1 !== data.schemaVersion) {
        const err7 = {
          instancePath: instancePath + "/schemaVersion",
          schemaPath: "#/properties/schemaVersion/const",
          keyword: "const",
          params: { allowedValue: 1 },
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
    if (data.packId !== undefined) {
      let data1 = data.packId;
      if (typeof data1 === "string") {
        if (!pattern9.test(data1)) {
          const err8 = {
            instancePath: instancePath + "/packId",
            schemaPath: "#/properties/packId/pattern",
            keyword: "pattern",
            params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
            message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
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
          instancePath: instancePath + "/packId",
          schemaPath: "#/properties/packId/type",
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
    if (data.version !== undefined) {
      let data2 = data.version;
      if (typeof data2 === "string") {
        if (!pattern10.test(data2)) {
          const err10 = {
            instancePath: instancePath + "/version",
            schemaPath: "#/properties/version/pattern",
            keyword: "pattern",
            params: {
              pattern:
                "^(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)(-(0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*)(\\.(0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*))*)?(\\+[0-9A-Za-z-]+(\\.[0-9A-Za-z-]+)*)?$",
            },
            message:
              'must match pattern "' +
              "^(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)(-(0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*)(\\.(0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*))*)?(\\+[0-9A-Za-z-]+(\\.[0-9A-Za-z-]+)*)?$" +
              '"',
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
          instancePath: instancePath + "/version",
          schemaPath: "#/properties/version/type",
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
      if (!(data3 === "core" || data3 === "work_type")) {
        const err13 = {
          instancePath: instancePath + "/kind",
          schemaPath: "#/properties/kind/enum",
          keyword: "enum",
          params: { allowedValues: schema36.properties.kind.enum },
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
    if (data.description !== undefined) {
      let data4 = data.description;
      if (typeof data4 === "string") {
        if (func4(data4) < 1) {
          const err14 = {
            instancePath: instancePath + "/description",
            schemaPath: "#/properties/description/minLength",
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
          instancePath: instancePath + "/description",
          schemaPath: "#/properties/description/type",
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
    if (data.requiresCorePack !== undefined) {
      let data5 = data.requiresCorePack;
      if (typeof data5 === "string") {
        if (!pattern11.test(data5)) {
          const err16 = {
            instancePath: instancePath + "/requiresCorePack",
            schemaPath: "#/properties/requiresCorePack/pattern",
            keyword: "pattern",
            params: {
              pattern:
                "^[~^]?(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)(-(0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*)(\\.(0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*))*)?(\\+[0-9A-Za-z-]+(\\.[0-9A-Za-z-]+)*)?$",
            },
            message:
              'must match pattern "' +
              "^[~^]?(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)(-(0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*)(\\.(0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*))*)?(\\+[0-9A-Za-z-]+(\\.[0-9A-Za-z-]+)*)?$" +
              '"',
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
          instancePath: instancePath + "/requiresCorePack",
          schemaPath: "#/properties/requiresCorePack/type",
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
    if (data.contents !== undefined) {
      let data6 = data.contents;
      if (data6 && typeof data6 == "object" && !Array.isArray(data6)) {
        if (data6.workTypes === undefined) {
          const err18 = {
            instancePath: instancePath + "/contents",
            schemaPath: "#/properties/contents/required",
            keyword: "required",
            params: { missingProperty: "workTypes" },
            message: "must have required property '" + "workTypes" + "'",
          };
          if (vErrors === null) {
            vErrors = [err18];
          } else {
            vErrors.push(err18);
          }
          errors++;
        }
        for (const key1 in data6) {
          if (!(key1 === "commonDefaults" || key1 === "roles" || key1 === "policyPresets" || key1 === "workTypes")) {
            const err19 = {
              instancePath: instancePath + "/contents",
              schemaPath: "#/properties/contents/additionalProperties",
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
        if (data6.commonDefaults !== undefined) {
          let data7 = data6.commonDefaults;
          if (typeof data7 === "string") {
            if (!pattern12.test(data7)) {
              const err20 = {
                instancePath: instancePath + "/contents/commonDefaults",
                schemaPath: "#/properties/contents/properties/commonDefaults/pattern",
                keyword: "pattern",
                params: { pattern: "^[a-z0-9][a-z0-9_-]*(/[a-z0-9_-]+)*\\.yaml$" },
                message: 'must match pattern "' + "^[a-z0-9][a-z0-9_-]*(/[a-z0-9_-]+)*\\.yaml$" + '"',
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
              instancePath: instancePath + "/contents/commonDefaults",
              schemaPath: "#/properties/contents/properties/commonDefaults/type",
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
        if (data6.roles !== undefined) {
          let data8 = data6.roles;
          if (Array.isArray(data8)) {
            const len0 = data8.length;
            for (let i0 = 0; i0 < len0; i0++) {
              let data9 = data8[i0];
              if (typeof data9 === "string") {
                if (!pattern12.test(data9)) {
                  const err22 = {
                    instancePath: instancePath + "/contents/roles/" + i0,
                    schemaPath: "#/properties/contents/properties/roles/items/pattern",
                    keyword: "pattern",
                    params: { pattern: "^[a-z0-9][a-z0-9_-]*(/[a-z0-9_-]+)*\\.yaml$" },
                    message: 'must match pattern "' + "^[a-z0-9][a-z0-9_-]*(/[a-z0-9_-]+)*\\.yaml$" + '"',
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
                  instancePath: instancePath + "/contents/roles/" + i0,
                  schemaPath: "#/properties/contents/properties/roles/items/type",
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
            let i1 = data8.length;
            let j0;
            if (i1 > 1) {
              const indices0 = {};
              for (; i1--; ) {
                let item0 = data8[i1];
                if (typeof item0 !== "string") {
                  continue;
                }
                if (typeof indices0[item0] == "number") {
                  j0 = indices0[item0];
                  const err24 = {
                    instancePath: instancePath + "/contents/roles",
                    schemaPath: "#/properties/contents/properties/roles/uniqueItems",
                    keyword: "uniqueItems",
                    params: { i: i1, j: j0 },
                    message: "must NOT have duplicate items (items ## " + j0 + " and " + i1 + " are identical)",
                  };
                  if (vErrors === null) {
                    vErrors = [err24];
                  } else {
                    vErrors.push(err24);
                  }
                  errors++;
                  break;
                }
                indices0[item0] = i1;
              }
            }
          } else {
            const err25 = {
              instancePath: instancePath + "/contents/roles",
              schemaPath: "#/properties/contents/properties/roles/type",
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
        if (data6.policyPresets !== undefined) {
          let data10 = data6.policyPresets;
          if (Array.isArray(data10)) {
            const len1 = data10.length;
            for (let i2 = 0; i2 < len1; i2++) {
              let data11 = data10[i2];
              if (typeof data11 === "string") {
                if (!pattern12.test(data11)) {
                  const err26 = {
                    instancePath: instancePath + "/contents/policyPresets/" + i2,
                    schemaPath: "#/properties/contents/properties/policyPresets/items/pattern",
                    keyword: "pattern",
                    params: { pattern: "^[a-z0-9][a-z0-9_-]*(/[a-z0-9_-]+)*\\.yaml$" },
                    message: 'must match pattern "' + "^[a-z0-9][a-z0-9_-]*(/[a-z0-9_-]+)*\\.yaml$" + '"',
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
                  instancePath: instancePath + "/contents/policyPresets/" + i2,
                  schemaPath: "#/properties/contents/properties/policyPresets/items/type",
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
            let i3 = data10.length;
            let j1;
            if (i3 > 1) {
              const indices1 = {};
              for (; i3--; ) {
                let item1 = data10[i3];
                if (typeof item1 !== "string") {
                  continue;
                }
                if (typeof indices1[item1] == "number") {
                  j1 = indices1[item1];
                  const err28 = {
                    instancePath: instancePath + "/contents/policyPresets",
                    schemaPath: "#/properties/contents/properties/policyPresets/uniqueItems",
                    keyword: "uniqueItems",
                    params: { i: i3, j: j1 },
                    message: "must NOT have duplicate items (items ## " + j1 + " and " + i3 + " are identical)",
                  };
                  if (vErrors === null) {
                    vErrors = [err28];
                  } else {
                    vErrors.push(err28);
                  }
                  errors++;
                  break;
                }
                indices1[item1] = i3;
              }
            }
          } else {
            const err29 = {
              instancePath: instancePath + "/contents/policyPresets",
              schemaPath: "#/properties/contents/properties/policyPresets/type",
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
        if (data6.workTypes !== undefined) {
          let data12 = data6.workTypes;
          if (Array.isArray(data12)) {
            if (data12.length < 1) {
              const err30 = {
                instancePath: instancePath + "/contents/workTypes",
                schemaPath: "#/properties/contents/properties/workTypes/minItems",
                keyword: "minItems",
                params: { limit: 1 },
                message: "must NOT have fewer than 1 items",
              };
              if (vErrors === null) {
                vErrors = [err30];
              } else {
                vErrors.push(err30);
              }
              errors++;
            }
            const len2 = data12.length;
            for (let i4 = 0; i4 < len2; i4++) {
              let data13 = data12[i4];
              if (typeof data13 === "string") {
                if (!pattern12.test(data13)) {
                  const err31 = {
                    instancePath: instancePath + "/contents/workTypes/" + i4,
                    schemaPath: "#/properties/contents/properties/workTypes/items/pattern",
                    keyword: "pattern",
                    params: { pattern: "^[a-z0-9][a-z0-9_-]*(/[a-z0-9_-]+)*\\.yaml$" },
                    message: 'must match pattern "' + "^[a-z0-9][a-z0-9_-]*(/[a-z0-9_-]+)*\\.yaml$" + '"',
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
                  instancePath: instancePath + "/contents/workTypes/" + i4,
                  schemaPath: "#/properties/contents/properties/workTypes/items/type",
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
            let i5 = data12.length;
            let j2;
            if (i5 > 1) {
              const indices2 = {};
              for (; i5--; ) {
                let item2 = data12[i5];
                if (typeof item2 !== "string") {
                  continue;
                }
                if (typeof indices2[item2] == "number") {
                  j2 = indices2[item2];
                  const err33 = {
                    instancePath: instancePath + "/contents/workTypes",
                    schemaPath: "#/properties/contents/properties/workTypes/uniqueItems",
                    keyword: "uniqueItems",
                    params: { i: i5, j: j2 },
                    message: "must NOT have duplicate items (items ## " + j2 + " and " + i5 + " are identical)",
                  };
                  if (vErrors === null) {
                    vErrors = [err33];
                  } else {
                    vErrors.push(err33);
                  }
                  errors++;
                  break;
                }
                indices2[item2] = i5;
              }
            }
          } else {
            const err34 = {
              instancePath: instancePath + "/contents/workTypes",
              schemaPath: "#/properties/contents/properties/workTypes/type",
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
          instancePath: instancePath + "/contents",
          schemaPath: "#/properties/contents/type",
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
  validate21.errors = vErrors;
  return errors === 0;
}
validate21.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validatePolicyPreset = validate22;
const schema37 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:packs:PolicyPreset:1",
  title: "PolicyPreset",
  description: "Project settings expanded separately for policy and work, with additional denials and effect tiers.",
  type: "object",
  additionalProperties: false,
  required: [
    "schemaVersion",
    "presetId",
    "description",
    "widenRelativeToSupervised",
    "denyAllExternalWrites",
    "egressProfile",
    "policyValues",
    "workSettingValues",
    "extraHardDeny",
    "tierOverrides",
  ],
  properties: {
    schemaVersion: { const: 1 },
    presetId: { type: "string", enum: ["observe", "restricted", "supervised", "standard"] },
    description: { type: "string", minLength: 1 },
    widenRelativeToSupervised: { type: "boolean" },
    denyAllExternalWrites: { type: "boolean" },
    egressProfile: { type: "string", enum: ["standard", "code_host_and_registries_only"] },
    policyValues: {
      type: "object",
      additionalProperties: false,
      required: [
        "project.ship_gate.policy",
        "ci.tainted_mode",
        "research.sensitive_web",
        "policy.research.mode",
        "policy.approval.t2_quorum_allowed",
        "approvals.approver",
        "taint.pinned_dependencies",
        "secrets.on_detect",
      ],
      properties: {
        "project.ship_gate.policy": { type: "string", enum: ["always_ask", "two_way_auto"] },
        "ci.tainted_mode": { type: "string", enum: ["deny", "after_approval", "restricted_runner"] },
        "research.sensitive_web": {
          type: "string",
          enum: ["deny", "release", "trusted_origins", "deterministic_release"],
        },
        "policy.research.mode": { type: "string", enum: ["code_only", "code_first", "web_only"] },
        "policy.approval.t2_quorum_allowed": { type: "boolean" },
        "approvals.approver": { type: "string", enum: ["owner", "delegated_role"] },
        "taint.pinned_dependencies": { type: "string", enum: ["untrusted", "trusted"] },
        "secrets.on_detect": { const: "quarantine" },
      },
    },
    workSettingValues: {
      type: "object",
      additionalProperties: false,
      required: ["project.attach.interactive_allowed", "project.intake.untrusted_comments"],
      properties: {
        "project.attach.interactive_allowed": { type: "boolean" },
        "project.intake.untrusted_comments": { type: "string", enum: ["quote_as_data", "ignore"] },
      },
    },
    extraHardDeny: {
      type: "array",
      uniqueItems: true,
      "x-factory-set": true,
      items: { $ref: "urn:factory:common:Id:1" },
    },
    tierOverrides: {
      type: "object",
      "x-factory-map": { key: "^(?!(?:constructor|prototype)$)[a-z][a-z0-9_]{0,63}$" },
      additionalProperties: false,
      patternProperties: {
        "^(?!(?:constructor|prototype)$)[a-z][a-z0-9_]{0,63}$": { type: "string", enum: ["T1", "T2", "T3"] },
      },
    },
  },
};
const func5 = Object.prototype.hasOwnProperty;
const pattern17 = new RegExp("^(?!(?:constructor|prototype)$)[a-z][a-z0-9_]{0,63}$", "u");
function validate22(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:packs:PolicyPreset:1" */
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
    if (data.presetId === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "presetId" },
        message: "must have required property '" + "presetId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.description === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "description" },
        message: "must have required property '" + "description" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.widenRelativeToSupervised === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "widenRelativeToSupervised" },
        message: "must have required property '" + "widenRelativeToSupervised" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.denyAllExternalWrites === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "denyAllExternalWrites" },
        message: "must have required property '" + "denyAllExternalWrites" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.egressProfile === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "egressProfile" },
        message: "must have required property '" + "egressProfile" + "'",
      };
      if (vErrors === null) {
        vErrors = [err5];
      } else {
        vErrors.push(err5);
      }
      errors++;
    }
    if (data.policyValues === undefined) {
      const err6 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "policyValues" },
        message: "must have required property '" + "policyValues" + "'",
      };
      if (vErrors === null) {
        vErrors = [err6];
      } else {
        vErrors.push(err6);
      }
      errors++;
    }
    if (data.workSettingValues === undefined) {
      const err7 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "workSettingValues" },
        message: "must have required property '" + "workSettingValues" + "'",
      };
      if (vErrors === null) {
        vErrors = [err7];
      } else {
        vErrors.push(err7);
      }
      errors++;
    }
    if (data.extraHardDeny === undefined) {
      const err8 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "extraHardDeny" },
        message: "must have required property '" + "extraHardDeny" + "'",
      };
      if (vErrors === null) {
        vErrors = [err8];
      } else {
        vErrors.push(err8);
      }
      errors++;
    }
    if (data.tierOverrides === undefined) {
      const err9 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "tierOverrides" },
        message: "must have required property '" + "tierOverrides" + "'",
      };
      if (vErrors === null) {
        vErrors = [err9];
      } else {
        vErrors.push(err9);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!func5.call(schema37.properties, key0)) {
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
    if (data.schemaVersion !== undefined) {
      if (1 !== data.schemaVersion) {
        const err11 = {
          instancePath: instancePath + "/schemaVersion",
          schemaPath: "#/properties/schemaVersion/const",
          keyword: "const",
          params: { allowedValue: 1 },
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
    if (data.presetId !== undefined) {
      let data1 = data.presetId;
      if (typeof data1 !== "string") {
        const err12 = {
          instancePath: instancePath + "/presetId",
          schemaPath: "#/properties/presetId/type",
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
      if (!(data1 === "observe" || data1 === "restricted" || data1 === "supervised" || data1 === "standard")) {
        const err13 = {
          instancePath: instancePath + "/presetId",
          schemaPath: "#/properties/presetId/enum",
          keyword: "enum",
          params: { allowedValues: schema37.properties.presetId.enum },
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
    if (data.description !== undefined) {
      let data2 = data.description;
      if (typeof data2 === "string") {
        if (func4(data2) < 1) {
          const err14 = {
            instancePath: instancePath + "/description",
            schemaPath: "#/properties/description/minLength",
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
          instancePath: instancePath + "/description",
          schemaPath: "#/properties/description/type",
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
    if (data.widenRelativeToSupervised !== undefined) {
      if (typeof data.widenRelativeToSupervised !== "boolean") {
        const err16 = {
          instancePath: instancePath + "/widenRelativeToSupervised",
          schemaPath: "#/properties/widenRelativeToSupervised/type",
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
    if (data.denyAllExternalWrites !== undefined) {
      if (typeof data.denyAllExternalWrites !== "boolean") {
        const err17 = {
          instancePath: instancePath + "/denyAllExternalWrites",
          schemaPath: "#/properties/denyAllExternalWrites/type",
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
    if (data.egressProfile !== undefined) {
      let data5 = data.egressProfile;
      if (typeof data5 !== "string") {
        const err18 = {
          instancePath: instancePath + "/egressProfile",
          schemaPath: "#/properties/egressProfile/type",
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
      if (!(data5 === "standard" || data5 === "code_host_and_registries_only")) {
        const err19 = {
          instancePath: instancePath + "/egressProfile",
          schemaPath: "#/properties/egressProfile/enum",
          keyword: "enum",
          params: { allowedValues: schema37.properties.egressProfile.enum },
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
    if (data.policyValues !== undefined) {
      let data6 = data.policyValues;
      if (data6 && typeof data6 == "object" && !Array.isArray(data6)) {
        if (data6["project.ship_gate.policy"] === undefined) {
          const err20 = {
            instancePath: instancePath + "/policyValues",
            schemaPath: "#/properties/policyValues/required",
            keyword: "required",
            params: { missingProperty: "project.ship_gate.policy" },
            message: "must have required property '" + "project.ship_gate.policy" + "'",
          };
          if (vErrors === null) {
            vErrors = [err20];
          } else {
            vErrors.push(err20);
          }
          errors++;
        }
        if (data6["ci.tainted_mode"] === undefined) {
          const err21 = {
            instancePath: instancePath + "/policyValues",
            schemaPath: "#/properties/policyValues/required",
            keyword: "required",
            params: { missingProperty: "ci.tainted_mode" },
            message: "must have required property '" + "ci.tainted_mode" + "'",
          };
          if (vErrors === null) {
            vErrors = [err21];
          } else {
            vErrors.push(err21);
          }
          errors++;
        }
        if (data6["research.sensitive_web"] === undefined) {
          const err22 = {
            instancePath: instancePath + "/policyValues",
            schemaPath: "#/properties/policyValues/required",
            keyword: "required",
            params: { missingProperty: "research.sensitive_web" },
            message: "must have required property '" + "research.sensitive_web" + "'",
          };
          if (vErrors === null) {
            vErrors = [err22];
          } else {
            vErrors.push(err22);
          }
          errors++;
        }
        if (data6["policy.research.mode"] === undefined) {
          const err23 = {
            instancePath: instancePath + "/policyValues",
            schemaPath: "#/properties/policyValues/required",
            keyword: "required",
            params: { missingProperty: "policy.research.mode" },
            message: "must have required property '" + "policy.research.mode" + "'",
          };
          if (vErrors === null) {
            vErrors = [err23];
          } else {
            vErrors.push(err23);
          }
          errors++;
        }
        if (data6["policy.approval.t2_quorum_allowed"] === undefined) {
          const err24 = {
            instancePath: instancePath + "/policyValues",
            schemaPath: "#/properties/policyValues/required",
            keyword: "required",
            params: { missingProperty: "policy.approval.t2_quorum_allowed" },
            message: "must have required property '" + "policy.approval.t2_quorum_allowed" + "'",
          };
          if (vErrors === null) {
            vErrors = [err24];
          } else {
            vErrors.push(err24);
          }
          errors++;
        }
        if (data6["approvals.approver"] === undefined) {
          const err25 = {
            instancePath: instancePath + "/policyValues",
            schemaPath: "#/properties/policyValues/required",
            keyword: "required",
            params: { missingProperty: "approvals.approver" },
            message: "must have required property '" + "approvals.approver" + "'",
          };
          if (vErrors === null) {
            vErrors = [err25];
          } else {
            vErrors.push(err25);
          }
          errors++;
        }
        if (data6["taint.pinned_dependencies"] === undefined) {
          const err26 = {
            instancePath: instancePath + "/policyValues",
            schemaPath: "#/properties/policyValues/required",
            keyword: "required",
            params: { missingProperty: "taint.pinned_dependencies" },
            message: "must have required property '" + "taint.pinned_dependencies" + "'",
          };
          if (vErrors === null) {
            vErrors = [err26];
          } else {
            vErrors.push(err26);
          }
          errors++;
        }
        if (data6["secrets.on_detect"] === undefined) {
          const err27 = {
            instancePath: instancePath + "/policyValues",
            schemaPath: "#/properties/policyValues/required",
            keyword: "required",
            params: { missingProperty: "secrets.on_detect" },
            message: "must have required property '" + "secrets.on_detect" + "'",
          };
          if (vErrors === null) {
            vErrors = [err27];
          } else {
            vErrors.push(err27);
          }
          errors++;
        }
        for (const key1 in data6) {
          if (
            !(
              key1 === "project.ship_gate.policy" ||
              key1 === "ci.tainted_mode" ||
              key1 === "research.sensitive_web" ||
              key1 === "policy.research.mode" ||
              key1 === "policy.approval.t2_quorum_allowed" ||
              key1 === "approvals.approver" ||
              key1 === "taint.pinned_dependencies" ||
              key1 === "secrets.on_detect"
            )
          ) {
            const err28 = {
              instancePath: instancePath + "/policyValues",
              schemaPath: "#/properties/policyValues/additionalProperties",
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
        if (data6["project.ship_gate.policy"] !== undefined) {
          let data7 = data6["project.ship_gate.policy"];
          if (typeof data7 !== "string") {
            const err29 = {
              instancePath: instancePath + "/policyValues/project.ship_gate.policy",
              schemaPath: "#/properties/policyValues/properties/project.ship_gate.policy/type",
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
          if (!(data7 === "always_ask" || data7 === "two_way_auto")) {
            const err30 = {
              instancePath: instancePath + "/policyValues/project.ship_gate.policy",
              schemaPath: "#/properties/policyValues/properties/project.ship_gate.policy/enum",
              keyword: "enum",
              params: { allowedValues: schema37.properties.policyValues.properties["project.ship_gate.policy"].enum },
              message: "must be equal to one of the allowed values",
            };
            if (vErrors === null) {
              vErrors = [err30];
            } else {
              vErrors.push(err30);
            }
            errors++;
          }
        }
        if (data6["ci.tainted_mode"] !== undefined) {
          let data8 = data6["ci.tainted_mode"];
          if (typeof data8 !== "string") {
            const err31 = {
              instancePath: instancePath + "/policyValues/ci.tainted_mode",
              schemaPath: "#/properties/policyValues/properties/ci.tainted_mode/type",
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
          if (!(data8 === "deny" || data8 === "after_approval" || data8 === "restricted_runner")) {
            const err32 = {
              instancePath: instancePath + "/policyValues/ci.tainted_mode",
              schemaPath: "#/properties/policyValues/properties/ci.tainted_mode/enum",
              keyword: "enum",
              params: { allowedValues: schema37.properties.policyValues.properties["ci.tainted_mode"].enum },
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
        if (data6["research.sensitive_web"] !== undefined) {
          let data9 = data6["research.sensitive_web"];
          if (typeof data9 !== "string") {
            const err33 = {
              instancePath: instancePath + "/policyValues/research.sensitive_web",
              schemaPath: "#/properties/policyValues/properties/research.sensitive_web/type",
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
          if (
            !(
              data9 === "deny" ||
              data9 === "release" ||
              data9 === "trusted_origins" ||
              data9 === "deterministic_release"
            )
          ) {
            const err34 = {
              instancePath: instancePath + "/policyValues/research.sensitive_web",
              schemaPath: "#/properties/policyValues/properties/research.sensitive_web/enum",
              keyword: "enum",
              params: { allowedValues: schema37.properties.policyValues.properties["research.sensitive_web"].enum },
              message: "must be equal to one of the allowed values",
            };
            if (vErrors === null) {
              vErrors = [err34];
            } else {
              vErrors.push(err34);
            }
            errors++;
          }
        }
        if (data6["policy.research.mode"] !== undefined) {
          let data10 = data6["policy.research.mode"];
          if (typeof data10 !== "string") {
            const err35 = {
              instancePath: instancePath + "/policyValues/policy.research.mode",
              schemaPath: "#/properties/policyValues/properties/policy.research.mode/type",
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
          if (!(data10 === "code_only" || data10 === "code_first" || data10 === "web_only")) {
            const err36 = {
              instancePath: instancePath + "/policyValues/policy.research.mode",
              schemaPath: "#/properties/policyValues/properties/policy.research.mode/enum",
              keyword: "enum",
              params: { allowedValues: schema37.properties.policyValues.properties["policy.research.mode"].enum },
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
        if (data6["policy.approval.t2_quorum_allowed"] !== undefined) {
          if (typeof data6["policy.approval.t2_quorum_allowed"] !== "boolean") {
            const err37 = {
              instancePath: instancePath + "/policyValues/policy.approval.t2_quorum_allowed",
              schemaPath: "#/properties/policyValues/properties/policy.approval.t2_quorum_allowed/type",
              keyword: "type",
              params: { type: "boolean" },
              message: "must be boolean",
            };
            if (vErrors === null) {
              vErrors = [err37];
            } else {
              vErrors.push(err37);
            }
            errors++;
          }
        }
        if (data6["approvals.approver"] !== undefined) {
          let data12 = data6["approvals.approver"];
          if (typeof data12 !== "string") {
            const err38 = {
              instancePath: instancePath + "/policyValues/approvals.approver",
              schemaPath: "#/properties/policyValues/properties/approvals.approver/type",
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
          if (!(data12 === "owner" || data12 === "delegated_role")) {
            const err39 = {
              instancePath: instancePath + "/policyValues/approvals.approver",
              schemaPath: "#/properties/policyValues/properties/approvals.approver/enum",
              keyword: "enum",
              params: { allowedValues: schema37.properties.policyValues.properties["approvals.approver"].enum },
              message: "must be equal to one of the allowed values",
            };
            if (vErrors === null) {
              vErrors = [err39];
            } else {
              vErrors.push(err39);
            }
            errors++;
          }
        }
        if (data6["taint.pinned_dependencies"] !== undefined) {
          let data13 = data6["taint.pinned_dependencies"];
          if (typeof data13 !== "string") {
            const err40 = {
              instancePath: instancePath + "/policyValues/taint.pinned_dependencies",
              schemaPath: "#/properties/policyValues/properties/taint.pinned_dependencies/type",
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
          if (!(data13 === "untrusted" || data13 === "trusted")) {
            const err41 = {
              instancePath: instancePath + "/policyValues/taint.pinned_dependencies",
              schemaPath: "#/properties/policyValues/properties/taint.pinned_dependencies/enum",
              keyword: "enum",
              params: { allowedValues: schema37.properties.policyValues.properties["taint.pinned_dependencies"].enum },
              message: "must be equal to one of the allowed values",
            };
            if (vErrors === null) {
              vErrors = [err41];
            } else {
              vErrors.push(err41);
            }
            errors++;
          }
        }
        if (data6["secrets.on_detect"] !== undefined) {
          if ("quarantine" !== data6["secrets.on_detect"]) {
            const err42 = {
              instancePath: instancePath + "/policyValues/secrets.on_detect",
              schemaPath: "#/properties/policyValues/properties/secrets.on_detect/const",
              keyword: "const",
              params: { allowedValue: "quarantine" },
              message: "must be equal to constant",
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
          instancePath: instancePath + "/policyValues",
          schemaPath: "#/properties/policyValues/type",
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
    if (data.workSettingValues !== undefined) {
      let data15 = data.workSettingValues;
      if (data15 && typeof data15 == "object" && !Array.isArray(data15)) {
        if (data15["project.attach.interactive_allowed"] === undefined) {
          const err44 = {
            instancePath: instancePath + "/workSettingValues",
            schemaPath: "#/properties/workSettingValues/required",
            keyword: "required",
            params: { missingProperty: "project.attach.interactive_allowed" },
            message: "must have required property '" + "project.attach.interactive_allowed" + "'",
          };
          if (vErrors === null) {
            vErrors = [err44];
          } else {
            vErrors.push(err44);
          }
          errors++;
        }
        if (data15["project.intake.untrusted_comments"] === undefined) {
          const err45 = {
            instancePath: instancePath + "/workSettingValues",
            schemaPath: "#/properties/workSettingValues/required",
            keyword: "required",
            params: { missingProperty: "project.intake.untrusted_comments" },
            message: "must have required property '" + "project.intake.untrusted_comments" + "'",
          };
          if (vErrors === null) {
            vErrors = [err45];
          } else {
            vErrors.push(err45);
          }
          errors++;
        }
        for (const key2 in data15) {
          if (!(key2 === "project.attach.interactive_allowed" || key2 === "project.intake.untrusted_comments")) {
            const err46 = {
              instancePath: instancePath + "/workSettingValues",
              schemaPath: "#/properties/workSettingValues/additionalProperties",
              keyword: "additionalProperties",
              params: { additionalProperty: key2 },
              message: "must NOT have additional properties",
            };
            if (vErrors === null) {
              vErrors = [err46];
            } else {
              vErrors.push(err46);
            }
            errors++;
          }
        }
        if (data15["project.attach.interactive_allowed"] !== undefined) {
          if (typeof data15["project.attach.interactive_allowed"] !== "boolean") {
            const err47 = {
              instancePath: instancePath + "/workSettingValues/project.attach.interactive_allowed",
              schemaPath: "#/properties/workSettingValues/properties/project.attach.interactive_allowed/type",
              keyword: "type",
              params: { type: "boolean" },
              message: "must be boolean",
            };
            if (vErrors === null) {
              vErrors = [err47];
            } else {
              vErrors.push(err47);
            }
            errors++;
          }
        }
        if (data15["project.intake.untrusted_comments"] !== undefined) {
          let data17 = data15["project.intake.untrusted_comments"];
          if (typeof data17 !== "string") {
            const err48 = {
              instancePath: instancePath + "/workSettingValues/project.intake.untrusted_comments",
              schemaPath: "#/properties/workSettingValues/properties/project.intake.untrusted_comments/type",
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
          if (!(data17 === "quote_as_data" || data17 === "ignore")) {
            const err49 = {
              instancePath: instancePath + "/workSettingValues/project.intake.untrusted_comments",
              schemaPath: "#/properties/workSettingValues/properties/project.intake.untrusted_comments/enum",
              keyword: "enum",
              params: {
                allowedValues:
                  schema37.properties.workSettingValues.properties["project.intake.untrusted_comments"].enum,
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
      } else {
        const err50 = {
          instancePath: instancePath + "/workSettingValues",
          schemaPath: "#/properties/workSettingValues/type",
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
    if (data.extraHardDeny !== undefined) {
      let data18 = data.extraHardDeny;
      if (Array.isArray(data18)) {
        const len0 = data18.length;
        for (let i0 = 0; i0 < len0; i0++) {
          let data19 = data18[i0];
          if (typeof data19 === "string") {
            if (!pattern4.test(data19)) {
              const err51 = {
                instancePath: instancePath + "/extraHardDeny/" + i0,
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
              instancePath: instancePath + "/extraHardDeny/" + i0,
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
        let i1 = data18.length;
        let j0;
        if (i1 > 1) {
          outer0: for (; i1--; ) {
            for (j0 = i1; j0--; ) {
              if (func0(data18[i1], data18[j0])) {
                const err53 = {
                  instancePath: instancePath + "/extraHardDeny",
                  schemaPath: "#/properties/extraHardDeny/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i1, j: j0 },
                  message: "must NOT have duplicate items (items ## " + j0 + " and " + i1 + " are identical)",
                };
                if (vErrors === null) {
                  vErrors = [err53];
                } else {
                  vErrors.push(err53);
                }
                errors++;
                break outer0;
              }
            }
          }
        }
      } else {
        const err54 = {
          instancePath: instancePath + "/extraHardDeny",
          schemaPath: "#/properties/extraHardDeny/type",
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
    if (data.tierOverrides !== undefined) {
      let data20 = data.tierOverrides;
      if (data20 && typeof data20 == "object" && !Array.isArray(data20)) {
        for (const key3 in data20) {
          if (!pattern17.test(key3)) {
            const err55 = {
              instancePath: instancePath + "/tierOverrides",
              schemaPath: "#/properties/tierOverrides/additionalProperties",
              keyword: "additionalProperties",
              params: { additionalProperty: key3 },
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
        for (const key4 in data20) {
          if (pattern17.test(key4)) {
            let data21 = data20[key4];
            if (typeof data21 !== "string") {
              const err56 = {
                instancePath: instancePath + "/tierOverrides/" + key4.replace(/~/g, "~0").replace(/\//g, "~1"),
                schemaPath:
                  "#/properties/tierOverrides/patternProperties/%5E(%3F!(%3F%3Aconstructor%7Cprototype)%24)%5Ba-z%5D%5Ba-z0-9_%5D%7B0%2C63%7D%24/type",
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
            if (!(data21 === "T1" || data21 === "T2" || data21 === "T3")) {
              const err57 = {
                instancePath: instancePath + "/tierOverrides/" + key4.replace(/~/g, "~0").replace(/\//g, "~1"),
                schemaPath:
                  "#/properties/tierOverrides/patternProperties/%5E(%3F!(%3F%3Aconstructor%7Cprototype)%24)%5Ba-z%5D%5Ba-z0-9_%5D%7B0%2C63%7D%24/enum",
                keyword: "enum",
                params: {
                  allowedValues:
                    schema37.properties.tierOverrides.patternProperties[
                      "^(?!(?:constructor|prototype)$)[a-z][a-z0-9_]{0,63}$"
                    ].enum,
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
        }
      } else {
        const err58 = {
          instancePath: instancePath + "/tierOverrides",
          schemaPath: "#/properties/tierOverrides/type",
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
      instancePath,
      schemaPath: "#/type",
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
  validate22.errors = vErrors;
  return errors === 0;
}
validate22.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateRoleDefinition = validate23;
const schema39 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:packs:RoleDefinition:1",
  title: "RoleDefinition",
  description: "A role and the limits on its context, access and effects.",
  type: "object",
  additionalProperties: false,
  required: [
    "schemaVersion",
    "roleId",
    "description",
    "modelClass",
    "writeAccess",
    "independentContext",
    "quorumEligible",
    "discretionaryEgress",
    "modes",
    "skills",
    "tools",
    "permittedEffectClasses",
  ],
  properties: {
    schemaVersion: { const: 1 },
    roleId: { type: "string", enum: ["lead", "researcher", "architect", "validator", "communicator"] },
    description: { type: "string", minLength: 1 },
    modelClass: { type: "string", enum: ["coding", "research", "deep_reasoning", "review", "fast"] },
    writeAccess: { type: "string", enum: ["none", "task_branch", "artifacts_only"] },
    independentContext: { type: "boolean" },
    quorumEligible: { type: "boolean" },
    distinctProviderFrom: {
      type: "array",
      uniqueItems: true,
      "x-factory-set": true,
      items: { type: "string", enum: ["lead", "researcher", "architect", "validator", "communicator"] },
    },
    discretionaryEgress: { type: "string", enum: ["forbidden", "mode_dependent"] },
    modes: {
      type: "array",
      minItems: 1,
      uniqueItems: true,
      "x-factory-set": true,
      items: { type: "string", enum: ["default", "code", "web"] },
    },
    skills: { type: "array", uniqueItems: true, "x-factory-set": true, items: { $ref: "urn:factory:common:Id:1" } },
    tools: {
      type: "array",
      uniqueItems: true,
      "x-factory-set": true,
      items: { type: "string", pattern: "^[a-z][a-z0-9_]{0,63}$" },
    },
    permittedEffectClasses: {
      type: "array",
      uniqueItems: true,
      "x-factory-set": true,
      items: { type: "string", pattern: "^[a-z][a-z0-9_]{0,63}$" },
    },
  },
};
function validate23(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:packs:RoleDefinition:1" */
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
    if (data.roleId === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "roleId" },
        message: "must have required property '" + "roleId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.description === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "description" },
        message: "must have required property '" + "description" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.modelClass === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "modelClass" },
        message: "must have required property '" + "modelClass" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.writeAccess === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "writeAccess" },
        message: "must have required property '" + "writeAccess" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.independentContext === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "independentContext" },
        message: "must have required property '" + "independentContext" + "'",
      };
      if (vErrors === null) {
        vErrors = [err5];
      } else {
        vErrors.push(err5);
      }
      errors++;
    }
    if (data.quorumEligible === undefined) {
      const err6 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "quorumEligible" },
        message: "must have required property '" + "quorumEligible" + "'",
      };
      if (vErrors === null) {
        vErrors = [err6];
      } else {
        vErrors.push(err6);
      }
      errors++;
    }
    if (data.discretionaryEgress === undefined) {
      const err7 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "discretionaryEgress" },
        message: "must have required property '" + "discretionaryEgress" + "'",
      };
      if (vErrors === null) {
        vErrors = [err7];
      } else {
        vErrors.push(err7);
      }
      errors++;
    }
    if (data.modes === undefined) {
      const err8 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "modes" },
        message: "must have required property '" + "modes" + "'",
      };
      if (vErrors === null) {
        vErrors = [err8];
      } else {
        vErrors.push(err8);
      }
      errors++;
    }
    if (data.skills === undefined) {
      const err9 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "skills" },
        message: "must have required property '" + "skills" + "'",
      };
      if (vErrors === null) {
        vErrors = [err9];
      } else {
        vErrors.push(err9);
      }
      errors++;
    }
    if (data.tools === undefined) {
      const err10 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "tools" },
        message: "must have required property '" + "tools" + "'",
      };
      if (vErrors === null) {
        vErrors = [err10];
      } else {
        vErrors.push(err10);
      }
      errors++;
    }
    if (data.permittedEffectClasses === undefined) {
      const err11 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "permittedEffectClasses" },
        message: "must have required property '" + "permittedEffectClasses" + "'",
      };
      if (vErrors === null) {
        vErrors = [err11];
      } else {
        vErrors.push(err11);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!func5.call(schema39.properties, key0)) {
        const err12 = {
          instancePath,
          schemaPath: "#/additionalProperties",
          keyword: "additionalProperties",
          params: { additionalProperty: key0 },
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
    if (data.schemaVersion !== undefined) {
      if (1 !== data.schemaVersion) {
        const err13 = {
          instancePath: instancePath + "/schemaVersion",
          schemaPath: "#/properties/schemaVersion/const",
          keyword: "const",
          params: { allowedValue: 1 },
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
    if (data.roleId !== undefined) {
      let data1 = data.roleId;
      if (typeof data1 !== "string") {
        const err14 = {
          instancePath: instancePath + "/roleId",
          schemaPath: "#/properties/roleId/type",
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
      if (
        !(
          data1 === "lead" ||
          data1 === "researcher" ||
          data1 === "architect" ||
          data1 === "validator" ||
          data1 === "communicator"
        )
      ) {
        const err15 = {
          instancePath: instancePath + "/roleId",
          schemaPath: "#/properties/roleId/enum",
          keyword: "enum",
          params: { allowedValues: schema39.properties.roleId.enum },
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
    if (data.description !== undefined) {
      let data2 = data.description;
      if (typeof data2 === "string") {
        if (func4(data2) < 1) {
          const err16 = {
            instancePath: instancePath + "/description",
            schemaPath: "#/properties/description/minLength",
            keyword: "minLength",
            params: { limit: 1 },
            message: "must NOT have fewer than 1 characters",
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
          instancePath: instancePath + "/description",
          schemaPath: "#/properties/description/type",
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
    if (data.modelClass !== undefined) {
      let data3 = data.modelClass;
      if (typeof data3 !== "string") {
        const err18 = {
          instancePath: instancePath + "/modelClass",
          schemaPath: "#/properties/modelClass/type",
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
      if (
        !(
          data3 === "coding" ||
          data3 === "research" ||
          data3 === "deep_reasoning" ||
          data3 === "review" ||
          data3 === "fast"
        )
      ) {
        const err19 = {
          instancePath: instancePath + "/modelClass",
          schemaPath: "#/properties/modelClass/enum",
          keyword: "enum",
          params: { allowedValues: schema39.properties.modelClass.enum },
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
    if (data.writeAccess !== undefined) {
      let data4 = data.writeAccess;
      if (typeof data4 !== "string") {
        const err20 = {
          instancePath: instancePath + "/writeAccess",
          schemaPath: "#/properties/writeAccess/type",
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
      if (!(data4 === "none" || data4 === "task_branch" || data4 === "artifacts_only")) {
        const err21 = {
          instancePath: instancePath + "/writeAccess",
          schemaPath: "#/properties/writeAccess/enum",
          keyword: "enum",
          params: { allowedValues: schema39.properties.writeAccess.enum },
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
    if (data.independentContext !== undefined) {
      if (typeof data.independentContext !== "boolean") {
        const err22 = {
          instancePath: instancePath + "/independentContext",
          schemaPath: "#/properties/independentContext/type",
          keyword: "type",
          params: { type: "boolean" },
          message: "must be boolean",
        };
        if (vErrors === null) {
          vErrors = [err22];
        } else {
          vErrors.push(err22);
        }
        errors++;
      }
    }
    if (data.quorumEligible !== undefined) {
      if (typeof data.quorumEligible !== "boolean") {
        const err23 = {
          instancePath: instancePath + "/quorumEligible",
          schemaPath: "#/properties/quorumEligible/type",
          keyword: "type",
          params: { type: "boolean" },
          message: "must be boolean",
        };
        if (vErrors === null) {
          vErrors = [err23];
        } else {
          vErrors.push(err23);
        }
        errors++;
      }
    }
    if (data.distinctProviderFrom !== undefined) {
      let data7 = data.distinctProviderFrom;
      if (Array.isArray(data7)) {
        const len0 = data7.length;
        for (let i0 = 0; i0 < len0; i0++) {
          let data8 = data7[i0];
          if (typeof data8 !== "string") {
            const err24 = {
              instancePath: instancePath + "/distinctProviderFrom/" + i0,
              schemaPath: "#/properties/distinctProviderFrom/items/type",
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
          if (
            !(
              data8 === "lead" ||
              data8 === "researcher" ||
              data8 === "architect" ||
              data8 === "validator" ||
              data8 === "communicator"
            )
          ) {
            const err25 = {
              instancePath: instancePath + "/distinctProviderFrom/" + i0,
              schemaPath: "#/properties/distinctProviderFrom/items/enum",
              keyword: "enum",
              params: { allowedValues: schema39.properties.distinctProviderFrom.items.enum },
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
        let i1 = data7.length;
        let j0;
        if (i1 > 1) {
          const indices0 = {};
          for (; i1--; ) {
            let item0 = data7[i1];
            if (typeof item0 !== "string") {
              continue;
            }
            if (typeof indices0[item0] == "number") {
              j0 = indices0[item0];
              const err26 = {
                instancePath: instancePath + "/distinctProviderFrom",
                schemaPath: "#/properties/distinctProviderFrom/uniqueItems",
                keyword: "uniqueItems",
                params: { i: i1, j: j0 },
                message: "must NOT have duplicate items (items ## " + j0 + " and " + i1 + " are identical)",
              };
              if (vErrors === null) {
                vErrors = [err26];
              } else {
                vErrors.push(err26);
              }
              errors++;
              break;
            }
            indices0[item0] = i1;
          }
        }
      } else {
        const err27 = {
          instancePath: instancePath + "/distinctProviderFrom",
          schemaPath: "#/properties/distinctProviderFrom/type",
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
    if (data.discretionaryEgress !== undefined) {
      let data9 = data.discretionaryEgress;
      if (typeof data9 !== "string") {
        const err28 = {
          instancePath: instancePath + "/discretionaryEgress",
          schemaPath: "#/properties/discretionaryEgress/type",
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
      if (!(data9 === "forbidden" || data9 === "mode_dependent")) {
        const err29 = {
          instancePath: instancePath + "/discretionaryEgress",
          schemaPath: "#/properties/discretionaryEgress/enum",
          keyword: "enum",
          params: { allowedValues: schema39.properties.discretionaryEgress.enum },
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
    if (data.modes !== undefined) {
      let data10 = data.modes;
      if (Array.isArray(data10)) {
        if (data10.length < 1) {
          const err30 = {
            instancePath: instancePath + "/modes",
            schemaPath: "#/properties/modes/minItems",
            keyword: "minItems",
            params: { limit: 1 },
            message: "must NOT have fewer than 1 items",
          };
          if (vErrors === null) {
            vErrors = [err30];
          } else {
            vErrors.push(err30);
          }
          errors++;
        }
        const len1 = data10.length;
        for (let i2 = 0; i2 < len1; i2++) {
          let data11 = data10[i2];
          if (typeof data11 !== "string") {
            const err31 = {
              instancePath: instancePath + "/modes/" + i2,
              schemaPath: "#/properties/modes/items/type",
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
          if (!(data11 === "default" || data11 === "code" || data11 === "web")) {
            const err32 = {
              instancePath: instancePath + "/modes/" + i2,
              schemaPath: "#/properties/modes/items/enum",
              keyword: "enum",
              params: { allowedValues: schema39.properties.modes.items.enum },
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
        let i3 = data10.length;
        let j1;
        if (i3 > 1) {
          const indices1 = {};
          for (; i3--; ) {
            let item1 = data10[i3];
            if (typeof item1 !== "string") {
              continue;
            }
            if (typeof indices1[item1] == "number") {
              j1 = indices1[item1];
              const err33 = {
                instancePath: instancePath + "/modes",
                schemaPath: "#/properties/modes/uniqueItems",
                keyword: "uniqueItems",
                params: { i: i3, j: j1 },
                message: "must NOT have duplicate items (items ## " + j1 + " and " + i3 + " are identical)",
              };
              if (vErrors === null) {
                vErrors = [err33];
              } else {
                vErrors.push(err33);
              }
              errors++;
              break;
            }
            indices1[item1] = i3;
          }
        }
      } else {
        const err34 = {
          instancePath: instancePath + "/modes",
          schemaPath: "#/properties/modes/type",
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
    if (data.skills !== undefined) {
      let data12 = data.skills;
      if (Array.isArray(data12)) {
        const len2 = data12.length;
        for (let i4 = 0; i4 < len2; i4++) {
          let data13 = data12[i4];
          if (typeof data13 === "string") {
            if (!pattern4.test(data13)) {
              const err35 = {
                instancePath: instancePath + "/skills/" + i4,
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
              instancePath: instancePath + "/skills/" + i4,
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
        let i5 = data12.length;
        let j2;
        if (i5 > 1) {
          outer0: for (; i5--; ) {
            for (j2 = i5; j2--; ) {
              if (func0(data12[i5], data12[j2])) {
                const err37 = {
                  instancePath: instancePath + "/skills",
                  schemaPath: "#/properties/skills/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i5, j: j2 },
                  message: "must NOT have duplicate items (items ## " + j2 + " and " + i5 + " are identical)",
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
          instancePath: instancePath + "/skills",
          schemaPath: "#/properties/skills/type",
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
    if (data.tools !== undefined) {
      let data14 = data.tools;
      if (Array.isArray(data14)) {
        const len3 = data14.length;
        for (let i6 = 0; i6 < len3; i6++) {
          let data15 = data14[i6];
          if (typeof data15 === "string") {
            if (!pattern5.test(data15)) {
              const err39 = {
                instancePath: instancePath + "/tools/" + i6,
                schemaPath: "#/properties/tools/items/pattern",
                keyword: "pattern",
                params: { pattern: "^[a-z][a-z0-9_]{0,63}$" },
                message: 'must match pattern "' + "^[a-z][a-z0-9_]{0,63}$" + '"',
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
              instancePath: instancePath + "/tools/" + i6,
              schemaPath: "#/properties/tools/items/type",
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
        let i7 = data14.length;
        let j3;
        if (i7 > 1) {
          const indices2 = {};
          for (; i7--; ) {
            let item2 = data14[i7];
            if (typeof item2 !== "string") {
              continue;
            }
            if (typeof indices2[item2] == "number") {
              j3 = indices2[item2];
              const err41 = {
                instancePath: instancePath + "/tools",
                schemaPath: "#/properties/tools/uniqueItems",
                keyword: "uniqueItems",
                params: { i: i7, j: j3 },
                message: "must NOT have duplicate items (items ## " + j3 + " and " + i7 + " are identical)",
              };
              if (vErrors === null) {
                vErrors = [err41];
              } else {
                vErrors.push(err41);
              }
              errors++;
              break;
            }
            indices2[item2] = i7;
          }
        }
      } else {
        const err42 = {
          instancePath: instancePath + "/tools",
          schemaPath: "#/properties/tools/type",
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
    if (data.permittedEffectClasses !== undefined) {
      let data16 = data.permittedEffectClasses;
      if (Array.isArray(data16)) {
        const len4 = data16.length;
        for (let i8 = 0; i8 < len4; i8++) {
          let data17 = data16[i8];
          if (typeof data17 === "string") {
            if (!pattern5.test(data17)) {
              const err43 = {
                instancePath: instancePath + "/permittedEffectClasses/" + i8,
                schemaPath: "#/properties/permittedEffectClasses/items/pattern",
                keyword: "pattern",
                params: { pattern: "^[a-z][a-z0-9_]{0,63}$" },
                message: 'must match pattern "' + "^[a-z][a-z0-9_]{0,63}$" + '"',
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
              instancePath: instancePath + "/permittedEffectClasses/" + i8,
              schemaPath: "#/properties/permittedEffectClasses/items/type",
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
        let i9 = data16.length;
        let j4;
        if (i9 > 1) {
          const indices3 = {};
          for (; i9--; ) {
            let item3 = data16[i9];
            if (typeof item3 !== "string") {
              continue;
            }
            if (typeof indices3[item3] == "number") {
              j4 = indices3[item3];
              const err45 = {
                instancePath: instancePath + "/permittedEffectClasses",
                schemaPath: "#/properties/permittedEffectClasses/uniqueItems",
                keyword: "uniqueItems",
                params: { i: i9, j: j4 },
                message: "must NOT have duplicate items (items ## " + j4 + " and " + i9 + " are identical)",
              };
              if (vErrors === null) {
                vErrors = [err45];
              } else {
                vErrors.push(err45);
              }
              errors++;
              break;
            }
            indices3[item3] = i9;
          }
        }
      } else {
        const err46 = {
          instancePath: instancePath + "/permittedEffectClasses",
          schemaPath: "#/properties/permittedEffectClasses/type",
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
  validate23.errors = vErrors;
  return errors === 0;
}
validate23.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateStageBinding = validate24;
const schema41 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:packs:StageBinding:1",
  title: "StageBinding",
  description: "Execution roles, checks and permitted effects for one stage of a work definition.",
  type: "object",
  additionalProperties: false,
  required: [
    "stageId",
    "primaryRole",
    "allowedDetourRoles",
    "parallelism",
    "gates",
    "hostedCiPolicy",
    "skills",
    "tools",
    "permittedEffectClasses",
  ],
  properties: {
    stageId: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
    primaryRole: { type: "string", enum: ["lead", "researcher", "architect", "validator", "communicator"] },
    allowedDetourRoles: {
      type: "array",
      uniqueItems: true,
      "x-factory-set": true,
      items: { type: "string", enum: ["lead", "researcher", "architect", "validator", "communicator"] },
    },
    parallelism: { type: "string", enum: ["single", "fan_out"] },
    gates: {
      type: "array",
      uniqueItems: true,
      "x-factory-set": true,
      items: {
        type: "string",
        enum: [
          "intake_readiness",
          "local_checks",
          "hosted_ci",
          "validator",
          "quorum",
          "check_in",
          "ship_gate",
          "human_checkpoint",
        ],
      },
    },
    hostedCiPolicy: { type: "string", enum: ["none", "untainted_or_restricted_runner", "after_ship_approval"] },
    skills: { type: "array", uniqueItems: true, "x-factory-set": true, items: { $ref: "urn:factory:common:Id:1" } },
    tools: {
      type: "array",
      uniqueItems: true,
      "x-factory-set": true,
      items: { type: "string", pattern: "^[a-z][a-z0-9_]{0,63}$" },
    },
    permittedEffectClasses: {
      type: "array",
      uniqueItems: true,
      "x-factory-set": true,
      items: { type: "string", pattern: "^[a-z][a-z0-9_]{0,63}$" },
    },
    checkInTriggers: {
      type: "object",
      additionalProperties: false,
      required: ["everyTurns", "everyMinutes", "sameFailureRepeats", "spendPercent"],
      properties: {
        everyTurns: { type: "integer", minimum: 1, maximum: 9007199254740991 },
        everyMinutes: { type: "integer", minimum: 1, maximum: 9007199254740991 },
        sameFailureRepeats: { type: "integer", minimum: 1, maximum: 9007199254740991 },
        spendPercent: { type: "integer", minimum: 1, maximum: 9007199254740991 },
      },
    },
  },
};
function validate24(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:packs:StageBinding:1" */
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
    if (data.stageId === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "stageId" },
        message: "must have required property '" + "stageId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.primaryRole === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "primaryRole" },
        message: "must have required property '" + "primaryRole" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.allowedDetourRoles === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "allowedDetourRoles" },
        message: "must have required property '" + "allowedDetourRoles" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.parallelism === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "parallelism" },
        message: "must have required property '" + "parallelism" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.gates === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "gates" },
        message: "must have required property '" + "gates" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.hostedCiPolicy === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "hostedCiPolicy" },
        message: "must have required property '" + "hostedCiPolicy" + "'",
      };
      if (vErrors === null) {
        vErrors = [err5];
      } else {
        vErrors.push(err5);
      }
      errors++;
    }
    if (data.skills === undefined) {
      const err6 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "skills" },
        message: "must have required property '" + "skills" + "'",
      };
      if (vErrors === null) {
        vErrors = [err6];
      } else {
        vErrors.push(err6);
      }
      errors++;
    }
    if (data.tools === undefined) {
      const err7 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "tools" },
        message: "must have required property '" + "tools" + "'",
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
    for (const key0 in data) {
      if (!func5.call(schema41.properties, key0)) {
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
    if (data.stageId !== undefined) {
      let data0 = data.stageId;
      if (typeof data0 === "string") {
        if (!pattern9.test(data0)) {
          const err10 = {
            instancePath: instancePath + "/stageId",
            schemaPath: "#/properties/stageId/pattern",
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
          instancePath: instancePath + "/stageId",
          schemaPath: "#/properties/stageId/type",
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
    if (data.primaryRole !== undefined) {
      let data1 = data.primaryRole;
      if (typeof data1 !== "string") {
        const err12 = {
          instancePath: instancePath + "/primaryRole",
          schemaPath: "#/properties/primaryRole/type",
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
          data1 === "lead" ||
          data1 === "researcher" ||
          data1 === "architect" ||
          data1 === "validator" ||
          data1 === "communicator"
        )
      ) {
        const err13 = {
          instancePath: instancePath + "/primaryRole",
          schemaPath: "#/properties/primaryRole/enum",
          keyword: "enum",
          params: { allowedValues: schema41.properties.primaryRole.enum },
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
    if (data.allowedDetourRoles !== undefined) {
      let data2 = data.allowedDetourRoles;
      if (Array.isArray(data2)) {
        const len0 = data2.length;
        for (let i0 = 0; i0 < len0; i0++) {
          let data3 = data2[i0];
          if (typeof data3 !== "string") {
            const err14 = {
              instancePath: instancePath + "/allowedDetourRoles/" + i0,
              schemaPath: "#/properties/allowedDetourRoles/items/type",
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
          if (
            !(
              data3 === "lead" ||
              data3 === "researcher" ||
              data3 === "architect" ||
              data3 === "validator" ||
              data3 === "communicator"
            )
          ) {
            const err15 = {
              instancePath: instancePath + "/allowedDetourRoles/" + i0,
              schemaPath: "#/properties/allowedDetourRoles/items/enum",
              keyword: "enum",
              params: { allowedValues: schema41.properties.allowedDetourRoles.items.enum },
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
        let i1 = data2.length;
        let j0;
        if (i1 > 1) {
          const indices0 = {};
          for (; i1--; ) {
            let item0 = data2[i1];
            if (typeof item0 !== "string") {
              continue;
            }
            if (typeof indices0[item0] == "number") {
              j0 = indices0[item0];
              const err16 = {
                instancePath: instancePath + "/allowedDetourRoles",
                schemaPath: "#/properties/allowedDetourRoles/uniqueItems",
                keyword: "uniqueItems",
                params: { i: i1, j: j0 },
                message: "must NOT have duplicate items (items ## " + j0 + " and " + i1 + " are identical)",
              };
              if (vErrors === null) {
                vErrors = [err16];
              } else {
                vErrors.push(err16);
              }
              errors++;
              break;
            }
            indices0[item0] = i1;
          }
        }
      } else {
        const err17 = {
          instancePath: instancePath + "/allowedDetourRoles",
          schemaPath: "#/properties/allowedDetourRoles/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err17];
        } else {
          vErrors.push(err17);
        }
        errors++;
      }
    }
    if (data.parallelism !== undefined) {
      let data4 = data.parallelism;
      if (typeof data4 !== "string") {
        const err18 = {
          instancePath: instancePath + "/parallelism",
          schemaPath: "#/properties/parallelism/type",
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
      if (!(data4 === "single" || data4 === "fan_out")) {
        const err19 = {
          instancePath: instancePath + "/parallelism",
          schemaPath: "#/properties/parallelism/enum",
          keyword: "enum",
          params: { allowedValues: schema41.properties.parallelism.enum },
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
    if (data.gates !== undefined) {
      let data5 = data.gates;
      if (Array.isArray(data5)) {
        const len1 = data5.length;
        for (let i2 = 0; i2 < len1; i2++) {
          let data6 = data5[i2];
          if (typeof data6 !== "string") {
            const err20 = {
              instancePath: instancePath + "/gates/" + i2,
              schemaPath: "#/properties/gates/items/type",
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
          if (
            !(
              data6 === "intake_readiness" ||
              data6 === "local_checks" ||
              data6 === "hosted_ci" ||
              data6 === "validator" ||
              data6 === "quorum" ||
              data6 === "check_in" ||
              data6 === "ship_gate" ||
              data6 === "human_checkpoint"
            )
          ) {
            const err21 = {
              instancePath: instancePath + "/gates/" + i2,
              schemaPath: "#/properties/gates/items/enum",
              keyword: "enum",
              params: { allowedValues: schema41.properties.gates.items.enum },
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
        let i3 = data5.length;
        let j1;
        if (i3 > 1) {
          const indices1 = {};
          for (; i3--; ) {
            let item1 = data5[i3];
            if (typeof item1 !== "string") {
              continue;
            }
            if (typeof indices1[item1] == "number") {
              j1 = indices1[item1];
              const err22 = {
                instancePath: instancePath + "/gates",
                schemaPath: "#/properties/gates/uniqueItems",
                keyword: "uniqueItems",
                params: { i: i3, j: j1 },
                message: "must NOT have duplicate items (items ## " + j1 + " and " + i3 + " are identical)",
              };
              if (vErrors === null) {
                vErrors = [err22];
              } else {
                vErrors.push(err22);
              }
              errors++;
              break;
            }
            indices1[item1] = i3;
          }
        }
      } else {
        const err23 = {
          instancePath: instancePath + "/gates",
          schemaPath: "#/properties/gates/type",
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
    if (data.hostedCiPolicy !== undefined) {
      let data7 = data.hostedCiPolicy;
      if (typeof data7 !== "string") {
        const err24 = {
          instancePath: instancePath + "/hostedCiPolicy",
          schemaPath: "#/properties/hostedCiPolicy/type",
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
      if (!(data7 === "none" || data7 === "untainted_or_restricted_runner" || data7 === "after_ship_approval")) {
        const err25 = {
          instancePath: instancePath + "/hostedCiPolicy",
          schemaPath: "#/properties/hostedCiPolicy/enum",
          keyword: "enum",
          params: { allowedValues: schema41.properties.hostedCiPolicy.enum },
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
    if (data.skills !== undefined) {
      let data8 = data.skills;
      if (Array.isArray(data8)) {
        const len2 = data8.length;
        for (let i4 = 0; i4 < len2; i4++) {
          let data9 = data8[i4];
          if (typeof data9 === "string") {
            if (!pattern4.test(data9)) {
              const err26 = {
                instancePath: instancePath + "/skills/" + i4,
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
              instancePath: instancePath + "/skills/" + i4,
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
        let i5 = data8.length;
        let j2;
        if (i5 > 1) {
          outer0: for (; i5--; ) {
            for (j2 = i5; j2--; ) {
              if (func0(data8[i5], data8[j2])) {
                const err28 = {
                  instancePath: instancePath + "/skills",
                  schemaPath: "#/properties/skills/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i5, j: j2 },
                  message: "must NOT have duplicate items (items ## " + j2 + " and " + i5 + " are identical)",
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
          instancePath: instancePath + "/skills",
          schemaPath: "#/properties/skills/type",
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
    if (data.tools !== undefined) {
      let data10 = data.tools;
      if (Array.isArray(data10)) {
        const len3 = data10.length;
        for (let i6 = 0; i6 < len3; i6++) {
          let data11 = data10[i6];
          if (typeof data11 === "string") {
            if (!pattern5.test(data11)) {
              const err30 = {
                instancePath: instancePath + "/tools/" + i6,
                schemaPath: "#/properties/tools/items/pattern",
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
              instancePath: instancePath + "/tools/" + i6,
              schemaPath: "#/properties/tools/items/type",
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
        let i7 = data10.length;
        let j3;
        if (i7 > 1) {
          const indices2 = {};
          for (; i7--; ) {
            let item2 = data10[i7];
            if (typeof item2 !== "string") {
              continue;
            }
            if (typeof indices2[item2] == "number") {
              j3 = indices2[item2];
              const err32 = {
                instancePath: instancePath + "/tools",
                schemaPath: "#/properties/tools/uniqueItems",
                keyword: "uniqueItems",
                params: { i: i7, j: j3 },
                message: "must NOT have duplicate items (items ## " + j3 + " and " + i7 + " are identical)",
              };
              if (vErrors === null) {
                vErrors = [err32];
              } else {
                vErrors.push(err32);
              }
              errors++;
              break;
            }
            indices2[item2] = i7;
          }
        }
      } else {
        const err33 = {
          instancePath: instancePath + "/tools",
          schemaPath: "#/properties/tools/type",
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
    if (data.permittedEffectClasses !== undefined) {
      let data12 = data.permittedEffectClasses;
      if (Array.isArray(data12)) {
        const len4 = data12.length;
        for (let i8 = 0; i8 < len4; i8++) {
          let data13 = data12[i8];
          if (typeof data13 === "string") {
            if (!pattern5.test(data13)) {
              const err34 = {
                instancePath: instancePath + "/permittedEffectClasses/" + i8,
                schemaPath: "#/properties/permittedEffectClasses/items/pattern",
                keyword: "pattern",
                params: { pattern: "^[a-z][a-z0-9_]{0,63}$" },
                message: 'must match pattern "' + "^[a-z][a-z0-9_]{0,63}$" + '"',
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
              instancePath: instancePath + "/permittedEffectClasses/" + i8,
              schemaPath: "#/properties/permittedEffectClasses/items/type",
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
        let i9 = data12.length;
        let j4;
        if (i9 > 1) {
          const indices3 = {};
          for (; i9--; ) {
            let item3 = data12[i9];
            if (typeof item3 !== "string") {
              continue;
            }
            if (typeof indices3[item3] == "number") {
              j4 = indices3[item3];
              const err36 = {
                instancePath: instancePath + "/permittedEffectClasses",
                schemaPath: "#/properties/permittedEffectClasses/uniqueItems",
                keyword: "uniqueItems",
                params: { i: i9, j: j4 },
                message: "must NOT have duplicate items (items ## " + j4 + " and " + i9 + " are identical)",
              };
              if (vErrors === null) {
                vErrors = [err36];
              } else {
                vErrors.push(err36);
              }
              errors++;
              break;
            }
            indices3[item3] = i9;
          }
        }
      } else {
        const err37 = {
          instancePath: instancePath + "/permittedEffectClasses",
          schemaPath: "#/properties/permittedEffectClasses/type",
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
    if (data.checkInTriggers !== undefined) {
      let data14 = data.checkInTriggers;
      if (data14 && typeof data14 == "object" && !Array.isArray(data14)) {
        if (data14.everyTurns === undefined) {
          const err38 = {
            instancePath: instancePath + "/checkInTriggers",
            schemaPath: "#/properties/checkInTriggers/required",
            keyword: "required",
            params: { missingProperty: "everyTurns" },
            message: "must have required property '" + "everyTurns" + "'",
          };
          if (vErrors === null) {
            vErrors = [err38];
          } else {
            vErrors.push(err38);
          }
          errors++;
        }
        if (data14.everyMinutes === undefined) {
          const err39 = {
            instancePath: instancePath + "/checkInTriggers",
            schemaPath: "#/properties/checkInTriggers/required",
            keyword: "required",
            params: { missingProperty: "everyMinutes" },
            message: "must have required property '" + "everyMinutes" + "'",
          };
          if (vErrors === null) {
            vErrors = [err39];
          } else {
            vErrors.push(err39);
          }
          errors++;
        }
        if (data14.sameFailureRepeats === undefined) {
          const err40 = {
            instancePath: instancePath + "/checkInTriggers",
            schemaPath: "#/properties/checkInTriggers/required",
            keyword: "required",
            params: { missingProperty: "sameFailureRepeats" },
            message: "must have required property '" + "sameFailureRepeats" + "'",
          };
          if (vErrors === null) {
            vErrors = [err40];
          } else {
            vErrors.push(err40);
          }
          errors++;
        }
        if (data14.spendPercent === undefined) {
          const err41 = {
            instancePath: instancePath + "/checkInTriggers",
            schemaPath: "#/properties/checkInTriggers/required",
            keyword: "required",
            params: { missingProperty: "spendPercent" },
            message: "must have required property '" + "spendPercent" + "'",
          };
          if (vErrors === null) {
            vErrors = [err41];
          } else {
            vErrors.push(err41);
          }
          errors++;
        }
        for (const key1 in data14) {
          if (
            !(
              key1 === "everyTurns" ||
              key1 === "everyMinutes" ||
              key1 === "sameFailureRepeats" ||
              key1 === "spendPercent"
            )
          ) {
            const err42 = {
              instancePath: instancePath + "/checkInTriggers",
              schemaPath: "#/properties/checkInTriggers/additionalProperties",
              keyword: "additionalProperties",
              params: { additionalProperty: key1 },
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
        if (data14.everyTurns !== undefined) {
          let data15 = data14.everyTurns;
          if (!(typeof data15 == "number" && !(data15 % 1) && !isNaN(data15) && isFinite(data15))) {
            const err43 = {
              instancePath: instancePath + "/checkInTriggers/everyTurns",
              schemaPath: "#/properties/checkInTriggers/properties/everyTurns/type",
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
                instancePath: instancePath + "/checkInTriggers/everyTurns",
                schemaPath: "#/properties/checkInTriggers/properties/everyTurns/maximum",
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
                instancePath: instancePath + "/checkInTriggers/everyTurns",
                schemaPath: "#/properties/checkInTriggers/properties/everyTurns/minimum",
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
        if (data14.everyMinutes !== undefined) {
          let data16 = data14.everyMinutes;
          if (!(typeof data16 == "number" && !(data16 % 1) && !isNaN(data16) && isFinite(data16))) {
            const err46 = {
              instancePath: instancePath + "/checkInTriggers/everyMinutes",
              schemaPath: "#/properties/checkInTriggers/properties/everyMinutes/type",
              keyword: "type",
              params: { type: "integer" },
              message: "must be integer",
            };
            if (vErrors === null) {
              vErrors = [err46];
            } else {
              vErrors.push(err46);
            }
            errors++;
          }
          if (typeof data16 == "number" && isFinite(data16)) {
            if (data16 > 9007199254740991 || isNaN(data16)) {
              const err47 = {
                instancePath: instancePath + "/checkInTriggers/everyMinutes",
                schemaPath: "#/properties/checkInTriggers/properties/everyMinutes/maximum",
                keyword: "maximum",
                params: { comparison: "<=", limit: 9007199254740991 },
                message: "must be <= 9007199254740991",
              };
              if (vErrors === null) {
                vErrors = [err47];
              } else {
                vErrors.push(err47);
              }
              errors++;
            }
            if (data16 < 1 || isNaN(data16)) {
              const err48 = {
                instancePath: instancePath + "/checkInTriggers/everyMinutes",
                schemaPath: "#/properties/checkInTriggers/properties/everyMinutes/minimum",
                keyword: "minimum",
                params: { comparison: ">=", limit: 1 },
                message: "must be >= 1",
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
        if (data14.sameFailureRepeats !== undefined) {
          let data17 = data14.sameFailureRepeats;
          if (!(typeof data17 == "number" && !(data17 % 1) && !isNaN(data17) && isFinite(data17))) {
            const err49 = {
              instancePath: instancePath + "/checkInTriggers/sameFailureRepeats",
              schemaPath: "#/properties/checkInTriggers/properties/sameFailureRepeats/type",
              keyword: "type",
              params: { type: "integer" },
              message: "must be integer",
            };
            if (vErrors === null) {
              vErrors = [err49];
            } else {
              vErrors.push(err49);
            }
            errors++;
          }
          if (typeof data17 == "number" && isFinite(data17)) {
            if (data17 > 9007199254740991 || isNaN(data17)) {
              const err50 = {
                instancePath: instancePath + "/checkInTriggers/sameFailureRepeats",
                schemaPath: "#/properties/checkInTriggers/properties/sameFailureRepeats/maximum",
                keyword: "maximum",
                params: { comparison: "<=", limit: 9007199254740991 },
                message: "must be <= 9007199254740991",
              };
              if (vErrors === null) {
                vErrors = [err50];
              } else {
                vErrors.push(err50);
              }
              errors++;
            }
            if (data17 < 1 || isNaN(data17)) {
              const err51 = {
                instancePath: instancePath + "/checkInTriggers/sameFailureRepeats",
                schemaPath: "#/properties/checkInTriggers/properties/sameFailureRepeats/minimum",
                keyword: "minimum",
                params: { comparison: ">=", limit: 1 },
                message: "must be >= 1",
              };
              if (vErrors === null) {
                vErrors = [err51];
              } else {
                vErrors.push(err51);
              }
              errors++;
            }
          }
        }
        if (data14.spendPercent !== undefined) {
          let data18 = data14.spendPercent;
          if (!(typeof data18 == "number" && !(data18 % 1) && !isNaN(data18) && isFinite(data18))) {
            const err52 = {
              instancePath: instancePath + "/checkInTriggers/spendPercent",
              schemaPath: "#/properties/checkInTriggers/properties/spendPercent/type",
              keyword: "type",
              params: { type: "integer" },
              message: "must be integer",
            };
            if (vErrors === null) {
              vErrors = [err52];
            } else {
              vErrors.push(err52);
            }
            errors++;
          }
          if (typeof data18 == "number" && isFinite(data18)) {
            if (data18 > 9007199254740991 || isNaN(data18)) {
              const err53 = {
                instancePath: instancePath + "/checkInTriggers/spendPercent",
                schemaPath: "#/properties/checkInTriggers/properties/spendPercent/maximum",
                keyword: "maximum",
                params: { comparison: "<=", limit: 9007199254740991 },
                message: "must be <= 9007199254740991",
              };
              if (vErrors === null) {
                vErrors = [err53];
              } else {
                vErrors.push(err53);
              }
              errors++;
            }
            if (data18 < 1 || isNaN(data18)) {
              const err54 = {
                instancePath: instancePath + "/checkInTriggers/spendPercent",
                schemaPath: "#/properties/checkInTriggers/properties/spendPercent/minimum",
                keyword: "minimum",
                params: { comparison: ">=", limit: 1 },
                message: "must be >= 1",
              };
              if (vErrors === null) {
                vErrors = [err54];
              } else {
                vErrors.push(err54);
              }
              errors++;
            }
          }
        }
      } else {
        const err55 = {
          instancePath: instancePath + "/checkInTriggers",
          schemaPath: "#/properties/checkInTriggers/type",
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
  validate24.errors = vErrors;
  return errors === 0;
}
validate24.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateWorkTypeBudget = validate25;
const schema43 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:packs:WorkTypeBudget:1",
  title: "WorkTypeBudget",
  description: "Token and time limits with whole percentage thresholds that may exceed 100.",
  type: "object",
  additionalProperties: false,
  required: ["softTokenBudget", "warnPercent", "maxDurationMs"],
  properties: {
    softTokenBudget: { type: "integer", minimum: 1, maximum: 9007199254740991 },
    warnPercent: {
      type: "array",
      uniqueItems: true,
      "x-factory-set": true,
      items: { type: "integer", minimum: 1, maximum: 9007199254740991 },
    },
    maxDurationMs: { type: "integer", minimum: 1, maximum: 9007199254740991 },
  },
};
function validate25(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:packs:WorkTypeBudget:1" */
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
    if (data.softTokenBudget === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "softTokenBudget" },
        message: "must have required property '" + "softTokenBudget" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.warnPercent === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "warnPercent" },
        message: "must have required property '" + "warnPercent" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.maxDurationMs === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "maxDurationMs" },
        message: "must have required property '" + "maxDurationMs" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "softTokenBudget" || key0 === "warnPercent" || key0 === "maxDurationMs")) {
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
    if (data.softTokenBudget !== undefined) {
      let data0 = data.softTokenBudget;
      if (!(typeof data0 == "number" && !(data0 % 1) && !isNaN(data0) && isFinite(data0))) {
        const err4 = {
          instancePath: instancePath + "/softTokenBudget",
          schemaPath: "#/properties/softTokenBudget/type",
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
            instancePath: instancePath + "/softTokenBudget",
            schemaPath: "#/properties/softTokenBudget/maximum",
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
            instancePath: instancePath + "/softTokenBudget",
            schemaPath: "#/properties/softTokenBudget/minimum",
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
    if (data.warnPercent !== undefined) {
      let data1 = data.warnPercent;
      if (Array.isArray(data1)) {
        const len0 = data1.length;
        for (let i0 = 0; i0 < len0; i0++) {
          let data2 = data1[i0];
          if (!(typeof data2 == "number" && !(data2 % 1) && !isNaN(data2) && isFinite(data2))) {
            const err7 = {
              instancePath: instancePath + "/warnPercent/" + i0,
              schemaPath: "#/properties/warnPercent/items/type",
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
                instancePath: instancePath + "/warnPercent/" + i0,
                schemaPath: "#/properties/warnPercent/items/maximum",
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
                instancePath: instancePath + "/warnPercent/" + i0,
                schemaPath: "#/properties/warnPercent/items/minimum",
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
        let i1 = data1.length;
        let j0;
        if (i1 > 1) {
          const indices0 = {};
          for (; i1--; ) {
            let item0 = data1[i1];
            if (!(typeof item0 == "number" && !(item0 % 1) && !isNaN(item0) && isFinite(item0))) {
              continue;
            }
            if (typeof indices0[item0] == "number") {
              j0 = indices0[item0];
              const err10 = {
                instancePath: instancePath + "/warnPercent",
                schemaPath: "#/properties/warnPercent/uniqueItems",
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
              break;
            }
            indices0[item0] = i1;
          }
        }
      } else {
        const err11 = {
          instancePath: instancePath + "/warnPercent",
          schemaPath: "#/properties/warnPercent/type",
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
    if (data.maxDurationMs !== undefined) {
      let data3 = data.maxDurationMs;
      if (!(typeof data3 == "number" && !(data3 % 1) && !isNaN(data3) && isFinite(data3))) {
        const err12 = {
          instancePath: instancePath + "/maxDurationMs",
          schemaPath: "#/properties/maxDurationMs/type",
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
            instancePath: instancePath + "/maxDurationMs",
            schemaPath: "#/properties/maxDurationMs/maximum",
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
            instancePath: instancePath + "/maxDurationMs",
            schemaPath: "#/properties/maxDurationMs/minimum",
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
export const validateWorkTypePackEntry = validate26;
const schema44 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:packs:WorkTypePackEntry:1",
  title: "WorkTypePackEntry",
  description: "A work definition with its execution settings and stage bindings.",
  type: "object",
  additionalProperties: false,
  required: [
    "schemaVersion",
    "description",
    "definition",
    "verificationLevel",
    "humanInteraction",
    "mergePolicy",
    "defaultBudget",
    "workTypeSkills",
    "workTypeTools",
    "stageBindings",
  ],
  properties: {
    schemaVersion: { const: 1 },
    description: { type: "string", minLength: 1 },
    definition: { $ref: "urn:factory:work:WorkDefinition:1" },
    verificationLevel: { type: "string", enum: ["minimal", "standard", "full"] },
    humanInteraction: { type: "string", enum: ["autonomous", "gated", "collaborative"] },
    mergePolicy: { type: "string", enum: ["forbidden", "ship_gate", "human_only"] },
    defaultBudget: { $ref: "urn:factory:packs:WorkTypeBudget:1" },
    workTypeSkills: {
      type: "array",
      uniqueItems: true,
      "x-factory-set": true,
      items: { $ref: "urn:factory:common:Id:1" },
    },
    workTypeTools: {
      type: "array",
      uniqueItems: true,
      "x-factory-set": true,
      items: { type: "string", pattern: "^[a-z][a-z0-9_]{0,63}$" },
    },
    stageBindings: { type: "array", minItems: 1, items: { $ref: "urn:factory:packs:StageBinding:1" } },
    settingsDefaults: {
      description: "Work-type values only. Check-in thresholds use whole percentages in stage bindings.",
      type: "object",
      additionalProperties: false,
      properties: {
        "leases.max_wait_hold": { $ref: "urn:factory:common:Duration:1" },
        "poc.time_box": { $ref: "urn:factory:common:Duration:1" },
        "channel.ask_deadline": { $ref: "urn:factory:common:Duration:1" },
        "session.skills": {
          type: "array",
          uniqueItems: true,
          "x-factory-set": true,
          items: { $ref: "urn:factory:common:Id:1" },
        },
        "session.tools": {
          type: "array",
          uniqueItems: true,
          "x-factory-set": true,
          items: { type: "string", pattern: "^[a-z][a-z0-9_]{0,63}$" },
        },
        "policy.hard_deny": {
          type: "array",
          uniqueItems: true,
          "x-factory-set": true,
          items: { $ref: "urn:factory:common:Id:1" },
        },
        "project.bindings.{role}": {
          type: "object",
          "x-factory-map": { key: "^(?!(?:constructor|prototype)$)[a-z][a-z0-9_-]{0,63}$" },
          additionalProperties: false,
          patternProperties: {
            "^(?!(?:constructor|prototype)$)[a-z][a-z0-9_-]{0,63}$": {
              type: "object",
              additionalProperties: false,
              required: ["chain"],
              properties: {
                chain: { type: "array", items: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" } },
                distinct_provider_from: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
              },
            },
          },
        },
      },
    },
  },
};
const schema45 = {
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
const schema48 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:Duration:1",
  title: "Duration",
  description:
    "A duration in the compact settings form: a whole number and its unit (ms, s, m, h, d, mo). Wire fields that hold a duration otherwise use integer milliseconds in a field named ...Ms.",
  type: "string",
  pattern: "^[0-9]+(ms|s|m|h|d|mo)$",
};
const pattern27 = new RegExp("^[0-9A-Za-z][0-9A-Za-z.+_-]{0,63}$", "u");
const pattern51 = new RegExp("^[0-9]+(ms|s|m|h|d|mo)$", "u");
const pattern57 = new RegExp("^(?!(?:constructor|prototype)$)[a-z][a-z0-9_-]{0,63}$", "u");
function validate26(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:packs:WorkTypePackEntry:1" */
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
    if (data.description === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "description" },
        message: "must have required property '" + "description" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.definition === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "definition" },
        message: "must have required property '" + "definition" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.verificationLevel === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "verificationLevel" },
        message: "must have required property '" + "verificationLevel" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.humanInteraction === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "humanInteraction" },
        message: "must have required property '" + "humanInteraction" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.mergePolicy === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "mergePolicy" },
        message: "must have required property '" + "mergePolicy" + "'",
      };
      if (vErrors === null) {
        vErrors = [err5];
      } else {
        vErrors.push(err5);
      }
      errors++;
    }
    if (data.defaultBudget === undefined) {
      const err6 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "defaultBudget" },
        message: "must have required property '" + "defaultBudget" + "'",
      };
      if (vErrors === null) {
        vErrors = [err6];
      } else {
        vErrors.push(err6);
      }
      errors++;
    }
    if (data.workTypeSkills === undefined) {
      const err7 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "workTypeSkills" },
        message: "must have required property '" + "workTypeSkills" + "'",
      };
      if (vErrors === null) {
        vErrors = [err7];
      } else {
        vErrors.push(err7);
      }
      errors++;
    }
    if (data.workTypeTools === undefined) {
      const err8 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "workTypeTools" },
        message: "must have required property '" + "workTypeTools" + "'",
      };
      if (vErrors === null) {
        vErrors = [err8];
      } else {
        vErrors.push(err8);
      }
      errors++;
    }
    if (data.stageBindings === undefined) {
      const err9 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "stageBindings" },
        message: "must have required property '" + "stageBindings" + "'",
      };
      if (vErrors === null) {
        vErrors = [err9];
      } else {
        vErrors.push(err9);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!func5.call(schema44.properties, key0)) {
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
    if (data.schemaVersion !== undefined) {
      if (1 !== data.schemaVersion) {
        const err11 = {
          instancePath: instancePath + "/schemaVersion",
          schemaPath: "#/properties/schemaVersion/const",
          keyword: "const",
          params: { allowedValue: 1 },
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
    if (data.description !== undefined) {
      let data1 = data.description;
      if (typeof data1 === "string") {
        if (func4(data1) < 1) {
          const err12 = {
            instancePath: instancePath + "/description",
            schemaPath: "#/properties/description/minLength",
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
          instancePath: instancePath + "/description",
          schemaPath: "#/properties/description/type",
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
    if (data.definition !== undefined) {
      let data2 = data.definition;
      if (data2 && typeof data2 == "object" && !Array.isArray(data2)) {
        if (data2.schemaVersion === undefined) {
          const err14 = {
            instancePath: instancePath + "/definition",
            schemaPath: "urn:factory:work:WorkDefinition:1/required",
            keyword: "required",
            params: { missingProperty: "schemaVersion" },
            message: "must have required property '" + "schemaVersion" + "'",
          };
          if (vErrors === null) {
            vErrors = [err14];
          } else {
            vErrors.push(err14);
          }
          errors++;
        }
        if (data2.typeId === undefined) {
          const err15 = {
            instancePath: instancePath + "/definition",
            schemaPath: "urn:factory:work:WorkDefinition:1/required",
            keyword: "required",
            params: { missingProperty: "typeId" },
            message: "must have required property '" + "typeId" + "'",
          };
          if (vErrors === null) {
            vErrors = [err15];
          } else {
            vErrors.push(err15);
          }
          errors++;
        }
        if (data2.version === undefined) {
          const err16 = {
            instancePath: instancePath + "/definition",
            schemaPath: "urn:factory:work:WorkDefinition:1/required",
            keyword: "required",
            params: { missingProperty: "version" },
            message: "must have required property '" + "version" + "'",
          };
          if (vErrors === null) {
            vErrors = [err16];
          } else {
            vErrors.push(err16);
          }
          errors++;
        }
        if (data2.initialStage === undefined) {
          const err17 = {
            instancePath: instancePath + "/definition",
            schemaPath: "urn:factory:work:WorkDefinition:1/required",
            keyword: "required",
            params: { missingProperty: "initialStage" },
            message: "must have required property '" + "initialStage" + "'",
          };
          if (vErrors === null) {
            vErrors = [err17];
          } else {
            vErrors.push(err17);
          }
          errors++;
        }
        if (data2.stages === undefined) {
          const err18 = {
            instancePath: instancePath + "/definition",
            schemaPath: "urn:factory:work:WorkDefinition:1/required",
            keyword: "required",
            params: { missingProperty: "stages" },
            message: "must have required property '" + "stages" + "'",
          };
          if (vErrors === null) {
            vErrors = [err18];
          } else {
            vErrors.push(err18);
          }
          errors++;
        }
        if (data2.edges === undefined) {
          const err19 = {
            instancePath: instancePath + "/definition",
            schemaPath: "urn:factory:work:WorkDefinition:1/required",
            keyword: "required",
            params: { missingProperty: "edges" },
            message: "must have required property '" + "edges" + "'",
          };
          if (vErrors === null) {
            vErrors = [err19];
          } else {
            vErrors.push(err19);
          }
          errors++;
        }
        if (data2.requiredOutputs === undefined) {
          const err20 = {
            instancePath: instancePath + "/definition",
            schemaPath: "urn:factory:work:WorkDefinition:1/required",
            keyword: "required",
            params: { missingProperty: "requiredOutputs" },
            message: "must have required property '" + "requiredOutputs" + "'",
          };
          if (vErrors === null) {
            vErrors = [err20];
          } else {
            vErrors.push(err20);
          }
          errors++;
        }
        if (data2.humanCheckpoints === undefined) {
          const err21 = {
            instancePath: instancePath + "/definition",
            schemaPath: "urn:factory:work:WorkDefinition:1/required",
            keyword: "required",
            params: { missingProperty: "humanCheckpoints" },
            message: "must have required property '" + "humanCheckpoints" + "'",
          };
          if (vErrors === null) {
            vErrors = [err21];
          } else {
            vErrors.push(err21);
          }
          errors++;
        }
        if (data2.permittedEffectClasses === undefined) {
          const err22 = {
            instancePath: instancePath + "/definition",
            schemaPath: "urn:factory:work:WorkDefinition:1/required",
            keyword: "required",
            params: { missingProperty: "permittedEffectClasses" },
            message: "must have required property '" + "permittedEffectClasses" + "'",
          };
          if (vErrors === null) {
            vErrors = [err22];
          } else {
            vErrors.push(err22);
          }
          errors++;
        }
        if (data2.completionPredicates === undefined) {
          const err23 = {
            instancePath: instancePath + "/definition",
            schemaPath: "urn:factory:work:WorkDefinition:1/required",
            keyword: "required",
            params: { missingProperty: "completionPredicates" },
            message: "must have required property '" + "completionPredicates" + "'",
          };
          if (vErrors === null) {
            vErrors = [err23];
          } else {
            vErrors.push(err23);
          }
          errors++;
        }
        if (data2.terminationOutcomes === undefined) {
          const err24 = {
            instancePath: instancePath + "/definition",
            schemaPath: "urn:factory:work:WorkDefinition:1/required",
            keyword: "required",
            params: { missingProperty: "terminationOutcomes" },
            message: "must have required property '" + "terminationOutcomes" + "'",
          };
          if (vErrors === null) {
            vErrors = [err24];
          } else {
            vErrors.push(err24);
          }
          errors++;
        }
        if (data2.linkedAdmissionRules === undefined) {
          const err25 = {
            instancePath: instancePath + "/definition",
            schemaPath: "urn:factory:work:WorkDefinition:1/required",
            keyword: "required",
            params: { missingProperty: "linkedAdmissionRules" },
            message: "must have required property '" + "linkedAdmissionRules" + "'",
          };
          if (vErrors === null) {
            vErrors = [err25];
          } else {
            vErrors.push(err25);
          }
          errors++;
        }
        if (data2.lineageRules === undefined) {
          const err26 = {
            instancePath: instancePath + "/definition",
            schemaPath: "urn:factory:work:WorkDefinition:1/required",
            keyword: "required",
            params: { missingProperty: "lineageRules" },
            message: "must have required property '" + "lineageRules" + "'",
          };
          if (vErrors === null) {
            vErrors = [err26];
          } else {
            vErrors.push(err26);
          }
          errors++;
        }
        if (data2.limits === undefined) {
          const err27 = {
            instancePath: instancePath + "/definition",
            schemaPath: "urn:factory:work:WorkDefinition:1/required",
            keyword: "required",
            params: { missingProperty: "limits" },
            message: "must have required property '" + "limits" + "'",
          };
          if (vErrors === null) {
            vErrors = [err27];
          } else {
            vErrors.push(err27);
          }
          errors++;
        }
        for (const key1 in data2) {
          if (!func5.call(schema45.properties, key1)) {
            const err28 = {
              instancePath: instancePath + "/definition",
              schemaPath: "urn:factory:work:WorkDefinition:1/additionalProperties",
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
        if (data2.schemaVersion !== undefined) {
          let data3 = data2.schemaVersion;
          if (!(typeof data3 == "number" && !(data3 % 1) && !isNaN(data3) && isFinite(data3))) {
            const err29 = {
              instancePath: instancePath + "/definition/schemaVersion",
              schemaPath: "urn:factory:work:WorkDefinition:1/properties/schemaVersion/type",
              keyword: "type",
              params: { type: "integer" },
              message: "must be integer",
            };
            if (vErrors === null) {
              vErrors = [err29];
            } else {
              vErrors.push(err29);
            }
            errors++;
          }
          if (typeof data3 == "number" && isFinite(data3)) {
            if (data3 > 9007199254740991 || isNaN(data3)) {
              const err30 = {
                instancePath: instancePath + "/definition/schemaVersion",
                schemaPath: "urn:factory:work:WorkDefinition:1/properties/schemaVersion/maximum",
                keyword: "maximum",
                params: { comparison: "<=", limit: 9007199254740991 },
                message: "must be <= 9007199254740991",
              };
              if (vErrors === null) {
                vErrors = [err30];
              } else {
                vErrors.push(err30);
              }
              errors++;
            }
            if (data3 < 1 || isNaN(data3)) {
              const err31 = {
                instancePath: instancePath + "/definition/schemaVersion",
                schemaPath: "urn:factory:work:WorkDefinition:1/properties/schemaVersion/minimum",
                keyword: "minimum",
                params: { comparison: ">=", limit: 1 },
                message: "must be >= 1",
              };
              if (vErrors === null) {
                vErrors = [err31];
              } else {
                vErrors.push(err31);
              }
              errors++;
            }
          }
        }
        if (data2.typeId !== undefined) {
          let data4 = data2.typeId;
          if (typeof data4 === "string") {
            if (!pattern9.test(data4)) {
              const err32 = {
                instancePath: instancePath + "/definition/typeId",
                schemaPath: "urn:factory:work:WorkDefinition:1/properties/typeId/pattern",
                keyword: "pattern",
                params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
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
              instancePath: instancePath + "/definition/typeId",
              schemaPath: "urn:factory:work:WorkDefinition:1/properties/typeId/type",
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
        if (data2.version !== undefined) {
          let data5 = data2.version;
          if (typeof data5 === "string") {
            if (!pattern27.test(data5)) {
              const err34 = {
                instancePath: instancePath + "/definition/version",
                schemaPath: "urn:factory:work:WorkDefinition:1/properties/version/pattern",
                keyword: "pattern",
                params: { pattern: "^[0-9A-Za-z][0-9A-Za-z.+_-]{0,63}$" },
                message: 'must match pattern "' + "^[0-9A-Za-z][0-9A-Za-z.+_-]{0,63}$" + '"',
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
              instancePath: instancePath + "/definition/version",
              schemaPath: "urn:factory:work:WorkDefinition:1/properties/version/type",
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
        if (data2.initialStage !== undefined) {
          let data6 = data2.initialStage;
          if (typeof data6 === "string") {
            if (!pattern9.test(data6)) {
              const err36 = {
                instancePath: instancePath + "/definition/initialStage",
                schemaPath: "urn:factory:work:WorkDefinition:1/properties/initialStage/pattern",
                keyword: "pattern",
                params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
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
              instancePath: instancePath + "/definition/initialStage",
              schemaPath: "urn:factory:work:WorkDefinition:1/properties/initialStage/type",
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
        if (data2.stages !== undefined) {
          let data7 = data2.stages;
          if (Array.isArray(data7)) {
            if (data7.length < 1) {
              const err38 = {
                instancePath: instancePath + "/definition/stages",
                schemaPath: "urn:factory:work:WorkDefinition:1/properties/stages/minItems",
                keyword: "minItems",
                params: { limit: 1 },
                message: "must NOT have fewer than 1 items",
              };
              if (vErrors === null) {
                vErrors = [err38];
              } else {
                vErrors.push(err38);
              }
              errors++;
            }
            const len0 = data7.length;
            for (let i0 = 0; i0 < len0; i0++) {
              let data8 = data7[i0];
              if (data8 && typeof data8 == "object" && !Array.isArray(data8)) {
                if (data8.stageId === undefined) {
                  const err39 = {
                    instancePath: instancePath + "/definition/stages/" + i0,
                    schemaPath: "urn:factory:work:WorkDefinition:1/properties/stages/items/required",
                    keyword: "required",
                    params: { missingProperty: "stageId" },
                    message: "must have required property '" + "stageId" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err39];
                  } else {
                    vErrors.push(err39);
                  }
                  errors++;
                }
                for (const key2 in data8) {
                  if (!(key2 === "stageId" || key2 === "verificationHold")) {
                    const err40 = {
                      instancePath: instancePath + "/definition/stages/" + i0,
                      schemaPath: "urn:factory:work:WorkDefinition:1/properties/stages/items/additionalProperties",
                      keyword: "additionalProperties",
                      params: { additionalProperty: key2 },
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
                if (data8.stageId !== undefined) {
                  let data9 = data8.stageId;
                  if (typeof data9 === "string") {
                    if (!pattern9.test(data9)) {
                      const err41 = {
                        instancePath: instancePath + "/definition/stages/" + i0 + "/stageId",
                        schemaPath:
                          "urn:factory:work:WorkDefinition:1/properties/stages/items/properties/stageId/pattern",
                        keyword: "pattern",
                        params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                        message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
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
                      instancePath: instancePath + "/definition/stages/" + i0 + "/stageId",
                      schemaPath: "urn:factory:work:WorkDefinition:1/properties/stages/items/properties/stageId/type",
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
                if (data8.verificationHold !== undefined) {
                  let data10 = data8.verificationHold;
                  if (data10 && typeof data10 == "object" && !Array.isArray(data10)) {
                    if (data10.maxWaitHoldMs === undefined) {
                      const err43 = {
                        instancePath: instancePath + "/definition/stages/" + i0 + "/verificationHold",
                        schemaPath:
                          "urn:factory:work:WorkDefinition:1/properties/stages/items/properties/verificationHold/required",
                        keyword: "required",
                        params: { missingProperty: "maxWaitHoldMs" },
                        message: "must have required property '" + "maxWaitHoldMs" + "'",
                      };
                      if (vErrors === null) {
                        vErrors = [err43];
                      } else {
                        vErrors.push(err43);
                      }
                      errors++;
                    }
                    for (const key3 in data10) {
                      if (!(key3 === "maxWaitHoldMs")) {
                        const err44 = {
                          instancePath: instancePath + "/definition/stages/" + i0 + "/verificationHold",
                          schemaPath:
                            "urn:factory:work:WorkDefinition:1/properties/stages/items/properties/verificationHold/additionalProperties",
                          keyword: "additionalProperties",
                          params: { additionalProperty: key3 },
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
                    if (data10.maxWaitHoldMs !== undefined) {
                      let data11 = data10.maxWaitHoldMs;
                      if (!(typeof data11 == "number" && !(data11 % 1) && !isNaN(data11) && isFinite(data11))) {
                        const err45 = {
                          instancePath: instancePath + "/definition/stages/" + i0 + "/verificationHold/maxWaitHoldMs",
                          schemaPath:
                            "urn:factory:work:WorkDefinition:1/properties/stages/items/properties/verificationHold/properties/maxWaitHoldMs/type",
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
                      if (typeof data11 == "number" && isFinite(data11)) {
                        if (data11 > 9007199254740991 || isNaN(data11)) {
                          const err46 = {
                            instancePath: instancePath + "/definition/stages/" + i0 + "/verificationHold/maxWaitHoldMs",
                            schemaPath:
                              "urn:factory:work:WorkDefinition:1/properties/stages/items/properties/verificationHold/properties/maxWaitHoldMs/maximum",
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
                        if (data11 < 1 || isNaN(data11)) {
                          const err47 = {
                            instancePath: instancePath + "/definition/stages/" + i0 + "/verificationHold/maxWaitHoldMs",
                            schemaPath:
                              "urn:factory:work:WorkDefinition:1/properties/stages/items/properties/verificationHold/properties/maxWaitHoldMs/minimum",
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
                      instancePath: instancePath + "/definition/stages/" + i0 + "/verificationHold",
                      schemaPath:
                        "urn:factory:work:WorkDefinition:1/properties/stages/items/properties/verificationHold/type",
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
                  instancePath: instancePath + "/definition/stages/" + i0,
                  schemaPath: "urn:factory:work:WorkDefinition:1/properties/stages/items/type",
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
            }
          } else {
            const err50 = {
              instancePath: instancePath + "/definition/stages",
              schemaPath: "urn:factory:work:WorkDefinition:1/properties/stages/type",
              keyword: "type",
              params: { type: "array" },
              message: "must be array",
            };
            if (vErrors === null) {
              vErrors = [err50];
            } else {
              vErrors.push(err50);
            }
            errors++;
          }
        }
        if (data2.edges !== undefined) {
          let data12 = data2.edges;
          if (Array.isArray(data12)) {
            const len1 = data12.length;
            for (let i1 = 0; i1 < len1; i1++) {
              let data13 = data12[i1];
              if (data13 && typeof data13 == "object" && !Array.isArray(data13)) {
                if (data13.edgeId === undefined) {
                  const err51 = {
                    instancePath: instancePath + "/definition/edges/" + i1,
                    schemaPath: "urn:factory:work:WorkDefinition:1/properties/edges/items/required",
                    keyword: "required",
                    params: { missingProperty: "edgeId" },
                    message: "must have required property '" + "edgeId" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err51];
                  } else {
                    vErrors.push(err51);
                  }
                  errors++;
                }
                if (data13.from === undefined) {
                  const err52 = {
                    instancePath: instancePath + "/definition/edges/" + i1,
                    schemaPath: "urn:factory:work:WorkDefinition:1/properties/edges/items/required",
                    keyword: "required",
                    params: { missingProperty: "from" },
                    message: "must have required property '" + "from" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err52];
                  } else {
                    vErrors.push(err52);
                  }
                  errors++;
                }
                if (data13.onOutcome === undefined) {
                  const err53 = {
                    instancePath: instancePath + "/definition/edges/" + i1,
                    schemaPath: "urn:factory:work:WorkDefinition:1/properties/edges/items/required",
                    keyword: "required",
                    params: { missingProperty: "onOutcome" },
                    message: "must have required property '" + "onOutcome" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err53];
                  } else {
                    vErrors.push(err53);
                  }
                  errors++;
                }
                if (data13.to === undefined) {
                  const err54 = {
                    instancePath: instancePath + "/definition/edges/" + i1,
                    schemaPath: "urn:factory:work:WorkDefinition:1/properties/edges/items/required",
                    keyword: "required",
                    params: { missingProperty: "to" },
                    message: "must have required property '" + "to" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err54];
                  } else {
                    vErrors.push(err54);
                  }
                  errors++;
                }
                for (const key4 in data13) {
                  if (
                    !(
                      key4 === "edgeId" ||
                      key4 === "from" ||
                      key4 === "onOutcome" ||
                      key4 === "to" ||
                      key4 === "cap" ||
                      key4 === "onCap"
                    )
                  ) {
                    const err55 = {
                      instancePath: instancePath + "/definition/edges/" + i1,
                      schemaPath: "urn:factory:work:WorkDefinition:1/properties/edges/items/additionalProperties",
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
                if (data13.edgeId !== undefined) {
                  let data14 = data13.edgeId;
                  if (typeof data14 === "string") {
                    if (!pattern9.test(data14)) {
                      const err56 = {
                        instancePath: instancePath + "/definition/edges/" + i1 + "/edgeId",
                        schemaPath:
                          "urn:factory:work:WorkDefinition:1/properties/edges/items/properties/edgeId/pattern",
                        keyword: "pattern",
                        params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                        message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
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
                      instancePath: instancePath + "/definition/edges/" + i1 + "/edgeId",
                      schemaPath: "urn:factory:work:WorkDefinition:1/properties/edges/items/properties/edgeId/type",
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
                if (data13.from !== undefined) {
                  let data15 = data13.from;
                  if (typeof data15 === "string") {
                    if (!pattern9.test(data15)) {
                      const err58 = {
                        instancePath: instancePath + "/definition/edges/" + i1 + "/from",
                        schemaPath: "urn:factory:work:WorkDefinition:1/properties/edges/items/properties/from/pattern",
                        keyword: "pattern",
                        params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                        message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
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
                      instancePath: instancePath + "/definition/edges/" + i1 + "/from",
                      schemaPath: "urn:factory:work:WorkDefinition:1/properties/edges/items/properties/from/type",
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
                if (data13.onOutcome !== undefined) {
                  let data16 = data13.onOutcome;
                  if (typeof data16 === "string") {
                    if (!pattern9.test(data16)) {
                      const err60 = {
                        instancePath: instancePath + "/definition/edges/" + i1 + "/onOutcome",
                        schemaPath:
                          "urn:factory:work:WorkDefinition:1/properties/edges/items/properties/onOutcome/pattern",
                        keyword: "pattern",
                        params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                        message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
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
                      instancePath: instancePath + "/definition/edges/" + i1 + "/onOutcome",
                      schemaPath: "urn:factory:work:WorkDefinition:1/properties/edges/items/properties/onOutcome/type",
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
                if (data13.to !== undefined) {
                  let data17 = data13.to;
                  if (data17 && typeof data17 == "object" && !Array.isArray(data17)) {
                    const tag0 = data17.variant;
                    if (typeof tag0 == "string") {
                      if (tag0 === "stage") {
                        if (data17 && typeof data17 == "object" && !Array.isArray(data17)) {
                          if (data17.variant === undefined) {
                            const err62 = {
                              instancePath: instancePath + "/definition/edges/" + i1 + "/to",
                              schemaPath:
                                "urn:factory:work:WorkDefinition:1/properties/edges/items/properties/to/oneOf/0/required",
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
                          if (data17.stageId === undefined) {
                            const err63 = {
                              instancePath: instancePath + "/definition/edges/" + i1 + "/to",
                              schemaPath:
                                "urn:factory:work:WorkDefinition:1/properties/edges/items/properties/to/oneOf/0/required",
                              keyword: "required",
                              params: { missingProperty: "stageId" },
                              message: "must have required property '" + "stageId" + "'",
                            };
                            if (vErrors === null) {
                              vErrors = [err63];
                            } else {
                              vErrors.push(err63);
                            }
                            errors++;
                          }
                          for (const key5 in data17) {
                            if (!(key5 === "variant" || key5 === "stageId")) {
                              const err64 = {
                                instancePath: instancePath + "/definition/edges/" + i1 + "/to",
                                schemaPath:
                                  "urn:factory:work:WorkDefinition:1/properties/edges/items/properties/to/oneOf/0/additionalProperties",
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
                          if (data17.variant !== undefined) {
                            if ("stage" !== data17.variant) {
                              const err65 = {
                                instancePath: instancePath + "/definition/edges/" + i1 + "/to/variant",
                                schemaPath:
                                  "urn:factory:work:WorkDefinition:1/properties/edges/items/properties/to/oneOf/0/properties/variant/const",
                                keyword: "const",
                                params: { allowedValue: "stage" },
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
                          if (data17.stageId !== undefined) {
                            let data19 = data17.stageId;
                            if (typeof data19 === "string") {
                              if (!pattern9.test(data19)) {
                                const err66 = {
                                  instancePath: instancePath + "/definition/edges/" + i1 + "/to/stageId",
                                  schemaPath:
                                    "urn:factory:work:WorkDefinition:1/properties/edges/items/properties/to/oneOf/0/properties/stageId/pattern",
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
                                instancePath: instancePath + "/definition/edges/" + i1 + "/to/stageId",
                                schemaPath:
                                  "urn:factory:work:WorkDefinition:1/properties/edges/items/properties/to/oneOf/0/properties/stageId/type",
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
                            instancePath: instancePath + "/definition/edges/" + i1 + "/to",
                            schemaPath:
                              "urn:factory:work:WorkDefinition:1/properties/edges/items/properties/to/oneOf/0/type",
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
                        var props0 = true;
                      } else if (tag0 === "terminate") {
                        if (data17 && typeof data17 == "object" && !Array.isArray(data17)) {
                          if (data17.variant === undefined) {
                            const err69 = {
                              instancePath: instancePath + "/definition/edges/" + i1 + "/to",
                              schemaPath:
                                "urn:factory:work:WorkDefinition:1/properties/edges/items/properties/to/oneOf/1/required",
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
                          if (data17.outcomeId === undefined) {
                            const err70 = {
                              instancePath: instancePath + "/definition/edges/" + i1 + "/to",
                              schemaPath:
                                "urn:factory:work:WorkDefinition:1/properties/edges/items/properties/to/oneOf/1/required",
                              keyword: "required",
                              params: { missingProperty: "outcomeId" },
                              message: "must have required property '" + "outcomeId" + "'",
                            };
                            if (vErrors === null) {
                              vErrors = [err70];
                            } else {
                              vErrors.push(err70);
                            }
                            errors++;
                          }
                          for (const key6 in data17) {
                            if (!(key6 === "variant" || key6 === "outcomeId")) {
                              const err71 = {
                                instancePath: instancePath + "/definition/edges/" + i1 + "/to",
                                schemaPath:
                                  "urn:factory:work:WorkDefinition:1/properties/edges/items/properties/to/oneOf/1/additionalProperties",
                                keyword: "additionalProperties",
                                params: { additionalProperty: key6 },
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
                          if (data17.variant !== undefined) {
                            if ("terminate" !== data17.variant) {
                              const err72 = {
                                instancePath: instancePath + "/definition/edges/" + i1 + "/to/variant",
                                schemaPath:
                                  "urn:factory:work:WorkDefinition:1/properties/edges/items/properties/to/oneOf/1/properties/variant/const",
                                keyword: "const",
                                params: { allowedValue: "terminate" },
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
                          if (data17.outcomeId !== undefined) {
                            let data21 = data17.outcomeId;
                            if (typeof data21 === "string") {
                              if (!pattern9.test(data21)) {
                                const err73 = {
                                  instancePath: instancePath + "/definition/edges/" + i1 + "/to/outcomeId",
                                  schemaPath:
                                    "urn:factory:work:WorkDefinition:1/properties/edges/items/properties/to/oneOf/1/properties/outcomeId/pattern",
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
                                instancePath: instancePath + "/definition/edges/" + i1 + "/to/outcomeId",
                                schemaPath:
                                  "urn:factory:work:WorkDefinition:1/properties/edges/items/properties/to/oneOf/1/properties/outcomeId/type",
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
                            instancePath: instancePath + "/definition/edges/" + i1 + "/to",
                            schemaPath:
                              "urn:factory:work:WorkDefinition:1/properties/edges/items/properties/to/oneOf/1/type",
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
                      } else if (tag0 === "spawn") {
                        if (data17 && typeof data17 == "object" && !Array.isArray(data17)) {
                          if (data17.variant === undefined) {
                            const err76 = {
                              instancePath: instancePath + "/definition/edges/" + i1 + "/to",
                              schemaPath:
                                "urn:factory:work:WorkDefinition:1/properties/edges/items/properties/to/oneOf/2/required",
                              keyword: "required",
                              params: { missingProperty: "variant" },
                              message: "must have required property '" + "variant" + "'",
                            };
                            if (vErrors === null) {
                              vErrors = [err76];
                            } else {
                              vErrors.push(err76);
                            }
                            errors++;
                          }
                          if (data17.typeId === undefined) {
                            const err77 = {
                              instancePath: instancePath + "/definition/edges/" + i1 + "/to",
                              schemaPath:
                                "urn:factory:work:WorkDefinition:1/properties/edges/items/properties/to/oneOf/2/required",
                              keyword: "required",
                              params: { missingProperty: "typeId" },
                              message: "must have required property '" + "typeId" + "'",
                            };
                            if (vErrors === null) {
                              vErrors = [err77];
                            } else {
                              vErrors.push(err77);
                            }
                            errors++;
                          }
                          for (const key7 in data17) {
                            if (!(key7 === "variant" || key7 === "typeId")) {
                              const err78 = {
                                instancePath: instancePath + "/definition/edges/" + i1 + "/to",
                                schemaPath:
                                  "urn:factory:work:WorkDefinition:1/properties/edges/items/properties/to/oneOf/2/additionalProperties",
                                keyword: "additionalProperties",
                                params: { additionalProperty: key7 },
                                message: "must NOT have additional properties",
                              };
                              if (vErrors === null) {
                                vErrors = [err78];
                              } else {
                                vErrors.push(err78);
                              }
                              errors++;
                            }
                          }
                          if (data17.variant !== undefined) {
                            if ("spawn" !== data17.variant) {
                              const err79 = {
                                instancePath: instancePath + "/definition/edges/" + i1 + "/to/variant",
                                schemaPath:
                                  "urn:factory:work:WorkDefinition:1/properties/edges/items/properties/to/oneOf/2/properties/variant/const",
                                keyword: "const",
                                params: { allowedValue: "spawn" },
                                message: "must be equal to constant",
                              };
                              if (vErrors === null) {
                                vErrors = [err79];
                              } else {
                                vErrors.push(err79);
                              }
                              errors++;
                            }
                          }
                          if (data17.typeId !== undefined) {
                            let data23 = data17.typeId;
                            if (typeof data23 === "string") {
                              if (!pattern9.test(data23)) {
                                const err80 = {
                                  instancePath: instancePath + "/definition/edges/" + i1 + "/to/typeId",
                                  schemaPath:
                                    "urn:factory:work:WorkDefinition:1/properties/edges/items/properties/to/oneOf/2/properties/typeId/pattern",
                                  keyword: "pattern",
                                  params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                                  message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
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
                                instancePath: instancePath + "/definition/edges/" + i1 + "/to/typeId",
                                schemaPath:
                                  "urn:factory:work:WorkDefinition:1/properties/edges/items/properties/to/oneOf/2/properties/typeId/type",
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
                          }
                        } else {
                          const err82 = {
                            instancePath: instancePath + "/definition/edges/" + i1 + "/to",
                            schemaPath:
                              "urn:factory:work:WorkDefinition:1/properties/edges/items/properties/to/oneOf/2/type",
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
                        if (props0 !== true) {
                          props0 = true;
                        }
                      } else if (tag0 === "task") {
                        if (data17 && typeof data17 == "object" && !Array.isArray(data17)) {
                          if (data17.variant === undefined) {
                            const err83 = {
                              instancePath: instancePath + "/definition/edges/" + i1 + "/to",
                              schemaPath:
                                "urn:factory:work:WorkDefinition:1/properties/edges/items/properties/to/oneOf/3/required",
                              keyword: "required",
                              params: { missingProperty: "variant" },
                              message: "must have required property '" + "variant" + "'",
                            };
                            if (vErrors === null) {
                              vErrors = [err83];
                            } else {
                              vErrors.push(err83);
                            }
                            errors++;
                          }
                          if (data17.role === undefined) {
                            const err84 = {
                              instancePath: instancePath + "/definition/edges/" + i1 + "/to",
                              schemaPath:
                                "urn:factory:work:WorkDefinition:1/properties/edges/items/properties/to/oneOf/3/required",
                              keyword: "required",
                              params: { missingProperty: "role" },
                              message: "must have required property '" + "role" + "'",
                            };
                            if (vErrors === null) {
                              vErrors = [err84];
                            } else {
                              vErrors.push(err84);
                            }
                            errors++;
                          }
                          for (const key8 in data17) {
                            if (!(key8 === "variant" || key8 === "role")) {
                              const err85 = {
                                instancePath: instancePath + "/definition/edges/" + i1 + "/to",
                                schemaPath:
                                  "urn:factory:work:WorkDefinition:1/properties/edges/items/properties/to/oneOf/3/additionalProperties",
                                keyword: "additionalProperties",
                                params: { additionalProperty: key8 },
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
                          if (data17.variant !== undefined) {
                            if ("task" !== data17.variant) {
                              const err86 = {
                                instancePath: instancePath + "/definition/edges/" + i1 + "/to/variant",
                                schemaPath:
                                  "urn:factory:work:WorkDefinition:1/properties/edges/items/properties/to/oneOf/3/properties/variant/const",
                                keyword: "const",
                                params: { allowedValue: "task" },
                                message: "must be equal to constant",
                              };
                              if (vErrors === null) {
                                vErrors = [err86];
                              } else {
                                vErrors.push(err86);
                              }
                              errors++;
                            }
                          }
                          if (data17.role !== undefined) {
                            let data25 = data17.role;
                            if (typeof data25 === "string") {
                              if (!pattern9.test(data25)) {
                                const err87 = {
                                  instancePath: instancePath + "/definition/edges/" + i1 + "/to/role",
                                  schemaPath:
                                    "urn:factory:work:WorkDefinition:1/properties/edges/items/properties/to/oneOf/3/properties/role/pattern",
                                  keyword: "pattern",
                                  params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                                  message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
                                };
                                if (vErrors === null) {
                                  vErrors = [err87];
                                } else {
                                  vErrors.push(err87);
                                }
                                errors++;
                              }
                            } else {
                              const err88 = {
                                instancePath: instancePath + "/definition/edges/" + i1 + "/to/role",
                                schemaPath:
                                  "urn:factory:work:WorkDefinition:1/properties/edges/items/properties/to/oneOf/3/properties/role/type",
                                keyword: "type",
                                params: { type: "string" },
                                message: "must be string",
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
                            instancePath: instancePath + "/definition/edges/" + i1 + "/to",
                            schemaPath:
                              "urn:factory:work:WorkDefinition:1/properties/edges/items/properties/to/oneOf/3/type",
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
                        if (props0 !== true) {
                          props0 = true;
                        }
                      } else {
                        const err90 = {
                          instancePath: instancePath + "/definition/edges/" + i1 + "/to",
                          schemaPath:
                            "urn:factory:work:WorkDefinition:1/properties/edges/items/properties/to/discriminator",
                          keyword: "discriminator",
                          params: { error: "mapping", tag: "variant", tagValue: tag0 },
                          message: 'value of tag "variant" must be in oneOf',
                        };
                        if (vErrors === null) {
                          vErrors = [err90];
                        } else {
                          vErrors.push(err90);
                        }
                        errors++;
                      }
                    } else {
                      const err91 = {
                        instancePath: instancePath + "/definition/edges/" + i1 + "/to",
                        schemaPath:
                          "urn:factory:work:WorkDefinition:1/properties/edges/items/properties/to/discriminator",
                        keyword: "discriminator",
                        params: { error: "tag", tag: "variant", tagValue: tag0 },
                        message: 'tag "variant" must be string',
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
                      instancePath: instancePath + "/definition/edges/" + i1 + "/to",
                      schemaPath: "urn:factory:work:WorkDefinition:1/properties/edges/items/properties/to/type",
                      keyword: "type",
                      params: { type: "object" },
                      message: "must be object",
                    };
                    if (vErrors === null) {
                      vErrors = [err92];
                    } else {
                      vErrors.push(err92);
                    }
                    errors++;
                  }
                }
                if (data13.cap !== undefined) {
                  let data26 = data13.cap;
                  if (!(typeof data26 == "number" && !(data26 % 1) && !isNaN(data26) && isFinite(data26))) {
                    const err93 = {
                      instancePath: instancePath + "/definition/edges/" + i1 + "/cap",
                      schemaPath: "urn:factory:work:WorkDefinition:1/properties/edges/items/properties/cap/type",
                      keyword: "type",
                      params: { type: "integer" },
                      message: "must be integer",
                    };
                    if (vErrors === null) {
                      vErrors = [err93];
                    } else {
                      vErrors.push(err93);
                    }
                    errors++;
                  }
                  if (typeof data26 == "number" && isFinite(data26)) {
                    if (data26 > 9007199254740991 || isNaN(data26)) {
                      const err94 = {
                        instancePath: instancePath + "/definition/edges/" + i1 + "/cap",
                        schemaPath: "urn:factory:work:WorkDefinition:1/properties/edges/items/properties/cap/maximum",
                        keyword: "maximum",
                        params: { comparison: "<=", limit: 9007199254740991 },
                        message: "must be <= 9007199254740991",
                      };
                      if (vErrors === null) {
                        vErrors = [err94];
                      } else {
                        vErrors.push(err94);
                      }
                      errors++;
                    }
                    if (data26 < 1 || isNaN(data26)) {
                      const err95 = {
                        instancePath: instancePath + "/definition/edges/" + i1 + "/cap",
                        schemaPath: "urn:factory:work:WorkDefinition:1/properties/edges/items/properties/cap/minimum",
                        keyword: "minimum",
                        params: { comparison: ">=", limit: 1 },
                        message: "must be >= 1",
                      };
                      if (vErrors === null) {
                        vErrors = [err95];
                      } else {
                        vErrors.push(err95);
                      }
                      errors++;
                    }
                  }
                }
                if (data13.onCap !== undefined) {
                  let data27 = data13.onCap;
                  if (typeof data27 === "string") {
                    if (!pattern9.test(data27)) {
                      const err96 = {
                        instancePath: instancePath + "/definition/edges/" + i1 + "/onCap",
                        schemaPath: "urn:factory:work:WorkDefinition:1/properties/edges/items/properties/onCap/pattern",
                        keyword: "pattern",
                        params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                        message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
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
                      instancePath: instancePath + "/definition/edges/" + i1 + "/onCap",
                      schemaPath: "urn:factory:work:WorkDefinition:1/properties/edges/items/properties/onCap/type",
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
              } else {
                const err98 = {
                  instancePath: instancePath + "/definition/edges/" + i1,
                  schemaPath: "urn:factory:work:WorkDefinition:1/properties/edges/items/type",
                  keyword: "type",
                  params: { type: "object" },
                  message: "must be object",
                };
                if (vErrors === null) {
                  vErrors = [err98];
                } else {
                  vErrors.push(err98);
                }
                errors++;
              }
            }
          } else {
            const err99 = {
              instancePath: instancePath + "/definition/edges",
              schemaPath: "urn:factory:work:WorkDefinition:1/properties/edges/type",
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
        if (data2.requiredOutputs !== undefined) {
          let data28 = data2.requiredOutputs;
          if (Array.isArray(data28)) {
            const len2 = data28.length;
            for (let i2 = 0; i2 < len2; i2++) {
              let data29 = data28[i2];
              if (data29 && typeof data29 == "object" && !Array.isArray(data29)) {
                if (data29.outputId === undefined) {
                  const err100 = {
                    instancePath: instancePath + "/definition/requiredOutputs/" + i2,
                    schemaPath: "urn:factory:work:WorkDefinition:1/properties/requiredOutputs/items/required",
                    keyword: "required",
                    params: { missingProperty: "outputId" },
                    message: "must have required property '" + "outputId" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err100];
                  } else {
                    vErrors.push(err100);
                  }
                  errors++;
                }
                if (data29.stageId === undefined) {
                  const err101 = {
                    instancePath: instancePath + "/definition/requiredOutputs/" + i2,
                    schemaPath: "urn:factory:work:WorkDefinition:1/properties/requiredOutputs/items/required",
                    keyword: "required",
                    params: { missingProperty: "stageId" },
                    message: "must have required property '" + "stageId" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err101];
                  } else {
                    vErrors.push(err101);
                  }
                  errors++;
                }
                for (const key9 in data29) {
                  if (!(key9 === "outputId" || key9 === "stageId")) {
                    const err102 = {
                      instancePath: instancePath + "/definition/requiredOutputs/" + i2,
                      schemaPath:
                        "urn:factory:work:WorkDefinition:1/properties/requiredOutputs/items/additionalProperties",
                      keyword: "additionalProperties",
                      params: { additionalProperty: key9 },
                      message: "must NOT have additional properties",
                    };
                    if (vErrors === null) {
                      vErrors = [err102];
                    } else {
                      vErrors.push(err102);
                    }
                    errors++;
                  }
                }
                if (data29.outputId !== undefined) {
                  let data30 = data29.outputId;
                  if (typeof data30 === "string") {
                    if (!pattern9.test(data30)) {
                      const err103 = {
                        instancePath: instancePath + "/definition/requiredOutputs/" + i2 + "/outputId",
                        schemaPath:
                          "urn:factory:work:WorkDefinition:1/properties/requiredOutputs/items/properties/outputId/pattern",
                        keyword: "pattern",
                        params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                        message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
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
                      instancePath: instancePath + "/definition/requiredOutputs/" + i2 + "/outputId",
                      schemaPath:
                        "urn:factory:work:WorkDefinition:1/properties/requiredOutputs/items/properties/outputId/type",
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
                if (data29.stageId !== undefined) {
                  let data31 = data29.stageId;
                  if (typeof data31 === "string") {
                    if (!pattern9.test(data31)) {
                      const err105 = {
                        instancePath: instancePath + "/definition/requiredOutputs/" + i2 + "/stageId",
                        schemaPath:
                          "urn:factory:work:WorkDefinition:1/properties/requiredOutputs/items/properties/stageId/pattern",
                        keyword: "pattern",
                        params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                        message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
                      };
                      if (vErrors === null) {
                        vErrors = [err105];
                      } else {
                        vErrors.push(err105);
                      }
                      errors++;
                    }
                  } else {
                    const err106 = {
                      instancePath: instancePath + "/definition/requiredOutputs/" + i2 + "/stageId",
                      schemaPath:
                        "urn:factory:work:WorkDefinition:1/properties/requiredOutputs/items/properties/stageId/type",
                      keyword: "type",
                      params: { type: "string" },
                      message: "must be string",
                    };
                    if (vErrors === null) {
                      vErrors = [err106];
                    } else {
                      vErrors.push(err106);
                    }
                    errors++;
                  }
                }
              } else {
                const err107 = {
                  instancePath: instancePath + "/definition/requiredOutputs/" + i2,
                  schemaPath: "urn:factory:work:WorkDefinition:1/properties/requiredOutputs/items/type",
                  keyword: "type",
                  params: { type: "object" },
                  message: "must be object",
                };
                if (vErrors === null) {
                  vErrors = [err107];
                } else {
                  vErrors.push(err107);
                }
                errors++;
              }
            }
          } else {
            const err108 = {
              instancePath: instancePath + "/definition/requiredOutputs",
              schemaPath: "urn:factory:work:WorkDefinition:1/properties/requiredOutputs/type",
              keyword: "type",
              params: { type: "array" },
              message: "must be array",
            };
            if (vErrors === null) {
              vErrors = [err108];
            } else {
              vErrors.push(err108);
            }
            errors++;
          }
        }
        if (data2.humanCheckpoints !== undefined) {
          let data32 = data2.humanCheckpoints;
          if (Array.isArray(data32)) {
            const len3 = data32.length;
            for (let i3 = 0; i3 < len3; i3++) {
              let data33 = data32[i3];
              if (data33 && typeof data33 == "object" && !Array.isArray(data33)) {
                if (data33.checkpointId === undefined) {
                  const err109 = {
                    instancePath: instancePath + "/definition/humanCheckpoints/" + i3,
                    schemaPath: "urn:factory:work:WorkDefinition:1/properties/humanCheckpoints/items/required",
                    keyword: "required",
                    params: { missingProperty: "checkpointId" },
                    message: "must have required property '" + "checkpointId" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err109];
                  } else {
                    vErrors.push(err109);
                  }
                  errors++;
                }
                if (data33.stageId === undefined) {
                  const err110 = {
                    instancePath: instancePath + "/definition/humanCheckpoints/" + i3,
                    schemaPath: "urn:factory:work:WorkDefinition:1/properties/humanCheckpoints/items/required",
                    keyword: "required",
                    params: { missingProperty: "stageId" },
                    message: "must have required property '" + "stageId" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err110];
                  } else {
                    vErrors.push(err110);
                  }
                  errors++;
                }
                for (const key10 in data33) {
                  if (!(key10 === "checkpointId" || key10 === "stageId")) {
                    const err111 = {
                      instancePath: instancePath + "/definition/humanCheckpoints/" + i3,
                      schemaPath:
                        "urn:factory:work:WorkDefinition:1/properties/humanCheckpoints/items/additionalProperties",
                      keyword: "additionalProperties",
                      params: { additionalProperty: key10 },
                      message: "must NOT have additional properties",
                    };
                    if (vErrors === null) {
                      vErrors = [err111];
                    } else {
                      vErrors.push(err111);
                    }
                    errors++;
                  }
                }
                if (data33.checkpointId !== undefined) {
                  let data34 = data33.checkpointId;
                  if (typeof data34 === "string") {
                    if (!pattern9.test(data34)) {
                      const err112 = {
                        instancePath: instancePath + "/definition/humanCheckpoints/" + i3 + "/checkpointId",
                        schemaPath:
                          "urn:factory:work:WorkDefinition:1/properties/humanCheckpoints/items/properties/checkpointId/pattern",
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
                      instancePath: instancePath + "/definition/humanCheckpoints/" + i3 + "/checkpointId",
                      schemaPath:
                        "urn:factory:work:WorkDefinition:1/properties/humanCheckpoints/items/properties/checkpointId/type",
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
                if (data33.stageId !== undefined) {
                  let data35 = data33.stageId;
                  if (typeof data35 === "string") {
                    if (!pattern9.test(data35)) {
                      const err114 = {
                        instancePath: instancePath + "/definition/humanCheckpoints/" + i3 + "/stageId",
                        schemaPath:
                          "urn:factory:work:WorkDefinition:1/properties/humanCheckpoints/items/properties/stageId/pattern",
                        keyword: "pattern",
                        params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                        message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
                      };
                      if (vErrors === null) {
                        vErrors = [err114];
                      } else {
                        vErrors.push(err114);
                      }
                      errors++;
                    }
                  } else {
                    const err115 = {
                      instancePath: instancePath + "/definition/humanCheckpoints/" + i3 + "/stageId",
                      schemaPath:
                        "urn:factory:work:WorkDefinition:1/properties/humanCheckpoints/items/properties/stageId/type",
                      keyword: "type",
                      params: { type: "string" },
                      message: "must be string",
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
                  instancePath: instancePath + "/definition/humanCheckpoints/" + i3,
                  schemaPath: "urn:factory:work:WorkDefinition:1/properties/humanCheckpoints/items/type",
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
            }
          } else {
            const err117 = {
              instancePath: instancePath + "/definition/humanCheckpoints",
              schemaPath: "urn:factory:work:WorkDefinition:1/properties/humanCheckpoints/type",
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
        if (data2.permittedEffectClasses !== undefined) {
          let data36 = data2.permittedEffectClasses;
          if (Array.isArray(data36)) {
            const len4 = data36.length;
            for (let i4 = 0; i4 < len4; i4++) {
              let data37 = data36[i4];
              if (typeof data37 === "string") {
                if (!pattern5.test(data37)) {
                  const err118 = {
                    instancePath: instancePath + "/definition/permittedEffectClasses/" + i4,
                    schemaPath: "urn:factory:work:WorkDefinition:1/properties/permittedEffectClasses/items/pattern",
                    keyword: "pattern",
                    params: { pattern: "^[a-z][a-z0-9_]{0,63}$" },
                    message: 'must match pattern "' + "^[a-z][a-z0-9_]{0,63}$" + '"',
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
                  instancePath: instancePath + "/definition/permittedEffectClasses/" + i4,
                  schemaPath: "urn:factory:work:WorkDefinition:1/properties/permittedEffectClasses/items/type",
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
            let i5 = data36.length;
            let j0;
            if (i5 > 1) {
              const indices0 = {};
              for (; i5--; ) {
                let item0 = data36[i5];
                if (typeof item0 !== "string") {
                  continue;
                }
                if (typeof indices0[item0] == "number") {
                  j0 = indices0[item0];
                  const err120 = {
                    instancePath: instancePath + "/definition/permittedEffectClasses",
                    schemaPath: "urn:factory:work:WorkDefinition:1/properties/permittedEffectClasses/uniqueItems",
                    keyword: "uniqueItems",
                    params: { i: i5, j: j0 },
                    message: "must NOT have duplicate items (items ## " + j0 + " and " + i5 + " are identical)",
                  };
                  if (vErrors === null) {
                    vErrors = [err120];
                  } else {
                    vErrors.push(err120);
                  }
                  errors++;
                  break;
                }
                indices0[item0] = i5;
              }
            }
          } else {
            const err121 = {
              instancePath: instancePath + "/definition/permittedEffectClasses",
              schemaPath: "urn:factory:work:WorkDefinition:1/properties/permittedEffectClasses/type",
              keyword: "type",
              params: { type: "array" },
              message: "must be array",
            };
            if (vErrors === null) {
              vErrors = [err121];
            } else {
              vErrors.push(err121);
            }
            errors++;
          }
        }
        if (data2.completionPredicates !== undefined) {
          let data38 = data2.completionPredicates;
          if (Array.isArray(data38)) {
            const len5 = data38.length;
            for (let i6 = 0; i6 < len5; i6++) {
              let data39 = data38[i6];
              if (data39 && typeof data39 == "object" && !Array.isArray(data39)) {
                const tag1 = data39.variant;
                if (typeof tag1 == "string") {
                  if (tag1 === "output_committed") {
                    if (data39 && typeof data39 == "object" && !Array.isArray(data39)) {
                      if (data39.variant === undefined) {
                        const err122 = {
                          instancePath: instancePath + "/definition/completionPredicates/" + i6,
                          schemaPath:
                            "urn:factory:work:WorkDefinition:1/properties/completionPredicates/items/oneOf/0/required",
                          keyword: "required",
                          params: { missingProperty: "variant" },
                          message: "must have required property '" + "variant" + "'",
                        };
                        if (vErrors === null) {
                          vErrors = [err122];
                        } else {
                          vErrors.push(err122);
                        }
                        errors++;
                      }
                      if (data39.outputId === undefined) {
                        const err123 = {
                          instancePath: instancePath + "/definition/completionPredicates/" + i6,
                          schemaPath:
                            "urn:factory:work:WorkDefinition:1/properties/completionPredicates/items/oneOf/0/required",
                          keyword: "required",
                          params: { missingProperty: "outputId" },
                          message: "must have required property '" + "outputId" + "'",
                        };
                        if (vErrors === null) {
                          vErrors = [err123];
                        } else {
                          vErrors.push(err123);
                        }
                        errors++;
                      }
                      for (const key11 in data39) {
                        if (!(key11 === "variant" || key11 === "outputId")) {
                          const err124 = {
                            instancePath: instancePath + "/definition/completionPredicates/" + i6,
                            schemaPath:
                              "urn:factory:work:WorkDefinition:1/properties/completionPredicates/items/oneOf/0/additionalProperties",
                            keyword: "additionalProperties",
                            params: { additionalProperty: key11 },
                            message: "must NOT have additional properties",
                          };
                          if (vErrors === null) {
                            vErrors = [err124];
                          } else {
                            vErrors.push(err124);
                          }
                          errors++;
                        }
                      }
                      if (data39.variant !== undefined) {
                        if ("output_committed" !== data39.variant) {
                          const err125 = {
                            instancePath: instancePath + "/definition/completionPredicates/" + i6 + "/variant",
                            schemaPath:
                              "urn:factory:work:WorkDefinition:1/properties/completionPredicates/items/oneOf/0/properties/variant/const",
                            keyword: "const",
                            params: { allowedValue: "output_committed" },
                            message: "must be equal to constant",
                          };
                          if (vErrors === null) {
                            vErrors = [err125];
                          } else {
                            vErrors.push(err125);
                          }
                          errors++;
                        }
                      }
                      if (data39.outputId !== undefined) {
                        let data41 = data39.outputId;
                        if (typeof data41 === "string") {
                          if (!pattern9.test(data41)) {
                            const err126 = {
                              instancePath: instancePath + "/definition/completionPredicates/" + i6 + "/outputId",
                              schemaPath:
                                "urn:factory:work:WorkDefinition:1/properties/completionPredicates/items/oneOf/0/properties/outputId/pattern",
                              keyword: "pattern",
                              params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                              message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
                            };
                            if (vErrors === null) {
                              vErrors = [err126];
                            } else {
                              vErrors.push(err126);
                            }
                            errors++;
                          }
                        } else {
                          const err127 = {
                            instancePath: instancePath + "/definition/completionPredicates/" + i6 + "/outputId",
                            schemaPath:
                              "urn:factory:work:WorkDefinition:1/properties/completionPredicates/items/oneOf/0/properties/outputId/type",
                            keyword: "type",
                            params: { type: "string" },
                            message: "must be string",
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
                        instancePath: instancePath + "/definition/completionPredicates/" + i6,
                        schemaPath:
                          "urn:factory:work:WorkDefinition:1/properties/completionPredicates/items/oneOf/0/type",
                        keyword: "type",
                        params: { type: "object" },
                        message: "must be object",
                      };
                      if (vErrors === null) {
                        vErrors = [err128];
                      } else {
                        vErrors.push(err128);
                      }
                      errors++;
                    }
                    var props1 = true;
                  } else if (tag1 === "checkpoint_passed") {
                    if (data39 && typeof data39 == "object" && !Array.isArray(data39)) {
                      if (data39.variant === undefined) {
                        const err129 = {
                          instancePath: instancePath + "/definition/completionPredicates/" + i6,
                          schemaPath:
                            "urn:factory:work:WorkDefinition:1/properties/completionPredicates/items/oneOf/1/required",
                          keyword: "required",
                          params: { missingProperty: "variant" },
                          message: "must have required property '" + "variant" + "'",
                        };
                        if (vErrors === null) {
                          vErrors = [err129];
                        } else {
                          vErrors.push(err129);
                        }
                        errors++;
                      }
                      if (data39.checkpointId === undefined) {
                        const err130 = {
                          instancePath: instancePath + "/definition/completionPredicates/" + i6,
                          schemaPath:
                            "urn:factory:work:WorkDefinition:1/properties/completionPredicates/items/oneOf/1/required",
                          keyword: "required",
                          params: { missingProperty: "checkpointId" },
                          message: "must have required property '" + "checkpointId" + "'",
                        };
                        if (vErrors === null) {
                          vErrors = [err130];
                        } else {
                          vErrors.push(err130);
                        }
                        errors++;
                      }
                      for (const key12 in data39) {
                        if (!(key12 === "variant" || key12 === "checkpointId")) {
                          const err131 = {
                            instancePath: instancePath + "/definition/completionPredicates/" + i6,
                            schemaPath:
                              "urn:factory:work:WorkDefinition:1/properties/completionPredicates/items/oneOf/1/additionalProperties",
                            keyword: "additionalProperties",
                            params: { additionalProperty: key12 },
                            message: "must NOT have additional properties",
                          };
                          if (vErrors === null) {
                            vErrors = [err131];
                          } else {
                            vErrors.push(err131);
                          }
                          errors++;
                        }
                      }
                      if (data39.variant !== undefined) {
                        if ("checkpoint_passed" !== data39.variant) {
                          const err132 = {
                            instancePath: instancePath + "/definition/completionPredicates/" + i6 + "/variant",
                            schemaPath:
                              "urn:factory:work:WorkDefinition:1/properties/completionPredicates/items/oneOf/1/properties/variant/const",
                            keyword: "const",
                            params: { allowedValue: "checkpoint_passed" },
                            message: "must be equal to constant",
                          };
                          if (vErrors === null) {
                            vErrors = [err132];
                          } else {
                            vErrors.push(err132);
                          }
                          errors++;
                        }
                      }
                      if (data39.checkpointId !== undefined) {
                        let data43 = data39.checkpointId;
                        if (typeof data43 === "string") {
                          if (!pattern9.test(data43)) {
                            const err133 = {
                              instancePath: instancePath + "/definition/completionPredicates/" + i6 + "/checkpointId",
                              schemaPath:
                                "urn:factory:work:WorkDefinition:1/properties/completionPredicates/items/oneOf/1/properties/checkpointId/pattern",
                              keyword: "pattern",
                              params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                              message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
                            };
                            if (vErrors === null) {
                              vErrors = [err133];
                            } else {
                              vErrors.push(err133);
                            }
                            errors++;
                          }
                        } else {
                          const err134 = {
                            instancePath: instancePath + "/definition/completionPredicates/" + i6 + "/checkpointId",
                            schemaPath:
                              "urn:factory:work:WorkDefinition:1/properties/completionPredicates/items/oneOf/1/properties/checkpointId/type",
                            keyword: "type",
                            params: { type: "string" },
                            message: "must be string",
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
                        instancePath: instancePath + "/definition/completionPredicates/" + i6,
                        schemaPath:
                          "urn:factory:work:WorkDefinition:1/properties/completionPredicates/items/oneOf/1/type",
                        keyword: "type",
                        params: { type: "object" },
                        message: "must be object",
                      };
                      if (vErrors === null) {
                        vErrors = [err135];
                      } else {
                        vErrors.push(err135);
                      }
                      errors++;
                    }
                    if (props1 !== true) {
                      props1 = true;
                    }
                  } else {
                    const err136 = {
                      instancePath: instancePath + "/definition/completionPredicates/" + i6,
                      schemaPath:
                        "urn:factory:work:WorkDefinition:1/properties/completionPredicates/items/discriminator",
                      keyword: "discriminator",
                      params: { error: "mapping", tag: "variant", tagValue: tag1 },
                      message: 'value of tag "variant" must be in oneOf',
                    };
                    if (vErrors === null) {
                      vErrors = [err136];
                    } else {
                      vErrors.push(err136);
                    }
                    errors++;
                  }
                } else {
                  const err137 = {
                    instancePath: instancePath + "/definition/completionPredicates/" + i6,
                    schemaPath: "urn:factory:work:WorkDefinition:1/properties/completionPredicates/items/discriminator",
                    keyword: "discriminator",
                    params: { error: "tag", tag: "variant", tagValue: tag1 },
                    message: 'tag "variant" must be string',
                  };
                  if (vErrors === null) {
                    vErrors = [err137];
                  } else {
                    vErrors.push(err137);
                  }
                  errors++;
                }
              } else {
                const err138 = {
                  instancePath: instancePath + "/definition/completionPredicates/" + i6,
                  schemaPath: "urn:factory:work:WorkDefinition:1/properties/completionPredicates/items/type",
                  keyword: "type",
                  params: { type: "object" },
                  message: "must be object",
                };
                if (vErrors === null) {
                  vErrors = [err138];
                } else {
                  vErrors.push(err138);
                }
                errors++;
              }
            }
            let i7 = data38.length;
            let j1;
            if (i7 > 1) {
              outer0: for (; i7--; ) {
                for (j1 = i7; j1--; ) {
                  if (func0(data38[i7], data38[j1])) {
                    const err139 = {
                      instancePath: instancePath + "/definition/completionPredicates",
                      schemaPath: "urn:factory:work:WorkDefinition:1/properties/completionPredicates/uniqueItems",
                      keyword: "uniqueItems",
                      params: { i: i7, j: j1 },
                      message: "must NOT have duplicate items (items ## " + j1 + " and " + i7 + " are identical)",
                    };
                    if (vErrors === null) {
                      vErrors = [err139];
                    } else {
                      vErrors.push(err139);
                    }
                    errors++;
                    break outer0;
                  }
                }
              }
            }
          } else {
            const err140 = {
              instancePath: instancePath + "/definition/completionPredicates",
              schemaPath: "urn:factory:work:WorkDefinition:1/properties/completionPredicates/type",
              keyword: "type",
              params: { type: "array" },
              message: "must be array",
            };
            if (vErrors === null) {
              vErrors = [err140];
            } else {
              vErrors.push(err140);
            }
            errors++;
          }
        }
        if (data2.terminationOutcomes !== undefined) {
          let data44 = data2.terminationOutcomes;
          if (Array.isArray(data44)) {
            if (data44.length < 1) {
              const err141 = {
                instancePath: instancePath + "/definition/terminationOutcomes",
                schemaPath: "urn:factory:work:WorkDefinition:1/properties/terminationOutcomes/minItems",
                keyword: "minItems",
                params: { limit: 1 },
                message: "must NOT have fewer than 1 items",
              };
              if (vErrors === null) {
                vErrors = [err141];
              } else {
                vErrors.push(err141);
              }
              errors++;
            }
            const len6 = data44.length;
            for (let i8 = 0; i8 < len6; i8++) {
              let data45 = data44[i8];
              if (data45 && typeof data45 == "object" && !Array.isArray(data45)) {
                if (data45.outcomeId === undefined) {
                  const err142 = {
                    instancePath: instancePath + "/definition/terminationOutcomes/" + i8,
                    schemaPath: "urn:factory:work:WorkDefinition:1/properties/terminationOutcomes/items/required",
                    keyword: "required",
                    params: { missingProperty: "outcomeId" },
                    message: "must have required property '" + "outcomeId" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err142];
                  } else {
                    vErrors.push(err142);
                  }
                  errors++;
                }
                if (data45.successful === undefined) {
                  const err143 = {
                    instancePath: instancePath + "/definition/terminationOutcomes/" + i8,
                    schemaPath: "urn:factory:work:WorkDefinition:1/properties/terminationOutcomes/items/required",
                    keyword: "required",
                    params: { missingProperty: "successful" },
                    message: "must have required property '" + "successful" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err143];
                  } else {
                    vErrors.push(err143);
                  }
                  errors++;
                }
                for (const key13 in data45) {
                  if (!(key13 === "outcomeId" || key13 === "successful")) {
                    const err144 = {
                      instancePath: instancePath + "/definition/terminationOutcomes/" + i8,
                      schemaPath:
                        "urn:factory:work:WorkDefinition:1/properties/terminationOutcomes/items/additionalProperties",
                      keyword: "additionalProperties",
                      params: { additionalProperty: key13 },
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
                if (data45.outcomeId !== undefined) {
                  let data46 = data45.outcomeId;
                  if (typeof data46 === "string") {
                    if (!pattern9.test(data46)) {
                      const err145 = {
                        instancePath: instancePath + "/definition/terminationOutcomes/" + i8 + "/outcomeId",
                        schemaPath:
                          "urn:factory:work:WorkDefinition:1/properties/terminationOutcomes/items/properties/outcomeId/pattern",
                        keyword: "pattern",
                        params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                        message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
                      };
                      if (vErrors === null) {
                        vErrors = [err145];
                      } else {
                        vErrors.push(err145);
                      }
                      errors++;
                    }
                  } else {
                    const err146 = {
                      instancePath: instancePath + "/definition/terminationOutcomes/" + i8 + "/outcomeId",
                      schemaPath:
                        "urn:factory:work:WorkDefinition:1/properties/terminationOutcomes/items/properties/outcomeId/type",
                      keyword: "type",
                      params: { type: "string" },
                      message: "must be string",
                    };
                    if (vErrors === null) {
                      vErrors = [err146];
                    } else {
                      vErrors.push(err146);
                    }
                    errors++;
                  }
                }
                if (data45.successful !== undefined) {
                  if (typeof data45.successful !== "boolean") {
                    const err147 = {
                      instancePath: instancePath + "/definition/terminationOutcomes/" + i8 + "/successful",
                      schemaPath:
                        "urn:factory:work:WorkDefinition:1/properties/terminationOutcomes/items/properties/successful/type",
                      keyword: "type",
                      params: { type: "boolean" },
                      message: "must be boolean",
                    };
                    if (vErrors === null) {
                      vErrors = [err147];
                    } else {
                      vErrors.push(err147);
                    }
                    errors++;
                  }
                }
              } else {
                const err148 = {
                  instancePath: instancePath + "/definition/terminationOutcomes/" + i8,
                  schemaPath: "urn:factory:work:WorkDefinition:1/properties/terminationOutcomes/items/type",
                  keyword: "type",
                  params: { type: "object" },
                  message: "must be object",
                };
                if (vErrors === null) {
                  vErrors = [err148];
                } else {
                  vErrors.push(err148);
                }
                errors++;
              }
            }
          } else {
            const err149 = {
              instancePath: instancePath + "/definition/terminationOutcomes",
              schemaPath: "urn:factory:work:WorkDefinition:1/properties/terminationOutcomes/type",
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
        if (data2.linkedAdmissionRules !== undefined) {
          let data48 = data2.linkedAdmissionRules;
          if (Array.isArray(data48)) {
            const len7 = data48.length;
            for (let i9 = 0; i9 < len7; i9++) {
              let data49 = data48[i9];
              if (data49 && typeof data49 == "object" && !Array.isArray(data49)) {
                const tag2 = data49.variant;
                if (typeof tag2 == "string") {
                  if (tag2 === "route_spawn") {
                    if (data49 && typeof data49 == "object" && !Array.isArray(data49)) {
                      if (data49.variant === undefined) {
                        const err150 = {
                          instancePath: instancePath + "/definition/linkedAdmissionRules/" + i9,
                          schemaPath:
                            "urn:factory:work:WorkDefinition:1/properties/linkedAdmissionRules/items/oneOf/0/required",
                          keyword: "required",
                          params: { missingProperty: "variant" },
                          message: "must have required property '" + "variant" + "'",
                        };
                        if (vErrors === null) {
                          vErrors = [err150];
                        } else {
                          vErrors.push(err150);
                        }
                        errors++;
                      }
                      if (data49.typeId === undefined) {
                        const err151 = {
                          instancePath: instancePath + "/definition/linkedAdmissionRules/" + i9,
                          schemaPath:
                            "urn:factory:work:WorkDefinition:1/properties/linkedAdmissionRules/items/oneOf/0/required",
                          keyword: "required",
                          params: { missingProperty: "typeId" },
                          message: "must have required property '" + "typeId" + "'",
                        };
                        if (vErrors === null) {
                          vErrors = [err151];
                        } else {
                          vErrors.push(err151);
                        }
                        errors++;
                      }
                      if (data49.edgeId === undefined) {
                        const err152 = {
                          instancePath: instancePath + "/definition/linkedAdmissionRules/" + i9,
                          schemaPath:
                            "urn:factory:work:WorkDefinition:1/properties/linkedAdmissionRules/items/oneOf/0/required",
                          keyword: "required",
                          params: { missingProperty: "edgeId" },
                          message: "must have required property '" + "edgeId" + "'",
                        };
                        if (vErrors === null) {
                          vErrors = [err152];
                        } else {
                          vErrors.push(err152);
                        }
                        errors++;
                      }
                      for (const key14 in data49) {
                        if (!(key14 === "variant" || key14 === "typeId" || key14 === "edgeId")) {
                          const err153 = {
                            instancePath: instancePath + "/definition/linkedAdmissionRules/" + i9,
                            schemaPath:
                              "urn:factory:work:WorkDefinition:1/properties/linkedAdmissionRules/items/oneOf/0/additionalProperties",
                            keyword: "additionalProperties",
                            params: { additionalProperty: key14 },
                            message: "must NOT have additional properties",
                          };
                          if (vErrors === null) {
                            vErrors = [err153];
                          } else {
                            vErrors.push(err153);
                          }
                          errors++;
                        }
                      }
                      if (data49.variant !== undefined) {
                        if ("route_spawn" !== data49.variant) {
                          const err154 = {
                            instancePath: instancePath + "/definition/linkedAdmissionRules/" + i9 + "/variant",
                            schemaPath:
                              "urn:factory:work:WorkDefinition:1/properties/linkedAdmissionRules/items/oneOf/0/properties/variant/const",
                            keyword: "const",
                            params: { allowedValue: "route_spawn" },
                            message: "must be equal to constant",
                          };
                          if (vErrors === null) {
                            vErrors = [err154];
                          } else {
                            vErrors.push(err154);
                          }
                          errors++;
                        }
                      }
                      if (data49.typeId !== undefined) {
                        let data51 = data49.typeId;
                        if (typeof data51 === "string") {
                          if (!pattern9.test(data51)) {
                            const err155 = {
                              instancePath: instancePath + "/definition/linkedAdmissionRules/" + i9 + "/typeId",
                              schemaPath:
                                "urn:factory:work:WorkDefinition:1/properties/linkedAdmissionRules/items/oneOf/0/properties/typeId/pattern",
                              keyword: "pattern",
                              params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                              message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
                            };
                            if (vErrors === null) {
                              vErrors = [err155];
                            } else {
                              vErrors.push(err155);
                            }
                            errors++;
                          }
                        } else {
                          const err156 = {
                            instancePath: instancePath + "/definition/linkedAdmissionRules/" + i9 + "/typeId",
                            schemaPath:
                              "urn:factory:work:WorkDefinition:1/properties/linkedAdmissionRules/items/oneOf/0/properties/typeId/type",
                            keyword: "type",
                            params: { type: "string" },
                            message: "must be string",
                          };
                          if (vErrors === null) {
                            vErrors = [err156];
                          } else {
                            vErrors.push(err156);
                          }
                          errors++;
                        }
                      }
                      if (data49.edgeId !== undefined) {
                        let data52 = data49.edgeId;
                        if (typeof data52 === "string") {
                          if (!pattern9.test(data52)) {
                            const err157 = {
                              instancePath: instancePath + "/definition/linkedAdmissionRules/" + i9 + "/edgeId",
                              schemaPath:
                                "urn:factory:work:WorkDefinition:1/properties/linkedAdmissionRules/items/oneOf/0/properties/edgeId/pattern",
                              keyword: "pattern",
                              params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                              message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
                            };
                            if (vErrors === null) {
                              vErrors = [err157];
                            } else {
                              vErrors.push(err157);
                            }
                            errors++;
                          }
                        } else {
                          const err158 = {
                            instancePath: instancePath + "/definition/linkedAdmissionRules/" + i9 + "/edgeId",
                            schemaPath:
                              "urn:factory:work:WorkDefinition:1/properties/linkedAdmissionRules/items/oneOf/0/properties/edgeId/type",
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
                      }
                    } else {
                      const err159 = {
                        instancePath: instancePath + "/definition/linkedAdmissionRules/" + i9,
                        schemaPath:
                          "urn:factory:work:WorkDefinition:1/properties/linkedAdmissionRules/items/oneOf/0/type",
                        keyword: "type",
                        params: { type: "object" },
                        message: "must be object",
                      };
                      if (vErrors === null) {
                        vErrors = [err159];
                      } else {
                        vErrors.push(err159);
                      }
                      errors++;
                    }
                    var props2 = true;
                  } else if (tag2 === "proposed_follow_up") {
                    if (data49 && typeof data49 == "object" && !Array.isArray(data49)) {
                      if (data49.variant === undefined) {
                        const err160 = {
                          instancePath: instancePath + "/definition/linkedAdmissionRules/" + i9,
                          schemaPath:
                            "urn:factory:work:WorkDefinition:1/properties/linkedAdmissionRules/items/oneOf/1/required",
                          keyword: "required",
                          params: { missingProperty: "variant" },
                          message: "must have required property '" + "variant" + "'",
                        };
                        if (vErrors === null) {
                          vErrors = [err160];
                        } else {
                          vErrors.push(err160);
                        }
                        errors++;
                      }
                      if (data49.typeId === undefined) {
                        const err161 = {
                          instancePath: instancePath + "/definition/linkedAdmissionRules/" + i9,
                          schemaPath:
                            "urn:factory:work:WorkDefinition:1/properties/linkedAdmissionRules/items/oneOf/1/required",
                          keyword: "required",
                          params: { missingProperty: "typeId" },
                          message: "must have required property '" + "typeId" + "'",
                        };
                        if (vErrors === null) {
                          vErrors = [err161];
                        } else {
                          vErrors.push(err161);
                        }
                        errors++;
                      }
                      for (const key15 in data49) {
                        if (!(key15 === "variant" || key15 === "typeId")) {
                          const err162 = {
                            instancePath: instancePath + "/definition/linkedAdmissionRules/" + i9,
                            schemaPath:
                              "urn:factory:work:WorkDefinition:1/properties/linkedAdmissionRules/items/oneOf/1/additionalProperties",
                            keyword: "additionalProperties",
                            params: { additionalProperty: key15 },
                            message: "must NOT have additional properties",
                          };
                          if (vErrors === null) {
                            vErrors = [err162];
                          } else {
                            vErrors.push(err162);
                          }
                          errors++;
                        }
                      }
                      if (data49.variant !== undefined) {
                        if ("proposed_follow_up" !== data49.variant) {
                          const err163 = {
                            instancePath: instancePath + "/definition/linkedAdmissionRules/" + i9 + "/variant",
                            schemaPath:
                              "urn:factory:work:WorkDefinition:1/properties/linkedAdmissionRules/items/oneOf/1/properties/variant/const",
                            keyword: "const",
                            params: { allowedValue: "proposed_follow_up" },
                            message: "must be equal to constant",
                          };
                          if (vErrors === null) {
                            vErrors = [err163];
                          } else {
                            vErrors.push(err163);
                          }
                          errors++;
                        }
                      }
                      if (data49.typeId !== undefined) {
                        let data54 = data49.typeId;
                        if (typeof data54 === "string") {
                          if (!pattern9.test(data54)) {
                            const err164 = {
                              instancePath: instancePath + "/definition/linkedAdmissionRules/" + i9 + "/typeId",
                              schemaPath:
                                "urn:factory:work:WorkDefinition:1/properties/linkedAdmissionRules/items/oneOf/1/properties/typeId/pattern",
                              keyword: "pattern",
                              params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                              message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
                            };
                            if (vErrors === null) {
                              vErrors = [err164];
                            } else {
                              vErrors.push(err164);
                            }
                            errors++;
                          }
                        } else {
                          const err165 = {
                            instancePath: instancePath + "/definition/linkedAdmissionRules/" + i9 + "/typeId",
                            schemaPath:
                              "urn:factory:work:WorkDefinition:1/properties/linkedAdmissionRules/items/oneOf/1/properties/typeId/type",
                            keyword: "type",
                            params: { type: "string" },
                            message: "must be string",
                          };
                          if (vErrors === null) {
                            vErrors = [err165];
                          } else {
                            vErrors.push(err165);
                          }
                          errors++;
                        }
                      }
                    } else {
                      const err166 = {
                        instancePath: instancePath + "/definition/linkedAdmissionRules/" + i9,
                        schemaPath:
                          "urn:factory:work:WorkDefinition:1/properties/linkedAdmissionRules/items/oneOf/1/type",
                        keyword: "type",
                        params: { type: "object" },
                        message: "must be object",
                      };
                      if (vErrors === null) {
                        vErrors = [err166];
                      } else {
                        vErrors.push(err166);
                      }
                      errors++;
                    }
                    if (props2 !== true) {
                      props2 = true;
                    }
                  } else {
                    const err167 = {
                      instancePath: instancePath + "/definition/linkedAdmissionRules/" + i9,
                      schemaPath:
                        "urn:factory:work:WorkDefinition:1/properties/linkedAdmissionRules/items/discriminator",
                      keyword: "discriminator",
                      params: { error: "mapping", tag: "variant", tagValue: tag2 },
                      message: 'value of tag "variant" must be in oneOf',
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
                    instancePath: instancePath + "/definition/linkedAdmissionRules/" + i9,
                    schemaPath: "urn:factory:work:WorkDefinition:1/properties/linkedAdmissionRules/items/discriminator",
                    keyword: "discriminator",
                    params: { error: "tag", tag: "variant", tagValue: tag2 },
                    message: 'tag "variant" must be string',
                  };
                  if (vErrors === null) {
                    vErrors = [err168];
                  } else {
                    vErrors.push(err168);
                  }
                  errors++;
                }
              } else {
                const err169 = {
                  instancePath: instancePath + "/definition/linkedAdmissionRules/" + i9,
                  schemaPath: "urn:factory:work:WorkDefinition:1/properties/linkedAdmissionRules/items/type",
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
            let i10 = data48.length;
            let j2;
            if (i10 > 1) {
              outer1: for (; i10--; ) {
                for (j2 = i10; j2--; ) {
                  if (func0(data48[i10], data48[j2])) {
                    const err170 = {
                      instancePath: instancePath + "/definition/linkedAdmissionRules",
                      schemaPath: "urn:factory:work:WorkDefinition:1/properties/linkedAdmissionRules/uniqueItems",
                      keyword: "uniqueItems",
                      params: { i: i10, j: j2 },
                      message: "must NOT have duplicate items (items ## " + j2 + " and " + i10 + " are identical)",
                    };
                    if (vErrors === null) {
                      vErrors = [err170];
                    } else {
                      vErrors.push(err170);
                    }
                    errors++;
                    break outer1;
                  }
                }
              }
            }
          } else {
            const err171 = {
              instancePath: instancePath + "/definition/linkedAdmissionRules",
              schemaPath: "urn:factory:work:WorkDefinition:1/properties/linkedAdmissionRules/type",
              keyword: "type",
              params: { type: "array" },
              message: "must be array",
            };
            if (vErrors === null) {
              vErrors = [err171];
            } else {
              vErrors.push(err171);
            }
            errors++;
          }
        }
        if (data2.limits !== undefined) {
          let data55 = data2.limits;
          if (data55 && typeof data55 == "object" && !Array.isArray(data55)) {
            if (data55.maxTransitions === undefined) {
              const err172 = {
                instancePath: instancePath + "/definition/limits",
                schemaPath: "urn:factory:work:WorkDefinition:1/properties/limits/required",
                keyword: "required",
                params: { missingProperty: "maxTransitions" },
                message: "must have required property '" + "maxTransitions" + "'",
              };
              if (vErrors === null) {
                vErrors = [err172];
              } else {
                vErrors.push(err172);
              }
              errors++;
            }
            for (const key16 in data55) {
              if (!(key16 === "maxTransitions")) {
                const err173 = {
                  instancePath: instancePath + "/definition/limits",
                  schemaPath: "urn:factory:work:WorkDefinition:1/properties/limits/additionalProperties",
                  keyword: "additionalProperties",
                  params: { additionalProperty: key16 },
                  message: "must NOT have additional properties",
                };
                if (vErrors === null) {
                  vErrors = [err173];
                } else {
                  vErrors.push(err173);
                }
                errors++;
              }
            }
            if (data55.maxTransitions !== undefined) {
              let data56 = data55.maxTransitions;
              if (!(typeof data56 == "number" && !(data56 % 1) && !isNaN(data56) && isFinite(data56))) {
                const err174 = {
                  instancePath: instancePath + "/definition/limits/maxTransitions",
                  schemaPath: "urn:factory:work:WorkDefinition:1/properties/limits/properties/maxTransitions/type",
                  keyword: "type",
                  params: { type: "integer" },
                  message: "must be integer",
                };
                if (vErrors === null) {
                  vErrors = [err174];
                } else {
                  vErrors.push(err174);
                }
                errors++;
              }
              if (typeof data56 == "number" && isFinite(data56)) {
                if (data56 > 9007199254740991 || isNaN(data56)) {
                  const err175 = {
                    instancePath: instancePath + "/definition/limits/maxTransitions",
                    schemaPath: "urn:factory:work:WorkDefinition:1/properties/limits/properties/maxTransitions/maximum",
                    keyword: "maximum",
                    params: { comparison: "<=", limit: 9007199254740991 },
                    message: "must be <= 9007199254740991",
                  };
                  if (vErrors === null) {
                    vErrors = [err175];
                  } else {
                    vErrors.push(err175);
                  }
                  errors++;
                }
                if (data56 < 1 || isNaN(data56)) {
                  const err176 = {
                    instancePath: instancePath + "/definition/limits/maxTransitions",
                    schemaPath: "urn:factory:work:WorkDefinition:1/properties/limits/properties/maxTransitions/minimum",
                    keyword: "minimum",
                    params: { comparison: ">=", limit: 1 },
                    message: "must be >= 1",
                  };
                  if (vErrors === null) {
                    vErrors = [err176];
                  } else {
                    vErrors.push(err176);
                  }
                  errors++;
                }
              }
            }
          } else {
            const err177 = {
              instancePath: instancePath + "/definition/limits",
              schemaPath: "urn:factory:work:WorkDefinition:1/properties/limits/type",
              keyword: "type",
              params: { type: "object" },
              message: "must be object",
            };
            if (vErrors === null) {
              vErrors = [err177];
            } else {
              vErrors.push(err177);
            }
            errors++;
          }
        }
        if (data2.lineageRules !== undefined) {
          let data57 = data2.lineageRules;
          if (data57 && typeof data57 == "object" && !Array.isArray(data57)) {
            if (data57.maximumDepth === undefined) {
              const err178 = {
                instancePath: instancePath + "/definition/lineageRules",
                schemaPath: "urn:factory:work:WorkDefinition:1/properties/lineageRules/required",
                keyword: "required",
                params: { missingProperty: "maximumDepth" },
                message: "must have required property '" + "maximumDepth" + "'",
              };
              if (vErrors === null) {
                vErrors = [err178];
              } else {
                vErrors.push(err178);
              }
              errors++;
            }
            for (const key17 in data57) {
              if (!(key17 === "maximumDepth")) {
                const err179 = {
                  instancePath: instancePath + "/definition/lineageRules",
                  schemaPath: "urn:factory:work:WorkDefinition:1/properties/lineageRules/additionalProperties",
                  keyword: "additionalProperties",
                  params: { additionalProperty: key17 },
                  message: "must NOT have additional properties",
                };
                if (vErrors === null) {
                  vErrors = [err179];
                } else {
                  vErrors.push(err179);
                }
                errors++;
              }
            }
            if (data57.maximumDepth !== undefined) {
              let data58 = data57.maximumDepth;
              if (!(typeof data58 == "number" && !(data58 % 1) && !isNaN(data58) && isFinite(data58))) {
                const err180 = {
                  instancePath: instancePath + "/definition/lineageRules/maximumDepth",
                  schemaPath: "urn:factory:work:WorkDefinition:1/properties/lineageRules/properties/maximumDepth/type",
                  keyword: "type",
                  params: { type: "integer" },
                  message: "must be integer",
                };
                if (vErrors === null) {
                  vErrors = [err180];
                } else {
                  vErrors.push(err180);
                }
                errors++;
              }
              if (typeof data58 == "number" && isFinite(data58)) {
                if (data58 > 9007199254740991 || isNaN(data58)) {
                  const err181 = {
                    instancePath: instancePath + "/definition/lineageRules/maximumDepth",
                    schemaPath:
                      "urn:factory:work:WorkDefinition:1/properties/lineageRules/properties/maximumDepth/maximum",
                    keyword: "maximum",
                    params: { comparison: "<=", limit: 9007199254740991 },
                    message: "must be <= 9007199254740991",
                  };
                  if (vErrors === null) {
                    vErrors = [err181];
                  } else {
                    vErrors.push(err181);
                  }
                  errors++;
                }
                if (data58 < 0 || isNaN(data58)) {
                  const err182 = {
                    instancePath: instancePath + "/definition/lineageRules/maximumDepth",
                    schemaPath:
                      "urn:factory:work:WorkDefinition:1/properties/lineageRules/properties/maximumDepth/minimum",
                    keyword: "minimum",
                    params: { comparison: ">=", limit: 0 },
                    message: "must be >= 0",
                  };
                  if (vErrors === null) {
                    vErrors = [err182];
                  } else {
                    vErrors.push(err182);
                  }
                  errors++;
                }
              }
            }
          } else {
            const err183 = {
              instancePath: instancePath + "/definition/lineageRules",
              schemaPath: "urn:factory:work:WorkDefinition:1/properties/lineageRules/type",
              keyword: "type",
              params: { type: "object" },
              message: "must be object",
            };
            if (vErrors === null) {
              vErrors = [err183];
            } else {
              vErrors.push(err183);
            }
            errors++;
          }
        }
      } else {
        const err184 = {
          instancePath: instancePath + "/definition",
          schemaPath: "urn:factory:work:WorkDefinition:1/type",
          keyword: "type",
          params: { type: "object" },
          message: "must be object",
        };
        if (vErrors === null) {
          vErrors = [err184];
        } else {
          vErrors.push(err184);
        }
        errors++;
      }
    }
    if (data.verificationLevel !== undefined) {
      let data59 = data.verificationLevel;
      if (typeof data59 !== "string") {
        const err185 = {
          instancePath: instancePath + "/verificationLevel",
          schemaPath: "#/properties/verificationLevel/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err185];
        } else {
          vErrors.push(err185);
        }
        errors++;
      }
      if (!(data59 === "minimal" || data59 === "standard" || data59 === "full")) {
        const err186 = {
          instancePath: instancePath + "/verificationLevel",
          schemaPath: "#/properties/verificationLevel/enum",
          keyword: "enum",
          params: { allowedValues: schema44.properties.verificationLevel.enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err186];
        } else {
          vErrors.push(err186);
        }
        errors++;
      }
    }
    if (data.humanInteraction !== undefined) {
      let data60 = data.humanInteraction;
      if (typeof data60 !== "string") {
        const err187 = {
          instancePath: instancePath + "/humanInteraction",
          schemaPath: "#/properties/humanInteraction/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err187];
        } else {
          vErrors.push(err187);
        }
        errors++;
      }
      if (!(data60 === "autonomous" || data60 === "gated" || data60 === "collaborative")) {
        const err188 = {
          instancePath: instancePath + "/humanInteraction",
          schemaPath: "#/properties/humanInteraction/enum",
          keyword: "enum",
          params: { allowedValues: schema44.properties.humanInteraction.enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err188];
        } else {
          vErrors.push(err188);
        }
        errors++;
      }
    }
    if (data.mergePolicy !== undefined) {
      let data61 = data.mergePolicy;
      if (typeof data61 !== "string") {
        const err189 = {
          instancePath: instancePath + "/mergePolicy",
          schemaPath: "#/properties/mergePolicy/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err189];
        } else {
          vErrors.push(err189);
        }
        errors++;
      }
      if (!(data61 === "forbidden" || data61 === "ship_gate" || data61 === "human_only")) {
        const err190 = {
          instancePath: instancePath + "/mergePolicy",
          schemaPath: "#/properties/mergePolicy/enum",
          keyword: "enum",
          params: { allowedValues: schema44.properties.mergePolicy.enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err190];
        } else {
          vErrors.push(err190);
        }
        errors++;
      }
    }
    if (data.defaultBudget !== undefined) {
      let data62 = data.defaultBudget;
      if (data62 && typeof data62 == "object" && !Array.isArray(data62)) {
        if (data62.softTokenBudget === undefined) {
          const err191 = {
            instancePath: instancePath + "/defaultBudget",
            schemaPath: "urn:factory:packs:WorkTypeBudget:1/required",
            keyword: "required",
            params: { missingProperty: "softTokenBudget" },
            message: "must have required property '" + "softTokenBudget" + "'",
          };
          if (vErrors === null) {
            vErrors = [err191];
          } else {
            vErrors.push(err191);
          }
          errors++;
        }
        if (data62.warnPercent === undefined) {
          const err192 = {
            instancePath: instancePath + "/defaultBudget",
            schemaPath: "urn:factory:packs:WorkTypeBudget:1/required",
            keyword: "required",
            params: { missingProperty: "warnPercent" },
            message: "must have required property '" + "warnPercent" + "'",
          };
          if (vErrors === null) {
            vErrors = [err192];
          } else {
            vErrors.push(err192);
          }
          errors++;
        }
        if (data62.maxDurationMs === undefined) {
          const err193 = {
            instancePath: instancePath + "/defaultBudget",
            schemaPath: "urn:factory:packs:WorkTypeBudget:1/required",
            keyword: "required",
            params: { missingProperty: "maxDurationMs" },
            message: "must have required property '" + "maxDurationMs" + "'",
          };
          if (vErrors === null) {
            vErrors = [err193];
          } else {
            vErrors.push(err193);
          }
          errors++;
        }
        for (const key18 in data62) {
          if (!(key18 === "softTokenBudget" || key18 === "warnPercent" || key18 === "maxDurationMs")) {
            const err194 = {
              instancePath: instancePath + "/defaultBudget",
              schemaPath: "urn:factory:packs:WorkTypeBudget:1/additionalProperties",
              keyword: "additionalProperties",
              params: { additionalProperty: key18 },
              message: "must NOT have additional properties",
            };
            if (vErrors === null) {
              vErrors = [err194];
            } else {
              vErrors.push(err194);
            }
            errors++;
          }
        }
        if (data62.softTokenBudget !== undefined) {
          let data63 = data62.softTokenBudget;
          if (!(typeof data63 == "number" && !(data63 % 1) && !isNaN(data63) && isFinite(data63))) {
            const err195 = {
              instancePath: instancePath + "/defaultBudget/softTokenBudget",
              schemaPath: "urn:factory:packs:WorkTypeBudget:1/properties/softTokenBudget/type",
              keyword: "type",
              params: { type: "integer" },
              message: "must be integer",
            };
            if (vErrors === null) {
              vErrors = [err195];
            } else {
              vErrors.push(err195);
            }
            errors++;
          }
          if (typeof data63 == "number" && isFinite(data63)) {
            if (data63 > 9007199254740991 || isNaN(data63)) {
              const err196 = {
                instancePath: instancePath + "/defaultBudget/softTokenBudget",
                schemaPath: "urn:factory:packs:WorkTypeBudget:1/properties/softTokenBudget/maximum",
                keyword: "maximum",
                params: { comparison: "<=", limit: 9007199254740991 },
                message: "must be <= 9007199254740991",
              };
              if (vErrors === null) {
                vErrors = [err196];
              } else {
                vErrors.push(err196);
              }
              errors++;
            }
            if (data63 < 1 || isNaN(data63)) {
              const err197 = {
                instancePath: instancePath + "/defaultBudget/softTokenBudget",
                schemaPath: "urn:factory:packs:WorkTypeBudget:1/properties/softTokenBudget/minimum",
                keyword: "minimum",
                params: { comparison: ">=", limit: 1 },
                message: "must be >= 1",
              };
              if (vErrors === null) {
                vErrors = [err197];
              } else {
                vErrors.push(err197);
              }
              errors++;
            }
          }
        }
        if (data62.warnPercent !== undefined) {
          let data64 = data62.warnPercent;
          if (Array.isArray(data64)) {
            const len8 = data64.length;
            for (let i11 = 0; i11 < len8; i11++) {
              let data65 = data64[i11];
              if (!(typeof data65 == "number" && !(data65 % 1) && !isNaN(data65) && isFinite(data65))) {
                const err198 = {
                  instancePath: instancePath + "/defaultBudget/warnPercent/" + i11,
                  schemaPath: "urn:factory:packs:WorkTypeBudget:1/properties/warnPercent/items/type",
                  keyword: "type",
                  params: { type: "integer" },
                  message: "must be integer",
                };
                if (vErrors === null) {
                  vErrors = [err198];
                } else {
                  vErrors.push(err198);
                }
                errors++;
              }
              if (typeof data65 == "number" && isFinite(data65)) {
                if (data65 > 9007199254740991 || isNaN(data65)) {
                  const err199 = {
                    instancePath: instancePath + "/defaultBudget/warnPercent/" + i11,
                    schemaPath: "urn:factory:packs:WorkTypeBudget:1/properties/warnPercent/items/maximum",
                    keyword: "maximum",
                    params: { comparison: "<=", limit: 9007199254740991 },
                    message: "must be <= 9007199254740991",
                  };
                  if (vErrors === null) {
                    vErrors = [err199];
                  } else {
                    vErrors.push(err199);
                  }
                  errors++;
                }
                if (data65 < 1 || isNaN(data65)) {
                  const err200 = {
                    instancePath: instancePath + "/defaultBudget/warnPercent/" + i11,
                    schemaPath: "urn:factory:packs:WorkTypeBudget:1/properties/warnPercent/items/minimum",
                    keyword: "minimum",
                    params: { comparison: ">=", limit: 1 },
                    message: "must be >= 1",
                  };
                  if (vErrors === null) {
                    vErrors = [err200];
                  } else {
                    vErrors.push(err200);
                  }
                  errors++;
                }
              }
            }
            let i12 = data64.length;
            let j3;
            if (i12 > 1) {
              const indices1 = {};
              for (; i12--; ) {
                let item1 = data64[i12];
                if (!(typeof item1 == "number" && !(item1 % 1) && !isNaN(item1) && isFinite(item1))) {
                  continue;
                }
                if (typeof indices1[item1] == "number") {
                  j3 = indices1[item1];
                  const err201 = {
                    instancePath: instancePath + "/defaultBudget/warnPercent",
                    schemaPath: "urn:factory:packs:WorkTypeBudget:1/properties/warnPercent/uniqueItems",
                    keyword: "uniqueItems",
                    params: { i: i12, j: j3 },
                    message: "must NOT have duplicate items (items ## " + j3 + " and " + i12 + " are identical)",
                  };
                  if (vErrors === null) {
                    vErrors = [err201];
                  } else {
                    vErrors.push(err201);
                  }
                  errors++;
                  break;
                }
                indices1[item1] = i12;
              }
            }
          } else {
            const err202 = {
              instancePath: instancePath + "/defaultBudget/warnPercent",
              schemaPath: "urn:factory:packs:WorkTypeBudget:1/properties/warnPercent/type",
              keyword: "type",
              params: { type: "array" },
              message: "must be array",
            };
            if (vErrors === null) {
              vErrors = [err202];
            } else {
              vErrors.push(err202);
            }
            errors++;
          }
        }
        if (data62.maxDurationMs !== undefined) {
          let data66 = data62.maxDurationMs;
          if (!(typeof data66 == "number" && !(data66 % 1) && !isNaN(data66) && isFinite(data66))) {
            const err203 = {
              instancePath: instancePath + "/defaultBudget/maxDurationMs",
              schemaPath: "urn:factory:packs:WorkTypeBudget:1/properties/maxDurationMs/type",
              keyword: "type",
              params: { type: "integer" },
              message: "must be integer",
            };
            if (vErrors === null) {
              vErrors = [err203];
            } else {
              vErrors.push(err203);
            }
            errors++;
          }
          if (typeof data66 == "number" && isFinite(data66)) {
            if (data66 > 9007199254740991 || isNaN(data66)) {
              const err204 = {
                instancePath: instancePath + "/defaultBudget/maxDurationMs",
                schemaPath: "urn:factory:packs:WorkTypeBudget:1/properties/maxDurationMs/maximum",
                keyword: "maximum",
                params: { comparison: "<=", limit: 9007199254740991 },
                message: "must be <= 9007199254740991",
              };
              if (vErrors === null) {
                vErrors = [err204];
              } else {
                vErrors.push(err204);
              }
              errors++;
            }
            if (data66 < 1 || isNaN(data66)) {
              const err205 = {
                instancePath: instancePath + "/defaultBudget/maxDurationMs",
                schemaPath: "urn:factory:packs:WorkTypeBudget:1/properties/maxDurationMs/minimum",
                keyword: "minimum",
                params: { comparison: ">=", limit: 1 },
                message: "must be >= 1",
              };
              if (vErrors === null) {
                vErrors = [err205];
              } else {
                vErrors.push(err205);
              }
              errors++;
            }
          }
        }
      } else {
        const err206 = {
          instancePath: instancePath + "/defaultBudget",
          schemaPath: "urn:factory:packs:WorkTypeBudget:1/type",
          keyword: "type",
          params: { type: "object" },
          message: "must be object",
        };
        if (vErrors === null) {
          vErrors = [err206];
        } else {
          vErrors.push(err206);
        }
        errors++;
      }
    }
    if (data.workTypeSkills !== undefined) {
      let data67 = data.workTypeSkills;
      if (Array.isArray(data67)) {
        const len9 = data67.length;
        for (let i13 = 0; i13 < len9; i13++) {
          let data68 = data67[i13];
          if (typeof data68 === "string") {
            if (!pattern4.test(data68)) {
              const err207 = {
                instancePath: instancePath + "/workTypeSkills/" + i13,
                schemaPath: "urn:factory:common:Id:1/pattern",
                keyword: "pattern",
                params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
              };
              if (vErrors === null) {
                vErrors = [err207];
              } else {
                vErrors.push(err207);
              }
              errors++;
            }
          } else {
            const err208 = {
              instancePath: instancePath + "/workTypeSkills/" + i13,
              schemaPath: "urn:factory:common:Id:1/type",
              keyword: "type",
              params: { type: "string" },
              message: "must be string",
            };
            if (vErrors === null) {
              vErrors = [err208];
            } else {
              vErrors.push(err208);
            }
            errors++;
          }
        }
        let i14 = data67.length;
        let j4;
        if (i14 > 1) {
          outer2: for (; i14--; ) {
            for (j4 = i14; j4--; ) {
              if (func0(data67[i14], data67[j4])) {
                const err209 = {
                  instancePath: instancePath + "/workTypeSkills",
                  schemaPath: "#/properties/workTypeSkills/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i14, j: j4 },
                  message: "must NOT have duplicate items (items ## " + j4 + " and " + i14 + " are identical)",
                };
                if (vErrors === null) {
                  vErrors = [err209];
                } else {
                  vErrors.push(err209);
                }
                errors++;
                break outer2;
              }
            }
          }
        }
      } else {
        const err210 = {
          instancePath: instancePath + "/workTypeSkills",
          schemaPath: "#/properties/workTypeSkills/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err210];
        } else {
          vErrors.push(err210);
        }
        errors++;
      }
    }
    if (data.workTypeTools !== undefined) {
      let data69 = data.workTypeTools;
      if (Array.isArray(data69)) {
        const len10 = data69.length;
        for (let i15 = 0; i15 < len10; i15++) {
          let data70 = data69[i15];
          if (typeof data70 === "string") {
            if (!pattern5.test(data70)) {
              const err211 = {
                instancePath: instancePath + "/workTypeTools/" + i15,
                schemaPath: "#/properties/workTypeTools/items/pattern",
                keyword: "pattern",
                params: { pattern: "^[a-z][a-z0-9_]{0,63}$" },
                message: 'must match pattern "' + "^[a-z][a-z0-9_]{0,63}$" + '"',
              };
              if (vErrors === null) {
                vErrors = [err211];
              } else {
                vErrors.push(err211);
              }
              errors++;
            }
          } else {
            const err212 = {
              instancePath: instancePath + "/workTypeTools/" + i15,
              schemaPath: "#/properties/workTypeTools/items/type",
              keyword: "type",
              params: { type: "string" },
              message: "must be string",
            };
            if (vErrors === null) {
              vErrors = [err212];
            } else {
              vErrors.push(err212);
            }
            errors++;
          }
        }
        let i16 = data69.length;
        let j5;
        if (i16 > 1) {
          const indices2 = {};
          for (; i16--; ) {
            let item2 = data69[i16];
            if (typeof item2 !== "string") {
              continue;
            }
            if (typeof indices2[item2] == "number") {
              j5 = indices2[item2];
              const err213 = {
                instancePath: instancePath + "/workTypeTools",
                schemaPath: "#/properties/workTypeTools/uniqueItems",
                keyword: "uniqueItems",
                params: { i: i16, j: j5 },
                message: "must NOT have duplicate items (items ## " + j5 + " and " + i16 + " are identical)",
              };
              if (vErrors === null) {
                vErrors = [err213];
              } else {
                vErrors.push(err213);
              }
              errors++;
              break;
            }
            indices2[item2] = i16;
          }
        }
      } else {
        const err214 = {
          instancePath: instancePath + "/workTypeTools",
          schemaPath: "#/properties/workTypeTools/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err214];
        } else {
          vErrors.push(err214);
        }
        errors++;
      }
    }
    if (data.stageBindings !== undefined) {
      let data71 = data.stageBindings;
      if (Array.isArray(data71)) {
        if (data71.length < 1) {
          const err215 = {
            instancePath: instancePath + "/stageBindings",
            schemaPath: "#/properties/stageBindings/minItems",
            keyword: "minItems",
            params: { limit: 1 },
            message: "must NOT have fewer than 1 items",
          };
          if (vErrors === null) {
            vErrors = [err215];
          } else {
            vErrors.push(err215);
          }
          errors++;
        }
        const len11 = data71.length;
        for (let i17 = 0; i17 < len11; i17++) {
          if (
            !validate24(data71[i17], {
              instancePath: instancePath + "/stageBindings/" + i17,
              parentData: data71,
              parentDataProperty: i17,
              rootData,
              dynamicAnchors,
            })
          ) {
            vErrors = vErrors === null ? validate24.errors : vErrors.concat(validate24.errors);
            errors = vErrors.length;
          }
        }
      } else {
        const err216 = {
          instancePath: instancePath + "/stageBindings",
          schemaPath: "#/properties/stageBindings/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err216];
        } else {
          vErrors.push(err216);
        }
        errors++;
      }
    }
    if (data.settingsDefaults !== undefined) {
      let data73 = data.settingsDefaults;
      if (data73 && typeof data73 == "object" && !Array.isArray(data73)) {
        for (const key19 in data73) {
          if (
            !(
              key19 === "leases.max_wait_hold" ||
              key19 === "poc.time_box" ||
              key19 === "channel.ask_deadline" ||
              key19 === "session.skills" ||
              key19 === "session.tools" ||
              key19 === "policy.hard_deny" ||
              key19 === "project.bindings.{role}"
            )
          ) {
            const err217 = {
              instancePath: instancePath + "/settingsDefaults",
              schemaPath: "#/properties/settingsDefaults/additionalProperties",
              keyword: "additionalProperties",
              params: { additionalProperty: key19 },
              message: "must NOT have additional properties",
            };
            if (vErrors === null) {
              vErrors = [err217];
            } else {
              vErrors.push(err217);
            }
            errors++;
          }
        }
        if (data73["leases.max_wait_hold"] !== undefined) {
          let data74 = data73["leases.max_wait_hold"];
          if (typeof data74 === "string") {
            if (!pattern51.test(data74)) {
              const err218 = {
                instancePath: instancePath + "/settingsDefaults/leases.max_wait_hold",
                schemaPath: "urn:factory:common:Duration:1/pattern",
                keyword: "pattern",
                params: { pattern: "^[0-9]+(ms|s|m|h|d|mo)$" },
                message: 'must match pattern "' + "^[0-9]+(ms|s|m|h|d|mo)$" + '"',
              };
              if (vErrors === null) {
                vErrors = [err218];
              } else {
                vErrors.push(err218);
              }
              errors++;
            }
          } else {
            const err219 = {
              instancePath: instancePath + "/settingsDefaults/leases.max_wait_hold",
              schemaPath: "urn:factory:common:Duration:1/type",
              keyword: "type",
              params: { type: "string" },
              message: "must be string",
            };
            if (vErrors === null) {
              vErrors = [err219];
            } else {
              vErrors.push(err219);
            }
            errors++;
          }
        }
        if (data73["poc.time_box"] !== undefined) {
          let data75 = data73["poc.time_box"];
          if (typeof data75 === "string") {
            if (!pattern51.test(data75)) {
              const err220 = {
                instancePath: instancePath + "/settingsDefaults/poc.time_box",
                schemaPath: "urn:factory:common:Duration:1/pattern",
                keyword: "pattern",
                params: { pattern: "^[0-9]+(ms|s|m|h|d|mo)$" },
                message: 'must match pattern "' + "^[0-9]+(ms|s|m|h|d|mo)$" + '"',
              };
              if (vErrors === null) {
                vErrors = [err220];
              } else {
                vErrors.push(err220);
              }
              errors++;
            }
          } else {
            const err221 = {
              instancePath: instancePath + "/settingsDefaults/poc.time_box",
              schemaPath: "urn:factory:common:Duration:1/type",
              keyword: "type",
              params: { type: "string" },
              message: "must be string",
            };
            if (vErrors === null) {
              vErrors = [err221];
            } else {
              vErrors.push(err221);
            }
            errors++;
          }
        }
        if (data73["channel.ask_deadline"] !== undefined) {
          let data76 = data73["channel.ask_deadline"];
          if (typeof data76 === "string") {
            if (!pattern51.test(data76)) {
              const err222 = {
                instancePath: instancePath + "/settingsDefaults/channel.ask_deadline",
                schemaPath: "urn:factory:common:Duration:1/pattern",
                keyword: "pattern",
                params: { pattern: "^[0-9]+(ms|s|m|h|d|mo)$" },
                message: 'must match pattern "' + "^[0-9]+(ms|s|m|h|d|mo)$" + '"',
              };
              if (vErrors === null) {
                vErrors = [err222];
              } else {
                vErrors.push(err222);
              }
              errors++;
            }
          } else {
            const err223 = {
              instancePath: instancePath + "/settingsDefaults/channel.ask_deadline",
              schemaPath: "urn:factory:common:Duration:1/type",
              keyword: "type",
              params: { type: "string" },
              message: "must be string",
            };
            if (vErrors === null) {
              vErrors = [err223];
            } else {
              vErrors.push(err223);
            }
            errors++;
          }
        }
        if (data73["session.skills"] !== undefined) {
          let data77 = data73["session.skills"];
          if (Array.isArray(data77)) {
            const len12 = data77.length;
            for (let i18 = 0; i18 < len12; i18++) {
              let data78 = data77[i18];
              if (typeof data78 === "string") {
                if (!pattern4.test(data78)) {
                  const err224 = {
                    instancePath: instancePath + "/settingsDefaults/session.skills/" + i18,
                    schemaPath: "urn:factory:common:Id:1/pattern",
                    keyword: "pattern",
                    params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                    message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                  };
                  if (vErrors === null) {
                    vErrors = [err224];
                  } else {
                    vErrors.push(err224);
                  }
                  errors++;
                }
              } else {
                const err225 = {
                  instancePath: instancePath + "/settingsDefaults/session.skills/" + i18,
                  schemaPath: "urn:factory:common:Id:1/type",
                  keyword: "type",
                  params: { type: "string" },
                  message: "must be string",
                };
                if (vErrors === null) {
                  vErrors = [err225];
                } else {
                  vErrors.push(err225);
                }
                errors++;
              }
            }
            let i19 = data77.length;
            let j6;
            if (i19 > 1) {
              outer3: for (; i19--; ) {
                for (j6 = i19; j6--; ) {
                  if (func0(data77[i19], data77[j6])) {
                    const err226 = {
                      instancePath: instancePath + "/settingsDefaults/session.skills",
                      schemaPath: "#/properties/settingsDefaults/properties/session.skills/uniqueItems",
                      keyword: "uniqueItems",
                      params: { i: i19, j: j6 },
                      message: "must NOT have duplicate items (items ## " + j6 + " and " + i19 + " are identical)",
                    };
                    if (vErrors === null) {
                      vErrors = [err226];
                    } else {
                      vErrors.push(err226);
                    }
                    errors++;
                    break outer3;
                  }
                }
              }
            }
          } else {
            const err227 = {
              instancePath: instancePath + "/settingsDefaults/session.skills",
              schemaPath: "#/properties/settingsDefaults/properties/session.skills/type",
              keyword: "type",
              params: { type: "array" },
              message: "must be array",
            };
            if (vErrors === null) {
              vErrors = [err227];
            } else {
              vErrors.push(err227);
            }
            errors++;
          }
        }
        if (data73["session.tools"] !== undefined) {
          let data79 = data73["session.tools"];
          if (Array.isArray(data79)) {
            const len13 = data79.length;
            for (let i20 = 0; i20 < len13; i20++) {
              let data80 = data79[i20];
              if (typeof data80 === "string") {
                if (!pattern5.test(data80)) {
                  const err228 = {
                    instancePath: instancePath + "/settingsDefaults/session.tools/" + i20,
                    schemaPath: "#/properties/settingsDefaults/properties/session.tools/items/pattern",
                    keyword: "pattern",
                    params: { pattern: "^[a-z][a-z0-9_]{0,63}$" },
                    message: 'must match pattern "' + "^[a-z][a-z0-9_]{0,63}$" + '"',
                  };
                  if (vErrors === null) {
                    vErrors = [err228];
                  } else {
                    vErrors.push(err228);
                  }
                  errors++;
                }
              } else {
                const err229 = {
                  instancePath: instancePath + "/settingsDefaults/session.tools/" + i20,
                  schemaPath: "#/properties/settingsDefaults/properties/session.tools/items/type",
                  keyword: "type",
                  params: { type: "string" },
                  message: "must be string",
                };
                if (vErrors === null) {
                  vErrors = [err229];
                } else {
                  vErrors.push(err229);
                }
                errors++;
              }
            }
            let i21 = data79.length;
            let j7;
            if (i21 > 1) {
              const indices3 = {};
              for (; i21--; ) {
                let item3 = data79[i21];
                if (typeof item3 !== "string") {
                  continue;
                }
                if (typeof indices3[item3] == "number") {
                  j7 = indices3[item3];
                  const err230 = {
                    instancePath: instancePath + "/settingsDefaults/session.tools",
                    schemaPath: "#/properties/settingsDefaults/properties/session.tools/uniqueItems",
                    keyword: "uniqueItems",
                    params: { i: i21, j: j7 },
                    message: "must NOT have duplicate items (items ## " + j7 + " and " + i21 + " are identical)",
                  };
                  if (vErrors === null) {
                    vErrors = [err230];
                  } else {
                    vErrors.push(err230);
                  }
                  errors++;
                  break;
                }
                indices3[item3] = i21;
              }
            }
          } else {
            const err231 = {
              instancePath: instancePath + "/settingsDefaults/session.tools",
              schemaPath: "#/properties/settingsDefaults/properties/session.tools/type",
              keyword: "type",
              params: { type: "array" },
              message: "must be array",
            };
            if (vErrors === null) {
              vErrors = [err231];
            } else {
              vErrors.push(err231);
            }
            errors++;
          }
        }
        if (data73["policy.hard_deny"] !== undefined) {
          let data81 = data73["policy.hard_deny"];
          if (Array.isArray(data81)) {
            const len14 = data81.length;
            for (let i22 = 0; i22 < len14; i22++) {
              let data82 = data81[i22];
              if (typeof data82 === "string") {
                if (!pattern4.test(data82)) {
                  const err232 = {
                    instancePath: instancePath + "/settingsDefaults/policy.hard_deny/" + i22,
                    schemaPath: "urn:factory:common:Id:1/pattern",
                    keyword: "pattern",
                    params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                    message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                  };
                  if (vErrors === null) {
                    vErrors = [err232];
                  } else {
                    vErrors.push(err232);
                  }
                  errors++;
                }
              } else {
                const err233 = {
                  instancePath: instancePath + "/settingsDefaults/policy.hard_deny/" + i22,
                  schemaPath: "urn:factory:common:Id:1/type",
                  keyword: "type",
                  params: { type: "string" },
                  message: "must be string",
                };
                if (vErrors === null) {
                  vErrors = [err233];
                } else {
                  vErrors.push(err233);
                }
                errors++;
              }
            }
            let i23 = data81.length;
            let j8;
            if (i23 > 1) {
              outer4: for (; i23--; ) {
                for (j8 = i23; j8--; ) {
                  if (func0(data81[i23], data81[j8])) {
                    const err234 = {
                      instancePath: instancePath + "/settingsDefaults/policy.hard_deny",
                      schemaPath: "#/properties/settingsDefaults/properties/policy.hard_deny/uniqueItems",
                      keyword: "uniqueItems",
                      params: { i: i23, j: j8 },
                      message: "must NOT have duplicate items (items ## " + j8 + " and " + i23 + " are identical)",
                    };
                    if (vErrors === null) {
                      vErrors = [err234];
                    } else {
                      vErrors.push(err234);
                    }
                    errors++;
                    break outer4;
                  }
                }
              }
            }
          } else {
            const err235 = {
              instancePath: instancePath + "/settingsDefaults/policy.hard_deny",
              schemaPath: "#/properties/settingsDefaults/properties/policy.hard_deny/type",
              keyword: "type",
              params: { type: "array" },
              message: "must be array",
            };
            if (vErrors === null) {
              vErrors = [err235];
            } else {
              vErrors.push(err235);
            }
            errors++;
          }
        }
        if (data73["project.bindings.{role}"] !== undefined) {
          let data83 = data73["project.bindings.{role}"];
          if (data83 && typeof data83 == "object" && !Array.isArray(data83)) {
            for (const key20 in data83) {
              if (!pattern57.test(key20)) {
                const err236 = {
                  instancePath: instancePath + "/settingsDefaults/project.bindings.{role}",
                  schemaPath:
                    "#/properties/settingsDefaults/properties/project.bindings.%7Brole%7D/additionalProperties",
                  keyword: "additionalProperties",
                  params: { additionalProperty: key20 },
                  message: "must NOT have additional properties",
                };
                if (vErrors === null) {
                  vErrors = [err236];
                } else {
                  vErrors.push(err236);
                }
                errors++;
              }
            }
            for (const key21 in data83) {
              if (pattern57.test(key21)) {
                let data84 = data83[key21];
                if (data84 && typeof data84 == "object" && !Array.isArray(data84)) {
                  if (data84.chain === undefined) {
                    const err237 = {
                      instancePath:
                        instancePath +
                        "/settingsDefaults/project.bindings.{role}/" +
                        key21.replace(/~/g, "~0").replace(/\//g, "~1"),
                      schemaPath:
                        "#/properties/settingsDefaults/properties/project.bindings.%7Brole%7D/patternProperties/%5E(%3F!(%3F%3Aconstructor%7Cprototype)%24)%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D%24/required",
                      keyword: "required",
                      params: { missingProperty: "chain" },
                      message: "must have required property '" + "chain" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err237];
                    } else {
                      vErrors.push(err237);
                    }
                    errors++;
                  }
                  for (const key22 in data84) {
                    if (!(key22 === "chain" || key22 === "distinct_provider_from")) {
                      const err238 = {
                        instancePath:
                          instancePath +
                          "/settingsDefaults/project.bindings.{role}/" +
                          key21.replace(/~/g, "~0").replace(/\//g, "~1"),
                        schemaPath:
                          "#/properties/settingsDefaults/properties/project.bindings.%7Brole%7D/patternProperties/%5E(%3F!(%3F%3Aconstructor%7Cprototype)%24)%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D%24/additionalProperties",
                        keyword: "additionalProperties",
                        params: { additionalProperty: key22 },
                        message: "must NOT have additional properties",
                      };
                      if (vErrors === null) {
                        vErrors = [err238];
                      } else {
                        vErrors.push(err238);
                      }
                      errors++;
                    }
                  }
                  if (data84.chain !== undefined) {
                    let data85 = data84.chain;
                    if (Array.isArray(data85)) {
                      const len15 = data85.length;
                      for (let i24 = 0; i24 < len15; i24++) {
                        let data86 = data85[i24];
                        if (typeof data86 === "string") {
                          if (!pattern9.test(data86)) {
                            const err239 = {
                              instancePath:
                                instancePath +
                                "/settingsDefaults/project.bindings.{role}/" +
                                key21.replace(/~/g, "~0").replace(/\//g, "~1") +
                                "/chain/" +
                                i24,
                              schemaPath:
                                "#/properties/settingsDefaults/properties/project.bindings.%7Brole%7D/patternProperties/%5E(%3F!(%3F%3Aconstructor%7Cprototype)%24)%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D%24/properties/chain/items/pattern",
                              keyword: "pattern",
                              params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                              message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
                            };
                            if (vErrors === null) {
                              vErrors = [err239];
                            } else {
                              vErrors.push(err239);
                            }
                            errors++;
                          }
                        } else {
                          const err240 = {
                            instancePath:
                              instancePath +
                              "/settingsDefaults/project.bindings.{role}/" +
                              key21.replace(/~/g, "~0").replace(/\//g, "~1") +
                              "/chain/" +
                              i24,
                            schemaPath:
                              "#/properties/settingsDefaults/properties/project.bindings.%7Brole%7D/patternProperties/%5E(%3F!(%3F%3Aconstructor%7Cprototype)%24)%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D%24/properties/chain/items/type",
                            keyword: "type",
                            params: { type: "string" },
                            message: "must be string",
                          };
                          if (vErrors === null) {
                            vErrors = [err240];
                          } else {
                            vErrors.push(err240);
                          }
                          errors++;
                        }
                      }
                    } else {
                      const err241 = {
                        instancePath:
                          instancePath +
                          "/settingsDefaults/project.bindings.{role}/" +
                          key21.replace(/~/g, "~0").replace(/\//g, "~1") +
                          "/chain",
                        schemaPath:
                          "#/properties/settingsDefaults/properties/project.bindings.%7Brole%7D/patternProperties/%5E(%3F!(%3F%3Aconstructor%7Cprototype)%24)%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D%24/properties/chain/type",
                        keyword: "type",
                        params: { type: "array" },
                        message: "must be array",
                      };
                      if (vErrors === null) {
                        vErrors = [err241];
                      } else {
                        vErrors.push(err241);
                      }
                      errors++;
                    }
                  }
                  if (data84.distinct_provider_from !== undefined) {
                    let data87 = data84.distinct_provider_from;
                    if (typeof data87 === "string") {
                      if (!pattern9.test(data87)) {
                        const err242 = {
                          instancePath:
                            instancePath +
                            "/settingsDefaults/project.bindings.{role}/" +
                            key21.replace(/~/g, "~0").replace(/\//g, "~1") +
                            "/distinct_provider_from",
                          schemaPath:
                            "#/properties/settingsDefaults/properties/project.bindings.%7Brole%7D/patternProperties/%5E(%3F!(%3F%3Aconstructor%7Cprototype)%24)%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D%24/properties/distinct_provider_from/pattern",
                          keyword: "pattern",
                          params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                          message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
                        };
                        if (vErrors === null) {
                          vErrors = [err242];
                        } else {
                          vErrors.push(err242);
                        }
                        errors++;
                      }
                    } else {
                      const err243 = {
                        instancePath:
                          instancePath +
                          "/settingsDefaults/project.bindings.{role}/" +
                          key21.replace(/~/g, "~0").replace(/\//g, "~1") +
                          "/distinct_provider_from",
                        schemaPath:
                          "#/properties/settingsDefaults/properties/project.bindings.%7Brole%7D/patternProperties/%5E(%3F!(%3F%3Aconstructor%7Cprototype)%24)%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D%24/properties/distinct_provider_from/type",
                        keyword: "type",
                        params: { type: "string" },
                        message: "must be string",
                      };
                      if (vErrors === null) {
                        vErrors = [err243];
                      } else {
                        vErrors.push(err243);
                      }
                      errors++;
                    }
                  }
                } else {
                  const err244 = {
                    instancePath:
                      instancePath +
                      "/settingsDefaults/project.bindings.{role}/" +
                      key21.replace(/~/g, "~0").replace(/\//g, "~1"),
                    schemaPath:
                      "#/properties/settingsDefaults/properties/project.bindings.%7Brole%7D/patternProperties/%5E(%3F!(%3F%3Aconstructor%7Cprototype)%24)%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D%24/type",
                    keyword: "type",
                    params: { type: "object" },
                    message: "must be object",
                  };
                  if (vErrors === null) {
                    vErrors = [err244];
                  } else {
                    vErrors.push(err244);
                  }
                  errors++;
                }
              }
            }
          } else {
            const err245 = {
              instancePath: instancePath + "/settingsDefaults/project.bindings.{role}",
              schemaPath: "#/properties/settingsDefaults/properties/project.bindings.%7Brole%7D/type",
              keyword: "type",
              params: { type: "object" },
              message: "must be object",
            };
            if (vErrors === null) {
              vErrors = [err245];
            } else {
              vErrors.push(err245);
            }
            errors++;
          }
        }
      } else {
        const err246 = {
          instancePath: instancePath + "/settingsDefaults",
          schemaPath: "#/properties/settingsDefaults/type",
          keyword: "type",
          params: { type: "object" },
          message: "must be object",
        };
        if (vErrors === null) {
          vErrors = [err246];
        } else {
          vErrors.push(err246);
        }
        errors++;
      }
    }
  } else {
    const err247 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "object" },
      message: "must be object",
    };
    if (vErrors === null) {
      vErrors = [err247];
    } else {
      vErrors.push(err247);
    }
    errors++;
  }
  validate26.errors = vErrors;
  return errors === 0;
}
validate26.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
