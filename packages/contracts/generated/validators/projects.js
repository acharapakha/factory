import * as req0__ns from "ajv/dist/runtime/equal.js";

const req0 = typeof req0__ns.default === "function" ? req0__ns : (req0__ns.default ?? req0__ns);

import * as req1__ns from "ajv/dist/runtime/ucs2length.js";

const req1 = typeof req1__ns.default === "function" ? req1__ns : (req1__ns.default ?? req1__ns);

import * as req2__ns from "../../src/formats.ts";

const req2 = typeof req2__ns.default === "function" ? req2__ns : (req2__ns.default ?? req2__ns);
("use strict");
export const validateCapabilities = validate20;
const schema31 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:projects:Capabilities:1",
  title: "Capabilities",
  description:
    "Authenticated discovery before project selection. This response describes the caller's current choices and confers no authority. Project access is checked again when a choice is used.",
  type: "object",
  additionalProperties: false,
  required: ["versions", "authorizedChoices", "operations"],
  properties: {
    versions: { $ref: "urn:factory:bootstrap:VersionsResponse:1" },
    authorizedChoices: {
      description: "Only projects the caller can currently see and select. An empty list exposes no other projects.",
      type: "array",
      items: { $ref: "urn:factory:common:ProjectId:1" },
      uniqueItems: true,
      "x-factory-set": true,
    },
    operations: {
      description:
        "Published non-project HTTP operation IDs with a bound handler that are currently available to this caller.",
      type: "array",
      items: { $ref: "urn:factory:projects:NonProjectOperationId:1" },
      uniqueItems: true,
      "x-factory-set": true,
    },
  },
};
const schema32 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:bootstrap:VersionsResponse:1",
  title: "VersionsResponse",
  description:
    "The answer of the public, unversioned GET /versions: the majors served per family. Frozen at major 1 like BootstrapProblem, so a client of any age can find a major it speaks.",
  type: "object",
  additionalProperties: false,
  required: ["bootstrap", "families"],
  properties: {
    bootstrap: { const: 1 },
    families: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["family", "majors", "current", "deprecated"],
        properties: {
          family: { type: "string", pattern: "^[a-z][a-z0-9-]{0,63}$" },
          majors: {
            description: "Every major served, current and deprecated ones included.",
            type: "array",
            items: { type: "integer", minimum: 1, maximum: 9007199254740991 },
            minItems: 1,
            uniqueItems: true,
            "x-factory-set": true,
          },
          current: { type: "integer", minimum: 1, maximum: 9007199254740991 },
          deprecated: {
            type: "array",
            items: { type: "integer", minimum: 1, maximum: 9007199254740991 },
            uniqueItems: true,
            "x-factory-set": true,
          },
        },
      },
    },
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
  $id: "urn:factory:projects:NonProjectOperationId:1",
  title: "NonProjectOperationId",
  description: "A non-project HTTP operation ID. The known set follows the published catalogue and can grow.",
  type: "string",
  pattern: "^[A-Z][A-Za-z0-9]{0,63}$",
  "x-factory-open": true,
  "x-extensible-enum": [
    "AddOwn",
    "ChooseNewVersion",
    "CreateProject",
    "GetCapabilities",
    "GetInstanceEffectiveSettings",
    "GetInstanceSettingsChallenge",
    "GetMachineCommand",
    "GetNewVersion",
    "GetVersions",
    "IssueInstanceSettingsChallenge",
    "ListInstanceProjects",
    "ListOwn",
    "RequestProject",
    "UndoOwn",
    "UpdateMachineSettings",
    "UpdateUserSettings",
    "VerifyInstanceSettingsChallenge",
  ],
};
const pattern4 = new RegExp("^[a-z][a-z0-9-]{0,63}$", "u");
const pattern5 = new RegExp("^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$", "u");
const pattern6 = new RegExp("^[A-Z][A-Za-z0-9]{0,63}$", "u");
const func0 = req0.default;
function validate20(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:projects:Capabilities:1" */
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
    if (data.versions === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "versions" },
        message: "must have required property '" + "versions" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.authorizedChoices === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "authorizedChoices" },
        message: "must have required property '" + "authorizedChoices" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.operations === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "operations" },
        message: "must have required property '" + "operations" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "versions" || key0 === "authorizedChoices" || key0 === "operations")) {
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
    if (data.versions !== undefined) {
      let data0 = data.versions;
      if (data0 && typeof data0 == "object" && !Array.isArray(data0)) {
        if (data0.bootstrap === undefined) {
          const err4 = {
            instancePath: instancePath + "/versions",
            schemaPath: "urn:factory:bootstrap:VersionsResponse:1/required",
            keyword: "required",
            params: { missingProperty: "bootstrap" },
            message: "must have required property '" + "bootstrap" + "'",
          };
          if (vErrors === null) {
            vErrors = [err4];
          } else {
            vErrors.push(err4);
          }
          errors++;
        }
        if (data0.families === undefined) {
          const err5 = {
            instancePath: instancePath + "/versions",
            schemaPath: "urn:factory:bootstrap:VersionsResponse:1/required",
            keyword: "required",
            params: { missingProperty: "families" },
            message: "must have required property '" + "families" + "'",
          };
          if (vErrors === null) {
            vErrors = [err5];
          } else {
            vErrors.push(err5);
          }
          errors++;
        }
        for (const key1 in data0) {
          if (!(key1 === "bootstrap" || key1 === "families")) {
            const err6 = {
              instancePath: instancePath + "/versions",
              schemaPath: "urn:factory:bootstrap:VersionsResponse:1/additionalProperties",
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
        if (data0.bootstrap !== undefined) {
          if (1 !== data0.bootstrap) {
            const err7 = {
              instancePath: instancePath + "/versions/bootstrap",
              schemaPath: "urn:factory:bootstrap:VersionsResponse:1/properties/bootstrap/const",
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
        if (data0.families !== undefined) {
          let data2 = data0.families;
          if (Array.isArray(data2)) {
            const len0 = data2.length;
            for (let i0 = 0; i0 < len0; i0++) {
              let data3 = data2[i0];
              if (data3 && typeof data3 == "object" && !Array.isArray(data3)) {
                if (data3.family === undefined) {
                  const err8 = {
                    instancePath: instancePath + "/versions/families/" + i0,
                    schemaPath: "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/required",
                    keyword: "required",
                    params: { missingProperty: "family" },
                    message: "must have required property '" + "family" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err8];
                  } else {
                    vErrors.push(err8);
                  }
                  errors++;
                }
                if (data3.majors === undefined) {
                  const err9 = {
                    instancePath: instancePath + "/versions/families/" + i0,
                    schemaPath: "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/required",
                    keyword: "required",
                    params: { missingProperty: "majors" },
                    message: "must have required property '" + "majors" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err9];
                  } else {
                    vErrors.push(err9);
                  }
                  errors++;
                }
                if (data3.current === undefined) {
                  const err10 = {
                    instancePath: instancePath + "/versions/families/" + i0,
                    schemaPath: "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/required",
                    keyword: "required",
                    params: { missingProperty: "current" },
                    message: "must have required property '" + "current" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err10];
                  } else {
                    vErrors.push(err10);
                  }
                  errors++;
                }
                if (data3.deprecated === undefined) {
                  const err11 = {
                    instancePath: instancePath + "/versions/families/" + i0,
                    schemaPath: "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/required",
                    keyword: "required",
                    params: { missingProperty: "deprecated" },
                    message: "must have required property '" + "deprecated" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err11];
                  } else {
                    vErrors.push(err11);
                  }
                  errors++;
                }
                for (const key2 in data3) {
                  if (!(key2 === "family" || key2 === "majors" || key2 === "current" || key2 === "deprecated")) {
                    const err12 = {
                      instancePath: instancePath + "/versions/families/" + i0,
                      schemaPath:
                        "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/additionalProperties",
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
                if (data3.family !== undefined) {
                  let data4 = data3.family;
                  if (typeof data4 === "string") {
                    if (!pattern4.test(data4)) {
                      const err13 = {
                        instancePath: instancePath + "/versions/families/" + i0 + "/family",
                        schemaPath:
                          "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/properties/family/pattern",
                        keyword: "pattern",
                        params: { pattern: "^[a-z][a-z0-9-]{0,63}$" },
                        message: 'must match pattern "' + "^[a-z][a-z0-9-]{0,63}$" + '"',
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
                      instancePath: instancePath + "/versions/families/" + i0 + "/family",
                      schemaPath:
                        "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/properties/family/type",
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
                if (data3.majors !== undefined) {
                  let data5 = data3.majors;
                  if (Array.isArray(data5)) {
                    if (data5.length < 1) {
                      const err15 = {
                        instancePath: instancePath + "/versions/families/" + i0 + "/majors",
                        schemaPath:
                          "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/properties/majors/minItems",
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
                    const len1 = data5.length;
                    for (let i1 = 0; i1 < len1; i1++) {
                      let data6 = data5[i1];
                      if (!(typeof data6 == "number" && !(data6 % 1) && !isNaN(data6) && isFinite(data6))) {
                        const err16 = {
                          instancePath: instancePath + "/versions/families/" + i0 + "/majors/" + i1,
                          schemaPath:
                            "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/properties/majors/items/type",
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
                            instancePath: instancePath + "/versions/families/" + i0 + "/majors/" + i1,
                            schemaPath:
                              "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/properties/majors/items/maximum",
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
                        if (data6 < 1 || isNaN(data6)) {
                          const err18 = {
                            instancePath: instancePath + "/versions/families/" + i0 + "/majors/" + i1,
                            schemaPath:
                              "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/properties/majors/items/minimum",
                            keyword: "minimum",
                            params: { comparison: ">=", limit: 1 },
                            message: "must be >= 1",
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
                    let i2 = data5.length;
                    let j0;
                    if (i2 > 1) {
                      const indices0 = {};
                      for (; i2--; ) {
                        let item0 = data5[i2];
                        if (!(typeof item0 == "number" && !(item0 % 1) && !isNaN(item0) && isFinite(item0))) {
                          continue;
                        }
                        if (typeof indices0[item0] == "number") {
                          j0 = indices0[item0];
                          const err19 = {
                            instancePath: instancePath + "/versions/families/" + i0 + "/majors",
                            schemaPath:
                              "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/properties/majors/uniqueItems",
                            keyword: "uniqueItems",
                            params: { i: i2, j: j0 },
                            message: "must NOT have duplicate items (items ## " + j0 + " and " + i2 + " are identical)",
                          };
                          if (vErrors === null) {
                            vErrors = [err19];
                          } else {
                            vErrors.push(err19);
                          }
                          errors++;
                          break;
                        }
                        indices0[item0] = i2;
                      }
                    }
                  } else {
                    const err20 = {
                      instancePath: instancePath + "/versions/families/" + i0 + "/majors",
                      schemaPath:
                        "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/properties/majors/type",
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
                if (data3.current !== undefined) {
                  let data7 = data3.current;
                  if (!(typeof data7 == "number" && !(data7 % 1) && !isNaN(data7) && isFinite(data7))) {
                    const err21 = {
                      instancePath: instancePath + "/versions/families/" + i0 + "/current",
                      schemaPath:
                        "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/properties/current/type",
                      keyword: "type",
                      params: { type: "integer" },
                      message: "must be integer",
                    };
                    if (vErrors === null) {
                      vErrors = [err21];
                    } else {
                      vErrors.push(err21);
                    }
                    errors++;
                  }
                  if (typeof data7 == "number" && isFinite(data7)) {
                    if (data7 > 9007199254740991 || isNaN(data7)) {
                      const err22 = {
                        instancePath: instancePath + "/versions/families/" + i0 + "/current",
                        schemaPath:
                          "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/properties/current/maximum",
                        keyword: "maximum",
                        params: { comparison: "<=", limit: 9007199254740991 },
                        message: "must be <= 9007199254740991",
                      };
                      if (vErrors === null) {
                        vErrors = [err22];
                      } else {
                        vErrors.push(err22);
                      }
                      errors++;
                    }
                    if (data7 < 1 || isNaN(data7)) {
                      const err23 = {
                        instancePath: instancePath + "/versions/families/" + i0 + "/current",
                        schemaPath:
                          "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/properties/current/minimum",
                        keyword: "minimum",
                        params: { comparison: ">=", limit: 1 },
                        message: "must be >= 1",
                      };
                      if (vErrors === null) {
                        vErrors = [err23];
                      } else {
                        vErrors.push(err23);
                      }
                      errors++;
                    }
                  }
                }
                if (data3.deprecated !== undefined) {
                  let data8 = data3.deprecated;
                  if (Array.isArray(data8)) {
                    const len2 = data8.length;
                    for (let i3 = 0; i3 < len2; i3++) {
                      let data9 = data8[i3];
                      if (!(typeof data9 == "number" && !(data9 % 1) && !isNaN(data9) && isFinite(data9))) {
                        const err24 = {
                          instancePath: instancePath + "/versions/families/" + i0 + "/deprecated/" + i3,
                          schemaPath:
                            "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/properties/deprecated/items/type",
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
                            instancePath: instancePath + "/versions/families/" + i0 + "/deprecated/" + i3,
                            schemaPath:
                              "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/properties/deprecated/items/maximum",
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
                            instancePath: instancePath + "/versions/families/" + i0 + "/deprecated/" + i3,
                            schemaPath:
                              "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/properties/deprecated/items/minimum",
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
                    let i4 = data8.length;
                    let j1;
                    if (i4 > 1) {
                      const indices1 = {};
                      for (; i4--; ) {
                        let item1 = data8[i4];
                        if (!(typeof item1 == "number" && !(item1 % 1) && !isNaN(item1) && isFinite(item1))) {
                          continue;
                        }
                        if (typeof indices1[item1] == "number") {
                          j1 = indices1[item1];
                          const err27 = {
                            instancePath: instancePath + "/versions/families/" + i0 + "/deprecated",
                            schemaPath:
                              "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/properties/deprecated/uniqueItems",
                            keyword: "uniqueItems",
                            params: { i: i4, j: j1 },
                            message: "must NOT have duplicate items (items ## " + j1 + " and " + i4 + " are identical)",
                          };
                          if (vErrors === null) {
                            vErrors = [err27];
                          } else {
                            vErrors.push(err27);
                          }
                          errors++;
                          break;
                        }
                        indices1[item1] = i4;
                      }
                    }
                  } else {
                    const err28 = {
                      instancePath: instancePath + "/versions/families/" + i0 + "/deprecated",
                      schemaPath:
                        "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/properties/deprecated/type",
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
              } else {
                const err29 = {
                  instancePath: instancePath + "/versions/families/" + i0,
                  schemaPath: "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/type",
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
              instancePath: instancePath + "/versions/families",
              schemaPath: "urn:factory:bootstrap:VersionsResponse:1/properties/families/type",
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
          instancePath: instancePath + "/versions",
          schemaPath: "urn:factory:bootstrap:VersionsResponse:1/type",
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
    }
    if (data.authorizedChoices !== undefined) {
      let data10 = data.authorizedChoices;
      if (Array.isArray(data10)) {
        const len3 = data10.length;
        for (let i5 = 0; i5 < len3; i5++) {
          let data11 = data10[i5];
          if (typeof data11 === "string") {
            if (!pattern5.test(data11)) {
              const err32 = {
                instancePath: instancePath + "/authorizedChoices/" + i5,
                schemaPath: "urn:factory:common:ProjectId:1/pattern",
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
              instancePath: instancePath + "/authorizedChoices/" + i5,
              schemaPath: "urn:factory:common:ProjectId:1/type",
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
        let i6 = data10.length;
        let j2;
        if (i6 > 1) {
          outer0: for (; i6--; ) {
            for (j2 = i6; j2--; ) {
              if (func0(data10[i6], data10[j2])) {
                const err34 = {
                  instancePath: instancePath + "/authorizedChoices",
                  schemaPath: "#/properties/authorizedChoices/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i6, j: j2 },
                  message: "must NOT have duplicate items (items ## " + j2 + " and " + i6 + " are identical)",
                };
                if (vErrors === null) {
                  vErrors = [err34];
                } else {
                  vErrors.push(err34);
                }
                errors++;
                break outer0;
              }
            }
          }
        }
      } else {
        const err35 = {
          instancePath: instancePath + "/authorizedChoices",
          schemaPath: "#/properties/authorizedChoices/type",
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
    if (data.operations !== undefined) {
      let data12 = data.operations;
      if (Array.isArray(data12)) {
        const len4 = data12.length;
        for (let i7 = 0; i7 < len4; i7++) {
          let data13 = data12[i7];
          if (typeof data13 === "string") {
            if (!pattern6.test(data13)) {
              const err36 = {
                instancePath: instancePath + "/operations/" + i7,
                schemaPath: "urn:factory:projects:NonProjectOperationId:1/pattern",
                keyword: "pattern",
                params: { pattern: "^[A-Z][A-Za-z0-9]{0,63}$" },
                message: 'must match pattern "' + "^[A-Z][A-Za-z0-9]{0,63}$" + '"',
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
              instancePath: instancePath + "/operations/" + i7,
              schemaPath: "urn:factory:projects:NonProjectOperationId:1/type",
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
        let i8 = data12.length;
        let j3;
        if (i8 > 1) {
          outer1: for (; i8--; ) {
            for (j3 = i8; j3--; ) {
              if (func0(data12[i8], data12[j3])) {
                const err38 = {
                  instancePath: instancePath + "/operations",
                  schemaPath: "#/properties/operations/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i8, j: j3 },
                  message: "must NOT have duplicate items (items ## " + j3 + " and " + i8 + " are identical)",
                };
                if (vErrors === null) {
                  vErrors = [err38];
                } else {
                  vErrors.push(err38);
                }
                errors++;
                break outer1;
              }
            }
          }
        }
      } else {
        const err39 = {
          instancePath: instancePath + "/operations",
          schemaPath: "#/properties/operations/type",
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
  validate20.errors = vErrors;
  return errors === 0;
}
validate20.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateChangeProjectCommand = validate21;
const schema35 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:projects:ChangeProjectCommand:1",
  title: "ChangeProjectCommand",
  $comment: "lifecycle: draft.",
  description:
    "Ask for other settings of a project at the revision in the command envelope. Name at least one. What is not named stays. Network hosts and passthrough can't be changed here. An accepted receipt says only that the factory has the request. What came of it is in the list of project requests, where requestId is this command's ID.",
  type: "object",
  additionalProperties: false,
  properties: {
    teams: {
      description:
        "Teams of the project from now on, specified by ID. Send a listed team as returned. To include more teams by name, also supply linearTeams.",
      type: "array",
      minItems: 1,
      uniqueItems: true,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id"],
        properties: {
          id: { $ref: "urn:factory:common:Id:1" },
          name: { $ref: "urn:factory:projects:ProjectTeamName:1" },
        },
      },
    },
    linearTeams: {
      description:
        "Teams of the project from now on, specified by name. When teams is also supplied, both lists make up the replacement.",
      type: "array",
      minItems: 1,
      maxItems: 20,
      uniqueItems: true,
      items: { $ref: "urn:factory:projects:ProjectTeamName:1" },
    },
    model: { $ref: "urn:factory:common:Id:1" },
    effort: { $ref: "urn:factory:common:Id:1" },
    modelSelection: {
      description: "Replace the project's model pool. Null restores the project's earlier model settings.",
      type: ["array", "null"],
      minItems: 1,
      maxItems: 32,
      uniqueItems: true,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["provider", "model", "effort"],
        properties: {
          provider: { $ref: "urn:factory:common:Id:1" },
          model: { $ref: "urn:factory:common:Id:1" },
          effort: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
        },
      },
    },
    workType: { $ref: "urn:factory:common:Id:1" },
    environment: {
      description:
        "Replace the project environment with a JSON mapping (image, dockerfile or devcontainer plus optional instructions and commands with install, build and test). Send the JSON text null to remove it. Applies after the project restarts.",
      type: "string",
    },
  },
};
const schema36 = {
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
  $id: "urn:factory:projects:ProjectTeamName:1",
  title: "ProjectTeamName",
  description: "A Linear team name or search key without surrounding whitespace, control characters or line breaks.",
  type: "string",
  minLength: 1,
  maxLength: 100,
  pattern: "^[^\\s\\p{Cc}\\p{Cs}](?:[^\\p{Cc}\\p{Cs}\\p{Zl}\\p{Zp}]{0,98}[^\\s\\p{Cc}\\p{Cs}])?$",
};
const pattern8 = new RegExp(
  "^[^\\s\\p{Cc}\\p{Cs}](?:[^\\p{Cc}\\p{Cs}\\p{Zl}\\p{Zp}]{0,98}[^\\s\\p{Cc}\\p{Cs}])?$",
  "u",
);
const pattern14 = new RegExp("^[a-z][a-z0-9_-]{0,63}$", "u");
const func3 = req1.default;
function validate21(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:projects:ChangeProjectCommand:1" */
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
    for (const key0 in data) {
      if (
        !(
          key0 === "teams" ||
          key0 === "linearTeams" ||
          key0 === "model" ||
          key0 === "effort" ||
          key0 === "modelSelection" ||
          key0 === "workType" ||
          key0 === "environment"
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
    if (data.teams !== undefined) {
      let data0 = data.teams;
      if (Array.isArray(data0)) {
        if (data0.length < 1) {
          const err1 = {
            instancePath: instancePath + "/teams",
            schemaPath: "#/properties/teams/minItems",
            keyword: "minItems",
            params: { limit: 1 },
            message: "must NOT have fewer than 1 items",
          };
          if (vErrors === null) {
            vErrors = [err1];
          } else {
            vErrors.push(err1);
          }
          errors++;
        }
        const len0 = data0.length;
        for (let i0 = 0; i0 < len0; i0++) {
          let data1 = data0[i0];
          if (data1 && typeof data1 == "object" && !Array.isArray(data1)) {
            if (data1.id === undefined) {
              const err2 = {
                instancePath: instancePath + "/teams/" + i0,
                schemaPath: "#/properties/teams/items/required",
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
            for (const key1 in data1) {
              if (!(key1 === "id" || key1 === "name")) {
                const err3 = {
                  instancePath: instancePath + "/teams/" + i0,
                  schemaPath: "#/properties/teams/items/additionalProperties",
                  keyword: "additionalProperties",
                  params: { additionalProperty: key1 },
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
            if (data1.id !== undefined) {
              let data2 = data1.id;
              if (typeof data2 === "string") {
                if (!pattern5.test(data2)) {
                  const err4 = {
                    instancePath: instancePath + "/teams/" + i0 + "/id",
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
                  instancePath: instancePath + "/teams/" + i0 + "/id",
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
            if (data1.name !== undefined) {
              let data3 = data1.name;
              if (typeof data3 === "string") {
                if (func3(data3) > 100) {
                  const err6 = {
                    instancePath: instancePath + "/teams/" + i0 + "/name",
                    schemaPath: "urn:factory:projects:ProjectTeamName:1/maxLength",
                    keyword: "maxLength",
                    params: { limit: 100 },
                    message: "must NOT have more than 100 characters",
                  };
                  if (vErrors === null) {
                    vErrors = [err6];
                  } else {
                    vErrors.push(err6);
                  }
                  errors++;
                }
                if (func3(data3) < 1) {
                  const err7 = {
                    instancePath: instancePath + "/teams/" + i0 + "/name",
                    schemaPath: "urn:factory:projects:ProjectTeamName:1/minLength",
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
                if (!pattern8.test(data3)) {
                  const err8 = {
                    instancePath: instancePath + "/teams/" + i0 + "/name",
                    schemaPath: "urn:factory:projects:ProjectTeamName:1/pattern",
                    keyword: "pattern",
                    params: {
                      pattern: "^[^\\s\\p{Cc}\\p{Cs}](?:[^\\p{Cc}\\p{Cs}\\p{Zl}\\p{Zp}]{0,98}[^\\s\\p{Cc}\\p{Cs}])?$",
                    },
                    message:
                      'must match pattern "' +
                      "^[^\\s\\p{Cc}\\p{Cs}](?:[^\\p{Cc}\\p{Cs}\\p{Zl}\\p{Zp}]{0,98}[^\\s\\p{Cc}\\p{Cs}])?$" +
                      '"',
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
                  instancePath: instancePath + "/teams/" + i0 + "/name",
                  schemaPath: "urn:factory:projects:ProjectTeamName:1/type",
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
              instancePath: instancePath + "/teams/" + i0,
              schemaPath: "#/properties/teams/items/type",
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
        let i1 = data0.length;
        let j0;
        if (i1 > 1) {
          outer0: for (; i1--; ) {
            for (j0 = i1; j0--; ) {
              if (func0(data0[i1], data0[j0])) {
                const err11 = {
                  instancePath: instancePath + "/teams",
                  schemaPath: "#/properties/teams/uniqueItems",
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
          instancePath: instancePath + "/teams",
          schemaPath: "#/properties/teams/type",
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
    if (data.linearTeams !== undefined) {
      let data4 = data.linearTeams;
      if (Array.isArray(data4)) {
        if (data4.length > 20) {
          const err13 = {
            instancePath: instancePath + "/linearTeams",
            schemaPath: "#/properties/linearTeams/maxItems",
            keyword: "maxItems",
            params: { limit: 20 },
            message: "must NOT have more than 20 items",
          };
          if (vErrors === null) {
            vErrors = [err13];
          } else {
            vErrors.push(err13);
          }
          errors++;
        }
        if (data4.length < 1) {
          const err14 = {
            instancePath: instancePath + "/linearTeams",
            schemaPath: "#/properties/linearTeams/minItems",
            keyword: "minItems",
            params: { limit: 1 },
            message: "must NOT have fewer than 1 items",
          };
          if (vErrors === null) {
            vErrors = [err14];
          } else {
            vErrors.push(err14);
          }
          errors++;
        }
        const len1 = data4.length;
        for (let i2 = 0; i2 < len1; i2++) {
          let data5 = data4[i2];
          if (typeof data5 === "string") {
            if (func3(data5) > 100) {
              const err15 = {
                instancePath: instancePath + "/linearTeams/" + i2,
                schemaPath: "urn:factory:projects:ProjectTeamName:1/maxLength",
                keyword: "maxLength",
                params: { limit: 100 },
                message: "must NOT have more than 100 characters",
              };
              if (vErrors === null) {
                vErrors = [err15];
              } else {
                vErrors.push(err15);
              }
              errors++;
            }
            if (func3(data5) < 1) {
              const err16 = {
                instancePath: instancePath + "/linearTeams/" + i2,
                schemaPath: "urn:factory:projects:ProjectTeamName:1/minLength",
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
            if (!pattern8.test(data5)) {
              const err17 = {
                instancePath: instancePath + "/linearTeams/" + i2,
                schemaPath: "urn:factory:projects:ProjectTeamName:1/pattern",
                keyword: "pattern",
                params: {
                  pattern: "^[^\\s\\p{Cc}\\p{Cs}](?:[^\\p{Cc}\\p{Cs}\\p{Zl}\\p{Zp}]{0,98}[^\\s\\p{Cc}\\p{Cs}])?$",
                },
                message:
                  'must match pattern "' +
                  "^[^\\s\\p{Cc}\\p{Cs}](?:[^\\p{Cc}\\p{Cs}\\p{Zl}\\p{Zp}]{0,98}[^\\s\\p{Cc}\\p{Cs}])?$" +
                  '"',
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
              instancePath: instancePath + "/linearTeams/" + i2,
              schemaPath: "urn:factory:projects:ProjectTeamName:1/type",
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
        let i3 = data4.length;
        let j1;
        if (i3 > 1) {
          outer1: for (; i3--; ) {
            for (j1 = i3; j1--; ) {
              if (func0(data4[i3], data4[j1])) {
                const err19 = {
                  instancePath: instancePath + "/linearTeams",
                  schemaPath: "#/properties/linearTeams/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i3, j: j1 },
                  message: "must NOT have duplicate items (items ## " + j1 + " and " + i3 + " are identical)",
                };
                if (vErrors === null) {
                  vErrors = [err19];
                } else {
                  vErrors.push(err19);
                }
                errors++;
                break outer1;
              }
            }
          }
        }
      } else {
        const err20 = {
          instancePath: instancePath + "/linearTeams",
          schemaPath: "#/properties/linearTeams/type",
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
    if (data.model !== undefined) {
      let data6 = data.model;
      if (typeof data6 === "string") {
        if (!pattern5.test(data6)) {
          const err21 = {
            instancePath: instancePath + "/model",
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
          instancePath: instancePath + "/model",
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
    if (data.effort !== undefined) {
      let data7 = data.effort;
      if (typeof data7 === "string") {
        if (!pattern5.test(data7)) {
          const err23 = {
            instancePath: instancePath + "/effort",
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
          instancePath: instancePath + "/effort",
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
    if (data.modelSelection !== undefined) {
      let data8 = data.modelSelection;
      if (!Array.isArray(data8) && data8 !== null) {
        const err25 = {
          instancePath: instancePath + "/modelSelection",
          schemaPath: "#/properties/modelSelection/type",
          keyword: "type",
          params: { type: schema35.properties.modelSelection.type },
          message: "must be array,null",
        };
        if (vErrors === null) {
          vErrors = [err25];
        } else {
          vErrors.push(err25);
        }
        errors++;
      }
      if (Array.isArray(data8)) {
        if (data8.length > 32) {
          const err26 = {
            instancePath: instancePath + "/modelSelection",
            schemaPath: "#/properties/modelSelection/maxItems",
            keyword: "maxItems",
            params: { limit: 32 },
            message: "must NOT have more than 32 items",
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
            instancePath: instancePath + "/modelSelection",
            schemaPath: "#/properties/modelSelection/minItems",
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
        const len2 = data8.length;
        for (let i4 = 0; i4 < len2; i4++) {
          let data9 = data8[i4];
          if (data9 && typeof data9 == "object" && !Array.isArray(data9)) {
            if (data9.provider === undefined) {
              const err28 = {
                instancePath: instancePath + "/modelSelection/" + i4,
                schemaPath: "#/properties/modelSelection/items/required",
                keyword: "required",
                params: { missingProperty: "provider" },
                message: "must have required property '" + "provider" + "'",
              };
              if (vErrors === null) {
                vErrors = [err28];
              } else {
                vErrors.push(err28);
              }
              errors++;
            }
            if (data9.model === undefined) {
              const err29 = {
                instancePath: instancePath + "/modelSelection/" + i4,
                schemaPath: "#/properties/modelSelection/items/required",
                keyword: "required",
                params: { missingProperty: "model" },
                message: "must have required property '" + "model" + "'",
              };
              if (vErrors === null) {
                vErrors = [err29];
              } else {
                vErrors.push(err29);
              }
              errors++;
            }
            if (data9.effort === undefined) {
              const err30 = {
                instancePath: instancePath + "/modelSelection/" + i4,
                schemaPath: "#/properties/modelSelection/items/required",
                keyword: "required",
                params: { missingProperty: "effort" },
                message: "must have required property '" + "effort" + "'",
              };
              if (vErrors === null) {
                vErrors = [err30];
              } else {
                vErrors.push(err30);
              }
              errors++;
            }
            for (const key2 in data9) {
              if (!(key2 === "provider" || key2 === "model" || key2 === "effort")) {
                const err31 = {
                  instancePath: instancePath + "/modelSelection/" + i4,
                  schemaPath: "#/properties/modelSelection/items/additionalProperties",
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
            if (data9.provider !== undefined) {
              let data10 = data9.provider;
              if (typeof data10 === "string") {
                if (!pattern5.test(data10)) {
                  const err32 = {
                    instancePath: instancePath + "/modelSelection/" + i4 + "/provider",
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
                  instancePath: instancePath + "/modelSelection/" + i4 + "/provider",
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
            if (data9.model !== undefined) {
              let data11 = data9.model;
              if (typeof data11 === "string") {
                if (!pattern5.test(data11)) {
                  const err34 = {
                    instancePath: instancePath + "/modelSelection/" + i4 + "/model",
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
                  instancePath: instancePath + "/modelSelection/" + i4 + "/model",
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
            if (data9.effort !== undefined) {
              let data12 = data9.effort;
              if (typeof data12 === "string") {
                if (!pattern14.test(data12)) {
                  const err36 = {
                    instancePath: instancePath + "/modelSelection/" + i4 + "/effort",
                    schemaPath: "#/properties/modelSelection/items/properties/effort/pattern",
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
                  instancePath: instancePath + "/modelSelection/" + i4 + "/effort",
                  schemaPath: "#/properties/modelSelection/items/properties/effort/type",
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
              instancePath: instancePath + "/modelSelection/" + i4,
              schemaPath: "#/properties/modelSelection/items/type",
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
        let i5 = data8.length;
        let j2;
        if (i5 > 1) {
          outer2: for (; i5--; ) {
            for (j2 = i5; j2--; ) {
              if (func0(data8[i5], data8[j2])) {
                const err39 = {
                  instancePath: instancePath + "/modelSelection",
                  schemaPath: "#/properties/modelSelection/uniqueItems",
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
      }
    }
    if (data.workType !== undefined) {
      let data13 = data.workType;
      if (typeof data13 === "string") {
        if (!pattern5.test(data13)) {
          const err40 = {
            instancePath: instancePath + "/workType",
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
          instancePath: instancePath + "/workType",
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
    if (data.environment !== undefined) {
      if (typeof data.environment !== "string") {
        const err42 = {
          instancePath: instancePath + "/environment",
          schemaPath: "#/properties/environment/type",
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
  validate21.errors = vErrors;
  return errors === 0;
}
validate21.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateCreateProjectRequest = validate22;
const schema44 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:projects:CreateProjectRequest:1",
  title: "CreateProjectRequest",
  $comment: "lifecycle: draft. The owning feature sets the final fields before it moves to published.",
  description:
    "Input to projects.create.v1: create an isolated project with its kind and optional initial settings reference. requestId is the key that keeps a repeated request one request. In a command envelope it matches commandId (rule command-id-bound).",
  type: "object",
  additionalProperties: false,
  required: ["requestId", "name", "kind"],
  properties: {
    requestId: { $ref: "urn:factory:common:Id:1" },
    name: { $ref: "urn:factory:projects:ProjectName:1" },
    kind: { type: "string", enum: ["ordinary", "evaluation"] },
    initialSettingsRef: { $ref: "urn:factory:common:Id:1" },
  },
};
const schema46 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:projects:ProjectName:1",
  title: "ProjectName",
  description: "The tenant-stored name of a project.",
  type: "string",
  pattern: "^[a-z][a-z0-9-]{0,63}$",
};
function validate22(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:projects:CreateProjectRequest:1" */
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
    if (data.name === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "name" },
        message: "must have required property '" + "name" + "'",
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
      if (!(key0 === "requestId" || key0 === "name" || key0 === "kind" || key0 === "initialSettingsRef")) {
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
    if (data.requestId !== undefined) {
      let data0 = data.requestId;
      if (typeof data0 === "string") {
        if (!pattern5.test(data0)) {
          const err4 = {
            instancePath: instancePath + "/requestId",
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
          instancePath: instancePath + "/requestId",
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
    if (data.name !== undefined) {
      let data1 = data.name;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
          const err6 = {
            instancePath: instancePath + "/name",
            schemaPath: "urn:factory:projects:ProjectName:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[a-z][a-z0-9-]{0,63}$" },
            message: 'must match pattern "' + "^[a-z][a-z0-9-]{0,63}$" + '"',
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
          instancePath: instancePath + "/name",
          schemaPath: "urn:factory:projects:ProjectName:1/type",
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
      if (!(data2 === "ordinary" || data2 === "evaluation")) {
        const err9 = {
          instancePath: instancePath + "/kind",
          schemaPath: "#/properties/kind/enum",
          keyword: "enum",
          params: { allowedValues: schema44.properties.kind.enum },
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
    if (data.initialSettingsRef !== undefined) {
      let data3 = data.initialSettingsRef;
      if (typeof data3 === "string") {
        if (!pattern5.test(data3)) {
          const err10 = {
            instancePath: instancePath + "/initialSettingsRef",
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
          instancePath: instancePath + "/initialSettingsRef",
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
  validate22.errors = vErrors;
  return errors === 0;
}
validate22.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateEnvironmentBuildStatus = validate23;
const schema48 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:projects:EnvironmentBuildStatus:1",
  title: "EnvironmentBuildStatus",
  description: "The build of the saved project environment. A failed build blocks new tickets.",
  type: "object",
  "x-factory-open": true,
  required: ["state", "since"],
  properties: {
    state: {
      type: "string",
      "x-factory-open": true,
      "x-extensible-enum": ["not_built", "building", "built", "failed"],
    },
    since: { $ref: "urn:factory:common:Instant:1" },
    untrustedOutput: {
      description:
        "Checked failure details, including the failing Docker step and the output tail when available. Display as untrusted text.",
      type: "string",
      maxLength: 16000,
    },
  },
};
const schema49 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:Instant:1",
  title: "Instant",
  description:
    "A UTC instant in its one spelling, exactly what Date.prototype.toISOString produces. The wire form is this string, not the kernel Instant (epoch milliseconds).",
  type: "string",
  format: "date-time",
  pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$",
};
const formats0 = req2["date-time"];
const pattern19 = new RegExp("^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$", "u");
function validate23(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:projects:EnvironmentBuildStatus:1" */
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
    if (data.since === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "since" },
        message: "must have required property '" + "since" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.state !== undefined) {
      if (typeof data.state !== "string") {
        const err2 = {
          instancePath: instancePath + "/state",
          schemaPath: "#/properties/state/type",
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
    }
    if (data.since !== undefined) {
      let data1 = data.since;
      if (typeof data1 === "string") {
        if (!pattern19.test(data1)) {
          const err3 = {
            instancePath: instancePath + "/since",
            schemaPath: "urn:factory:common:Instant:1/pattern",
            keyword: "pattern",
            params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
            message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err3];
          } else {
            vErrors.push(err3);
          }
          errors++;
        }
        if (!formats0(data1)) {
          const err4 = {
            instancePath: instancePath + "/since",
            schemaPath: "urn:factory:common:Instant:1/format",
            keyword: "format",
            params: { format: "date-time" },
            message: 'must match format "' + "date-time" + '"',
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
          instancePath: instancePath + "/since",
          schemaPath: "urn:factory:common:Instant:1/type",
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
    if (data.untrustedOutput !== undefined) {
      let data2 = data.untrustedOutput;
      if (typeof data2 === "string") {
        if (func3(data2) > 16000) {
          const err6 = {
            instancePath: instancePath + "/untrustedOutput",
            schemaPath: "#/properties/untrustedOutput/maxLength",
            keyword: "maxLength",
            params: { limit: 16000 },
            message: "must NOT have more than 16000 characters",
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
          instancePath: instancePath + "/untrustedOutput",
          schemaPath: "#/properties/untrustedOutput/type",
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
  validate23.errors = vErrors;
  return errors === 0;
}
validate23.evaluated = {
  props: { state: true, since: true, untrustedOutput: true },
  dynamicProps: false,
  dynamicItems: false,
};
export const validateInstanceProjectState = validate24;
const schema50 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:projects:InstanceProjectState:1",
  title: "InstanceProjectState",
  description: "Current state of a project or a request to add it.",
  type: "string",
  "x-factory-open": true,
  "x-extensible-enum": ["checking", "setting_up", "starting", "ready", "down", "paused", "refused", "archived"],
};
function validate24(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:projects:InstanceProjectState:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate24.evaluated;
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
  validate24.errors = vErrors;
  return errors === 0;
}
validate24.evaluated = { dynamicProps: false, dynamicItems: false };
export const validateInstanceProjects = validate25;
const schema51 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:projects:InstanceProjects:1",
  title: "InstanceProjects",
  description: "Projects of this instance, with the requests to add or change one.",
  type: "object",
  "x-factory-open": true,
  required: ["acceptsProjects", "projects"],
  properties: {
    acceptsProjects: { type: "boolean" },
    closedBecause: {
      description: "The reason additions are closed when acceptsProjects is false.",
      type: "string",
      "x-factory-open": true,
      "x-extensible-enum": ["maintenance", "restart_needed", "launcher_gone"],
    },
    projects: {
      type: "array",
      items: {
        description:
          "A project, or a request. projectId names the project that the row stands for. changeOf names the project that a request wants to change. It is there exactly when the row's state is that of such a request, under way or refused. On the project's own row it equals projectId. A refused change is a row of its own, without projectId. A row with changeOf has neither repository nor linearTeam. A request to add a project has both.",
        type: "object",
        "x-factory-open": true,
        required: ["name", "state"],
        properties: {
          name: { $ref: "urn:factory:projects:ProjectName:1" },
          projectId: { $ref: "urn:factory:common:ProjectId:1" },
          revision: { $ref: "urn:factory:common:Id:1" },
          requestId: {
            description:
              "The client-generated ID of the latest request, visible only to the caller who submitted it. For a change it is the ID of the command.",
            type: "string",
            format: "uuid",
          },
          changeOf: { $ref: "urn:factory:common:ProjectId:1" },
          repository: { $ref: "urn:factory:projects:ProjectRepository:1" },
          linearTeam: { $ref: "urn:factory:projects:ProjectTeamName:1" },
          state: { $ref: "urn:factory:projects:InstanceProjectState:1" },
          since: { $ref: "urn:factory:common:Instant:1" },
          modelPoolWaiting: {
            type: "boolean",
            description: "The project has a validated model change awaiting the end of open tickets.",
          },
          modelChoices: {
            description:
              "Model and effort pairs for this project, with availability at discovery time. Only the verified owner gets this field.",
            type: "object",
            "x-factory-open": true,
            required: ["models", "providerProblems"],
            properties: {
              legacyNotice: { type: "string", description: "Why a legacy model or effort has no effect." },
              models: {
                type: "array",
                items: {
                  type: "object",
                  "x-factory-open": true,
                  required: ["id", "name", "provider", "efforts"],
                  properties: {
                    id: { $ref: "urn:factory:common:Id:1" },
                    name: { type: "string", minLength: 1, maxLength: 128 },
                    provider: { $ref: "urn:factory:common:Id:1" },
                    efforts: {
                      type: "array",
                      minItems: 1,
                      uniqueItems: true,
                      items: { $ref: "urn:factory:common:Id:1" },
                    },
                    waitingEffort: { $ref: "urn:factory:common:Id:1" },
                    selectedEffort: { $ref: "urn:factory:common:Id:1" },
                    discoveryNotice: {
                      description: "A discovery issue for a model in the project's current pool.",
                      type: "string",
                      minLength: 1,
                      maxLength: 200,
                    },
                    ineligible: {
                      description: "Why this model is outside the project's current pool.",
                      type: "string",
                      minLength: 1,
                      maxLength: 200,
                    },
                    unavailable: {
                      description: "Why this model cannot be selected.",
                      type: "string",
                      minLength: 1,
                      maxLength: 200,
                    },
                  },
                },
              },
              providerProblems: {
                type: "array",
                items: {
                  type: "object",
                  "x-factory-open": true,
                  required: ["provider", "reason"],
                  properties: {
                    provider: { $ref: "urn:factory:common:Id:1" },
                    reason: { type: "string", minLength: 1, maxLength: 200 },
                  },
                },
              },
              checkedAt: { $ref: "urn:factory:common:Instant:1" },
            },
          },
          downReason: {
            description:
              "Why the programs of a project that is down ended, and whether the factory starts them again. It can quote a program's output, so show it as untrusted plain text. Only the owner's own login gets it.",
            type: "string",
            minLength: 1,
            maxLength: 1000,
          },
          found: {
            type: "object",
            "x-factory-open": true,
            required: [
              "repository",
              "account",
              "baseBranch",
              "team",
              "profile",
              "model",
              "effort",
              "workType",
              "allowedHosts",
              "skippedPaths",
            ],
            properties: {
              repository: { $ref: "urn:factory:projects:ProjectRepository:1" },
              account: { type: "string", pattern: "^[A-Za-z0-9][A-Za-z0-9_-]{0,38}$" },
              baseBranch: { $ref: "urn:factory:tools:GitBranchName:1" },
              team: { $ref: "urn:factory:projects:ProjectTeamMatch:1" },
              profile: { $ref: "urn:factory:common:Id:1" },
              model: { $ref: "urn:factory:common:Id:1" },
              effort: { $ref: "urn:factory:common:Id:1" },
              workType: { $ref: "urn:factory:common:Id:1" },
              allowedHosts: { type: "array", maxItems: 0, items: { type: "string" } },
              approvedHosts: { $ref: "urn:factory:projects:ProjectNetworkHosts:1" },
              packageHosts: { $ref: "urn:factory:projects:ProjectNetworkHosts:1" },
              questionNotice: {
                type: "string",
                description: "Why a draft left out the source project's denial of agent questions.",
              },
              skippedPaths: {
                description: "Protective path patterns from the source project that were omitted.",
                type: "array",
                items: {
                  type: "string",
                  maxLength: 1024,
                  pattern: "^(?!\\s{1,1024}$)[^\\p{Cc}\\p{Cs}\\p{Zl}\\p{Zp}]{1,1024}$",
                },
              },
            },
          },
          problem: {
            type: "object",
            "x-factory-open": true,
            required: ["step", "code"],
            properties: {
              step: {
                description: "Checking, or the setup step where the problem occurred.",
                type: "string",
                "x-factory-open": true,
                "x-extensible-enum": [
                  "checking",
                  "temporal_route",
                  "nats_account",
                  "storage_root",
                  "knowledge_index",
                  "repository_copy",
                  "ticket_tracker",
                  "settings",
                  "runtime_release",
                  "capacity",
                  "access",
                ],
              },
              code: { $ref: "urn:factory:projects:ProjectRequestProblemCode:1" },
              subject: { $ref: "urn:factory:projects:ProjectName:1" },
              ticket: {
                description: "The tracker's key of the open ticket, such as DOC-12. Never its title.",
                type: "string",
                pattern: "^[A-Z][A-Z0-9]{0,15}-[1-9][0-9]{0,9}$",
              },
              missingHosts: { $ref: "urn:factory:projects:ProjectNetworkHosts:1" },
              missingRoles: {
                description: "Kinds of work for which a model selection leaves no candidate.",
                type: "array",
                minItems: 1,
                maxItems: 32,
                items: { $ref: "urn:factory:common:Id:1" },
              },
              matches: { type: "array", items: { $ref: "urn:factory:projects:ProjectTeamMatch:1" } },
            },
          },
          network: {
            description:
              "Outbound internet policy from the project file. Only logins that can read the project's settings receive it, and it is omitted when the file cannot be read.",
            type: "object",
            "x-factory-open": true,
            required: ["internet"],
            properties: {
              internet: { type: "string", "x-factory-open": true, "x-extensible-enum": ["open", "listed"] },
              allowedHosts: {
                type: "array",
                uniqueItems: true,
                items: {
                  type: "string",
                  maxLength: 253,
                  pattern: "^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$",
                },
              },
            },
          },
          settings: {
            description:
              "The installed project settings and any different values in its file for the next successful setup. Only the owner's own login gets them.",
            type: "object",
            "x-factory-open": true,
            required: ["allowedTeamIds", "workType"],
            properties: {
              allowedTeamIds: {
                type: "object",
                "x-factory-open": true,
                required: ["current"],
                properties: {
                  current: {
                    type: "object",
                    "x-factory-open": true,
                    required: ["value", "source"],
                    properties: {
                      value: { type: "array", minItems: 1, items: { $ref: "urn:factory:common:Id:1" } },
                      source: { type: "string", "x-factory-open": true, "x-extensible-enum": ["file", "change"] },
                    },
                  },
                  next: {
                    description: "Team IDs from the project file when they differ from the installed IDs.",
                    type: "array",
                    minItems: 1,
                    items: { $ref: "urn:factory:common:Id:1" },
                  },
                },
              },
              teams: {
                description: "The installed and pending teams in the form accepted by ChangeProject.",
                type: "object",
                "x-factory-open": true,
                required: ["current"],
                properties: {
                  current: {
                    type: "array",
                    minItems: 1,
                    items: {
                      type: "object",
                      "x-factory-open": true,
                      required: ["id"],
                      properties: {
                        id: { $ref: "urn:factory:common:Id:1" },
                        name: { $ref: "urn:factory:projects:ProjectTeamName:1" },
                      },
                    },
                  },
                  next: {
                    type: "array",
                    minItems: 1,
                    items: {
                      type: "object",
                      "x-factory-open": true,
                      required: ["id"],
                      properties: {
                        id: { $ref: "urn:factory:common:Id:1" },
                        name: { $ref: "urn:factory:projects:ProjectTeamName:1" },
                      },
                    },
                  },
                  notice: { description: "Why one or more teams are shown by ID alone.", type: "string" },
                },
              },
              workType: {
                type: "object",
                "x-factory-open": true,
                required: ["current"],
                properties: {
                  current: {
                    type: "object",
                    "x-factory-open": true,
                    required: ["value", "source"],
                    properties: {
                      value: { $ref: "urn:factory:common:Id:1" },
                      source: { type: "string", "x-factory-open": true, "x-extensible-enum": ["file", "change"] },
                    },
                  },
                  next: { $ref: "urn:factory:common:Id:1" },
                },
              },
            },
          },
          environment: {
            description: "The owner's environment as JSON text, null when unset. Absent when unavailable.",
            type: "string",
          },
          place: {
            description:
              "Where the agents of new tickets work: in the sandbox, or directly on this computer. The owner's last confirmed choice holds over the project file; `file` is present only when the file says otherwise. Only the owner's own login gets it.",
            type: "object",
            "x-factory-open": true,
            required: ["current", "source"],
            properties: {
              current: { type: "string", "x-factory-open": true, "x-extensible-enum": ["sandbox", "machine"] },
              source: { type: "string", "x-factory-open": true, "x-extensible-enum": ["file", "owner"] },
              file: { type: "string", "x-factory-open": true, "x-extensible-enum": ["sandbox", "machine"] },
              readable: {
                description:
                  "With the owner's choice of this computer, the folders that commands may read besides the fixed list.",
                type: "array",
                items: { type: "string" },
              },
              commands: {
                description: "With the owner's choice of this computer, the project's commands there.",
                type: "object",
                "x-factory-open": true,
                properties: { install: { type: "string" }, build: { type: "string" }, test: { type: "string" } },
              },
            },
          },
          environmentBuild: { $ref: "urn:factory:projects:EnvironmentBuildStatus:1" },
          proposedDevcontainer: {
            description: "A file on the target branch that the owner can select explicitly.",
            type: "string",
            "x-factory-open": true,
            "x-extensible-enum": [".devcontainer/devcontainer.json", ".devcontainer.json"],
          },
        },
      },
    },
  },
};
const schema56 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:projects:ProjectRepository:1",
  title: "ProjectRepository",
  description:
    "A GitHub owner and repository, optionally prefixed by https://github.com/ and followed by a .git suffix and a trailing slash. The repository name alone is 1 to 100 characters.",
  type: "string",
  maxLength: 164,
  pattern:
    "^(?:https://github\\.com/)?[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}/(?!\\.{0,2}(?:\\.[gG][iI][tT])?/?$)(?!.{0,100}(?:\\.[gG][iI][tT]){2}/?$)[A-Za-z0-9._-]{1,100}(?:\\.[gG][iI][tT])?/?$",
};
const schema68 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:tools:GitBranchName:1",
  title: "GitBranchName",
  description: "A short branch name matching the code host's GIT_BRANCH_NAME.",
  type: "string",
  maxLength: 255,
  pattern:
    "^(?!refs\\/)(?!.*\\.\\.)(?!.*\\.lock(?:\\/|$))[A-Za-z0-9_](?:[A-Za-z0-9._-]*[A-Za-z0-9_-])?(?:\\/[A-Za-z0-9_](?:[A-Za-z0-9._-]*[A-Za-z0-9_-])?)*$",
};
const schema75 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:projects:ProjectNetworkHosts:1",
  title: "ProjectNetworkHosts",
  description: "Exact lower-case DNS names, without a scheme, port, path or wildcard.",
  type: "array",
  maxItems: 12,
  uniqueItems: true,
  items: {
    type: "string",
    maxLength: 253,
    pattern: "^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$",
  },
};
const schema77 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:projects:ProjectRequestProblemCode:1",
  title: "ProjectRequestProblemCode",
  description: "A problem while checking or setting up a project request.",
  type: "string",
  "x-factory-open": true,
  "x-extensible-enum": [
    "repository_not_found",
    "repository_empty",
    "package_hosts_missing",
    "no_push_access",
    "github_login",
    "linear_login",
    "team_not_found",
    "team_ambiguous",
    "tracker_unreadable",
    "provider_unavailable",
    "team_in_use",
    "repository_in_use",
    "name_in_use",
    "too_many_projects",
    "passthrough_on",
    "project_files_invalid",
    "factory_outdated",
    "setup_failed",
    "database_unavailable",
    "ticket_open",
    "project_stopped",
    "custom_profiles",
    "model_choice_unavailable",
    "model_selection_replaced",
  ],
};
const pattern24 = new RegExp(
  "^(?:https://github\\.com/)?[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}/(?!\\.{0,2}(?:\\.[gG][iI][tT])?/?$)(?!.{0,100}(?:\\.[gG][iI][tT]){2}/?$)[A-Za-z0-9._-]{1,100}(?:\\.[gG][iI][tT])?/?$",
  "u",
);
const pattern35 = new RegExp("^[A-Za-z0-9][A-Za-z0-9_-]{0,38}$", "u");
const pattern36 = new RegExp(
  "^(?!refs\\/)(?!.*\\.\\.)(?!.*\\.lock(?:\\/|$))[A-Za-z0-9_](?:[A-Za-z0-9._-]*[A-Za-z0-9_-])?(?:\\/[A-Za-z0-9_](?:[A-Za-z0-9._-]*[A-Za-z0-9_-])?)*$",
  "u",
);
const pattern43 = new RegExp("^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$", "u");
const pattern45 = new RegExp("^(?!\\s{1,1024}$)[^\\p{Cc}\\p{Cs}\\p{Zl}\\p{Zp}]{1,1024}$", "u");
const pattern47 = new RegExp("^[A-Z][A-Z0-9]{0,15}-[1-9][0-9]{0,9}$", "u");
const formats2 = req2.uuid;
const schema69 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:projects:ProjectTeamMatch:1",
  title: "ProjectTeamMatch",
  description: "A Linear team identified by its key and name.",
  type: "object",
  "x-factory-open": true,
  required: ["key", "name"],
  properties: {
    key: { type: "string", pattern: "^[A-Za-z0-9_-]{1,64}$" },
    name: { $ref: "urn:factory:projects:ProjectTeamName:1" },
  },
};
const pattern37 = new RegExp("^[A-Za-z0-9_-]{1,64}$", "u");
function validate26(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:projects:ProjectTeamMatch:1" */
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
    if (data.key === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "key" },
        message: "must have required property '" + "key" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.name === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "name" },
        message: "must have required property '" + "name" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.key !== undefined) {
      let data0 = data.key;
      if (typeof data0 === "string") {
        if (!pattern37.test(data0)) {
          const err2 = {
            instancePath: instancePath + "/key",
            schemaPath: "#/properties/key/pattern",
            keyword: "pattern",
            params: { pattern: "^[A-Za-z0-9_-]{1,64}$" },
            message: 'must match pattern "' + "^[A-Za-z0-9_-]{1,64}$" + '"',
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
          instancePath: instancePath + "/key",
          schemaPath: "#/properties/key/type",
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
    if (data.name !== undefined) {
      let data1 = data.name;
      if (typeof data1 === "string") {
        if (func3(data1) > 100) {
          const err4 = {
            instancePath: instancePath + "/name",
            schemaPath: "urn:factory:projects:ProjectTeamName:1/maxLength",
            keyword: "maxLength",
            params: { limit: 100 },
            message: "must NOT have more than 100 characters",
          };
          if (vErrors === null) {
            vErrors = [err4];
          } else {
            vErrors.push(err4);
          }
          errors++;
        }
        if (func3(data1) < 1) {
          const err5 = {
            instancePath: instancePath + "/name",
            schemaPath: "urn:factory:projects:ProjectTeamName:1/minLength",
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
        if (!pattern8.test(data1)) {
          const err6 = {
            instancePath: instancePath + "/name",
            schemaPath: "urn:factory:projects:ProjectTeamName:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[^\\s\\p{Cc}\\p{Cs}](?:[^\\p{Cc}\\p{Cs}\\p{Zl}\\p{Zp}]{0,98}[^\\s\\p{Cc}\\p{Cs}])?$" },
            message:
              'must match pattern "' +
              "^[^\\s\\p{Cc}\\p{Cs}](?:[^\\p{Cc}\\p{Cs}\\p{Zl}\\p{Zp}]{0,98}[^\\s\\p{Cc}\\p{Cs}])?$" +
              '"',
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
          instancePath: instancePath + "/name",
          schemaPath: "urn:factory:projects:ProjectTeamName:1/type",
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
  validate26.errors = vErrors;
  return errors === 0;
}
validate26.evaluated = { props: { key: true, name: true }, dynamicProps: false, dynamicItems: false };
function validate25(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:projects:InstanceProjects:1" */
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
    if (data.acceptsProjects === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "acceptsProjects" },
        message: "must have required property '" + "acceptsProjects" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.projects === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "projects" },
        message: "must have required property '" + "projects" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.acceptsProjects !== undefined) {
      if (typeof data.acceptsProjects !== "boolean") {
        const err2 = {
          instancePath: instancePath + "/acceptsProjects",
          schemaPath: "#/properties/acceptsProjects/type",
          keyword: "type",
          params: { type: "boolean" },
          message: "must be boolean",
        };
        if (vErrors === null) {
          vErrors = [err2];
        } else {
          vErrors.push(err2);
        }
        errors++;
      }
    }
    if (data.closedBecause !== undefined) {
      if (typeof data.closedBecause !== "string") {
        const err3 = {
          instancePath: instancePath + "/closedBecause",
          schemaPath: "#/properties/closedBecause/type",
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
    if (data.projects !== undefined) {
      let data2 = data.projects;
      if (Array.isArray(data2)) {
        const len0 = data2.length;
        for (let i0 = 0; i0 < len0; i0++) {
          let data3 = data2[i0];
          if (data3 && typeof data3 == "object" && !Array.isArray(data3)) {
            if (data3.name === undefined) {
              const err4 = {
                instancePath: instancePath + "/projects/" + i0,
                schemaPath: "#/properties/projects/items/required",
                keyword: "required",
                params: { missingProperty: "name" },
                message: "must have required property '" + "name" + "'",
              };
              if (vErrors === null) {
                vErrors = [err4];
              } else {
                vErrors.push(err4);
              }
              errors++;
            }
            if (data3.state === undefined) {
              const err5 = {
                instancePath: instancePath + "/projects/" + i0,
                schemaPath: "#/properties/projects/items/required",
                keyword: "required",
                params: { missingProperty: "state" },
                message: "must have required property '" + "state" + "'",
              };
              if (vErrors === null) {
                vErrors = [err5];
              } else {
                vErrors.push(err5);
              }
              errors++;
            }
            if (data3.name !== undefined) {
              let data4 = data3.name;
              if (typeof data4 === "string") {
                if (!pattern4.test(data4)) {
                  const err6 = {
                    instancePath: instancePath + "/projects/" + i0 + "/name",
                    schemaPath: "urn:factory:projects:ProjectName:1/pattern",
                    keyword: "pattern",
                    params: { pattern: "^[a-z][a-z0-9-]{0,63}$" },
                    message: 'must match pattern "' + "^[a-z][a-z0-9-]{0,63}$" + '"',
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
                  instancePath: instancePath + "/projects/" + i0 + "/name",
                  schemaPath: "urn:factory:projects:ProjectName:1/type",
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
            if (data3.projectId !== undefined) {
              let data5 = data3.projectId;
              if (typeof data5 === "string") {
                if (!pattern5.test(data5)) {
                  const err8 = {
                    instancePath: instancePath + "/projects/" + i0 + "/projectId",
                    schemaPath: "urn:factory:common:ProjectId:1/pattern",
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
                  instancePath: instancePath + "/projects/" + i0 + "/projectId",
                  schemaPath: "urn:factory:common:ProjectId:1/type",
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
            if (data3.revision !== undefined) {
              let data6 = data3.revision;
              if (typeof data6 === "string") {
                if (!pattern5.test(data6)) {
                  const err10 = {
                    instancePath: instancePath + "/projects/" + i0 + "/revision",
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
                  instancePath: instancePath + "/projects/" + i0 + "/revision",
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
            if (data3.requestId !== undefined) {
              let data7 = data3.requestId;
              if (typeof data7 === "string") {
                if (!formats2(data7)) {
                  const err12 = {
                    instancePath: instancePath + "/projects/" + i0 + "/requestId",
                    schemaPath: "#/properties/projects/items/properties/requestId/format",
                    keyword: "format",
                    params: { format: "uuid" },
                    message: 'must match format "' + "uuid" + '"',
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
                  instancePath: instancePath + "/projects/" + i0 + "/requestId",
                  schemaPath: "#/properties/projects/items/properties/requestId/type",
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
            if (data3.changeOf !== undefined) {
              let data8 = data3.changeOf;
              if (typeof data8 === "string") {
                if (!pattern5.test(data8)) {
                  const err14 = {
                    instancePath: instancePath + "/projects/" + i0 + "/changeOf",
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
                  instancePath: instancePath + "/projects/" + i0 + "/changeOf",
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
            if (data3.repository !== undefined) {
              let data9 = data3.repository;
              if (typeof data9 === "string") {
                if (func3(data9) > 164) {
                  const err16 = {
                    instancePath: instancePath + "/projects/" + i0 + "/repository",
                    schemaPath: "urn:factory:projects:ProjectRepository:1/maxLength",
                    keyword: "maxLength",
                    params: { limit: 164 },
                    message: "must NOT have more than 164 characters",
                  };
                  if (vErrors === null) {
                    vErrors = [err16];
                  } else {
                    vErrors.push(err16);
                  }
                  errors++;
                }
                if (!pattern24.test(data9)) {
                  const err17 = {
                    instancePath: instancePath + "/projects/" + i0 + "/repository",
                    schemaPath: "urn:factory:projects:ProjectRepository:1/pattern",
                    keyword: "pattern",
                    params: {
                      pattern:
                        "^(?:https://github\\.com/)?[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}/(?!\\.{0,2}(?:\\.[gG][iI][tT])?/?$)(?!.{0,100}(?:\\.[gG][iI][tT]){2}/?$)[A-Za-z0-9._-]{1,100}(?:\\.[gG][iI][tT])?/?$",
                    },
                    message:
                      'must match pattern "' +
                      "^(?:https://github\\.com/)?[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}/(?!\\.{0,2}(?:\\.[gG][iI][tT])?/?$)(?!.{0,100}(?:\\.[gG][iI][tT]){2}/?$)[A-Za-z0-9._-]{1,100}(?:\\.[gG][iI][tT])?/?$" +
                      '"',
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
                  instancePath: instancePath + "/projects/" + i0 + "/repository",
                  schemaPath: "urn:factory:projects:ProjectRepository:1/type",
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
            if (data3.linearTeam !== undefined) {
              let data10 = data3.linearTeam;
              if (typeof data10 === "string") {
                if (func3(data10) > 100) {
                  const err19 = {
                    instancePath: instancePath + "/projects/" + i0 + "/linearTeam",
                    schemaPath: "urn:factory:projects:ProjectTeamName:1/maxLength",
                    keyword: "maxLength",
                    params: { limit: 100 },
                    message: "must NOT have more than 100 characters",
                  };
                  if (vErrors === null) {
                    vErrors = [err19];
                  } else {
                    vErrors.push(err19);
                  }
                  errors++;
                }
                if (func3(data10) < 1) {
                  const err20 = {
                    instancePath: instancePath + "/projects/" + i0 + "/linearTeam",
                    schemaPath: "urn:factory:projects:ProjectTeamName:1/minLength",
                    keyword: "minLength",
                    params: { limit: 1 },
                    message: "must NOT have fewer than 1 characters",
                  };
                  if (vErrors === null) {
                    vErrors = [err20];
                  } else {
                    vErrors.push(err20);
                  }
                  errors++;
                }
                if (!pattern8.test(data10)) {
                  const err21 = {
                    instancePath: instancePath + "/projects/" + i0 + "/linearTeam",
                    schemaPath: "urn:factory:projects:ProjectTeamName:1/pattern",
                    keyword: "pattern",
                    params: {
                      pattern: "^[^\\s\\p{Cc}\\p{Cs}](?:[^\\p{Cc}\\p{Cs}\\p{Zl}\\p{Zp}]{0,98}[^\\s\\p{Cc}\\p{Cs}])?$",
                    },
                    message:
                      'must match pattern "' +
                      "^[^\\s\\p{Cc}\\p{Cs}](?:[^\\p{Cc}\\p{Cs}\\p{Zl}\\p{Zp}]{0,98}[^\\s\\p{Cc}\\p{Cs}])?$" +
                      '"',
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
                  instancePath: instancePath + "/projects/" + i0 + "/linearTeam",
                  schemaPath: "urn:factory:projects:ProjectTeamName:1/type",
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
            if (data3.state !== undefined) {
              if (typeof data3.state !== "string") {
                const err23 = {
                  instancePath: instancePath + "/projects/" + i0 + "/state",
                  schemaPath: "urn:factory:projects:InstanceProjectState:1/type",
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
            if (data3.since !== undefined) {
              let data12 = data3.since;
              if (typeof data12 === "string") {
                if (!pattern19.test(data12)) {
                  const err24 = {
                    instancePath: instancePath + "/projects/" + i0 + "/since",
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
                if (!formats0(data12)) {
                  const err25 = {
                    instancePath: instancePath + "/projects/" + i0 + "/since",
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
                  instancePath: instancePath + "/projects/" + i0 + "/since",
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
            if (data3.modelPoolWaiting !== undefined) {
              if (typeof data3.modelPoolWaiting !== "boolean") {
                const err27 = {
                  instancePath: instancePath + "/projects/" + i0 + "/modelPoolWaiting",
                  schemaPath: "#/properties/projects/items/properties/modelPoolWaiting/type",
                  keyword: "type",
                  params: { type: "boolean" },
                  message: "must be boolean",
                };
                if (vErrors === null) {
                  vErrors = [err27];
                } else {
                  vErrors.push(err27);
                }
                errors++;
              }
            }
            if (data3.modelChoices !== undefined) {
              let data14 = data3.modelChoices;
              if (data14 && typeof data14 == "object" && !Array.isArray(data14)) {
                if (data14.models === undefined) {
                  const err28 = {
                    instancePath: instancePath + "/projects/" + i0 + "/modelChoices",
                    schemaPath: "#/properties/projects/items/properties/modelChoices/required",
                    keyword: "required",
                    params: { missingProperty: "models" },
                    message: "must have required property '" + "models" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err28];
                  } else {
                    vErrors.push(err28);
                  }
                  errors++;
                }
                if (data14.providerProblems === undefined) {
                  const err29 = {
                    instancePath: instancePath + "/projects/" + i0 + "/modelChoices",
                    schemaPath: "#/properties/projects/items/properties/modelChoices/required",
                    keyword: "required",
                    params: { missingProperty: "providerProblems" },
                    message: "must have required property '" + "providerProblems" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err29];
                  } else {
                    vErrors.push(err29);
                  }
                  errors++;
                }
                if (data14.legacyNotice !== undefined) {
                  if (typeof data14.legacyNotice !== "string") {
                    const err30 = {
                      instancePath: instancePath + "/projects/" + i0 + "/modelChoices/legacyNotice",
                      schemaPath: "#/properties/projects/items/properties/modelChoices/properties/legacyNotice/type",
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
                if (data14.models !== undefined) {
                  let data16 = data14.models;
                  if (Array.isArray(data16)) {
                    const len1 = data16.length;
                    for (let i1 = 0; i1 < len1; i1++) {
                      let data17 = data16[i1];
                      if (data17 && typeof data17 == "object" && !Array.isArray(data17)) {
                        if (data17.id === undefined) {
                          const err31 = {
                            instancePath: instancePath + "/projects/" + i0 + "/modelChoices/models/" + i1,
                            schemaPath:
                              "#/properties/projects/items/properties/modelChoices/properties/models/items/required",
                            keyword: "required",
                            params: { missingProperty: "id" },
                            message: "must have required property '" + "id" + "'",
                          };
                          if (vErrors === null) {
                            vErrors = [err31];
                          } else {
                            vErrors.push(err31);
                          }
                          errors++;
                        }
                        if (data17.name === undefined) {
                          const err32 = {
                            instancePath: instancePath + "/projects/" + i0 + "/modelChoices/models/" + i1,
                            schemaPath:
                              "#/properties/projects/items/properties/modelChoices/properties/models/items/required",
                            keyword: "required",
                            params: { missingProperty: "name" },
                            message: "must have required property '" + "name" + "'",
                          };
                          if (vErrors === null) {
                            vErrors = [err32];
                          } else {
                            vErrors.push(err32);
                          }
                          errors++;
                        }
                        if (data17.provider === undefined) {
                          const err33 = {
                            instancePath: instancePath + "/projects/" + i0 + "/modelChoices/models/" + i1,
                            schemaPath:
                              "#/properties/projects/items/properties/modelChoices/properties/models/items/required",
                            keyword: "required",
                            params: { missingProperty: "provider" },
                            message: "must have required property '" + "provider" + "'",
                          };
                          if (vErrors === null) {
                            vErrors = [err33];
                          } else {
                            vErrors.push(err33);
                          }
                          errors++;
                        }
                        if (data17.efforts === undefined) {
                          const err34 = {
                            instancePath: instancePath + "/projects/" + i0 + "/modelChoices/models/" + i1,
                            schemaPath:
                              "#/properties/projects/items/properties/modelChoices/properties/models/items/required",
                            keyword: "required",
                            params: { missingProperty: "efforts" },
                            message: "must have required property '" + "efforts" + "'",
                          };
                          if (vErrors === null) {
                            vErrors = [err34];
                          } else {
                            vErrors.push(err34);
                          }
                          errors++;
                        }
                        if (data17.id !== undefined) {
                          let data18 = data17.id;
                          if (typeof data18 === "string") {
                            if (!pattern5.test(data18)) {
                              const err35 = {
                                instancePath: instancePath + "/projects/" + i0 + "/modelChoices/models/" + i1 + "/id",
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
                              instancePath: instancePath + "/projects/" + i0 + "/modelChoices/models/" + i1 + "/id",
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
                        if (data17.name !== undefined) {
                          let data19 = data17.name;
                          if (typeof data19 === "string") {
                            if (func3(data19) > 128) {
                              const err37 = {
                                instancePath: instancePath + "/projects/" + i0 + "/modelChoices/models/" + i1 + "/name",
                                schemaPath:
                                  "#/properties/projects/items/properties/modelChoices/properties/models/items/properties/name/maxLength",
                                keyword: "maxLength",
                                params: { limit: 128 },
                                message: "must NOT have more than 128 characters",
                              };
                              if (vErrors === null) {
                                vErrors = [err37];
                              } else {
                                vErrors.push(err37);
                              }
                              errors++;
                            }
                            if (func3(data19) < 1) {
                              const err38 = {
                                instancePath: instancePath + "/projects/" + i0 + "/modelChoices/models/" + i1 + "/name",
                                schemaPath:
                                  "#/properties/projects/items/properties/modelChoices/properties/models/items/properties/name/minLength",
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
                              instancePath: instancePath + "/projects/" + i0 + "/modelChoices/models/" + i1 + "/name",
                              schemaPath:
                                "#/properties/projects/items/properties/modelChoices/properties/models/items/properties/name/type",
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
                        if (data17.provider !== undefined) {
                          let data20 = data17.provider;
                          if (typeof data20 === "string") {
                            if (!pattern5.test(data20)) {
                              const err40 = {
                                instancePath:
                                  instancePath + "/projects/" + i0 + "/modelChoices/models/" + i1 + "/provider",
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
                              instancePath:
                                instancePath + "/projects/" + i0 + "/modelChoices/models/" + i1 + "/provider",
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
                        if (data17.efforts !== undefined) {
                          let data21 = data17.efforts;
                          if (Array.isArray(data21)) {
                            if (data21.length < 1) {
                              const err42 = {
                                instancePath:
                                  instancePath + "/projects/" + i0 + "/modelChoices/models/" + i1 + "/efforts",
                                schemaPath:
                                  "#/properties/projects/items/properties/modelChoices/properties/models/items/properties/efforts/minItems",
                                keyword: "minItems",
                                params: { limit: 1 },
                                message: "must NOT have fewer than 1 items",
                              };
                              if (vErrors === null) {
                                vErrors = [err42];
                              } else {
                                vErrors.push(err42);
                              }
                              errors++;
                            }
                            const len2 = data21.length;
                            for (let i2 = 0; i2 < len2; i2++) {
                              let data22 = data21[i2];
                              if (typeof data22 === "string") {
                                if (!pattern5.test(data22)) {
                                  const err43 = {
                                    instancePath:
                                      instancePath +
                                      "/projects/" +
                                      i0 +
                                      "/modelChoices/models/" +
                                      i1 +
                                      "/efforts/" +
                                      i2,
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
                                  instancePath:
                                    instancePath + "/projects/" + i0 + "/modelChoices/models/" + i1 + "/efforts/" + i2,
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
                            let i3 = data21.length;
                            let j0;
                            if (i3 > 1) {
                              outer0: for (; i3--; ) {
                                for (j0 = i3; j0--; ) {
                                  if (func0(data21[i3], data21[j0])) {
                                    const err45 = {
                                      instancePath:
                                        instancePath + "/projects/" + i0 + "/modelChoices/models/" + i1 + "/efforts",
                                      schemaPath:
                                        "#/properties/projects/items/properties/modelChoices/properties/models/items/properties/efforts/uniqueItems",
                                      keyword: "uniqueItems",
                                      params: { i: i3, j: j0 },
                                      message:
                                        "must NOT have duplicate items (items ## " +
                                        j0 +
                                        " and " +
                                        i3 +
                                        " are identical)",
                                    };
                                    if (vErrors === null) {
                                      vErrors = [err45];
                                    } else {
                                      vErrors.push(err45);
                                    }
                                    errors++;
                                    break outer0;
                                  }
                                }
                              }
                            }
                          } else {
                            const err46 = {
                              instancePath:
                                instancePath + "/projects/" + i0 + "/modelChoices/models/" + i1 + "/efforts",
                              schemaPath:
                                "#/properties/projects/items/properties/modelChoices/properties/models/items/properties/efforts/type",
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
                        if (data17.waitingEffort !== undefined) {
                          let data23 = data17.waitingEffort;
                          if (typeof data23 === "string") {
                            if (!pattern5.test(data23)) {
                              const err47 = {
                                instancePath:
                                  instancePath + "/projects/" + i0 + "/modelChoices/models/" + i1 + "/waitingEffort",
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
                              instancePath:
                                instancePath + "/projects/" + i0 + "/modelChoices/models/" + i1 + "/waitingEffort",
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
                        if (data17.selectedEffort !== undefined) {
                          let data24 = data17.selectedEffort;
                          if (typeof data24 === "string") {
                            if (!pattern5.test(data24)) {
                              const err49 = {
                                instancePath:
                                  instancePath + "/projects/" + i0 + "/modelChoices/models/" + i1 + "/selectedEffort",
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
                              instancePath:
                                instancePath + "/projects/" + i0 + "/modelChoices/models/" + i1 + "/selectedEffort",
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
                        if (data17.discoveryNotice !== undefined) {
                          let data25 = data17.discoveryNotice;
                          if (typeof data25 === "string") {
                            if (func3(data25) > 200) {
                              const err51 = {
                                instancePath:
                                  instancePath + "/projects/" + i0 + "/modelChoices/models/" + i1 + "/discoveryNotice",
                                schemaPath:
                                  "#/properties/projects/items/properties/modelChoices/properties/models/items/properties/discoveryNotice/maxLength",
                                keyword: "maxLength",
                                params: { limit: 200 },
                                message: "must NOT have more than 200 characters",
                              };
                              if (vErrors === null) {
                                vErrors = [err51];
                              } else {
                                vErrors.push(err51);
                              }
                              errors++;
                            }
                            if (func3(data25) < 1) {
                              const err52 = {
                                instancePath:
                                  instancePath + "/projects/" + i0 + "/modelChoices/models/" + i1 + "/discoveryNotice",
                                schemaPath:
                                  "#/properties/projects/items/properties/modelChoices/properties/models/items/properties/discoveryNotice/minLength",
                                keyword: "minLength",
                                params: { limit: 1 },
                                message: "must NOT have fewer than 1 characters",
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
                              instancePath:
                                instancePath + "/projects/" + i0 + "/modelChoices/models/" + i1 + "/discoveryNotice",
                              schemaPath:
                                "#/properties/projects/items/properties/modelChoices/properties/models/items/properties/discoveryNotice/type",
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
                        if (data17.ineligible !== undefined) {
                          let data26 = data17.ineligible;
                          if (typeof data26 === "string") {
                            if (func3(data26) > 200) {
                              const err54 = {
                                instancePath:
                                  instancePath + "/projects/" + i0 + "/modelChoices/models/" + i1 + "/ineligible",
                                schemaPath:
                                  "#/properties/projects/items/properties/modelChoices/properties/models/items/properties/ineligible/maxLength",
                                keyword: "maxLength",
                                params: { limit: 200 },
                                message: "must NOT have more than 200 characters",
                              };
                              if (vErrors === null) {
                                vErrors = [err54];
                              } else {
                                vErrors.push(err54);
                              }
                              errors++;
                            }
                            if (func3(data26) < 1) {
                              const err55 = {
                                instancePath:
                                  instancePath + "/projects/" + i0 + "/modelChoices/models/" + i1 + "/ineligible",
                                schemaPath:
                                  "#/properties/projects/items/properties/modelChoices/properties/models/items/properties/ineligible/minLength",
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
                              instancePath:
                                instancePath + "/projects/" + i0 + "/modelChoices/models/" + i1 + "/ineligible",
                              schemaPath:
                                "#/properties/projects/items/properties/modelChoices/properties/models/items/properties/ineligible/type",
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
                        if (data17.unavailable !== undefined) {
                          let data27 = data17.unavailable;
                          if (typeof data27 === "string") {
                            if (func3(data27) > 200) {
                              const err57 = {
                                instancePath:
                                  instancePath + "/projects/" + i0 + "/modelChoices/models/" + i1 + "/unavailable",
                                schemaPath:
                                  "#/properties/projects/items/properties/modelChoices/properties/models/items/properties/unavailable/maxLength",
                                keyword: "maxLength",
                                params: { limit: 200 },
                                message: "must NOT have more than 200 characters",
                              };
                              if (vErrors === null) {
                                vErrors = [err57];
                              } else {
                                vErrors.push(err57);
                              }
                              errors++;
                            }
                            if (func3(data27) < 1) {
                              const err58 = {
                                instancePath:
                                  instancePath + "/projects/" + i0 + "/modelChoices/models/" + i1 + "/unavailable",
                                schemaPath:
                                  "#/properties/projects/items/properties/modelChoices/properties/models/items/properties/unavailable/minLength",
                                keyword: "minLength",
                                params: { limit: 1 },
                                message: "must NOT have fewer than 1 characters",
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
                              instancePath:
                                instancePath + "/projects/" + i0 + "/modelChoices/models/" + i1 + "/unavailable",
                              schemaPath:
                                "#/properties/projects/items/properties/modelChoices/properties/models/items/properties/unavailable/type",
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
                      } else {
                        const err60 = {
                          instancePath: instancePath + "/projects/" + i0 + "/modelChoices/models/" + i1,
                          schemaPath:
                            "#/properties/projects/items/properties/modelChoices/properties/models/items/type",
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
                      instancePath: instancePath + "/projects/" + i0 + "/modelChoices/models",
                      schemaPath: "#/properties/projects/items/properties/modelChoices/properties/models/type",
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
                if (data14.providerProblems !== undefined) {
                  let data28 = data14.providerProblems;
                  if (Array.isArray(data28)) {
                    const len3 = data28.length;
                    for (let i4 = 0; i4 < len3; i4++) {
                      let data29 = data28[i4];
                      if (data29 && typeof data29 == "object" && !Array.isArray(data29)) {
                        if (data29.provider === undefined) {
                          const err62 = {
                            instancePath: instancePath + "/projects/" + i0 + "/modelChoices/providerProblems/" + i4,
                            schemaPath:
                              "#/properties/projects/items/properties/modelChoices/properties/providerProblems/items/required",
                            keyword: "required",
                            params: { missingProperty: "provider" },
                            message: "must have required property '" + "provider" + "'",
                          };
                          if (vErrors === null) {
                            vErrors = [err62];
                          } else {
                            vErrors.push(err62);
                          }
                          errors++;
                        }
                        if (data29.reason === undefined) {
                          const err63 = {
                            instancePath: instancePath + "/projects/" + i0 + "/modelChoices/providerProblems/" + i4,
                            schemaPath:
                              "#/properties/projects/items/properties/modelChoices/properties/providerProblems/items/required",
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
                        if (data29.provider !== undefined) {
                          let data30 = data29.provider;
                          if (typeof data30 === "string") {
                            if (!pattern5.test(data30)) {
                              const err64 = {
                                instancePath:
                                  instancePath +
                                  "/projects/" +
                                  i0 +
                                  "/modelChoices/providerProblems/" +
                                  i4 +
                                  "/provider",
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
                              instancePath:
                                instancePath + "/projects/" + i0 + "/modelChoices/providerProblems/" + i4 + "/provider",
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
                        if (data29.reason !== undefined) {
                          let data31 = data29.reason;
                          if (typeof data31 === "string") {
                            if (func3(data31) > 200) {
                              const err66 = {
                                instancePath:
                                  instancePath + "/projects/" + i0 + "/modelChoices/providerProblems/" + i4 + "/reason",
                                schemaPath:
                                  "#/properties/projects/items/properties/modelChoices/properties/providerProblems/items/properties/reason/maxLength",
                                keyword: "maxLength",
                                params: { limit: 200 },
                                message: "must NOT have more than 200 characters",
                              };
                              if (vErrors === null) {
                                vErrors = [err66];
                              } else {
                                vErrors.push(err66);
                              }
                              errors++;
                            }
                            if (func3(data31) < 1) {
                              const err67 = {
                                instancePath:
                                  instancePath + "/projects/" + i0 + "/modelChoices/providerProblems/" + i4 + "/reason",
                                schemaPath:
                                  "#/properties/projects/items/properties/modelChoices/properties/providerProblems/items/properties/reason/minLength",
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
                              instancePath:
                                instancePath + "/projects/" + i0 + "/modelChoices/providerProblems/" + i4 + "/reason",
                              schemaPath:
                                "#/properties/projects/items/properties/modelChoices/properties/providerProblems/items/properties/reason/type",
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
                      } else {
                        const err69 = {
                          instancePath: instancePath + "/projects/" + i0 + "/modelChoices/providerProblems/" + i4,
                          schemaPath:
                            "#/properties/projects/items/properties/modelChoices/properties/providerProblems/items/type",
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
                      instancePath: instancePath + "/projects/" + i0 + "/modelChoices/providerProblems",
                      schemaPath:
                        "#/properties/projects/items/properties/modelChoices/properties/providerProblems/type",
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
                if (data14.checkedAt !== undefined) {
                  let data32 = data14.checkedAt;
                  if (typeof data32 === "string") {
                    if (!pattern19.test(data32)) {
                      const err71 = {
                        instancePath: instancePath + "/projects/" + i0 + "/modelChoices/checkedAt",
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
                    if (!formats0(data32)) {
                      const err72 = {
                        instancePath: instancePath + "/projects/" + i0 + "/modelChoices/checkedAt",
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
                      instancePath: instancePath + "/projects/" + i0 + "/modelChoices/checkedAt",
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
              } else {
                const err74 = {
                  instancePath: instancePath + "/projects/" + i0 + "/modelChoices",
                  schemaPath: "#/properties/projects/items/properties/modelChoices/type",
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
            }
            if (data3.downReason !== undefined) {
              let data33 = data3.downReason;
              if (typeof data33 === "string") {
                if (func3(data33) > 1000) {
                  const err75 = {
                    instancePath: instancePath + "/projects/" + i0 + "/downReason",
                    schemaPath: "#/properties/projects/items/properties/downReason/maxLength",
                    keyword: "maxLength",
                    params: { limit: 1000 },
                    message: "must NOT have more than 1000 characters",
                  };
                  if (vErrors === null) {
                    vErrors = [err75];
                  } else {
                    vErrors.push(err75);
                  }
                  errors++;
                }
                if (func3(data33) < 1) {
                  const err76 = {
                    instancePath: instancePath + "/projects/" + i0 + "/downReason",
                    schemaPath: "#/properties/projects/items/properties/downReason/minLength",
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
                  instancePath: instancePath + "/projects/" + i0 + "/downReason",
                  schemaPath: "#/properties/projects/items/properties/downReason/type",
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
            if (data3.found !== undefined) {
              let data34 = data3.found;
              if (data34 && typeof data34 == "object" && !Array.isArray(data34)) {
                if (data34.repository === undefined) {
                  const err78 = {
                    instancePath: instancePath + "/projects/" + i0 + "/found",
                    schemaPath: "#/properties/projects/items/properties/found/required",
                    keyword: "required",
                    params: { missingProperty: "repository" },
                    message: "must have required property '" + "repository" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err78];
                  } else {
                    vErrors.push(err78);
                  }
                  errors++;
                }
                if (data34.account === undefined) {
                  const err79 = {
                    instancePath: instancePath + "/projects/" + i0 + "/found",
                    schemaPath: "#/properties/projects/items/properties/found/required",
                    keyword: "required",
                    params: { missingProperty: "account" },
                    message: "must have required property '" + "account" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err79];
                  } else {
                    vErrors.push(err79);
                  }
                  errors++;
                }
                if (data34.baseBranch === undefined) {
                  const err80 = {
                    instancePath: instancePath + "/projects/" + i0 + "/found",
                    schemaPath: "#/properties/projects/items/properties/found/required",
                    keyword: "required",
                    params: { missingProperty: "baseBranch" },
                    message: "must have required property '" + "baseBranch" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err80];
                  } else {
                    vErrors.push(err80);
                  }
                  errors++;
                }
                if (data34.team === undefined) {
                  const err81 = {
                    instancePath: instancePath + "/projects/" + i0 + "/found",
                    schemaPath: "#/properties/projects/items/properties/found/required",
                    keyword: "required",
                    params: { missingProperty: "team" },
                    message: "must have required property '" + "team" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err81];
                  } else {
                    vErrors.push(err81);
                  }
                  errors++;
                }
                if (data34.profile === undefined) {
                  const err82 = {
                    instancePath: instancePath + "/projects/" + i0 + "/found",
                    schemaPath: "#/properties/projects/items/properties/found/required",
                    keyword: "required",
                    params: { missingProperty: "profile" },
                    message: "must have required property '" + "profile" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err82];
                  } else {
                    vErrors.push(err82);
                  }
                  errors++;
                }
                if (data34.model === undefined) {
                  const err83 = {
                    instancePath: instancePath + "/projects/" + i0 + "/found",
                    schemaPath: "#/properties/projects/items/properties/found/required",
                    keyword: "required",
                    params: { missingProperty: "model" },
                    message: "must have required property '" + "model" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err83];
                  } else {
                    vErrors.push(err83);
                  }
                  errors++;
                }
                if (data34.effort === undefined) {
                  const err84 = {
                    instancePath: instancePath + "/projects/" + i0 + "/found",
                    schemaPath: "#/properties/projects/items/properties/found/required",
                    keyword: "required",
                    params: { missingProperty: "effort" },
                    message: "must have required property '" + "effort" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err84];
                  } else {
                    vErrors.push(err84);
                  }
                  errors++;
                }
                if (data34.workType === undefined) {
                  const err85 = {
                    instancePath: instancePath + "/projects/" + i0 + "/found",
                    schemaPath: "#/properties/projects/items/properties/found/required",
                    keyword: "required",
                    params: { missingProperty: "workType" },
                    message: "must have required property '" + "workType" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err85];
                  } else {
                    vErrors.push(err85);
                  }
                  errors++;
                }
                if (data34.allowedHosts === undefined) {
                  const err86 = {
                    instancePath: instancePath + "/projects/" + i0 + "/found",
                    schemaPath: "#/properties/projects/items/properties/found/required",
                    keyword: "required",
                    params: { missingProperty: "allowedHosts" },
                    message: "must have required property '" + "allowedHosts" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err86];
                  } else {
                    vErrors.push(err86);
                  }
                  errors++;
                }
                if (data34.skippedPaths === undefined) {
                  const err87 = {
                    instancePath: instancePath + "/projects/" + i0 + "/found",
                    schemaPath: "#/properties/projects/items/properties/found/required",
                    keyword: "required",
                    params: { missingProperty: "skippedPaths" },
                    message: "must have required property '" + "skippedPaths" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err87];
                  } else {
                    vErrors.push(err87);
                  }
                  errors++;
                }
                if (data34.repository !== undefined) {
                  let data35 = data34.repository;
                  if (typeof data35 === "string") {
                    if (func3(data35) > 164) {
                      const err88 = {
                        instancePath: instancePath + "/projects/" + i0 + "/found/repository",
                        schemaPath: "urn:factory:projects:ProjectRepository:1/maxLength",
                        keyword: "maxLength",
                        params: { limit: 164 },
                        message: "must NOT have more than 164 characters",
                      };
                      if (vErrors === null) {
                        vErrors = [err88];
                      } else {
                        vErrors.push(err88);
                      }
                      errors++;
                    }
                    if (!pattern24.test(data35)) {
                      const err89 = {
                        instancePath: instancePath + "/projects/" + i0 + "/found/repository",
                        schemaPath: "urn:factory:projects:ProjectRepository:1/pattern",
                        keyword: "pattern",
                        params: {
                          pattern:
                            "^(?:https://github\\.com/)?[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}/(?!\\.{0,2}(?:\\.[gG][iI][tT])?/?$)(?!.{0,100}(?:\\.[gG][iI][tT]){2}/?$)[A-Za-z0-9._-]{1,100}(?:\\.[gG][iI][tT])?/?$",
                        },
                        message:
                          'must match pattern "' +
                          "^(?:https://github\\.com/)?[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}/(?!\\.{0,2}(?:\\.[gG][iI][tT])?/?$)(?!.{0,100}(?:\\.[gG][iI][tT]){2}/?$)[A-Za-z0-9._-]{1,100}(?:\\.[gG][iI][tT])?/?$" +
                          '"',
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
                      instancePath: instancePath + "/projects/" + i0 + "/found/repository",
                      schemaPath: "urn:factory:projects:ProjectRepository:1/type",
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
                if (data34.account !== undefined) {
                  let data36 = data34.account;
                  if (typeof data36 === "string") {
                    if (!pattern35.test(data36)) {
                      const err91 = {
                        instancePath: instancePath + "/projects/" + i0 + "/found/account",
                        schemaPath: "#/properties/projects/items/properties/found/properties/account/pattern",
                        keyword: "pattern",
                        params: { pattern: "^[A-Za-z0-9][A-Za-z0-9_-]{0,38}$" },
                        message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9_-]{0,38}$" + '"',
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
                      instancePath: instancePath + "/projects/" + i0 + "/found/account",
                      schemaPath: "#/properties/projects/items/properties/found/properties/account/type",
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
                if (data34.baseBranch !== undefined) {
                  let data37 = data34.baseBranch;
                  if (typeof data37 === "string") {
                    if (func3(data37) > 255) {
                      const err93 = {
                        instancePath: instancePath + "/projects/" + i0 + "/found/baseBranch",
                        schemaPath: "urn:factory:tools:GitBranchName:1/maxLength",
                        keyword: "maxLength",
                        params: { limit: 255 },
                        message: "must NOT have more than 255 characters",
                      };
                      if (vErrors === null) {
                        vErrors = [err93];
                      } else {
                        vErrors.push(err93);
                      }
                      errors++;
                    }
                    if (!pattern36.test(data37)) {
                      const err94 = {
                        instancePath: instancePath + "/projects/" + i0 + "/found/baseBranch",
                        schemaPath: "urn:factory:tools:GitBranchName:1/pattern",
                        keyword: "pattern",
                        params: {
                          pattern:
                            "^(?!refs\\/)(?!.*\\.\\.)(?!.*\\.lock(?:\\/|$))[A-Za-z0-9_](?:[A-Za-z0-9._-]*[A-Za-z0-9_-])?(?:\\/[A-Za-z0-9_](?:[A-Za-z0-9._-]*[A-Za-z0-9_-])?)*$",
                        },
                        message:
                          'must match pattern "' +
                          "^(?!refs\\/)(?!.*\\.\\.)(?!.*\\.lock(?:\\/|$))[A-Za-z0-9_](?:[A-Za-z0-9._-]*[A-Za-z0-9_-])?(?:\\/[A-Za-z0-9_](?:[A-Za-z0-9._-]*[A-Za-z0-9_-])?)*$" +
                          '"',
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
                      instancePath: instancePath + "/projects/" + i0 + "/found/baseBranch",
                      schemaPath: "urn:factory:tools:GitBranchName:1/type",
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
                if (data34.team !== undefined) {
                  if (
                    !validate26(data34.team, {
                      instancePath: instancePath + "/projects/" + i0 + "/found/team",
                      parentData: data34,
                      parentDataProperty: "team",
                      rootData,
                      dynamicAnchors,
                    })
                  ) {
                    vErrors = vErrors === null ? validate26.errors : vErrors.concat(validate26.errors);
                    errors = vErrors.length;
                  }
                }
                if (data34.profile !== undefined) {
                  let data39 = data34.profile;
                  if (typeof data39 === "string") {
                    if (!pattern5.test(data39)) {
                      const err96 = {
                        instancePath: instancePath + "/projects/" + i0 + "/found/profile",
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
                      instancePath: instancePath + "/projects/" + i0 + "/found/profile",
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
                if (data34.model !== undefined) {
                  let data40 = data34.model;
                  if (typeof data40 === "string") {
                    if (!pattern5.test(data40)) {
                      const err98 = {
                        instancePath: instancePath + "/projects/" + i0 + "/found/model",
                        schemaPath: "urn:factory:common:Id:1/pattern",
                        keyword: "pattern",
                        params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                        message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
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
                      instancePath: instancePath + "/projects/" + i0 + "/found/model",
                      schemaPath: "urn:factory:common:Id:1/type",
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
                if (data34.effort !== undefined) {
                  let data41 = data34.effort;
                  if (typeof data41 === "string") {
                    if (!pattern5.test(data41)) {
                      const err100 = {
                        instancePath: instancePath + "/projects/" + i0 + "/found/effort",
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
                      instancePath: instancePath + "/projects/" + i0 + "/found/effort",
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
                if (data34.workType !== undefined) {
                  let data42 = data34.workType;
                  if (typeof data42 === "string") {
                    if (!pattern5.test(data42)) {
                      const err102 = {
                        instancePath: instancePath + "/projects/" + i0 + "/found/workType",
                        schemaPath: "urn:factory:common:Id:1/pattern",
                        keyword: "pattern",
                        params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                        message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                      };
                      if (vErrors === null) {
                        vErrors = [err102];
                      } else {
                        vErrors.push(err102);
                      }
                      errors++;
                    }
                  } else {
                    const err103 = {
                      instancePath: instancePath + "/projects/" + i0 + "/found/workType",
                      schemaPath: "urn:factory:common:Id:1/type",
                      keyword: "type",
                      params: { type: "string" },
                      message: "must be string",
                    };
                    if (vErrors === null) {
                      vErrors = [err103];
                    } else {
                      vErrors.push(err103);
                    }
                    errors++;
                  }
                }
                if (data34.allowedHosts !== undefined) {
                  let data43 = data34.allowedHosts;
                  if (Array.isArray(data43)) {
                    if (data43.length > 0) {
                      const err104 = {
                        instancePath: instancePath + "/projects/" + i0 + "/found/allowedHosts",
                        schemaPath: "#/properties/projects/items/properties/found/properties/allowedHosts/maxItems",
                        keyword: "maxItems",
                        params: { limit: 0 },
                        message: "must NOT have more than 0 items",
                      };
                      if (vErrors === null) {
                        vErrors = [err104];
                      } else {
                        vErrors.push(err104);
                      }
                      errors++;
                    }
                    const len4 = data43.length;
                    for (let i5 = 0; i5 < len4; i5++) {
                      if (typeof data43[i5] !== "string") {
                        const err105 = {
                          instancePath: instancePath + "/projects/" + i0 + "/found/allowedHosts/" + i5,
                          schemaPath: "#/properties/projects/items/properties/found/properties/allowedHosts/items/type",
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
                  } else {
                    const err106 = {
                      instancePath: instancePath + "/projects/" + i0 + "/found/allowedHosts",
                      schemaPath: "#/properties/projects/items/properties/found/properties/allowedHosts/type",
                      keyword: "type",
                      params: { type: "array" },
                      message: "must be array",
                    };
                    if (vErrors === null) {
                      vErrors = [err106];
                    } else {
                      vErrors.push(err106);
                    }
                    errors++;
                  }
                }
                if (data34.approvedHosts !== undefined) {
                  let data45 = data34.approvedHosts;
                  if (Array.isArray(data45)) {
                    if (data45.length > 12) {
                      const err107 = {
                        instancePath: instancePath + "/projects/" + i0 + "/found/approvedHosts",
                        schemaPath: "urn:factory:projects:ProjectNetworkHosts:1/maxItems",
                        keyword: "maxItems",
                        params: { limit: 12 },
                        message: "must NOT have more than 12 items",
                      };
                      if (vErrors === null) {
                        vErrors = [err107];
                      } else {
                        vErrors.push(err107);
                      }
                      errors++;
                    }
                    const len5 = data45.length;
                    for (let i6 = 0; i6 < len5; i6++) {
                      let data46 = data45[i6];
                      if (typeof data46 === "string") {
                        if (func3(data46) > 253) {
                          const err108 = {
                            instancePath: instancePath + "/projects/" + i0 + "/found/approvedHosts/" + i6,
                            schemaPath: "urn:factory:projects:ProjectNetworkHosts:1/items/maxLength",
                            keyword: "maxLength",
                            params: { limit: 253 },
                            message: "must NOT have more than 253 characters",
                          };
                          if (vErrors === null) {
                            vErrors = [err108];
                          } else {
                            vErrors.push(err108);
                          }
                          errors++;
                        }
                        if (!pattern43.test(data46)) {
                          const err109 = {
                            instancePath: instancePath + "/projects/" + i0 + "/found/approvedHosts/" + i6,
                            schemaPath: "urn:factory:projects:ProjectNetworkHosts:1/items/pattern",
                            keyword: "pattern",
                            params: {
                              pattern:
                                "^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$",
                            },
                            message:
                              'must match pattern "' +
                              "^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$" +
                              '"',
                          };
                          if (vErrors === null) {
                            vErrors = [err109];
                          } else {
                            vErrors.push(err109);
                          }
                          errors++;
                        }
                      } else {
                        const err110 = {
                          instancePath: instancePath + "/projects/" + i0 + "/found/approvedHosts/" + i6,
                          schemaPath: "urn:factory:projects:ProjectNetworkHosts:1/items/type",
                          keyword: "type",
                          params: { type: "string" },
                          message: "must be string",
                        };
                        if (vErrors === null) {
                          vErrors = [err110];
                        } else {
                          vErrors.push(err110);
                        }
                        errors++;
                      }
                    }
                    let i7 = data45.length;
                    let j1;
                    if (i7 > 1) {
                      const indices0 = {};
                      for (; i7--; ) {
                        let item0 = data45[i7];
                        if (typeof item0 !== "string") {
                          continue;
                        }
                        if (typeof indices0[item0] == "number") {
                          j1 = indices0[item0];
                          const err111 = {
                            instancePath: instancePath + "/projects/" + i0 + "/found/approvedHosts",
                            schemaPath: "urn:factory:projects:ProjectNetworkHosts:1/uniqueItems",
                            keyword: "uniqueItems",
                            params: { i: i7, j: j1 },
                            message: "must NOT have duplicate items (items ## " + j1 + " and " + i7 + " are identical)",
                          };
                          if (vErrors === null) {
                            vErrors = [err111];
                          } else {
                            vErrors.push(err111);
                          }
                          errors++;
                          break;
                        }
                        indices0[item0] = i7;
                      }
                    }
                  } else {
                    const err112 = {
                      instancePath: instancePath + "/projects/" + i0 + "/found/approvedHosts",
                      schemaPath: "urn:factory:projects:ProjectNetworkHosts:1/type",
                      keyword: "type",
                      params: { type: "array" },
                      message: "must be array",
                    };
                    if (vErrors === null) {
                      vErrors = [err112];
                    } else {
                      vErrors.push(err112);
                    }
                    errors++;
                  }
                }
                if (data34.packageHosts !== undefined) {
                  let data47 = data34.packageHosts;
                  if (Array.isArray(data47)) {
                    if (data47.length > 12) {
                      const err113 = {
                        instancePath: instancePath + "/projects/" + i0 + "/found/packageHosts",
                        schemaPath: "urn:factory:projects:ProjectNetworkHosts:1/maxItems",
                        keyword: "maxItems",
                        params: { limit: 12 },
                        message: "must NOT have more than 12 items",
                      };
                      if (vErrors === null) {
                        vErrors = [err113];
                      } else {
                        vErrors.push(err113);
                      }
                      errors++;
                    }
                    const len6 = data47.length;
                    for (let i8 = 0; i8 < len6; i8++) {
                      let data48 = data47[i8];
                      if (typeof data48 === "string") {
                        if (func3(data48) > 253) {
                          const err114 = {
                            instancePath: instancePath + "/projects/" + i0 + "/found/packageHosts/" + i8,
                            schemaPath: "urn:factory:projects:ProjectNetworkHosts:1/items/maxLength",
                            keyword: "maxLength",
                            params: { limit: 253 },
                            message: "must NOT have more than 253 characters",
                          };
                          if (vErrors === null) {
                            vErrors = [err114];
                          } else {
                            vErrors.push(err114);
                          }
                          errors++;
                        }
                        if (!pattern43.test(data48)) {
                          const err115 = {
                            instancePath: instancePath + "/projects/" + i0 + "/found/packageHosts/" + i8,
                            schemaPath: "urn:factory:projects:ProjectNetworkHosts:1/items/pattern",
                            keyword: "pattern",
                            params: {
                              pattern:
                                "^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$",
                            },
                            message:
                              'must match pattern "' +
                              "^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$" +
                              '"',
                          };
                          if (vErrors === null) {
                            vErrors = [err115];
                          } else {
                            vErrors.push(err115);
                          }
                          errors++;
                        }
                      } else {
                        const err116 = {
                          instancePath: instancePath + "/projects/" + i0 + "/found/packageHosts/" + i8,
                          schemaPath: "urn:factory:projects:ProjectNetworkHosts:1/items/type",
                          keyword: "type",
                          params: { type: "string" },
                          message: "must be string",
                        };
                        if (vErrors === null) {
                          vErrors = [err116];
                        } else {
                          vErrors.push(err116);
                        }
                        errors++;
                      }
                    }
                    let i9 = data47.length;
                    let j2;
                    if (i9 > 1) {
                      const indices1 = {};
                      for (; i9--; ) {
                        let item1 = data47[i9];
                        if (typeof item1 !== "string") {
                          continue;
                        }
                        if (typeof indices1[item1] == "number") {
                          j2 = indices1[item1];
                          const err117 = {
                            instancePath: instancePath + "/projects/" + i0 + "/found/packageHosts",
                            schemaPath: "urn:factory:projects:ProjectNetworkHosts:1/uniqueItems",
                            keyword: "uniqueItems",
                            params: { i: i9, j: j2 },
                            message: "must NOT have duplicate items (items ## " + j2 + " and " + i9 + " are identical)",
                          };
                          if (vErrors === null) {
                            vErrors = [err117];
                          } else {
                            vErrors.push(err117);
                          }
                          errors++;
                          break;
                        }
                        indices1[item1] = i9;
                      }
                    }
                  } else {
                    const err118 = {
                      instancePath: instancePath + "/projects/" + i0 + "/found/packageHosts",
                      schemaPath: "urn:factory:projects:ProjectNetworkHosts:1/type",
                      keyword: "type",
                      params: { type: "array" },
                      message: "must be array",
                    };
                    if (vErrors === null) {
                      vErrors = [err118];
                    } else {
                      vErrors.push(err118);
                    }
                    errors++;
                  }
                }
                if (data34.questionNotice !== undefined) {
                  if (typeof data34.questionNotice !== "string") {
                    const err119 = {
                      instancePath: instancePath + "/projects/" + i0 + "/found/questionNotice",
                      schemaPath: "#/properties/projects/items/properties/found/properties/questionNotice/type",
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
                if (data34.skippedPaths !== undefined) {
                  let data50 = data34.skippedPaths;
                  if (Array.isArray(data50)) {
                    const len7 = data50.length;
                    for (let i10 = 0; i10 < len7; i10++) {
                      let data51 = data50[i10];
                      if (typeof data51 === "string") {
                        if (func3(data51) > 1024) {
                          const err120 = {
                            instancePath: instancePath + "/projects/" + i0 + "/found/skippedPaths/" + i10,
                            schemaPath:
                              "#/properties/projects/items/properties/found/properties/skippedPaths/items/maxLength",
                            keyword: "maxLength",
                            params: { limit: 1024 },
                            message: "must NOT have more than 1024 characters",
                          };
                          if (vErrors === null) {
                            vErrors = [err120];
                          } else {
                            vErrors.push(err120);
                          }
                          errors++;
                        }
                        if (!pattern45.test(data51)) {
                          const err121 = {
                            instancePath: instancePath + "/projects/" + i0 + "/found/skippedPaths/" + i10,
                            schemaPath:
                              "#/properties/projects/items/properties/found/properties/skippedPaths/items/pattern",
                            keyword: "pattern",
                            params: { pattern: "^(?!\\s{1,1024}$)[^\\p{Cc}\\p{Cs}\\p{Zl}\\p{Zp}]{1,1024}$" },
                            message:
                              'must match pattern "' +
                              "^(?!\\s{1,1024}$)[^\\p{Cc}\\p{Cs}\\p{Zl}\\p{Zp}]{1,1024}$" +
                              '"',
                          };
                          if (vErrors === null) {
                            vErrors = [err121];
                          } else {
                            vErrors.push(err121);
                          }
                          errors++;
                        }
                      } else {
                        const err122 = {
                          instancePath: instancePath + "/projects/" + i0 + "/found/skippedPaths/" + i10,
                          schemaPath: "#/properties/projects/items/properties/found/properties/skippedPaths/items/type",
                          keyword: "type",
                          params: { type: "string" },
                          message: "must be string",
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
                      instancePath: instancePath + "/projects/" + i0 + "/found/skippedPaths",
                      schemaPath: "#/properties/projects/items/properties/found/properties/skippedPaths/type",
                      keyword: "type",
                      params: { type: "array" },
                      message: "must be array",
                    };
                    if (vErrors === null) {
                      vErrors = [err123];
                    } else {
                      vErrors.push(err123);
                    }
                    errors++;
                  }
                }
              } else {
                const err124 = {
                  instancePath: instancePath + "/projects/" + i0 + "/found",
                  schemaPath: "#/properties/projects/items/properties/found/type",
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
            if (data3.problem !== undefined) {
              let data52 = data3.problem;
              if (data52 && typeof data52 == "object" && !Array.isArray(data52)) {
                if (data52.step === undefined) {
                  const err125 = {
                    instancePath: instancePath + "/projects/" + i0 + "/problem",
                    schemaPath: "#/properties/projects/items/properties/problem/required",
                    keyword: "required",
                    params: { missingProperty: "step" },
                    message: "must have required property '" + "step" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err125];
                  } else {
                    vErrors.push(err125);
                  }
                  errors++;
                }
                if (data52.code === undefined) {
                  const err126 = {
                    instancePath: instancePath + "/projects/" + i0 + "/problem",
                    schemaPath: "#/properties/projects/items/properties/problem/required",
                    keyword: "required",
                    params: { missingProperty: "code" },
                    message: "must have required property '" + "code" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err126];
                  } else {
                    vErrors.push(err126);
                  }
                  errors++;
                }
                if (data52.step !== undefined) {
                  if (typeof data52.step !== "string") {
                    const err127 = {
                      instancePath: instancePath + "/projects/" + i0 + "/problem/step",
                      schemaPath: "#/properties/projects/items/properties/problem/properties/step/type",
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
                if (data52.code !== undefined) {
                  if (typeof data52.code !== "string") {
                    const err128 = {
                      instancePath: instancePath + "/projects/" + i0 + "/problem/code",
                      schemaPath: "urn:factory:projects:ProjectRequestProblemCode:1/type",
                      keyword: "type",
                      params: { type: "string" },
                      message: "must be string",
                    };
                    if (vErrors === null) {
                      vErrors = [err128];
                    } else {
                      vErrors.push(err128);
                    }
                    errors++;
                  }
                }
                if (data52.subject !== undefined) {
                  let data55 = data52.subject;
                  if (typeof data55 === "string") {
                    if (!pattern4.test(data55)) {
                      const err129 = {
                        instancePath: instancePath + "/projects/" + i0 + "/problem/subject",
                        schemaPath: "urn:factory:projects:ProjectName:1/pattern",
                        keyword: "pattern",
                        params: { pattern: "^[a-z][a-z0-9-]{0,63}$" },
                        message: 'must match pattern "' + "^[a-z][a-z0-9-]{0,63}$" + '"',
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
                      instancePath: instancePath + "/projects/" + i0 + "/problem/subject",
                      schemaPath: "urn:factory:projects:ProjectName:1/type",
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
                if (data52.ticket !== undefined) {
                  let data56 = data52.ticket;
                  if (typeof data56 === "string") {
                    if (!pattern47.test(data56)) {
                      const err131 = {
                        instancePath: instancePath + "/projects/" + i0 + "/problem/ticket",
                        schemaPath: "#/properties/projects/items/properties/problem/properties/ticket/pattern",
                        keyword: "pattern",
                        params: { pattern: "^[A-Z][A-Z0-9]{0,15}-[1-9][0-9]{0,9}$" },
                        message: 'must match pattern "' + "^[A-Z][A-Z0-9]{0,15}-[1-9][0-9]{0,9}$" + '"',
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
                      instancePath: instancePath + "/projects/" + i0 + "/problem/ticket",
                      schemaPath: "#/properties/projects/items/properties/problem/properties/ticket/type",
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
                if (data52.missingHosts !== undefined) {
                  let data57 = data52.missingHosts;
                  if (Array.isArray(data57)) {
                    if (data57.length > 12) {
                      const err133 = {
                        instancePath: instancePath + "/projects/" + i0 + "/problem/missingHosts",
                        schemaPath: "urn:factory:projects:ProjectNetworkHosts:1/maxItems",
                        keyword: "maxItems",
                        params: { limit: 12 },
                        message: "must NOT have more than 12 items",
                      };
                      if (vErrors === null) {
                        vErrors = [err133];
                      } else {
                        vErrors.push(err133);
                      }
                      errors++;
                    }
                    const len8 = data57.length;
                    for (let i11 = 0; i11 < len8; i11++) {
                      let data58 = data57[i11];
                      if (typeof data58 === "string") {
                        if (func3(data58) > 253) {
                          const err134 = {
                            instancePath: instancePath + "/projects/" + i0 + "/problem/missingHosts/" + i11,
                            schemaPath: "urn:factory:projects:ProjectNetworkHosts:1/items/maxLength",
                            keyword: "maxLength",
                            params: { limit: 253 },
                            message: "must NOT have more than 253 characters",
                          };
                          if (vErrors === null) {
                            vErrors = [err134];
                          } else {
                            vErrors.push(err134);
                          }
                          errors++;
                        }
                        if (!pattern43.test(data58)) {
                          const err135 = {
                            instancePath: instancePath + "/projects/" + i0 + "/problem/missingHosts/" + i11,
                            schemaPath: "urn:factory:projects:ProjectNetworkHosts:1/items/pattern",
                            keyword: "pattern",
                            params: {
                              pattern:
                                "^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$",
                            },
                            message:
                              'must match pattern "' +
                              "^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$" +
                              '"',
                          };
                          if (vErrors === null) {
                            vErrors = [err135];
                          } else {
                            vErrors.push(err135);
                          }
                          errors++;
                        }
                      } else {
                        const err136 = {
                          instancePath: instancePath + "/projects/" + i0 + "/problem/missingHosts/" + i11,
                          schemaPath: "urn:factory:projects:ProjectNetworkHosts:1/items/type",
                          keyword: "type",
                          params: { type: "string" },
                          message: "must be string",
                        };
                        if (vErrors === null) {
                          vErrors = [err136];
                        } else {
                          vErrors.push(err136);
                        }
                        errors++;
                      }
                    }
                    let i12 = data57.length;
                    let j3;
                    if (i12 > 1) {
                      const indices2 = {};
                      for (; i12--; ) {
                        let item2 = data57[i12];
                        if (typeof item2 !== "string") {
                          continue;
                        }
                        if (typeof indices2[item2] == "number") {
                          j3 = indices2[item2];
                          const err137 = {
                            instancePath: instancePath + "/projects/" + i0 + "/problem/missingHosts",
                            schemaPath: "urn:factory:projects:ProjectNetworkHosts:1/uniqueItems",
                            keyword: "uniqueItems",
                            params: { i: i12, j: j3 },
                            message:
                              "must NOT have duplicate items (items ## " + j3 + " and " + i12 + " are identical)",
                          };
                          if (vErrors === null) {
                            vErrors = [err137];
                          } else {
                            vErrors.push(err137);
                          }
                          errors++;
                          break;
                        }
                        indices2[item2] = i12;
                      }
                    }
                  } else {
                    const err138 = {
                      instancePath: instancePath + "/projects/" + i0 + "/problem/missingHosts",
                      schemaPath: "urn:factory:projects:ProjectNetworkHosts:1/type",
                      keyword: "type",
                      params: { type: "array" },
                      message: "must be array",
                    };
                    if (vErrors === null) {
                      vErrors = [err138];
                    } else {
                      vErrors.push(err138);
                    }
                    errors++;
                  }
                }
                if (data52.missingRoles !== undefined) {
                  let data59 = data52.missingRoles;
                  if (Array.isArray(data59)) {
                    if (data59.length > 32) {
                      const err139 = {
                        instancePath: instancePath + "/projects/" + i0 + "/problem/missingRoles",
                        schemaPath: "#/properties/projects/items/properties/problem/properties/missingRoles/maxItems",
                        keyword: "maxItems",
                        params: { limit: 32 },
                        message: "must NOT have more than 32 items",
                      };
                      if (vErrors === null) {
                        vErrors = [err139];
                      } else {
                        vErrors.push(err139);
                      }
                      errors++;
                    }
                    if (data59.length < 1) {
                      const err140 = {
                        instancePath: instancePath + "/projects/" + i0 + "/problem/missingRoles",
                        schemaPath: "#/properties/projects/items/properties/problem/properties/missingRoles/minItems",
                        keyword: "minItems",
                        params: { limit: 1 },
                        message: "must NOT have fewer than 1 items",
                      };
                      if (vErrors === null) {
                        vErrors = [err140];
                      } else {
                        vErrors.push(err140);
                      }
                      errors++;
                    }
                    const len9 = data59.length;
                    for (let i13 = 0; i13 < len9; i13++) {
                      let data60 = data59[i13];
                      if (typeof data60 === "string") {
                        if (!pattern5.test(data60)) {
                          const err141 = {
                            instancePath: instancePath + "/projects/" + i0 + "/problem/missingRoles/" + i13,
                            schemaPath: "urn:factory:common:Id:1/pattern",
                            keyword: "pattern",
                            params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                            message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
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
                          instancePath: instancePath + "/projects/" + i0 + "/problem/missingRoles/" + i13,
                          schemaPath: "urn:factory:common:Id:1/type",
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
                  } else {
                    const err143 = {
                      instancePath: instancePath + "/projects/" + i0 + "/problem/missingRoles",
                      schemaPath: "#/properties/projects/items/properties/problem/properties/missingRoles/type",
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
                if (data52.matches !== undefined) {
                  let data61 = data52.matches;
                  if (Array.isArray(data61)) {
                    const len10 = data61.length;
                    for (let i14 = 0; i14 < len10; i14++) {
                      if (
                        !validate26(data61[i14], {
                          instancePath: instancePath + "/projects/" + i0 + "/problem/matches/" + i14,
                          parentData: data61,
                          parentDataProperty: i14,
                          rootData,
                          dynamicAnchors,
                        })
                      ) {
                        vErrors = vErrors === null ? validate26.errors : vErrors.concat(validate26.errors);
                        errors = vErrors.length;
                      }
                    }
                  } else {
                    const err144 = {
                      instancePath: instancePath + "/projects/" + i0 + "/problem/matches",
                      schemaPath: "#/properties/projects/items/properties/problem/properties/matches/type",
                      keyword: "type",
                      params: { type: "array" },
                      message: "must be array",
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
                  instancePath: instancePath + "/projects/" + i0 + "/problem",
                  schemaPath: "#/properties/projects/items/properties/problem/type",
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
            }
            if (data3.network !== undefined) {
              let data63 = data3.network;
              if (data63 && typeof data63 == "object" && !Array.isArray(data63)) {
                if (data63.internet === undefined) {
                  const err146 = {
                    instancePath: instancePath + "/projects/" + i0 + "/network",
                    schemaPath: "#/properties/projects/items/properties/network/required",
                    keyword: "required",
                    params: { missingProperty: "internet" },
                    message: "must have required property '" + "internet" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err146];
                  } else {
                    vErrors.push(err146);
                  }
                  errors++;
                }
                if (data63.internet !== undefined) {
                  if (typeof data63.internet !== "string") {
                    const err147 = {
                      instancePath: instancePath + "/projects/" + i0 + "/network/internet",
                      schemaPath: "#/properties/projects/items/properties/network/properties/internet/type",
                      keyword: "type",
                      params: { type: "string" },
                      message: "must be string",
                    };
                    if (vErrors === null) {
                      vErrors = [err147];
                    } else {
                      vErrors.push(err147);
                    }
                    errors++;
                  }
                }
                if (data63.allowedHosts !== undefined) {
                  let data65 = data63.allowedHosts;
                  if (Array.isArray(data65)) {
                    const len11 = data65.length;
                    for (let i15 = 0; i15 < len11; i15++) {
                      let data66 = data65[i15];
                      if (typeof data66 === "string") {
                        if (func3(data66) > 253) {
                          const err148 = {
                            instancePath: instancePath + "/projects/" + i0 + "/network/allowedHosts/" + i15,
                            schemaPath:
                              "#/properties/projects/items/properties/network/properties/allowedHosts/items/maxLength",
                            keyword: "maxLength",
                            params: { limit: 253 },
                            message: "must NOT have more than 253 characters",
                          };
                          if (vErrors === null) {
                            vErrors = [err148];
                          } else {
                            vErrors.push(err148);
                          }
                          errors++;
                        }
                        if (!pattern43.test(data66)) {
                          const err149 = {
                            instancePath: instancePath + "/projects/" + i0 + "/network/allowedHosts/" + i15,
                            schemaPath:
                              "#/properties/projects/items/properties/network/properties/allowedHosts/items/pattern",
                            keyword: "pattern",
                            params: {
                              pattern:
                                "^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$",
                            },
                            message:
                              'must match pattern "' +
                              "^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$" +
                              '"',
                          };
                          if (vErrors === null) {
                            vErrors = [err149];
                          } else {
                            vErrors.push(err149);
                          }
                          errors++;
                        }
                      } else {
                        const err150 = {
                          instancePath: instancePath + "/projects/" + i0 + "/network/allowedHosts/" + i15,
                          schemaPath:
                            "#/properties/projects/items/properties/network/properties/allowedHosts/items/type",
                          keyword: "type",
                          params: { type: "string" },
                          message: "must be string",
                        };
                        if (vErrors === null) {
                          vErrors = [err150];
                        } else {
                          vErrors.push(err150);
                        }
                        errors++;
                      }
                    }
                    let i16 = data65.length;
                    let j4;
                    if (i16 > 1) {
                      const indices3 = {};
                      for (; i16--; ) {
                        let item3 = data65[i16];
                        if (typeof item3 !== "string") {
                          continue;
                        }
                        if (typeof indices3[item3] == "number") {
                          j4 = indices3[item3];
                          const err151 = {
                            instancePath: instancePath + "/projects/" + i0 + "/network/allowedHosts",
                            schemaPath:
                              "#/properties/projects/items/properties/network/properties/allowedHosts/uniqueItems",
                            keyword: "uniqueItems",
                            params: { i: i16, j: j4 },
                            message:
                              "must NOT have duplicate items (items ## " + j4 + " and " + i16 + " are identical)",
                          };
                          if (vErrors === null) {
                            vErrors = [err151];
                          } else {
                            vErrors.push(err151);
                          }
                          errors++;
                          break;
                        }
                        indices3[item3] = i16;
                      }
                    }
                  } else {
                    const err152 = {
                      instancePath: instancePath + "/projects/" + i0 + "/network/allowedHosts",
                      schemaPath: "#/properties/projects/items/properties/network/properties/allowedHosts/type",
                      keyword: "type",
                      params: { type: "array" },
                      message: "must be array",
                    };
                    if (vErrors === null) {
                      vErrors = [err152];
                    } else {
                      vErrors.push(err152);
                    }
                    errors++;
                  }
                }
              } else {
                const err153 = {
                  instancePath: instancePath + "/projects/" + i0 + "/network",
                  schemaPath: "#/properties/projects/items/properties/network/type",
                  keyword: "type",
                  params: { type: "object" },
                  message: "must be object",
                };
                if (vErrors === null) {
                  vErrors = [err153];
                } else {
                  vErrors.push(err153);
                }
                errors++;
              }
            }
            if (data3.settings !== undefined) {
              let data67 = data3.settings;
              if (data67 && typeof data67 == "object" && !Array.isArray(data67)) {
                if (data67.allowedTeamIds === undefined) {
                  const err154 = {
                    instancePath: instancePath + "/projects/" + i0 + "/settings",
                    schemaPath: "#/properties/projects/items/properties/settings/required",
                    keyword: "required",
                    params: { missingProperty: "allowedTeamIds" },
                    message: "must have required property '" + "allowedTeamIds" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err154];
                  } else {
                    vErrors.push(err154);
                  }
                  errors++;
                }
                if (data67.workType === undefined) {
                  const err155 = {
                    instancePath: instancePath + "/projects/" + i0 + "/settings",
                    schemaPath: "#/properties/projects/items/properties/settings/required",
                    keyword: "required",
                    params: { missingProperty: "workType" },
                    message: "must have required property '" + "workType" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err155];
                  } else {
                    vErrors.push(err155);
                  }
                  errors++;
                }
                if (data67.allowedTeamIds !== undefined) {
                  let data68 = data67.allowedTeamIds;
                  if (data68 && typeof data68 == "object" && !Array.isArray(data68)) {
                    if (data68.current === undefined) {
                      const err156 = {
                        instancePath: instancePath + "/projects/" + i0 + "/settings/allowedTeamIds",
                        schemaPath:
                          "#/properties/projects/items/properties/settings/properties/allowedTeamIds/required",
                        keyword: "required",
                        params: { missingProperty: "current" },
                        message: "must have required property '" + "current" + "'",
                      };
                      if (vErrors === null) {
                        vErrors = [err156];
                      } else {
                        vErrors.push(err156);
                      }
                      errors++;
                    }
                    if (data68.current !== undefined) {
                      let data69 = data68.current;
                      if (data69 && typeof data69 == "object" && !Array.isArray(data69)) {
                        if (data69.value === undefined) {
                          const err157 = {
                            instancePath: instancePath + "/projects/" + i0 + "/settings/allowedTeamIds/current",
                            schemaPath:
                              "#/properties/projects/items/properties/settings/properties/allowedTeamIds/properties/current/required",
                            keyword: "required",
                            params: { missingProperty: "value" },
                            message: "must have required property '" + "value" + "'",
                          };
                          if (vErrors === null) {
                            vErrors = [err157];
                          } else {
                            vErrors.push(err157);
                          }
                          errors++;
                        }
                        if (data69.source === undefined) {
                          const err158 = {
                            instancePath: instancePath + "/projects/" + i0 + "/settings/allowedTeamIds/current",
                            schemaPath:
                              "#/properties/projects/items/properties/settings/properties/allowedTeamIds/properties/current/required",
                            keyword: "required",
                            params: { missingProperty: "source" },
                            message: "must have required property '" + "source" + "'",
                          };
                          if (vErrors === null) {
                            vErrors = [err158];
                          } else {
                            vErrors.push(err158);
                          }
                          errors++;
                        }
                        if (data69.value !== undefined) {
                          let data70 = data69.value;
                          if (Array.isArray(data70)) {
                            if (data70.length < 1) {
                              const err159 = {
                                instancePath:
                                  instancePath + "/projects/" + i0 + "/settings/allowedTeamIds/current/value",
                                schemaPath:
                                  "#/properties/projects/items/properties/settings/properties/allowedTeamIds/properties/current/properties/value/minItems",
                                keyword: "minItems",
                                params: { limit: 1 },
                                message: "must NOT have fewer than 1 items",
                              };
                              if (vErrors === null) {
                                vErrors = [err159];
                              } else {
                                vErrors.push(err159);
                              }
                              errors++;
                            }
                            const len12 = data70.length;
                            for (let i17 = 0; i17 < len12; i17++) {
                              let data71 = data70[i17];
                              if (typeof data71 === "string") {
                                if (!pattern5.test(data71)) {
                                  const err160 = {
                                    instancePath:
                                      instancePath +
                                      "/projects/" +
                                      i0 +
                                      "/settings/allowedTeamIds/current/value/" +
                                      i17,
                                    schemaPath: "urn:factory:common:Id:1/pattern",
                                    keyword: "pattern",
                                    params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                                    message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                                  };
                                  if (vErrors === null) {
                                    vErrors = [err160];
                                  } else {
                                    vErrors.push(err160);
                                  }
                                  errors++;
                                }
                              } else {
                                const err161 = {
                                  instancePath:
                                    instancePath + "/projects/" + i0 + "/settings/allowedTeamIds/current/value/" + i17,
                                  schemaPath: "urn:factory:common:Id:1/type",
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
                            }
                          } else {
                            const err162 = {
                              instancePath: instancePath + "/projects/" + i0 + "/settings/allowedTeamIds/current/value",
                              schemaPath:
                                "#/properties/projects/items/properties/settings/properties/allowedTeamIds/properties/current/properties/value/type",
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
                        if (data69.source !== undefined) {
                          if (typeof data69.source !== "string") {
                            const err163 = {
                              instancePath:
                                instancePath + "/projects/" + i0 + "/settings/allowedTeamIds/current/source",
                              schemaPath:
                                "#/properties/projects/items/properties/settings/properties/allowedTeamIds/properties/current/properties/source/type",
                              keyword: "type",
                              params: { type: "string" },
                              message: "must be string",
                            };
                            if (vErrors === null) {
                              vErrors = [err163];
                            } else {
                              vErrors.push(err163);
                            }
                            errors++;
                          }
                        }
                      } else {
                        const err164 = {
                          instancePath: instancePath + "/projects/" + i0 + "/settings/allowedTeamIds/current",
                          schemaPath:
                            "#/properties/projects/items/properties/settings/properties/allowedTeamIds/properties/current/type",
                          keyword: "type",
                          params: { type: "object" },
                          message: "must be object",
                        };
                        if (vErrors === null) {
                          vErrors = [err164];
                        } else {
                          vErrors.push(err164);
                        }
                        errors++;
                      }
                    }
                    if (data68.next !== undefined) {
                      let data73 = data68.next;
                      if (Array.isArray(data73)) {
                        if (data73.length < 1) {
                          const err165 = {
                            instancePath: instancePath + "/projects/" + i0 + "/settings/allowedTeamIds/next",
                            schemaPath:
                              "#/properties/projects/items/properties/settings/properties/allowedTeamIds/properties/next/minItems",
                            keyword: "minItems",
                            params: { limit: 1 },
                            message: "must NOT have fewer than 1 items",
                          };
                          if (vErrors === null) {
                            vErrors = [err165];
                          } else {
                            vErrors.push(err165);
                          }
                          errors++;
                        }
                        const len13 = data73.length;
                        for (let i18 = 0; i18 < len13; i18++) {
                          let data74 = data73[i18];
                          if (typeof data74 === "string") {
                            if (!pattern5.test(data74)) {
                              const err166 = {
                                instancePath: instancePath + "/projects/" + i0 + "/settings/allowedTeamIds/next/" + i18,
                                schemaPath: "urn:factory:common:Id:1/pattern",
                                keyword: "pattern",
                                params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                                message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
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
                              instancePath: instancePath + "/projects/" + i0 + "/settings/allowedTeamIds/next/" + i18,
                              schemaPath: "urn:factory:common:Id:1/type",
                              keyword: "type",
                              params: { type: "string" },
                              message: "must be string",
                            };
                            if (vErrors === null) {
                              vErrors = [err167];
                            } else {
                              vErrors.push(err167);
                            }
                            errors++;
                          }
                        }
                      } else {
                        const err168 = {
                          instancePath: instancePath + "/projects/" + i0 + "/settings/allowedTeamIds/next",
                          schemaPath:
                            "#/properties/projects/items/properties/settings/properties/allowedTeamIds/properties/next/type",
                          keyword: "type",
                          params: { type: "array" },
                          message: "must be array",
                        };
                        if (vErrors === null) {
                          vErrors = [err168];
                        } else {
                          vErrors.push(err168);
                        }
                        errors++;
                      }
                    }
                  } else {
                    const err169 = {
                      instancePath: instancePath + "/projects/" + i0 + "/settings/allowedTeamIds",
                      schemaPath: "#/properties/projects/items/properties/settings/properties/allowedTeamIds/type",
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
                if (data67.teams !== undefined) {
                  let data75 = data67.teams;
                  if (data75 && typeof data75 == "object" && !Array.isArray(data75)) {
                    if (data75.current === undefined) {
                      const err170 = {
                        instancePath: instancePath + "/projects/" + i0 + "/settings/teams",
                        schemaPath: "#/properties/projects/items/properties/settings/properties/teams/required",
                        keyword: "required",
                        params: { missingProperty: "current" },
                        message: "must have required property '" + "current" + "'",
                      };
                      if (vErrors === null) {
                        vErrors = [err170];
                      } else {
                        vErrors.push(err170);
                      }
                      errors++;
                    }
                    if (data75.current !== undefined) {
                      let data76 = data75.current;
                      if (Array.isArray(data76)) {
                        if (data76.length < 1) {
                          const err171 = {
                            instancePath: instancePath + "/projects/" + i0 + "/settings/teams/current",
                            schemaPath:
                              "#/properties/projects/items/properties/settings/properties/teams/properties/current/minItems",
                            keyword: "minItems",
                            params: { limit: 1 },
                            message: "must NOT have fewer than 1 items",
                          };
                          if (vErrors === null) {
                            vErrors = [err171];
                          } else {
                            vErrors.push(err171);
                          }
                          errors++;
                        }
                        const len14 = data76.length;
                        for (let i19 = 0; i19 < len14; i19++) {
                          let data77 = data76[i19];
                          if (data77 && typeof data77 == "object" && !Array.isArray(data77)) {
                            if (data77.id === undefined) {
                              const err172 = {
                                instancePath: instancePath + "/projects/" + i0 + "/settings/teams/current/" + i19,
                                schemaPath:
                                  "#/properties/projects/items/properties/settings/properties/teams/properties/current/items/required",
                                keyword: "required",
                                params: { missingProperty: "id" },
                                message: "must have required property '" + "id" + "'",
                              };
                              if (vErrors === null) {
                                vErrors = [err172];
                              } else {
                                vErrors.push(err172);
                              }
                              errors++;
                            }
                            if (data77.id !== undefined) {
                              let data78 = data77.id;
                              if (typeof data78 === "string") {
                                if (!pattern5.test(data78)) {
                                  const err173 = {
                                    instancePath:
                                      instancePath + "/projects/" + i0 + "/settings/teams/current/" + i19 + "/id",
                                    schemaPath: "urn:factory:common:Id:1/pattern",
                                    keyword: "pattern",
                                    params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                                    message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                                  };
                                  if (vErrors === null) {
                                    vErrors = [err173];
                                  } else {
                                    vErrors.push(err173);
                                  }
                                  errors++;
                                }
                              } else {
                                const err174 = {
                                  instancePath:
                                    instancePath + "/projects/" + i0 + "/settings/teams/current/" + i19 + "/id",
                                  schemaPath: "urn:factory:common:Id:1/type",
                                  keyword: "type",
                                  params: { type: "string" },
                                  message: "must be string",
                                };
                                if (vErrors === null) {
                                  vErrors = [err174];
                                } else {
                                  vErrors.push(err174);
                                }
                                errors++;
                              }
                            }
                            if (data77.name !== undefined) {
                              let data79 = data77.name;
                              if (typeof data79 === "string") {
                                if (func3(data79) > 100) {
                                  const err175 = {
                                    instancePath:
                                      instancePath + "/projects/" + i0 + "/settings/teams/current/" + i19 + "/name",
                                    schemaPath: "urn:factory:projects:ProjectTeamName:1/maxLength",
                                    keyword: "maxLength",
                                    params: { limit: 100 },
                                    message: "must NOT have more than 100 characters",
                                  };
                                  if (vErrors === null) {
                                    vErrors = [err175];
                                  } else {
                                    vErrors.push(err175);
                                  }
                                  errors++;
                                }
                                if (func3(data79) < 1) {
                                  const err176 = {
                                    instancePath:
                                      instancePath + "/projects/" + i0 + "/settings/teams/current/" + i19 + "/name",
                                    schemaPath: "urn:factory:projects:ProjectTeamName:1/minLength",
                                    keyword: "minLength",
                                    params: { limit: 1 },
                                    message: "must NOT have fewer than 1 characters",
                                  };
                                  if (vErrors === null) {
                                    vErrors = [err176];
                                  } else {
                                    vErrors.push(err176);
                                  }
                                  errors++;
                                }
                                if (!pattern8.test(data79)) {
                                  const err177 = {
                                    instancePath:
                                      instancePath + "/projects/" + i0 + "/settings/teams/current/" + i19 + "/name",
                                    schemaPath: "urn:factory:projects:ProjectTeamName:1/pattern",
                                    keyword: "pattern",
                                    params: {
                                      pattern:
                                        "^[^\\s\\p{Cc}\\p{Cs}](?:[^\\p{Cc}\\p{Cs}\\p{Zl}\\p{Zp}]{0,98}[^\\s\\p{Cc}\\p{Cs}])?$",
                                    },
                                    message:
                                      'must match pattern "' +
                                      "^[^\\s\\p{Cc}\\p{Cs}](?:[^\\p{Cc}\\p{Cs}\\p{Zl}\\p{Zp}]{0,98}[^\\s\\p{Cc}\\p{Cs}])?$" +
                                      '"',
                                  };
                                  if (vErrors === null) {
                                    vErrors = [err177];
                                  } else {
                                    vErrors.push(err177);
                                  }
                                  errors++;
                                }
                              } else {
                                const err178 = {
                                  instancePath:
                                    instancePath + "/projects/" + i0 + "/settings/teams/current/" + i19 + "/name",
                                  schemaPath: "urn:factory:projects:ProjectTeamName:1/type",
                                  keyword: "type",
                                  params: { type: "string" },
                                  message: "must be string",
                                };
                                if (vErrors === null) {
                                  vErrors = [err178];
                                } else {
                                  vErrors.push(err178);
                                }
                                errors++;
                              }
                            }
                          } else {
                            const err179 = {
                              instancePath: instancePath + "/projects/" + i0 + "/settings/teams/current/" + i19,
                              schemaPath:
                                "#/properties/projects/items/properties/settings/properties/teams/properties/current/items/type",
                              keyword: "type",
                              params: { type: "object" },
                              message: "must be object",
                            };
                            if (vErrors === null) {
                              vErrors = [err179];
                            } else {
                              vErrors.push(err179);
                            }
                            errors++;
                          }
                        }
                      } else {
                        const err180 = {
                          instancePath: instancePath + "/projects/" + i0 + "/settings/teams/current",
                          schemaPath:
                            "#/properties/projects/items/properties/settings/properties/teams/properties/current/type",
                          keyword: "type",
                          params: { type: "array" },
                          message: "must be array",
                        };
                        if (vErrors === null) {
                          vErrors = [err180];
                        } else {
                          vErrors.push(err180);
                        }
                        errors++;
                      }
                    }
                    if (data75.next !== undefined) {
                      let data80 = data75.next;
                      if (Array.isArray(data80)) {
                        if (data80.length < 1) {
                          const err181 = {
                            instancePath: instancePath + "/projects/" + i0 + "/settings/teams/next",
                            schemaPath:
                              "#/properties/projects/items/properties/settings/properties/teams/properties/next/minItems",
                            keyword: "minItems",
                            params: { limit: 1 },
                            message: "must NOT have fewer than 1 items",
                          };
                          if (vErrors === null) {
                            vErrors = [err181];
                          } else {
                            vErrors.push(err181);
                          }
                          errors++;
                        }
                        const len15 = data80.length;
                        for (let i20 = 0; i20 < len15; i20++) {
                          let data81 = data80[i20];
                          if (data81 && typeof data81 == "object" && !Array.isArray(data81)) {
                            if (data81.id === undefined) {
                              const err182 = {
                                instancePath: instancePath + "/projects/" + i0 + "/settings/teams/next/" + i20,
                                schemaPath:
                                  "#/properties/projects/items/properties/settings/properties/teams/properties/next/items/required",
                                keyword: "required",
                                params: { missingProperty: "id" },
                                message: "must have required property '" + "id" + "'",
                              };
                              if (vErrors === null) {
                                vErrors = [err182];
                              } else {
                                vErrors.push(err182);
                              }
                              errors++;
                            }
                            if (data81.id !== undefined) {
                              let data82 = data81.id;
                              if (typeof data82 === "string") {
                                if (!pattern5.test(data82)) {
                                  const err183 = {
                                    instancePath:
                                      instancePath + "/projects/" + i0 + "/settings/teams/next/" + i20 + "/id",
                                    schemaPath: "urn:factory:common:Id:1/pattern",
                                    keyword: "pattern",
                                    params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                                    message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                                  };
                                  if (vErrors === null) {
                                    vErrors = [err183];
                                  } else {
                                    vErrors.push(err183);
                                  }
                                  errors++;
                                }
                              } else {
                                const err184 = {
                                  instancePath:
                                    instancePath + "/projects/" + i0 + "/settings/teams/next/" + i20 + "/id",
                                  schemaPath: "urn:factory:common:Id:1/type",
                                  keyword: "type",
                                  params: { type: "string" },
                                  message: "must be string",
                                };
                                if (vErrors === null) {
                                  vErrors = [err184];
                                } else {
                                  vErrors.push(err184);
                                }
                                errors++;
                              }
                            }
                            if (data81.name !== undefined) {
                              let data83 = data81.name;
                              if (typeof data83 === "string") {
                                if (func3(data83) > 100) {
                                  const err185 = {
                                    instancePath:
                                      instancePath + "/projects/" + i0 + "/settings/teams/next/" + i20 + "/name",
                                    schemaPath: "urn:factory:projects:ProjectTeamName:1/maxLength",
                                    keyword: "maxLength",
                                    params: { limit: 100 },
                                    message: "must NOT have more than 100 characters",
                                  };
                                  if (vErrors === null) {
                                    vErrors = [err185];
                                  } else {
                                    vErrors.push(err185);
                                  }
                                  errors++;
                                }
                                if (func3(data83) < 1) {
                                  const err186 = {
                                    instancePath:
                                      instancePath + "/projects/" + i0 + "/settings/teams/next/" + i20 + "/name",
                                    schemaPath: "urn:factory:projects:ProjectTeamName:1/minLength",
                                    keyword: "minLength",
                                    params: { limit: 1 },
                                    message: "must NOT have fewer than 1 characters",
                                  };
                                  if (vErrors === null) {
                                    vErrors = [err186];
                                  } else {
                                    vErrors.push(err186);
                                  }
                                  errors++;
                                }
                                if (!pattern8.test(data83)) {
                                  const err187 = {
                                    instancePath:
                                      instancePath + "/projects/" + i0 + "/settings/teams/next/" + i20 + "/name",
                                    schemaPath: "urn:factory:projects:ProjectTeamName:1/pattern",
                                    keyword: "pattern",
                                    params: {
                                      pattern:
                                        "^[^\\s\\p{Cc}\\p{Cs}](?:[^\\p{Cc}\\p{Cs}\\p{Zl}\\p{Zp}]{0,98}[^\\s\\p{Cc}\\p{Cs}])?$",
                                    },
                                    message:
                                      'must match pattern "' +
                                      "^[^\\s\\p{Cc}\\p{Cs}](?:[^\\p{Cc}\\p{Cs}\\p{Zl}\\p{Zp}]{0,98}[^\\s\\p{Cc}\\p{Cs}])?$" +
                                      '"',
                                  };
                                  if (vErrors === null) {
                                    vErrors = [err187];
                                  } else {
                                    vErrors.push(err187);
                                  }
                                  errors++;
                                }
                              } else {
                                const err188 = {
                                  instancePath:
                                    instancePath + "/projects/" + i0 + "/settings/teams/next/" + i20 + "/name",
                                  schemaPath: "urn:factory:projects:ProjectTeamName:1/type",
                                  keyword: "type",
                                  params: { type: "string" },
                                  message: "must be string",
                                };
                                if (vErrors === null) {
                                  vErrors = [err188];
                                } else {
                                  vErrors.push(err188);
                                }
                                errors++;
                              }
                            }
                          } else {
                            const err189 = {
                              instancePath: instancePath + "/projects/" + i0 + "/settings/teams/next/" + i20,
                              schemaPath:
                                "#/properties/projects/items/properties/settings/properties/teams/properties/next/items/type",
                              keyword: "type",
                              params: { type: "object" },
                              message: "must be object",
                            };
                            if (vErrors === null) {
                              vErrors = [err189];
                            } else {
                              vErrors.push(err189);
                            }
                            errors++;
                          }
                        }
                      } else {
                        const err190 = {
                          instancePath: instancePath + "/projects/" + i0 + "/settings/teams/next",
                          schemaPath:
                            "#/properties/projects/items/properties/settings/properties/teams/properties/next/type",
                          keyword: "type",
                          params: { type: "array" },
                          message: "must be array",
                        };
                        if (vErrors === null) {
                          vErrors = [err190];
                        } else {
                          vErrors.push(err190);
                        }
                        errors++;
                      }
                    }
                    if (data75.notice !== undefined) {
                      if (typeof data75.notice !== "string") {
                        const err191 = {
                          instancePath: instancePath + "/projects/" + i0 + "/settings/teams/notice",
                          schemaPath:
                            "#/properties/projects/items/properties/settings/properties/teams/properties/notice/type",
                          keyword: "type",
                          params: { type: "string" },
                          message: "must be string",
                        };
                        if (vErrors === null) {
                          vErrors = [err191];
                        } else {
                          vErrors.push(err191);
                        }
                        errors++;
                      }
                    }
                  } else {
                    const err192 = {
                      instancePath: instancePath + "/projects/" + i0 + "/settings/teams",
                      schemaPath: "#/properties/projects/items/properties/settings/properties/teams/type",
                      keyword: "type",
                      params: { type: "object" },
                      message: "must be object",
                    };
                    if (vErrors === null) {
                      vErrors = [err192];
                    } else {
                      vErrors.push(err192);
                    }
                    errors++;
                  }
                }
                if (data67.workType !== undefined) {
                  let data85 = data67.workType;
                  if (data85 && typeof data85 == "object" && !Array.isArray(data85)) {
                    if (data85.current === undefined) {
                      const err193 = {
                        instancePath: instancePath + "/projects/" + i0 + "/settings/workType",
                        schemaPath: "#/properties/projects/items/properties/settings/properties/workType/required",
                        keyword: "required",
                        params: { missingProperty: "current" },
                        message: "must have required property '" + "current" + "'",
                      };
                      if (vErrors === null) {
                        vErrors = [err193];
                      } else {
                        vErrors.push(err193);
                      }
                      errors++;
                    }
                    if (data85.current !== undefined) {
                      let data86 = data85.current;
                      if (data86 && typeof data86 == "object" && !Array.isArray(data86)) {
                        if (data86.value === undefined) {
                          const err194 = {
                            instancePath: instancePath + "/projects/" + i0 + "/settings/workType/current",
                            schemaPath:
                              "#/properties/projects/items/properties/settings/properties/workType/properties/current/required",
                            keyword: "required",
                            params: { missingProperty: "value" },
                            message: "must have required property '" + "value" + "'",
                          };
                          if (vErrors === null) {
                            vErrors = [err194];
                          } else {
                            vErrors.push(err194);
                          }
                          errors++;
                        }
                        if (data86.source === undefined) {
                          const err195 = {
                            instancePath: instancePath + "/projects/" + i0 + "/settings/workType/current",
                            schemaPath:
                              "#/properties/projects/items/properties/settings/properties/workType/properties/current/required",
                            keyword: "required",
                            params: { missingProperty: "source" },
                            message: "must have required property '" + "source" + "'",
                          };
                          if (vErrors === null) {
                            vErrors = [err195];
                          } else {
                            vErrors.push(err195);
                          }
                          errors++;
                        }
                        if (data86.value !== undefined) {
                          let data87 = data86.value;
                          if (typeof data87 === "string") {
                            if (!pattern5.test(data87)) {
                              const err196 = {
                                instancePath: instancePath + "/projects/" + i0 + "/settings/workType/current/value",
                                schemaPath: "urn:factory:common:Id:1/pattern",
                                keyword: "pattern",
                                params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                                message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                              };
                              if (vErrors === null) {
                                vErrors = [err196];
                              } else {
                                vErrors.push(err196);
                              }
                              errors++;
                            }
                          } else {
                            const err197 = {
                              instancePath: instancePath + "/projects/" + i0 + "/settings/workType/current/value",
                              schemaPath: "urn:factory:common:Id:1/type",
                              keyword: "type",
                              params: { type: "string" },
                              message: "must be string",
                            };
                            if (vErrors === null) {
                              vErrors = [err197];
                            } else {
                              vErrors.push(err197);
                            }
                            errors++;
                          }
                        }
                        if (data86.source !== undefined) {
                          if (typeof data86.source !== "string") {
                            const err198 = {
                              instancePath: instancePath + "/projects/" + i0 + "/settings/workType/current/source",
                              schemaPath:
                                "#/properties/projects/items/properties/settings/properties/workType/properties/current/properties/source/type",
                              keyword: "type",
                              params: { type: "string" },
                              message: "must be string",
                            };
                            if (vErrors === null) {
                              vErrors = [err198];
                            } else {
                              vErrors.push(err198);
                            }
                            errors++;
                          }
                        }
                      } else {
                        const err199 = {
                          instancePath: instancePath + "/projects/" + i0 + "/settings/workType/current",
                          schemaPath:
                            "#/properties/projects/items/properties/settings/properties/workType/properties/current/type",
                          keyword: "type",
                          params: { type: "object" },
                          message: "must be object",
                        };
                        if (vErrors === null) {
                          vErrors = [err199];
                        } else {
                          vErrors.push(err199);
                        }
                        errors++;
                      }
                    }
                    if (data85.next !== undefined) {
                      let data89 = data85.next;
                      if (typeof data89 === "string") {
                        if (!pattern5.test(data89)) {
                          const err200 = {
                            instancePath: instancePath + "/projects/" + i0 + "/settings/workType/next",
                            schemaPath: "urn:factory:common:Id:1/pattern",
                            keyword: "pattern",
                            params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                            message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                          };
                          if (vErrors === null) {
                            vErrors = [err200];
                          } else {
                            vErrors.push(err200);
                          }
                          errors++;
                        }
                      } else {
                        const err201 = {
                          instancePath: instancePath + "/projects/" + i0 + "/settings/workType/next",
                          schemaPath: "urn:factory:common:Id:1/type",
                          keyword: "type",
                          params: { type: "string" },
                          message: "must be string",
                        };
                        if (vErrors === null) {
                          vErrors = [err201];
                        } else {
                          vErrors.push(err201);
                        }
                        errors++;
                      }
                    }
                  } else {
                    const err202 = {
                      instancePath: instancePath + "/projects/" + i0 + "/settings/workType",
                      schemaPath: "#/properties/projects/items/properties/settings/properties/workType/type",
                      keyword: "type",
                      params: { type: "object" },
                      message: "must be object",
                    };
                    if (vErrors === null) {
                      vErrors = [err202];
                    } else {
                      vErrors.push(err202);
                    }
                    errors++;
                  }
                }
              } else {
                const err203 = {
                  instancePath: instancePath + "/projects/" + i0 + "/settings",
                  schemaPath: "#/properties/projects/items/properties/settings/type",
                  keyword: "type",
                  params: { type: "object" },
                  message: "must be object",
                };
                if (vErrors === null) {
                  vErrors = [err203];
                } else {
                  vErrors.push(err203);
                }
                errors++;
              }
            }
            if (data3.environment !== undefined) {
              if (typeof data3.environment !== "string") {
                const err204 = {
                  instancePath: instancePath + "/projects/" + i0 + "/environment",
                  schemaPath: "#/properties/projects/items/properties/environment/type",
                  keyword: "type",
                  params: { type: "string" },
                  message: "must be string",
                };
                if (vErrors === null) {
                  vErrors = [err204];
                } else {
                  vErrors.push(err204);
                }
                errors++;
              }
            }
            if (data3.place !== undefined) {
              let data91 = data3.place;
              if (data91 && typeof data91 == "object" && !Array.isArray(data91)) {
                if (data91.current === undefined) {
                  const err205 = {
                    instancePath: instancePath + "/projects/" + i0 + "/place",
                    schemaPath: "#/properties/projects/items/properties/place/required",
                    keyword: "required",
                    params: { missingProperty: "current" },
                    message: "must have required property '" + "current" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err205];
                  } else {
                    vErrors.push(err205);
                  }
                  errors++;
                }
                if (data91.source === undefined) {
                  const err206 = {
                    instancePath: instancePath + "/projects/" + i0 + "/place",
                    schemaPath: "#/properties/projects/items/properties/place/required",
                    keyword: "required",
                    params: { missingProperty: "source" },
                    message: "must have required property '" + "source" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err206];
                  } else {
                    vErrors.push(err206);
                  }
                  errors++;
                }
                if (data91.current !== undefined) {
                  if (typeof data91.current !== "string") {
                    const err207 = {
                      instancePath: instancePath + "/projects/" + i0 + "/place/current",
                      schemaPath: "#/properties/projects/items/properties/place/properties/current/type",
                      keyword: "type",
                      params: { type: "string" },
                      message: "must be string",
                    };
                    if (vErrors === null) {
                      vErrors = [err207];
                    } else {
                      vErrors.push(err207);
                    }
                    errors++;
                  }
                }
                if (data91.source !== undefined) {
                  if (typeof data91.source !== "string") {
                    const err208 = {
                      instancePath: instancePath + "/projects/" + i0 + "/place/source",
                      schemaPath: "#/properties/projects/items/properties/place/properties/source/type",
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
                if (data91.file !== undefined) {
                  if (typeof data91.file !== "string") {
                    const err209 = {
                      instancePath: instancePath + "/projects/" + i0 + "/place/file",
                      schemaPath: "#/properties/projects/items/properties/place/properties/file/type",
                      keyword: "type",
                      params: { type: "string" },
                      message: "must be string",
                    };
                    if (vErrors === null) {
                      vErrors = [err209];
                    } else {
                      vErrors.push(err209);
                    }
                    errors++;
                  }
                }
                if (data91.readable !== undefined) {
                  let data95 = data91.readable;
                  if (Array.isArray(data95)) {
                    const len16 = data95.length;
                    for (let i21 = 0; i21 < len16; i21++) {
                      if (typeof data95[i21] !== "string") {
                        const err210 = {
                          instancePath: instancePath + "/projects/" + i0 + "/place/readable/" + i21,
                          schemaPath: "#/properties/projects/items/properties/place/properties/readable/items/type",
                          keyword: "type",
                          params: { type: "string" },
                          message: "must be string",
                        };
                        if (vErrors === null) {
                          vErrors = [err210];
                        } else {
                          vErrors.push(err210);
                        }
                        errors++;
                      }
                    }
                  } else {
                    const err211 = {
                      instancePath: instancePath + "/projects/" + i0 + "/place/readable",
                      schemaPath: "#/properties/projects/items/properties/place/properties/readable/type",
                      keyword: "type",
                      params: { type: "array" },
                      message: "must be array",
                    };
                    if (vErrors === null) {
                      vErrors = [err211];
                    } else {
                      vErrors.push(err211);
                    }
                    errors++;
                  }
                }
                if (data91.commands !== undefined) {
                  let data97 = data91.commands;
                  if (data97 && typeof data97 == "object" && !Array.isArray(data97)) {
                    if (data97.install !== undefined) {
                      if (typeof data97.install !== "string") {
                        const err212 = {
                          instancePath: instancePath + "/projects/" + i0 + "/place/commands/install",
                          schemaPath:
                            "#/properties/projects/items/properties/place/properties/commands/properties/install/type",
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
                    if (data97.build !== undefined) {
                      if (typeof data97.build !== "string") {
                        const err213 = {
                          instancePath: instancePath + "/projects/" + i0 + "/place/commands/build",
                          schemaPath:
                            "#/properties/projects/items/properties/place/properties/commands/properties/build/type",
                          keyword: "type",
                          params: { type: "string" },
                          message: "must be string",
                        };
                        if (vErrors === null) {
                          vErrors = [err213];
                        } else {
                          vErrors.push(err213);
                        }
                        errors++;
                      }
                    }
                    if (data97.test !== undefined) {
                      if (typeof data97.test !== "string") {
                        const err214 = {
                          instancePath: instancePath + "/projects/" + i0 + "/place/commands/test",
                          schemaPath:
                            "#/properties/projects/items/properties/place/properties/commands/properties/test/type",
                          keyword: "type",
                          params: { type: "string" },
                          message: "must be string",
                        };
                        if (vErrors === null) {
                          vErrors = [err214];
                        } else {
                          vErrors.push(err214);
                        }
                        errors++;
                      }
                    }
                  } else {
                    const err215 = {
                      instancePath: instancePath + "/projects/" + i0 + "/place/commands",
                      schemaPath: "#/properties/projects/items/properties/place/properties/commands/type",
                      keyword: "type",
                      params: { type: "object" },
                      message: "must be object",
                    };
                    if (vErrors === null) {
                      vErrors = [err215];
                    } else {
                      vErrors.push(err215);
                    }
                    errors++;
                  }
                }
              } else {
                const err216 = {
                  instancePath: instancePath + "/projects/" + i0 + "/place",
                  schemaPath: "#/properties/projects/items/properties/place/type",
                  keyword: "type",
                  params: { type: "object" },
                  message: "must be object",
                };
                if (vErrors === null) {
                  vErrors = [err216];
                } else {
                  vErrors.push(err216);
                }
                errors++;
              }
            }
            if (data3.environmentBuild !== undefined) {
              if (
                !validate23(data3.environmentBuild, {
                  instancePath: instancePath + "/projects/" + i0 + "/environmentBuild",
                  parentData: data3,
                  parentDataProperty: "environmentBuild",
                  rootData,
                  dynamicAnchors,
                })
              ) {
                vErrors = vErrors === null ? validate23.errors : vErrors.concat(validate23.errors);
                errors = vErrors.length;
              }
            }
            if (data3.proposedDevcontainer !== undefined) {
              if (typeof data3.proposedDevcontainer !== "string") {
                const err217 = {
                  instancePath: instancePath + "/projects/" + i0 + "/proposedDevcontainer",
                  schemaPath: "#/properties/projects/items/properties/proposedDevcontainer/type",
                  keyword: "type",
                  params: { type: "string" },
                  message: "must be string",
                };
                if (vErrors === null) {
                  vErrors = [err217];
                } else {
                  vErrors.push(err217);
                }
                errors++;
              }
            }
          } else {
            const err218 = {
              instancePath: instancePath + "/projects/" + i0,
              schemaPath: "#/properties/projects/items/type",
              keyword: "type",
              params: { type: "object" },
              message: "must be object",
            };
            if (vErrors === null) {
              vErrors = [err218];
            } else {
              vErrors.push(err218);
            }
            errors++;
          }
        }
      } else {
        const err219 = {
          instancePath: instancePath + "/projects",
          schemaPath: "#/properties/projects/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err219];
        } else {
          vErrors.push(err219);
        }
        errors++;
      }
    }
  } else {
    const err220 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "object" },
      message: "must be object",
    };
    if (vErrors === null) {
      vErrors = [err220];
    } else {
      vErrors.push(err220);
    }
    errors++;
  }
  validate25.errors = vErrors;
  return errors === 0;
}
validate25.evaluated = {
  props: { acceptsProjects: true, closedBecause: true, projects: true },
  dynamicProps: false,
  dynamicItems: false,
};
export const validateNonProjectOperationId = validate30;
function validate30(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:projects:NonProjectOperationId:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate30.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (typeof data === "string") {
    if (!pattern6.test(data)) {
      const err0 = {
        instancePath,
        schemaPath: "#/pattern",
        keyword: "pattern",
        params: { pattern: "^[A-Z][A-Za-z0-9]{0,63}$" },
        message: 'must match pattern "' + "^[A-Z][A-Za-z0-9]{0,63}$" + '"',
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
  validate30.errors = vErrors;
  return errors === 0;
}
validate30.evaluated = { dynamicProps: false, dynamicItems: false };
export const validateProjectCapabilities = validate31;
const schema90 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:projects:ProjectCapabilities:1",
  title: "ProjectCapabilities",
  description:
    "Current capabilities for the authenticated caller in this project. The response confers no authority. Each use still requires live authorization and eligibility checks.",
  type: "object",
  additionalProperties: false,
  required: ["projectId", "name", "versions", "operations", "channels"],
  properties: {
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    name: { $ref: "urn:factory:projects:ProjectName:1" },
    versions: { $ref: "urn:factory:bootstrap:VersionsResponse:1" },
    operations: {
      description:
        "Published project-scoped HTTP operation IDs with a bound handler that are currently available to this caller.",
      type: "array",
      items: { $ref: "urn:factory:projects:ProjectOperationId:1" },
      uniqueItems: true,
      "x-factory-set": true,
    },
    channels: {
      description: "One declaration per channel binding visible to this caller in this project.",
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["bindingId", "connectorId", "buttons", "threads", "richContent", "push", "maxBytes", "delivery"],
        properties: {
          bindingId: { $ref: "urn:factory:common:Id:1" },
          connectorId: { $ref: "urn:factory:common:Id:1" },
          buttons: { type: "boolean" },
          threads: { type: "boolean" },
          richContent: { type: "boolean" },
          push: { type: "boolean" },
          maxBytes: {
            description: "The channel's declared maximum payload size in bytes.",
            type: "integer",
            minimum: 1,
            maximum: 9007199254740991,
          },
          delivery: {
            description:
              "Current availability of this binding. An unknown or failed availability check is unavailable.",
            type: "string",
            enum: ["available", "unavailable"],
          },
        },
      },
    },
  },
};
const schema94 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:projects:ProjectOperationId:1",
  title: "ProjectOperationId",
  description: "A project-scoped HTTP operation ID. The known set follows the published catalogue and can grow.",
  type: "string",
  pattern: "^[A-Z][A-Za-z0-9]{0,63}$",
  "x-factory-open": true,
  "x-extensible-enum": [
    "AcquireLease",
    "AnswerAsk",
    "AskDesk",
    "AskTicket",
    "CancelWork",
    "ChangeProject",
    "CloseAttach",
    "ComposeConfiguration",
    "ControlEnrollment",
    "ControlProjectLifecycle",
    "DiscardDraft",
    "DrainAdmission",
    "ForceReleaseLease",
    "GetAdmission",
    "GetApproval",
    "GetApprovalChallenge",
    "GetApprovalMark",
    "GetApprovalQuestion",
    "GetApprovalReturns",
    "GetAttachInstructions",
    "GetCommand",
    "GetConversation",
    "GetDeliveryOrder",
    "GetEffectiveSettings",
    "GetEntryEvidence",
    "GetHumanStep",
    "GetHumanStepDetails",
    "GetInbox",
    "GetInboxEntry",
    "GetLeaseQueuePosition",
    "GetProjectCapabilities",
    "GetProjectSpend",
    "GetResearchResult",
    "GetResult",
    "GetRunActivity",
    "GetRunCommand",
    "GetRunOutput",
    "GetSettingsChallenge",
    "GetSpend",
    "GetTicket",
    "GetTicketChat",
    "GetTicketQueue",
    "GetWorkContext",
    "GetWorkPath",
    "GetWorkProgress",
    "GetWorkReason",
    "GetWorkReview",
    "GetWorkReviewHistory",
    "GetWorkRuns",
    "GetWorkStatus",
    "GetWriterConversation",
    "GetWriterTalk",
    "GetWorkTiming",
    "HumanReport",
    "IssueApprovalChallenge",
    "IssueSettingsChallenge",
    "ListHumanSteps",
    "ListLeases",
    "ListWork",
    "ListWorkWithTicketUrls",
    "PauseWork",
    "PrepareEnrollment",
    "RegisterResource",
    "ReleaseLease",
    "RenewLease",
    "RequestInteractiveAttach",
    "ResumeWork",
    "RetireResource",
    "SendBackApproval",
    "SetAdmission",
    "StopWork",
    "SubmitApprovalDecision",
    "SubmitAttachInstruction",
    "SubmitDirection",
    "ListSuggestionWork",
    "ListSuggestions",
    "AnswerSuggestion",
    "ListHandoffs",
    "RemoveHandoff",
    "SubmitIntake",
    "SubmitSteer",
    "SwitchProjectPlace",
    "TakeOverWork",
    "UpdateProjectSettings",
    "UploadEnrollmentSecret",
    "VerifySettingsChallenge",
    "WithdrawApproval",
  ],
};
function validate31(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:projects:ProjectCapabilities:1" */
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
    if (data.name === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "name" },
        message: "must have required property '" + "name" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.versions === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "versions" },
        message: "must have required property '" + "versions" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.operations === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "operations" },
        message: "must have required property '" + "operations" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.channels === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "channels" },
        message: "must have required property '" + "channels" + "'",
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
          key0 === "name" ||
          key0 === "versions" ||
          key0 === "operations" ||
          key0 === "channels"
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
    if (data.name !== undefined) {
      let data1 = data.name;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
          const err8 = {
            instancePath: instancePath + "/name",
            schemaPath: "urn:factory:projects:ProjectName:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[a-z][a-z0-9-]{0,63}$" },
            message: 'must match pattern "' + "^[a-z][a-z0-9-]{0,63}$" + '"',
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
          instancePath: instancePath + "/name",
          schemaPath: "urn:factory:projects:ProjectName:1/type",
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
    if (data.versions !== undefined) {
      let data2 = data.versions;
      if (data2 && typeof data2 == "object" && !Array.isArray(data2)) {
        if (data2.bootstrap === undefined) {
          const err10 = {
            instancePath: instancePath + "/versions",
            schemaPath: "urn:factory:bootstrap:VersionsResponse:1/required",
            keyword: "required",
            params: { missingProperty: "bootstrap" },
            message: "must have required property '" + "bootstrap" + "'",
          };
          if (vErrors === null) {
            vErrors = [err10];
          } else {
            vErrors.push(err10);
          }
          errors++;
        }
        if (data2.families === undefined) {
          const err11 = {
            instancePath: instancePath + "/versions",
            schemaPath: "urn:factory:bootstrap:VersionsResponse:1/required",
            keyword: "required",
            params: { missingProperty: "families" },
            message: "must have required property '" + "families" + "'",
          };
          if (vErrors === null) {
            vErrors = [err11];
          } else {
            vErrors.push(err11);
          }
          errors++;
        }
        for (const key1 in data2) {
          if (!(key1 === "bootstrap" || key1 === "families")) {
            const err12 = {
              instancePath: instancePath + "/versions",
              schemaPath: "urn:factory:bootstrap:VersionsResponse:1/additionalProperties",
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
        if (data2.bootstrap !== undefined) {
          if (1 !== data2.bootstrap) {
            const err13 = {
              instancePath: instancePath + "/versions/bootstrap",
              schemaPath: "urn:factory:bootstrap:VersionsResponse:1/properties/bootstrap/const",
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
        if (data2.families !== undefined) {
          let data4 = data2.families;
          if (Array.isArray(data4)) {
            const len0 = data4.length;
            for (let i0 = 0; i0 < len0; i0++) {
              let data5 = data4[i0];
              if (data5 && typeof data5 == "object" && !Array.isArray(data5)) {
                if (data5.family === undefined) {
                  const err14 = {
                    instancePath: instancePath + "/versions/families/" + i0,
                    schemaPath: "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/required",
                    keyword: "required",
                    params: { missingProperty: "family" },
                    message: "must have required property '" + "family" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err14];
                  } else {
                    vErrors.push(err14);
                  }
                  errors++;
                }
                if (data5.majors === undefined) {
                  const err15 = {
                    instancePath: instancePath + "/versions/families/" + i0,
                    schemaPath: "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/required",
                    keyword: "required",
                    params: { missingProperty: "majors" },
                    message: "must have required property '" + "majors" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err15];
                  } else {
                    vErrors.push(err15);
                  }
                  errors++;
                }
                if (data5.current === undefined) {
                  const err16 = {
                    instancePath: instancePath + "/versions/families/" + i0,
                    schemaPath: "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/required",
                    keyword: "required",
                    params: { missingProperty: "current" },
                    message: "must have required property '" + "current" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err16];
                  } else {
                    vErrors.push(err16);
                  }
                  errors++;
                }
                if (data5.deprecated === undefined) {
                  const err17 = {
                    instancePath: instancePath + "/versions/families/" + i0,
                    schemaPath: "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/required",
                    keyword: "required",
                    params: { missingProperty: "deprecated" },
                    message: "must have required property '" + "deprecated" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err17];
                  } else {
                    vErrors.push(err17);
                  }
                  errors++;
                }
                for (const key2 in data5) {
                  if (!(key2 === "family" || key2 === "majors" || key2 === "current" || key2 === "deprecated")) {
                    const err18 = {
                      instancePath: instancePath + "/versions/families/" + i0,
                      schemaPath:
                        "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/additionalProperties",
                      keyword: "additionalProperties",
                      params: { additionalProperty: key2 },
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
                if (data5.family !== undefined) {
                  let data6 = data5.family;
                  if (typeof data6 === "string") {
                    if (!pattern4.test(data6)) {
                      const err19 = {
                        instancePath: instancePath + "/versions/families/" + i0 + "/family",
                        schemaPath:
                          "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/properties/family/pattern",
                        keyword: "pattern",
                        params: { pattern: "^[a-z][a-z0-9-]{0,63}$" },
                        message: 'must match pattern "' + "^[a-z][a-z0-9-]{0,63}$" + '"',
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
                      instancePath: instancePath + "/versions/families/" + i0 + "/family",
                      schemaPath:
                        "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/properties/family/type",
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
                if (data5.majors !== undefined) {
                  let data7 = data5.majors;
                  if (Array.isArray(data7)) {
                    if (data7.length < 1) {
                      const err21 = {
                        instancePath: instancePath + "/versions/families/" + i0 + "/majors",
                        schemaPath:
                          "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/properties/majors/minItems",
                        keyword: "minItems",
                        params: { limit: 1 },
                        message: "must NOT have fewer than 1 items",
                      };
                      if (vErrors === null) {
                        vErrors = [err21];
                      } else {
                        vErrors.push(err21);
                      }
                      errors++;
                    }
                    const len1 = data7.length;
                    for (let i1 = 0; i1 < len1; i1++) {
                      let data8 = data7[i1];
                      if (!(typeof data8 == "number" && !(data8 % 1) && !isNaN(data8) && isFinite(data8))) {
                        const err22 = {
                          instancePath: instancePath + "/versions/families/" + i0 + "/majors/" + i1,
                          schemaPath:
                            "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/properties/majors/items/type",
                          keyword: "type",
                          params: { type: "integer" },
                          message: "must be integer",
                        };
                        if (vErrors === null) {
                          vErrors = [err22];
                        } else {
                          vErrors.push(err22);
                        }
                        errors++;
                      }
                      if (typeof data8 == "number" && isFinite(data8)) {
                        if (data8 > 9007199254740991 || isNaN(data8)) {
                          const err23 = {
                            instancePath: instancePath + "/versions/families/" + i0 + "/majors/" + i1,
                            schemaPath:
                              "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/properties/majors/items/maximum",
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
                        if (data8 < 1 || isNaN(data8)) {
                          const err24 = {
                            instancePath: instancePath + "/versions/families/" + i0 + "/majors/" + i1,
                            schemaPath:
                              "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/properties/majors/items/minimum",
                            keyword: "minimum",
                            params: { comparison: ">=", limit: 1 },
                            message: "must be >= 1",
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
                    let i2 = data7.length;
                    let j0;
                    if (i2 > 1) {
                      const indices0 = {};
                      for (; i2--; ) {
                        let item0 = data7[i2];
                        if (!(typeof item0 == "number" && !(item0 % 1) && !isNaN(item0) && isFinite(item0))) {
                          continue;
                        }
                        if (typeof indices0[item0] == "number") {
                          j0 = indices0[item0];
                          const err25 = {
                            instancePath: instancePath + "/versions/families/" + i0 + "/majors",
                            schemaPath:
                              "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/properties/majors/uniqueItems",
                            keyword: "uniqueItems",
                            params: { i: i2, j: j0 },
                            message: "must NOT have duplicate items (items ## " + j0 + " and " + i2 + " are identical)",
                          };
                          if (vErrors === null) {
                            vErrors = [err25];
                          } else {
                            vErrors.push(err25);
                          }
                          errors++;
                          break;
                        }
                        indices0[item0] = i2;
                      }
                    }
                  } else {
                    const err26 = {
                      instancePath: instancePath + "/versions/families/" + i0 + "/majors",
                      schemaPath:
                        "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/properties/majors/type",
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
                if (data5.current !== undefined) {
                  let data9 = data5.current;
                  if (!(typeof data9 == "number" && !(data9 % 1) && !isNaN(data9) && isFinite(data9))) {
                    const err27 = {
                      instancePath: instancePath + "/versions/families/" + i0 + "/current",
                      schemaPath:
                        "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/properties/current/type",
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
                  if (typeof data9 == "number" && isFinite(data9)) {
                    if (data9 > 9007199254740991 || isNaN(data9)) {
                      const err28 = {
                        instancePath: instancePath + "/versions/families/" + i0 + "/current",
                        schemaPath:
                          "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/properties/current/maximum",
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
                    if (data9 < 1 || isNaN(data9)) {
                      const err29 = {
                        instancePath: instancePath + "/versions/families/" + i0 + "/current",
                        schemaPath:
                          "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/properties/current/minimum",
                        keyword: "minimum",
                        params: { comparison: ">=", limit: 1 },
                        message: "must be >= 1",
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
                if (data5.deprecated !== undefined) {
                  let data10 = data5.deprecated;
                  if (Array.isArray(data10)) {
                    const len2 = data10.length;
                    for (let i3 = 0; i3 < len2; i3++) {
                      let data11 = data10[i3];
                      if (!(typeof data11 == "number" && !(data11 % 1) && !isNaN(data11) && isFinite(data11))) {
                        const err30 = {
                          instancePath: instancePath + "/versions/families/" + i0 + "/deprecated/" + i3,
                          schemaPath:
                            "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/properties/deprecated/items/type",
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
                      if (typeof data11 == "number" && isFinite(data11)) {
                        if (data11 > 9007199254740991 || isNaN(data11)) {
                          const err31 = {
                            instancePath: instancePath + "/versions/families/" + i0 + "/deprecated/" + i3,
                            schemaPath:
                              "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/properties/deprecated/items/maximum",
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
                        if (data11 < 1 || isNaN(data11)) {
                          const err32 = {
                            instancePath: instancePath + "/versions/families/" + i0 + "/deprecated/" + i3,
                            schemaPath:
                              "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/properties/deprecated/items/minimum",
                            keyword: "minimum",
                            params: { comparison: ">=", limit: 1 },
                            message: "must be >= 1",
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
                    let i4 = data10.length;
                    let j1;
                    if (i4 > 1) {
                      const indices1 = {};
                      for (; i4--; ) {
                        let item1 = data10[i4];
                        if (!(typeof item1 == "number" && !(item1 % 1) && !isNaN(item1) && isFinite(item1))) {
                          continue;
                        }
                        if (typeof indices1[item1] == "number") {
                          j1 = indices1[item1];
                          const err33 = {
                            instancePath: instancePath + "/versions/families/" + i0 + "/deprecated",
                            schemaPath:
                              "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/properties/deprecated/uniqueItems",
                            keyword: "uniqueItems",
                            params: { i: i4, j: j1 },
                            message: "must NOT have duplicate items (items ## " + j1 + " and " + i4 + " are identical)",
                          };
                          if (vErrors === null) {
                            vErrors = [err33];
                          } else {
                            vErrors.push(err33);
                          }
                          errors++;
                          break;
                        }
                        indices1[item1] = i4;
                      }
                    }
                  } else {
                    const err34 = {
                      instancePath: instancePath + "/versions/families/" + i0 + "/deprecated",
                      schemaPath:
                        "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/properties/deprecated/type",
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
                  instancePath: instancePath + "/versions/families/" + i0,
                  schemaPath: "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/type",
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
              instancePath: instancePath + "/versions/families",
              schemaPath: "urn:factory:bootstrap:VersionsResponse:1/properties/families/type",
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
      } else {
        const err37 = {
          instancePath: instancePath + "/versions",
          schemaPath: "urn:factory:bootstrap:VersionsResponse:1/type",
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
    if (data.operations !== undefined) {
      let data12 = data.operations;
      if (Array.isArray(data12)) {
        const len3 = data12.length;
        for (let i5 = 0; i5 < len3; i5++) {
          let data13 = data12[i5];
          if (typeof data13 === "string") {
            if (!pattern6.test(data13)) {
              const err38 = {
                instancePath: instancePath + "/operations/" + i5,
                schemaPath: "urn:factory:projects:ProjectOperationId:1/pattern",
                keyword: "pattern",
                params: { pattern: "^[A-Z][A-Za-z0-9]{0,63}$" },
                message: 'must match pattern "' + "^[A-Z][A-Za-z0-9]{0,63}$" + '"',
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
              instancePath: instancePath + "/operations/" + i5,
              schemaPath: "urn:factory:projects:ProjectOperationId:1/type",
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
        let i6 = data12.length;
        let j2;
        if (i6 > 1) {
          outer0: for (; i6--; ) {
            for (j2 = i6; j2--; ) {
              if (func0(data12[i6], data12[j2])) {
                const err40 = {
                  instancePath: instancePath + "/operations",
                  schemaPath: "#/properties/operations/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i6, j: j2 },
                  message: "must NOT have duplicate items (items ## " + j2 + " and " + i6 + " are identical)",
                };
                if (vErrors === null) {
                  vErrors = [err40];
                } else {
                  vErrors.push(err40);
                }
                errors++;
                break outer0;
              }
            }
          }
        }
      } else {
        const err41 = {
          instancePath: instancePath + "/operations",
          schemaPath: "#/properties/operations/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err41];
        } else {
          vErrors.push(err41);
        }
        errors++;
      }
    }
    if (data.channels !== undefined) {
      let data14 = data.channels;
      if (Array.isArray(data14)) {
        const len4 = data14.length;
        for (let i7 = 0; i7 < len4; i7++) {
          let data15 = data14[i7];
          if (data15 && typeof data15 == "object" && !Array.isArray(data15)) {
            if (data15.bindingId === undefined) {
              const err42 = {
                instancePath: instancePath + "/channels/" + i7,
                schemaPath: "#/properties/channels/items/required",
                keyword: "required",
                params: { missingProperty: "bindingId" },
                message: "must have required property '" + "bindingId" + "'",
              };
              if (vErrors === null) {
                vErrors = [err42];
              } else {
                vErrors.push(err42);
              }
              errors++;
            }
            if (data15.connectorId === undefined) {
              const err43 = {
                instancePath: instancePath + "/channels/" + i7,
                schemaPath: "#/properties/channels/items/required",
                keyword: "required",
                params: { missingProperty: "connectorId" },
                message: "must have required property '" + "connectorId" + "'",
              };
              if (vErrors === null) {
                vErrors = [err43];
              } else {
                vErrors.push(err43);
              }
              errors++;
            }
            if (data15.buttons === undefined) {
              const err44 = {
                instancePath: instancePath + "/channels/" + i7,
                schemaPath: "#/properties/channels/items/required",
                keyword: "required",
                params: { missingProperty: "buttons" },
                message: "must have required property '" + "buttons" + "'",
              };
              if (vErrors === null) {
                vErrors = [err44];
              } else {
                vErrors.push(err44);
              }
              errors++;
            }
            if (data15.threads === undefined) {
              const err45 = {
                instancePath: instancePath + "/channels/" + i7,
                schemaPath: "#/properties/channels/items/required",
                keyword: "required",
                params: { missingProperty: "threads" },
                message: "must have required property '" + "threads" + "'",
              };
              if (vErrors === null) {
                vErrors = [err45];
              } else {
                vErrors.push(err45);
              }
              errors++;
            }
            if (data15.richContent === undefined) {
              const err46 = {
                instancePath: instancePath + "/channels/" + i7,
                schemaPath: "#/properties/channels/items/required",
                keyword: "required",
                params: { missingProperty: "richContent" },
                message: "must have required property '" + "richContent" + "'",
              };
              if (vErrors === null) {
                vErrors = [err46];
              } else {
                vErrors.push(err46);
              }
              errors++;
            }
            if (data15.push === undefined) {
              const err47 = {
                instancePath: instancePath + "/channels/" + i7,
                schemaPath: "#/properties/channels/items/required",
                keyword: "required",
                params: { missingProperty: "push" },
                message: "must have required property '" + "push" + "'",
              };
              if (vErrors === null) {
                vErrors = [err47];
              } else {
                vErrors.push(err47);
              }
              errors++;
            }
            if (data15.maxBytes === undefined) {
              const err48 = {
                instancePath: instancePath + "/channels/" + i7,
                schemaPath: "#/properties/channels/items/required",
                keyword: "required",
                params: { missingProperty: "maxBytes" },
                message: "must have required property '" + "maxBytes" + "'",
              };
              if (vErrors === null) {
                vErrors = [err48];
              } else {
                vErrors.push(err48);
              }
              errors++;
            }
            if (data15.delivery === undefined) {
              const err49 = {
                instancePath: instancePath + "/channels/" + i7,
                schemaPath: "#/properties/channels/items/required",
                keyword: "required",
                params: { missingProperty: "delivery" },
                message: "must have required property '" + "delivery" + "'",
              };
              if (vErrors === null) {
                vErrors = [err49];
              } else {
                vErrors.push(err49);
              }
              errors++;
            }
            for (const key3 in data15) {
              if (
                !(
                  key3 === "bindingId" ||
                  key3 === "connectorId" ||
                  key3 === "buttons" ||
                  key3 === "threads" ||
                  key3 === "richContent" ||
                  key3 === "push" ||
                  key3 === "maxBytes" ||
                  key3 === "delivery"
                )
              ) {
                const err50 = {
                  instancePath: instancePath + "/channels/" + i7,
                  schemaPath: "#/properties/channels/items/additionalProperties",
                  keyword: "additionalProperties",
                  params: { additionalProperty: key3 },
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
            if (data15.bindingId !== undefined) {
              let data16 = data15.bindingId;
              if (typeof data16 === "string") {
                if (!pattern5.test(data16)) {
                  const err51 = {
                    instancePath: instancePath + "/channels/" + i7 + "/bindingId",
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
                  instancePath: instancePath + "/channels/" + i7 + "/bindingId",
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
            if (data15.connectorId !== undefined) {
              let data17 = data15.connectorId;
              if (typeof data17 === "string") {
                if (!pattern5.test(data17)) {
                  const err53 = {
                    instancePath: instancePath + "/channels/" + i7 + "/connectorId",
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
                  instancePath: instancePath + "/channels/" + i7 + "/connectorId",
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
            if (data15.buttons !== undefined) {
              if (typeof data15.buttons !== "boolean") {
                const err55 = {
                  instancePath: instancePath + "/channels/" + i7 + "/buttons",
                  schemaPath: "#/properties/channels/items/properties/buttons/type",
                  keyword: "type",
                  params: { type: "boolean" },
                  message: "must be boolean",
                };
                if (vErrors === null) {
                  vErrors = [err55];
                } else {
                  vErrors.push(err55);
                }
                errors++;
              }
            }
            if (data15.threads !== undefined) {
              if (typeof data15.threads !== "boolean") {
                const err56 = {
                  instancePath: instancePath + "/channels/" + i7 + "/threads",
                  schemaPath: "#/properties/channels/items/properties/threads/type",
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
            if (data15.richContent !== undefined) {
              if (typeof data15.richContent !== "boolean") {
                const err57 = {
                  instancePath: instancePath + "/channels/" + i7 + "/richContent",
                  schemaPath: "#/properties/channels/items/properties/richContent/type",
                  keyword: "type",
                  params: { type: "boolean" },
                  message: "must be boolean",
                };
                if (vErrors === null) {
                  vErrors = [err57];
                } else {
                  vErrors.push(err57);
                }
                errors++;
              }
            }
            if (data15.push !== undefined) {
              if (typeof data15.push !== "boolean") {
                const err58 = {
                  instancePath: instancePath + "/channels/" + i7 + "/push",
                  schemaPath: "#/properties/channels/items/properties/push/type",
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
            if (data15.maxBytes !== undefined) {
              let data22 = data15.maxBytes;
              if (!(typeof data22 == "number" && !(data22 % 1) && !isNaN(data22) && isFinite(data22))) {
                const err59 = {
                  instancePath: instancePath + "/channels/" + i7 + "/maxBytes",
                  schemaPath: "#/properties/channels/items/properties/maxBytes/type",
                  keyword: "type",
                  params: { type: "integer" },
                  message: "must be integer",
                };
                if (vErrors === null) {
                  vErrors = [err59];
                } else {
                  vErrors.push(err59);
                }
                errors++;
              }
              if (typeof data22 == "number" && isFinite(data22)) {
                if (data22 > 9007199254740991 || isNaN(data22)) {
                  const err60 = {
                    instancePath: instancePath + "/channels/" + i7 + "/maxBytes",
                    schemaPath: "#/properties/channels/items/properties/maxBytes/maximum",
                    keyword: "maximum",
                    params: { comparison: "<=", limit: 9007199254740991 },
                    message: "must be <= 9007199254740991",
                  };
                  if (vErrors === null) {
                    vErrors = [err60];
                  } else {
                    vErrors.push(err60);
                  }
                  errors++;
                }
                if (data22 < 1 || isNaN(data22)) {
                  const err61 = {
                    instancePath: instancePath + "/channels/" + i7 + "/maxBytes",
                    schemaPath: "#/properties/channels/items/properties/maxBytes/minimum",
                    keyword: "minimum",
                    params: { comparison: ">=", limit: 1 },
                    message: "must be >= 1",
                  };
                  if (vErrors === null) {
                    vErrors = [err61];
                  } else {
                    vErrors.push(err61);
                  }
                  errors++;
                }
              }
            }
            if (data15.delivery !== undefined) {
              let data23 = data15.delivery;
              if (typeof data23 !== "string") {
                const err62 = {
                  instancePath: instancePath + "/channels/" + i7 + "/delivery",
                  schemaPath: "#/properties/channels/items/properties/delivery/type",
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
              if (!(data23 === "available" || data23 === "unavailable")) {
                const err63 = {
                  instancePath: instancePath + "/channels/" + i7 + "/delivery",
                  schemaPath: "#/properties/channels/items/properties/delivery/enum",
                  keyword: "enum",
                  params: { allowedValues: schema90.properties.channels.items.properties.delivery.enum },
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
          } else {
            const err64 = {
              instancePath: instancePath + "/channels/" + i7,
              schemaPath: "#/properties/channels/items/type",
              keyword: "type",
              params: { type: "object" },
              message: "must be object",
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
          instancePath: instancePath + "/channels",
          schemaPath: "#/properties/channels/type",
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
  } else {
    const err66 = {
      instancePath,
      schemaPath: "#/type",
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
  validate31.errors = vErrors;
  return errors === 0;
}
validate31.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateProjectCreated = validate32;
const schema97 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:projects:ProjectCreated:1",
  title: "ProjectCreated",
  $comment: "lifecycle: draft. The owning feature sets the final fields before it moves to published.",
  description: "Result of projects.create.v1: the allocated project ID and creation timestamp.",
  type: "object",
  additionalProperties: false,
  required: ["projectId", "createdAt"],
  properties: {
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    createdAt: { $ref: "urn:factory:common:Instant:1" },
  },
};
function validate32(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:projects:ProjectCreated:1" */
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
    if (data.createdAt === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "createdAt" },
        message: "must have required property '" + "createdAt" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "projectId" || key0 === "createdAt")) {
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
    if (data.createdAt !== undefined) {
      let data1 = data.createdAt;
      if (typeof data1 === "string") {
        if (!pattern19.test(data1)) {
          const err5 = {
            instancePath: instancePath + "/createdAt",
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
            instancePath: instancePath + "/createdAt",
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
          instancePath: instancePath + "/createdAt",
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
  validate32.errors = vErrors;
  return errors === 0;
}
validate32.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateProjectLifecycleCommand = validate33;
const schema100 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:projects:ProjectLifecycleCommand:1",
  title: "ProjectLifecycleCommand",
  $comment: "lifecycle: draft.",
  description: "Request one lifecycle transition for the project at the revision in the command envelope.",
  type: "object",
  discriminator: { propertyName: "variant" },
  oneOf: [
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "provisioningOperationId"],
      properties: { variant: { const: "retry" }, provisioningOperationId: { $ref: "urn:factory:common:Id:1" } },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant"],
      properties: { variant: { const: "suspend" } },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant"],
      properties: { variant: { const: "resume" } },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "stepUpProof"],
      properties: { variant: { const: "archive" }, stepUpProof: { $ref: "urn:factory:common:Id:1" } },
    },
  ],
};
function validate33(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:projects:ProjectLifecycleCommand:1" */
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
      if (tag0 === "retry") {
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
          if (data.provisioningOperationId === undefined) {
            const err1 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "provisioningOperationId" },
              message: "must have required property '" + "provisioningOperationId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err1];
            } else {
              vErrors.push(err1);
            }
            errors++;
          }
          for (const key0 in data) {
            if (!(key0 === "variant" || key0 === "provisioningOperationId")) {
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
            if ("retry" !== data.variant) {
              const err3 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/0/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "retry" },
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
          if (data.provisioningOperationId !== undefined) {
            let data1 = data.provisioningOperationId;
            if (typeof data1 === "string") {
              if (!pattern5.test(data1)) {
                const err4 = {
                  instancePath: instancePath + "/provisioningOperationId",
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
                instancePath: instancePath + "/provisioningOperationId",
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
      } else if (tag0 === "suspend") {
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
          for (const key1 in data) {
            if (!(key1 === "variant")) {
              const err8 = {
                instancePath,
                schemaPath: "#/oneOf/1/additionalProperties",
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
          if (data.variant !== undefined) {
            if ("suspend" !== data.variant) {
              const err9 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/1/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "suspend" },
                message: "must be equal to constant",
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
      } else if (tag0 === "resume") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.variant === undefined) {
            const err11 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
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
          for (const key2 in data) {
            if (!(key2 === "variant")) {
              const err12 = {
                instancePath,
                schemaPath: "#/oneOf/2/additionalProperties",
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
          if (data.variant !== undefined) {
            if ("resume" !== data.variant) {
              const err13 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/2/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "resume" },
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
            schemaPath: "#/oneOf/2/type",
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
      } else if (tag0 === "archive") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.variant === undefined) {
            const err15 = {
              instancePath,
              schemaPath: "#/oneOf/3/required",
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
          if (data.stepUpProof === undefined) {
            const err16 = {
              instancePath,
              schemaPath: "#/oneOf/3/required",
              keyword: "required",
              params: { missingProperty: "stepUpProof" },
              message: "must have required property '" + "stepUpProof" + "'",
            };
            if (vErrors === null) {
              vErrors = [err16];
            } else {
              vErrors.push(err16);
            }
            errors++;
          }
          for (const key3 in data) {
            if (!(key3 === "variant" || key3 === "stepUpProof")) {
              const err17 = {
                instancePath,
                schemaPath: "#/oneOf/3/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key3 },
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
            if ("archive" !== data.variant) {
              const err18 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/3/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "archive" },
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
          if (data.stepUpProof !== undefined) {
            let data5 = data.stepUpProof;
            if (typeof data5 === "string") {
              if (!pattern5.test(data5)) {
                const err19 = {
                  instancePath: instancePath + "/stepUpProof",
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
                instancePath: instancePath + "/stepUpProof",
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
            instancePath,
            schemaPath: "#/oneOf/3/type",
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
  validate33.errors = vErrors;
  evaluated0.props = props0;
  return errors === 0;
}
validate33.evaluated = { dynamicProps: true, dynamicItems: false };
export const validateProjectName = validate34;
function validate34(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:projects:ProjectName:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate34.evaluated;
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
        params: { pattern: "^[a-z][a-z0-9-]{0,63}$" },
        message: 'must match pattern "' + "^[a-z][a-z0-9-]{0,63}$" + '"',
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
  validate34.errors = vErrors;
  return errors === 0;
}
validate34.evaluated = { dynamicProps: false, dynamicItems: false };
export const validateProjectNetworkHosts = validate35;
function validate35(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:projects:ProjectNetworkHosts:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate35.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (Array.isArray(data)) {
    if (data.length > 12) {
      const err0 = {
        instancePath,
        schemaPath: "#/maxItems",
        keyword: "maxItems",
        params: { limit: 12 },
        message: "must NOT have more than 12 items",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    const len0 = data.length;
    for (let i0 = 0; i0 < len0; i0++) {
      let data0 = data[i0];
      if (typeof data0 === "string") {
        if (func3(data0) > 253) {
          const err1 = {
            instancePath: instancePath + "/" + i0,
            schemaPath: "#/items/maxLength",
            keyword: "maxLength",
            params: { limit: 253 },
            message: "must NOT have more than 253 characters",
          };
          if (vErrors === null) {
            vErrors = [err1];
          } else {
            vErrors.push(err1);
          }
          errors++;
        }
        if (!pattern43.test(data0)) {
          const err2 = {
            instancePath: instancePath + "/" + i0,
            schemaPath: "#/items/pattern",
            keyword: "pattern",
            params: { pattern: "^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$" },
            message:
              'must match pattern "' +
              "^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$" +
              '"',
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
          instancePath: instancePath + "/" + i0,
          schemaPath: "#/items/type",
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
    let i1 = data.length;
    let j0;
    if (i1 > 1) {
      const indices0 = {};
      for (; i1--; ) {
        let item0 = data[i1];
        if (typeof item0 !== "string") {
          continue;
        }
        if (typeof indices0[item0] == "number") {
          j0 = indices0[item0];
          const err4 = {
            instancePath,
            schemaPath: "#/uniqueItems",
            keyword: "uniqueItems",
            params: { i: i1, j: j0 },
            message: "must NOT have duplicate items (items ## " + j0 + " and " + i1 + " are identical)",
          };
          if (vErrors === null) {
            vErrors = [err4];
          } else {
            vErrors.push(err4);
          }
          errors++;
          break;
        }
        indices0[item0] = i1;
      }
    }
  } else {
    const err5 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "array" },
      message: "must be array",
    };
    if (vErrors === null) {
      vErrors = [err5];
    } else {
      vErrors.push(err5);
    }
    errors++;
  }
  validate35.errors = vErrors;
  return errors === 0;
}
validate35.evaluated = { items: true, dynamicProps: false, dynamicItems: false };
export const validateProjectOperationId = validate36;
function validate36(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:projects:ProjectOperationId:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate36.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (typeof data === "string") {
    if (!pattern6.test(data)) {
      const err0 = {
        instancePath,
        schemaPath: "#/pattern",
        keyword: "pattern",
        params: { pattern: "^[A-Z][A-Za-z0-9]{0,63}$" },
        message: 'must match pattern "' + "^[A-Z][A-Za-z0-9]{0,63}$" + '"',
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
  validate36.errors = vErrors;
  return errors === 0;
}
validate36.evaluated = { dynamicProps: false, dynamicItems: false };
export const validateProjectRepository = validate37;
function validate37(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:projects:ProjectRepository:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate37.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (typeof data === "string") {
    if (func3(data) > 164) {
      const err0 = {
        instancePath,
        schemaPath: "#/maxLength",
        keyword: "maxLength",
        params: { limit: 164 },
        message: "must NOT have more than 164 characters",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (!pattern24.test(data)) {
      const err1 = {
        instancePath,
        schemaPath: "#/pattern",
        keyword: "pattern",
        params: {
          pattern:
            "^(?:https://github\\.com/)?[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}/(?!\\.{0,2}(?:\\.[gG][iI][tT])?/?$)(?!.{0,100}(?:\\.[gG][iI][tT]){2}/?$)[A-Za-z0-9._-]{1,100}(?:\\.[gG][iI][tT])?/?$",
        },
        message:
          'must match pattern "' +
          "^(?:https://github\\.com/)?[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}/(?!\\.{0,2}(?:\\.[gG][iI][tT])?/?$)(?!.{0,100}(?:\\.[gG][iI][tT]){2}/?$)[A-Za-z0-9._-]{1,100}(?:\\.[gG][iI][tT])?/?$" +
          '"',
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
  validate37.errors = vErrors;
  return errors === 0;
}
validate37.evaluated = { dynamicProps: false, dynamicItems: false };
export const validateProjectRequestProblemCode = validate38;
function validate38(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:projects:ProjectRequestProblemCode:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate38.evaluated;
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
  validate38.errors = vErrors;
  return errors === 0;
}
validate38.evaluated = { dynamicProps: false, dynamicItems: false };
export const validateProjectTeamMatch = validate26;
export const validateProjectTeamName = validate39;
function validate39(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:projects:ProjectTeamName:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate39.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (typeof data === "string") {
    if (func3(data) > 100) {
      const err0 = {
        instancePath,
        schemaPath: "#/maxLength",
        keyword: "maxLength",
        params: { limit: 100 },
        message: "must NOT have more than 100 characters",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (func3(data) < 1) {
      const err1 = {
        instancePath,
        schemaPath: "#/minLength",
        keyword: "minLength",
        params: { limit: 1 },
        message: "must NOT have fewer than 1 characters",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (!pattern8.test(data)) {
      const err2 = {
        instancePath,
        schemaPath: "#/pattern",
        keyword: "pattern",
        params: { pattern: "^[^\\s\\p{Cc}\\p{Cs}](?:[^\\p{Cc}\\p{Cs}\\p{Zl}\\p{Zp}]{0,98}[^\\s\\p{Cc}\\p{Cs}])?$" },
        message:
          'must match pattern "' +
          "^[^\\s\\p{Cc}\\p{Cs}](?:[^\\p{Cc}\\p{Cs}\\p{Zl}\\p{Zp}]{0,98}[^\\s\\p{Cc}\\p{Cs}])?$" +
          '"',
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
      instancePath,
      schemaPath: "#/type",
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
  validate39.errors = vErrors;
  return errors === 0;
}
validate39.evaluated = { dynamicProps: false, dynamicItems: false };
export const validateRequestProjectInput = validate40;
const schema109 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:projects:RequestProjectInput:1",
  title: "RequestProjectInput",
  description:
    "Request a project from a GitHub repository and a ticket source. Reusing the client-generated requestId with the same content returns the same request. Reusing it with different content gives IDEMPOTENCY_CONFLICT.",
  type: "object",
  additionalProperties: false,
  required: ["requestId", "repository", "linearTeam"],
  properties: {
    requestId: { type: "string", format: "uuid" },
    repository: { $ref: "urn:factory:projects:ProjectRepository:1" },
    linearTeam: { $ref: "urn:factory:projects:ProjectTeamName:1" },
    name: { $ref: "urn:factory:projects:ProjectName:1" },
    allowedHosts: { $ref: "urn:factory:projects:ProjectNetworkHosts:1" },
    providers: {
      description: "Installed providers to use for all roles. Omit to use the project's default models.",
      type: "array",
      minItems: 1,
      maxItems: 20,
      uniqueItems: true,
      items: { $ref: "urn:factory:common:Id:1" },
    },
  },
};
function validate40(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:projects:RequestProjectInput:1" */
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
    if (data.repository === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "repository" },
        message: "must have required property '" + "repository" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.linearTeam === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "linearTeam" },
        message: "must have required property '" + "linearTeam" + "'",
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
          key0 === "requestId" ||
          key0 === "repository" ||
          key0 === "linearTeam" ||
          key0 === "name" ||
          key0 === "allowedHosts" ||
          key0 === "providers"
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
    if (data.requestId !== undefined) {
      let data0 = data.requestId;
      if (typeof data0 === "string") {
        if (!formats2(data0)) {
          const err4 = {
            instancePath: instancePath + "/requestId",
            schemaPath: "#/properties/requestId/format",
            keyword: "format",
            params: { format: "uuid" },
            message: 'must match format "' + "uuid" + '"',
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
          instancePath: instancePath + "/requestId",
          schemaPath: "#/properties/requestId/type",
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
    if (data.repository !== undefined) {
      let data1 = data.repository;
      if (typeof data1 === "string") {
        if (func3(data1) > 164) {
          const err6 = {
            instancePath: instancePath + "/repository",
            schemaPath: "urn:factory:projects:ProjectRepository:1/maxLength",
            keyword: "maxLength",
            params: { limit: 164 },
            message: "must NOT have more than 164 characters",
          };
          if (vErrors === null) {
            vErrors = [err6];
          } else {
            vErrors.push(err6);
          }
          errors++;
        }
        if (!pattern24.test(data1)) {
          const err7 = {
            instancePath: instancePath + "/repository",
            schemaPath: "urn:factory:projects:ProjectRepository:1/pattern",
            keyword: "pattern",
            params: {
              pattern:
                "^(?:https://github\\.com/)?[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}/(?!\\.{0,2}(?:\\.[gG][iI][tT])?/?$)(?!.{0,100}(?:\\.[gG][iI][tT]){2}/?$)[A-Za-z0-9._-]{1,100}(?:\\.[gG][iI][tT])?/?$",
            },
            message:
              'must match pattern "' +
              "^(?:https://github\\.com/)?[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}/(?!\\.{0,2}(?:\\.[gG][iI][tT])?/?$)(?!.{0,100}(?:\\.[gG][iI][tT]){2}/?$)[A-Za-z0-9._-]{1,100}(?:\\.[gG][iI][tT])?/?$" +
              '"',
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
          instancePath: instancePath + "/repository",
          schemaPath: "urn:factory:projects:ProjectRepository:1/type",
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
    if (data.linearTeam !== undefined) {
      let data2 = data.linearTeam;
      if (typeof data2 === "string") {
        if (func3(data2) > 100) {
          const err9 = {
            instancePath: instancePath + "/linearTeam",
            schemaPath: "urn:factory:projects:ProjectTeamName:1/maxLength",
            keyword: "maxLength",
            params: { limit: 100 },
            message: "must NOT have more than 100 characters",
          };
          if (vErrors === null) {
            vErrors = [err9];
          } else {
            vErrors.push(err9);
          }
          errors++;
        }
        if (func3(data2) < 1) {
          const err10 = {
            instancePath: instancePath + "/linearTeam",
            schemaPath: "urn:factory:projects:ProjectTeamName:1/minLength",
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
        if (!pattern8.test(data2)) {
          const err11 = {
            instancePath: instancePath + "/linearTeam",
            schemaPath: "urn:factory:projects:ProjectTeamName:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[^\\s\\p{Cc}\\p{Cs}](?:[^\\p{Cc}\\p{Cs}\\p{Zl}\\p{Zp}]{0,98}[^\\s\\p{Cc}\\p{Cs}])?$" },
            message:
              'must match pattern "' +
              "^[^\\s\\p{Cc}\\p{Cs}](?:[^\\p{Cc}\\p{Cs}\\p{Zl}\\p{Zp}]{0,98}[^\\s\\p{Cc}\\p{Cs}])?$" +
              '"',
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
          instancePath: instancePath + "/linearTeam",
          schemaPath: "urn:factory:projects:ProjectTeamName:1/type",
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
    if (data.name !== undefined) {
      let data3 = data.name;
      if (typeof data3 === "string") {
        if (!pattern4.test(data3)) {
          const err13 = {
            instancePath: instancePath + "/name",
            schemaPath: "urn:factory:projects:ProjectName:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[a-z][a-z0-9-]{0,63}$" },
            message: 'must match pattern "' + "^[a-z][a-z0-9-]{0,63}$" + '"',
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
          instancePath: instancePath + "/name",
          schemaPath: "urn:factory:projects:ProjectName:1/type",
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
    if (data.allowedHosts !== undefined) {
      let data4 = data.allowedHosts;
      if (Array.isArray(data4)) {
        if (data4.length > 12) {
          const err15 = {
            instancePath: instancePath + "/allowedHosts",
            schemaPath: "urn:factory:projects:ProjectNetworkHosts:1/maxItems",
            keyword: "maxItems",
            params: { limit: 12 },
            message: "must NOT have more than 12 items",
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
            if (func3(data5) > 253) {
              const err16 = {
                instancePath: instancePath + "/allowedHosts/" + i0,
                schemaPath: "urn:factory:projects:ProjectNetworkHosts:1/items/maxLength",
                keyword: "maxLength",
                params: { limit: 253 },
                message: "must NOT have more than 253 characters",
              };
              if (vErrors === null) {
                vErrors = [err16];
              } else {
                vErrors.push(err16);
              }
              errors++;
            }
            if (!pattern43.test(data5)) {
              const err17 = {
                instancePath: instancePath + "/allowedHosts/" + i0,
                schemaPath: "urn:factory:projects:ProjectNetworkHosts:1/items/pattern",
                keyword: "pattern",
                params: { pattern: "^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$" },
                message:
                  'must match pattern "' +
                  "^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$" +
                  '"',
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
              instancePath: instancePath + "/allowedHosts/" + i0,
              schemaPath: "urn:factory:projects:ProjectNetworkHosts:1/items/type",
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
              const err19 = {
                instancePath: instancePath + "/allowedHosts",
                schemaPath: "urn:factory:projects:ProjectNetworkHosts:1/uniqueItems",
                keyword: "uniqueItems",
                params: { i: i1, j: j0 },
                message: "must NOT have duplicate items (items ## " + j0 + " and " + i1 + " are identical)",
              };
              if (vErrors === null) {
                vErrors = [err19];
              } else {
                vErrors.push(err19);
              }
              errors++;
              break;
            }
            indices0[item0] = i1;
          }
        }
      } else {
        const err20 = {
          instancePath: instancePath + "/allowedHosts",
          schemaPath: "urn:factory:projects:ProjectNetworkHosts:1/type",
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
    if (data.providers !== undefined) {
      let data6 = data.providers;
      if (Array.isArray(data6)) {
        if (data6.length > 20) {
          const err21 = {
            instancePath: instancePath + "/providers",
            schemaPath: "#/properties/providers/maxItems",
            keyword: "maxItems",
            params: { limit: 20 },
            message: "must NOT have more than 20 items",
          };
          if (vErrors === null) {
            vErrors = [err21];
          } else {
            vErrors.push(err21);
          }
          errors++;
        }
        if (data6.length < 1) {
          const err22 = {
            instancePath: instancePath + "/providers",
            schemaPath: "#/properties/providers/minItems",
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
        const len1 = data6.length;
        for (let i2 = 0; i2 < len1; i2++) {
          let data7 = data6[i2];
          if (typeof data7 === "string") {
            if (!pattern5.test(data7)) {
              const err23 = {
                instancePath: instancePath + "/providers/" + i2,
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
              instancePath: instancePath + "/providers/" + i2,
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
        let i3 = data6.length;
        let j1;
        if (i3 > 1) {
          outer0: for (; i3--; ) {
            for (j1 = i3; j1--; ) {
              if (func0(data6[i3], data6[j1])) {
                const err25 = {
                  instancePath: instancePath + "/providers",
                  schemaPath: "#/properties/providers/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i3, j: j1 },
                  message: "must NOT have duplicate items (items ## " + j1 + " and " + i3 + " are identical)",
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
          instancePath: instancePath + "/providers",
          schemaPath: "#/properties/providers/type",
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
  validate40.errors = vErrors;
  return errors === 0;
}
validate40.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateRequestProjectResult = validate41;
const schema115 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:projects:RequestProjectResult:1",
  title: "RequestProjectResult",
  description: "The status of the accepted request, also visible on the instance project list.",
  type: "object",
  "x-factory-open": true,
  required: ["requestId", "name", "state", "since"],
  properties: {
    requestId: { type: "string", format: "uuid" },
    name: { $ref: "urn:factory:projects:ProjectName:1" },
    state: {
      type: "string",
      "x-factory-open": true,
      "x-extensible-enum": ["checking", "setting_up", "starting", "ready", "down", "refused"],
    },
    since: { $ref: "urn:factory:common:Instant:1" },
    internet: { type: "string", enum: ["open", "listed"] },
  },
};
function validate41(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:projects:RequestProjectResult:1" */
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
    if (data.name === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "name" },
        message: "must have required property '" + "name" + "'",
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
    if (data.since === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "since" },
        message: "must have required property '" + "since" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.requestId !== undefined) {
      let data0 = data.requestId;
      if (typeof data0 === "string") {
        if (!formats2(data0)) {
          const err4 = {
            instancePath: instancePath + "/requestId",
            schemaPath: "#/properties/requestId/format",
            keyword: "format",
            params: { format: "uuid" },
            message: 'must match format "' + "uuid" + '"',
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
          instancePath: instancePath + "/requestId",
          schemaPath: "#/properties/requestId/type",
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
    if (data.name !== undefined) {
      let data1 = data.name;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
          const err6 = {
            instancePath: instancePath + "/name",
            schemaPath: "urn:factory:projects:ProjectName:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[a-z][a-z0-9-]{0,63}$" },
            message: 'must match pattern "' + "^[a-z][a-z0-9-]{0,63}$" + '"',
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
          instancePath: instancePath + "/name",
          schemaPath: "urn:factory:projects:ProjectName:1/type",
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
      if (typeof data.state !== "string") {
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
    }
    if (data.since !== undefined) {
      let data3 = data.since;
      if (typeof data3 === "string") {
        if (!pattern19.test(data3)) {
          const err9 = {
            instancePath: instancePath + "/since",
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
            instancePath: instancePath + "/since",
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
          instancePath: instancePath + "/since",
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
    if (data.internet !== undefined) {
      let data4 = data.internet;
      if (typeof data4 !== "string") {
        const err12 = {
          instancePath: instancePath + "/internet",
          schemaPath: "#/properties/internet/type",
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
      if (!(data4 === "open" || data4 === "listed")) {
        const err13 = {
          instancePath: instancePath + "/internet",
          schemaPath: "#/properties/internet/enum",
          keyword: "enum",
          params: { allowedValues: schema115.properties.internet.enum },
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
  validate41.errors = vErrors;
  return errors === 0;
}
validate41.evaluated = {
  props: { requestId: true, name: true, state: true, since: true, internet: true },
  dynamicProps: false,
  dynamicItems: false,
};
export const validateSwitchProjectPlaceInput = validate42;
const schema118 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:projects:SwitchProjectPlaceInput:1",
  title: "SwitchProjectPlaceInput",
  $comment: "lifecycle: draft.",
  description:
    "Choose where the agents of a project's new tickets work. Without expectedDigest nothing changes, and the answer gives the words to confirm with their digest. Sent back with that digest and the same requestId within five minutes, the same choice is made. Open tickets end where they began.",
  type: "object",
  additionalProperties: false,
  required: ["requestId", "place"],
  properties: {
    requestId: { type: "string", format: "uuid" },
    place: {
      description: "In the sandbox, or directly on this computer, which has to be a Mac.",
      type: "string",
      enum: ["sandbox", "machine"],
    },
    readable: {
      description:
        "Folders that commands on this computer may read, each absolute or starting with ~/. Omit to use those of the project file. Only with machine.",
      type: "array",
      maxItems: 64,
      uniqueItems: true,
      items: { type: "string", minLength: 1, maxLength: 1024 },
    },
    commands: {
      description: "The project's commands on this computer. Omit to use those of the project file. Only with machine.",
      type: "object",
      additionalProperties: false,
      properties: {
        install: { type: "string", minLength: 1, maxLength: 4096 },
        build: { type: "string", minLength: 1, maxLength: 4096 },
        test: { type: "string", minLength: 1, maxLength: 4096 },
      },
    },
    expectedDigest: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "canonical" },
  },
};
const schema119 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:Digest:1",
  title: "Digest",
  description:
    'A SHA-256 digest: "sha256:" and 64 lowercase hex digits, over the RFC 8785 canonical JSON of a value or over raw bytes. A field that holds one says which with x-factory-digest.',
  type: "string",
  pattern: "^sha256:[0-9a-f]{64}$",
};
const pattern82 = new RegExp("^sha256:[0-9a-f]{64}$", "u");
function validate42(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:projects:SwitchProjectPlaceInput:1" */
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
    if (data.place === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "place" },
        message: "must have required property '" + "place" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    for (const key0 in data) {
      if (
        !(
          key0 === "requestId" ||
          key0 === "place" ||
          key0 === "readable" ||
          key0 === "commands" ||
          key0 === "expectedDigest"
        )
      ) {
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
        if (!formats2(data0)) {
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
    if (data.place !== undefined) {
      let data1 = data.place;
      if (typeof data1 !== "string") {
        const err5 = {
          instancePath: instancePath + "/place",
          schemaPath: "#/properties/place/type",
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
      if (!(data1 === "sandbox" || data1 === "machine")) {
        const err6 = {
          instancePath: instancePath + "/place",
          schemaPath: "#/properties/place/enum",
          keyword: "enum",
          params: { allowedValues: schema118.properties.place.enum },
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
    if (data.readable !== undefined) {
      let data2 = data.readable;
      if (Array.isArray(data2)) {
        if (data2.length > 64) {
          const err7 = {
            instancePath: instancePath + "/readable",
            schemaPath: "#/properties/readable/maxItems",
            keyword: "maxItems",
            params: { limit: 64 },
            message: "must NOT have more than 64 items",
          };
          if (vErrors === null) {
            vErrors = [err7];
          } else {
            vErrors.push(err7);
          }
          errors++;
        }
        const len0 = data2.length;
        for (let i0 = 0; i0 < len0; i0++) {
          let data3 = data2[i0];
          if (typeof data3 === "string") {
            if (func3(data3) > 1024) {
              const err8 = {
                instancePath: instancePath + "/readable/" + i0,
                schemaPath: "#/properties/readable/items/maxLength",
                keyword: "maxLength",
                params: { limit: 1024 },
                message: "must NOT have more than 1024 characters",
              };
              if (vErrors === null) {
                vErrors = [err8];
              } else {
                vErrors.push(err8);
              }
              errors++;
            }
            if (func3(data3) < 1) {
              const err9 = {
                instancePath: instancePath + "/readable/" + i0,
                schemaPath: "#/properties/readable/items/minLength",
                keyword: "minLength",
                params: { limit: 1 },
                message: "must NOT have fewer than 1 characters",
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
              instancePath: instancePath + "/readable/" + i0,
              schemaPath: "#/properties/readable/items/type",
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
              const err11 = {
                instancePath: instancePath + "/readable",
                schemaPath: "#/properties/readable/uniqueItems",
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
              break;
            }
            indices0[item0] = i1;
          }
        }
      } else {
        const err12 = {
          instancePath: instancePath + "/readable",
          schemaPath: "#/properties/readable/type",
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
    if (data.commands !== undefined) {
      let data4 = data.commands;
      if (data4 && typeof data4 == "object" && !Array.isArray(data4)) {
        for (const key1 in data4) {
          if (!(key1 === "install" || key1 === "build" || key1 === "test")) {
            const err13 = {
              instancePath: instancePath + "/commands",
              schemaPath: "#/properties/commands/additionalProperties",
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
        if (data4.install !== undefined) {
          let data5 = data4.install;
          if (typeof data5 === "string") {
            if (func3(data5) > 4096) {
              const err14 = {
                instancePath: instancePath + "/commands/install",
                schemaPath: "#/properties/commands/properties/install/maxLength",
                keyword: "maxLength",
                params: { limit: 4096 },
                message: "must NOT have more than 4096 characters",
              };
              if (vErrors === null) {
                vErrors = [err14];
              } else {
                vErrors.push(err14);
              }
              errors++;
            }
            if (func3(data5) < 1) {
              const err15 = {
                instancePath: instancePath + "/commands/install",
                schemaPath: "#/properties/commands/properties/install/minLength",
                keyword: "minLength",
                params: { limit: 1 },
                message: "must NOT have fewer than 1 characters",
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
              instancePath: instancePath + "/commands/install",
              schemaPath: "#/properties/commands/properties/install/type",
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
        if (data4.build !== undefined) {
          let data6 = data4.build;
          if (typeof data6 === "string") {
            if (func3(data6) > 4096) {
              const err17 = {
                instancePath: instancePath + "/commands/build",
                schemaPath: "#/properties/commands/properties/build/maxLength",
                keyword: "maxLength",
                params: { limit: 4096 },
                message: "must NOT have more than 4096 characters",
              };
              if (vErrors === null) {
                vErrors = [err17];
              } else {
                vErrors.push(err17);
              }
              errors++;
            }
            if (func3(data6) < 1) {
              const err18 = {
                instancePath: instancePath + "/commands/build",
                schemaPath: "#/properties/commands/properties/build/minLength",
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
              instancePath: instancePath + "/commands/build",
              schemaPath: "#/properties/commands/properties/build/type",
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
        if (data4.test !== undefined) {
          let data7 = data4.test;
          if (typeof data7 === "string") {
            if (func3(data7) > 4096) {
              const err20 = {
                instancePath: instancePath + "/commands/test",
                schemaPath: "#/properties/commands/properties/test/maxLength",
                keyword: "maxLength",
                params: { limit: 4096 },
                message: "must NOT have more than 4096 characters",
              };
              if (vErrors === null) {
                vErrors = [err20];
              } else {
                vErrors.push(err20);
              }
              errors++;
            }
            if (func3(data7) < 1) {
              const err21 = {
                instancePath: instancePath + "/commands/test",
                schemaPath: "#/properties/commands/properties/test/minLength",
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
              instancePath: instancePath + "/commands/test",
              schemaPath: "#/properties/commands/properties/test/type",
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
          instancePath: instancePath + "/commands",
          schemaPath: "#/properties/commands/type",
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
    if (data.expectedDigest !== undefined) {
      let data8 = data.expectedDigest;
      if (typeof data8 === "string") {
        if (!pattern82.test(data8)) {
          const err24 = {
            instancePath: instancePath + "/expectedDigest",
            schemaPath: "urn:factory:common:Digest:1/pattern",
            keyword: "pattern",
            params: { pattern: "^sha256:[0-9a-f]{64}$" },
            message: 'must match pattern "' + "^sha256:[0-9a-f]{64}$" + '"',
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
          instancePath: instancePath + "/expectedDigest",
          schemaPath: "urn:factory:common:Digest:1/type",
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
  validate42.errors = vErrors;
  return errors === 0;
}
validate42.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateSwitchProjectPlaceResult = validate43;
const schema120 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:projects:SwitchProjectPlaceResult:1",
  title: "SwitchProjectPlaceResult",
  $comment: "lifecycle: draft.",
  description: "Either the words that the owner has to confirm with their digest, or that the choice was made.",
  type: "object",
  additionalProperties: false,
  required: ["requestId", "state"],
  properties: {
    requestId: { type: "string", format: "uuid" },
    state: { type: "string", enum: ["review", "switched"] },
    text: { description: "What agents can do there, in plain words. Present with review.", type: "string" },
    digest: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "canonical" },
  },
};
function validate43(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:projects:SwitchProjectPlaceResult:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate43.evaluated;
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
    if (data.state === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "state" },
        message: "must have required property '" + "state" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "requestId" || key0 === "state" || key0 === "text" || key0 === "digest")) {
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
        if (!formats2(data0)) {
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
    if (data.state !== undefined) {
      let data1 = data.state;
      if (typeof data1 !== "string") {
        const err5 = {
          instancePath: instancePath + "/state",
          schemaPath: "#/properties/state/type",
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
      if (!(data1 === "review" || data1 === "switched")) {
        const err6 = {
          instancePath: instancePath + "/state",
          schemaPath: "#/properties/state/enum",
          keyword: "enum",
          params: { allowedValues: schema120.properties.state.enum },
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
    if (data.text !== undefined) {
      if (typeof data.text !== "string") {
        const err7 = {
          instancePath: instancePath + "/text",
          schemaPath: "#/properties/text/type",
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
      let data3 = data.digest;
      if (typeof data3 === "string") {
        if (!pattern82.test(data3)) {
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
  validate43.errors = vErrors;
  return errors === 0;
}
validate43.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
