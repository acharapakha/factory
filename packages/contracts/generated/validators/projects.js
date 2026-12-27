import * as req0__ns from "ajv/dist/runtime/equal.js";

const req0 = req0__ns.default ?? req0__ns;

import * as req1__ns from "../../src/formats.ts";

const req1 = req1__ns.default ?? req1__ns;

import * as req2__ns from "ajv/dist/runtime/ucs2length.js";

const req2 = req2__ns.default ?? req2__ns;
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
    "CreateProject",
    "GetCapabilities",
    "GetInstanceEffectiveSettings",
    "GetInstanceSettingsChallenge",
    "GetMachineCommand",
    "GetVersions",
    "IssueInstanceSettingsChallenge",
    "ListInstanceProjects",
    "RequestProject",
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
export const validateCreateProjectRequest = validate21;
const schema35 = {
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
  $id: "urn:factory:projects:ProjectName:1",
  title: "ProjectName",
  description: "The tenant-stored name of a project.",
  type: "string",
  pattern: "^[a-z][a-z0-9-]{0,63}$",
};
function validate21(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:projects:CreateProjectRequest:1" */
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
          params: { allowedValues: schema35.properties.kind.enum },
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
  validate21.errors = vErrors;
  return errors === 0;
}
validate21.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateInstanceProjectState = validate22;
const schema39 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:projects:InstanceProjectState:1",
  title: "InstanceProjectState",
  $comment: "lifecycle: draft.",
  description: "Current state of a project or a request to add it.",
  type: "string",
  enum: ["checking", "setting_up", "starting", "ready", "down", "paused", "refused", "archived"],
};
function validate22(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:projects:InstanceProjectState:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate22.evaluated;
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
      data === "checking" ||
      data === "setting_up" ||
      data === "starting" ||
      data === "ready" ||
      data === "down" ||
      data === "paused" ||
      data === "refused" ||
      data === "archived"
    )
  ) {
    const err1 = {
      instancePath,
      schemaPath: "#/enum",
      keyword: "enum",
      params: { allowedValues: schema39.enum },
      message: "must be equal to one of the allowed values",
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
export const validateInstanceProjects = validate23;
const schema40 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:projects:InstanceProjects:1",
  title: "InstanceProjects",
  $comment: "lifecycle: draft.",
  description: "Projects and requests to add projects on this instance.",
  type: "object",
  additionalProperties: false,
  required: ["acceptsProjects", "projects"],
  properties: {
    acceptsProjects: { type: "boolean" },
    closedBecause: {
      description: "The reason additions are closed when acceptsProjects is false.",
      type: "string",
      enum: ["maintenance", "restart_needed", "launcher_gone"],
    },
    projects: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "state"],
        properties: {
          name: { $ref: "urn:factory:projects:ProjectName:1" },
          projectId: { $ref: "urn:factory:common:ProjectId:1" },
          requestId: {
            description: "The client-generated request ID, visible only to the caller who submitted it.",
            type: "string",
            format: "uuid",
          },
          state: { $ref: "urn:factory:projects:InstanceProjectState:1" },
          since: { $ref: "urn:factory:common:Instant:1" },
          found: {
            type: "object",
            additionalProperties: false,
            required: [
              "repository",
              "account",
              "baseBranch",
              "team",
              "profile",
              "model",
              "workType",
              "allowedHosts",
              "skippedPaths",
            ],
            properties: {
              repository: { type: "string", minLength: 3, maxLength: 140 },
              account: { type: "string", minLength: 1, maxLength: 39 },
              baseBranch: { type: "string", minLength: 1, maxLength: 255 },
              team: { $ref: "urn:factory:projects:ProjectTeamMatch:1" },
              profile: { $ref: "urn:factory:common:Id:1" },
              model: { type: "string", minLength: 1, maxLength: 128 },
              workType: { type: "string", enum: ["ticket_without_validation", "ticket_with_review"] },
              allowedHosts: { type: "array", items: { type: "string", minLength: 1, maxLength: 253 } },
              skippedPaths: {
                description: "Protective path patterns from the source project that were omitted.",
                type: "array",
                items: { type: "string", minLength: 1 },
              },
            },
          },
          problem: {
            type: "object",
            additionalProperties: false,
            required: ["step", "code"],
            properties: {
              step: {
                description: "Checking, or the setup step that failed.",
                type: "string",
                pattern: "^[a-z][a-z0-9_]{0,63}$",
              },
              code: { $ref: "urn:factory:projects:ProjectRequestProblemCode:1" },
              subject: { $ref: "urn:factory:projects:ProjectName:1" },
              matches: { type: "array", items: { $ref: "urn:factory:projects:ProjectTeamMatch:1" } },
            },
          },
        },
      },
    },
  },
};
const schema44 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:Instant:1",
  title: "Instant",
  description:
    "A UTC instant in its one spelling, exactly what Date.prototype.toISOString produces. The wire form is this string, not the kernel Instant (epoch milliseconds).",
  type: "string",
  format: "date-time",
  pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$",
};
const schema45 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:projects:ProjectTeamMatch:1",
  title: "ProjectTeamMatch",
  $comment: "lifecycle: draft.",
  description: "A Linear team identified by its key and name.",
  type: "object",
  additionalProperties: false,
  required: ["key", "name"],
  properties: {
    key: { type: "string", minLength: 1, maxLength: 100 },
    name: { type: "string", minLength: 1, maxLength: 100 },
  },
};
const schema47 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:projects:ProjectRequestProblemCode:1",
  title: "ProjectRequestProblemCode",
  $comment: "lifecycle: draft.",
  description: "A reason a project request was refused.",
  type: "string",
  enum: [
    "repository_not_found",
    "repository_empty",
    "no_push_access",
    "github_login",
    "linear_login",
    "team_not_found",
    "team_ambiguous",
    "team_in_use",
    "repository_in_use",
    "name_in_use",
    "too_many_projects",
    "passthrough_on",
    "project_files_invalid",
    "factory_outdated",
    "setup_failed",
  ],
};
const pattern12 = new RegExp("^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$", "u");
const pattern14 = new RegExp("^[a-z][a-z0-9_]{0,63}$", "u");
const formats0 = req1.uuid;
const formats2 = req1["date-time"];
const func3 = Object.prototype.hasOwnProperty;
const func4 = req2.default;
function validate23(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:projects:InstanceProjects:1" */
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
    for (const key0 in data) {
      if (!(key0 === "acceptsProjects" || key0 === "closedBecause" || key0 === "projects")) {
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
    if (data.acceptsProjects !== undefined) {
      if (typeof data.acceptsProjects !== "boolean") {
        const err3 = {
          instancePath: instancePath + "/acceptsProjects",
          schemaPath: "#/properties/acceptsProjects/type",
          keyword: "type",
          params: { type: "boolean" },
          message: "must be boolean",
        };
        if (vErrors === null) {
          vErrors = [err3];
        } else {
          vErrors.push(err3);
        }
        errors++;
      }
    }
    if (data.closedBecause !== undefined) {
      let data1 = data.closedBecause;
      if (typeof data1 !== "string") {
        const err4 = {
          instancePath: instancePath + "/closedBecause",
          schemaPath: "#/properties/closedBecause/type",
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
      if (!(data1 === "maintenance" || data1 === "restart_needed" || data1 === "launcher_gone")) {
        const err5 = {
          instancePath: instancePath + "/closedBecause",
          schemaPath: "#/properties/closedBecause/enum",
          keyword: "enum",
          params: { allowedValues: schema40.properties.closedBecause.enum },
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
    if (data.projects !== undefined) {
      let data2 = data.projects;
      if (Array.isArray(data2)) {
        const len0 = data2.length;
        for (let i0 = 0; i0 < len0; i0++) {
          let data3 = data2[i0];
          if (data3 && typeof data3 == "object" && !Array.isArray(data3)) {
            if (data3.name === undefined) {
              const err6 = {
                instancePath: instancePath + "/projects/" + i0,
                schemaPath: "#/properties/projects/items/required",
                keyword: "required",
                params: { missingProperty: "name" },
                message: "must have required property '" + "name" + "'",
              };
              if (vErrors === null) {
                vErrors = [err6];
              } else {
                vErrors.push(err6);
              }
              errors++;
            }
            if (data3.state === undefined) {
              const err7 = {
                instancePath: instancePath + "/projects/" + i0,
                schemaPath: "#/properties/projects/items/required",
                keyword: "required",
                params: { missingProperty: "state" },
                message: "must have required property '" + "state" + "'",
              };
              if (vErrors === null) {
                vErrors = [err7];
              } else {
                vErrors.push(err7);
              }
              errors++;
            }
            for (const key1 in data3) {
              if (
                !(
                  key1 === "name" ||
                  key1 === "projectId" ||
                  key1 === "requestId" ||
                  key1 === "state" ||
                  key1 === "since" ||
                  key1 === "found" ||
                  key1 === "problem"
                )
              ) {
                const err8 = {
                  instancePath: instancePath + "/projects/" + i0,
                  schemaPath: "#/properties/projects/items/additionalProperties",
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
            if (data3.name !== undefined) {
              let data4 = data3.name;
              if (typeof data4 === "string") {
                if (!pattern4.test(data4)) {
                  const err9 = {
                    instancePath: instancePath + "/projects/" + i0 + "/name",
                    schemaPath: "urn:factory:projects:ProjectName:1/pattern",
                    keyword: "pattern",
                    params: { pattern: "^[a-z][a-z0-9-]{0,63}$" },
                    message: 'must match pattern "' + "^[a-z][a-z0-9-]{0,63}$" + '"',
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
                  instancePath: instancePath + "/projects/" + i0 + "/name",
                  schemaPath: "urn:factory:projects:ProjectName:1/type",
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
            if (data3.projectId !== undefined) {
              let data5 = data3.projectId;
              if (typeof data5 === "string") {
                if (!pattern5.test(data5)) {
                  const err11 = {
                    instancePath: instancePath + "/projects/" + i0 + "/projectId",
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
                  instancePath: instancePath + "/projects/" + i0 + "/projectId",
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
            if (data3.requestId !== undefined) {
              let data6 = data3.requestId;
              if (typeof data6 === "string") {
                if (!formats0(data6)) {
                  const err13 = {
                    instancePath: instancePath + "/projects/" + i0 + "/requestId",
                    schemaPath: "#/properties/projects/items/properties/requestId/format",
                    keyword: "format",
                    params: { format: "uuid" },
                    message: 'must match format "' + "uuid" + '"',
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
                  instancePath: instancePath + "/projects/" + i0 + "/requestId",
                  schemaPath: "#/properties/projects/items/properties/requestId/type",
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
              let data7 = data3.state;
              if (typeof data7 !== "string") {
                const err15 = {
                  instancePath: instancePath + "/projects/" + i0 + "/state",
                  schemaPath: "urn:factory:projects:InstanceProjectState:1/type",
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
                  data7 === "checking" ||
                  data7 === "setting_up" ||
                  data7 === "starting" ||
                  data7 === "ready" ||
                  data7 === "down" ||
                  data7 === "paused" ||
                  data7 === "refused" ||
                  data7 === "archived"
                )
              ) {
                const err16 = {
                  instancePath: instancePath + "/projects/" + i0 + "/state",
                  schemaPath: "urn:factory:projects:InstanceProjectState:1/enum",
                  keyword: "enum",
                  params: { allowedValues: schema39.enum },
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
            if (data3.since !== undefined) {
              let data8 = data3.since;
              if (typeof data8 === "string") {
                if (!pattern12.test(data8)) {
                  const err17 = {
                    instancePath: instancePath + "/projects/" + i0 + "/since",
                    schemaPath: "urn:factory:common:Instant:1/pattern",
                    keyword: "pattern",
                    params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
                    message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
                  };
                  if (vErrors === null) {
                    vErrors = [err17];
                  } else {
                    vErrors.push(err17);
                  }
                  errors++;
                }
                if (!formats2(data8)) {
                  const err18 = {
                    instancePath: instancePath + "/projects/" + i0 + "/since",
                    schemaPath: "urn:factory:common:Instant:1/format",
                    keyword: "format",
                    params: { format: "date-time" },
                    message: 'must match format "' + "date-time" + '"',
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
                  instancePath: instancePath + "/projects/" + i0 + "/since",
                  schemaPath: "urn:factory:common:Instant:1/type",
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
            if (data3.found !== undefined) {
              let data9 = data3.found;
              if (data9 && typeof data9 == "object" && !Array.isArray(data9)) {
                if (data9.repository === undefined) {
                  const err20 = {
                    instancePath: instancePath + "/projects/" + i0 + "/found",
                    schemaPath: "#/properties/projects/items/properties/found/required",
                    keyword: "required",
                    params: { missingProperty: "repository" },
                    message: "must have required property '" + "repository" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err20];
                  } else {
                    vErrors.push(err20);
                  }
                  errors++;
                }
                if (data9.account === undefined) {
                  const err21 = {
                    instancePath: instancePath + "/projects/" + i0 + "/found",
                    schemaPath: "#/properties/projects/items/properties/found/required",
                    keyword: "required",
                    params: { missingProperty: "account" },
                    message: "must have required property '" + "account" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err21];
                  } else {
                    vErrors.push(err21);
                  }
                  errors++;
                }
                if (data9.baseBranch === undefined) {
                  const err22 = {
                    instancePath: instancePath + "/projects/" + i0 + "/found",
                    schemaPath: "#/properties/projects/items/properties/found/required",
                    keyword: "required",
                    params: { missingProperty: "baseBranch" },
                    message: "must have required property '" + "baseBranch" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err22];
                  } else {
                    vErrors.push(err22);
                  }
                  errors++;
                }
                if (data9.team === undefined) {
                  const err23 = {
                    instancePath: instancePath + "/projects/" + i0 + "/found",
                    schemaPath: "#/properties/projects/items/properties/found/required",
                    keyword: "required",
                    params: { missingProperty: "team" },
                    message: "must have required property '" + "team" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err23];
                  } else {
                    vErrors.push(err23);
                  }
                  errors++;
                }
                if (data9.profile === undefined) {
                  const err24 = {
                    instancePath: instancePath + "/projects/" + i0 + "/found",
                    schemaPath: "#/properties/projects/items/properties/found/required",
                    keyword: "required",
                    params: { missingProperty: "profile" },
                    message: "must have required property '" + "profile" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err24];
                  } else {
                    vErrors.push(err24);
                  }
                  errors++;
                }
                if (data9.model === undefined) {
                  const err25 = {
                    instancePath: instancePath + "/projects/" + i0 + "/found",
                    schemaPath: "#/properties/projects/items/properties/found/required",
                    keyword: "required",
                    params: { missingProperty: "model" },
                    message: "must have required property '" + "model" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err25];
                  } else {
                    vErrors.push(err25);
                  }
                  errors++;
                }
                if (data9.workType === undefined) {
                  const err26 = {
                    instancePath: instancePath + "/projects/" + i0 + "/found",
                    schemaPath: "#/properties/projects/items/properties/found/required",
                    keyword: "required",
                    params: { missingProperty: "workType" },
                    message: "must have required property '" + "workType" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err26];
                  } else {
                    vErrors.push(err26);
                  }
                  errors++;
                }
                if (data9.allowedHosts === undefined) {
                  const err27 = {
                    instancePath: instancePath + "/projects/" + i0 + "/found",
                    schemaPath: "#/properties/projects/items/properties/found/required",
                    keyword: "required",
                    params: { missingProperty: "allowedHosts" },
                    message: "must have required property '" + "allowedHosts" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err27];
                  } else {
                    vErrors.push(err27);
                  }
                  errors++;
                }
                if (data9.skippedPaths === undefined) {
                  const err28 = {
                    instancePath: instancePath + "/projects/" + i0 + "/found",
                    schemaPath: "#/properties/projects/items/properties/found/required",
                    keyword: "required",
                    params: { missingProperty: "skippedPaths" },
                    message: "must have required property '" + "skippedPaths" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err28];
                  } else {
                    vErrors.push(err28);
                  }
                  errors++;
                }
                for (const key2 in data9) {
                  if (!func3.call(schema40.properties.projects.items.properties.found.properties, key2)) {
                    const err29 = {
                      instancePath: instancePath + "/projects/" + i0 + "/found",
                      schemaPath: "#/properties/projects/items/properties/found/additionalProperties",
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
                if (data9.repository !== undefined) {
                  let data10 = data9.repository;
                  if (typeof data10 === "string") {
                    if (func4(data10) > 140) {
                      const err30 = {
                        instancePath: instancePath + "/projects/" + i0 + "/found/repository",
                        schemaPath: "#/properties/projects/items/properties/found/properties/repository/maxLength",
                        keyword: "maxLength",
                        params: { limit: 140 },
                        message: "must NOT have more than 140 characters",
                      };
                      if (vErrors === null) {
                        vErrors = [err30];
                      } else {
                        vErrors.push(err30);
                      }
                      errors++;
                    }
                    if (func4(data10) < 3) {
                      const err31 = {
                        instancePath: instancePath + "/projects/" + i0 + "/found/repository",
                        schemaPath: "#/properties/projects/items/properties/found/properties/repository/minLength",
                        keyword: "minLength",
                        params: { limit: 3 },
                        message: "must NOT have fewer than 3 characters",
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
                      instancePath: instancePath + "/projects/" + i0 + "/found/repository",
                      schemaPath: "#/properties/projects/items/properties/found/properties/repository/type",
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
                if (data9.account !== undefined) {
                  let data11 = data9.account;
                  if (typeof data11 === "string") {
                    if (func4(data11) > 39) {
                      const err33 = {
                        instancePath: instancePath + "/projects/" + i0 + "/found/account",
                        schemaPath: "#/properties/projects/items/properties/found/properties/account/maxLength",
                        keyword: "maxLength",
                        params: { limit: 39 },
                        message: "must NOT have more than 39 characters",
                      };
                      if (vErrors === null) {
                        vErrors = [err33];
                      } else {
                        vErrors.push(err33);
                      }
                      errors++;
                    }
                    if (func4(data11) < 1) {
                      const err34 = {
                        instancePath: instancePath + "/projects/" + i0 + "/found/account",
                        schemaPath: "#/properties/projects/items/properties/found/properties/account/minLength",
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
                      instancePath: instancePath + "/projects/" + i0 + "/found/account",
                      schemaPath: "#/properties/projects/items/properties/found/properties/account/type",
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
                if (data9.baseBranch !== undefined) {
                  let data12 = data9.baseBranch;
                  if (typeof data12 === "string") {
                    if (func4(data12) > 255) {
                      const err36 = {
                        instancePath: instancePath + "/projects/" + i0 + "/found/baseBranch",
                        schemaPath: "#/properties/projects/items/properties/found/properties/baseBranch/maxLength",
                        keyword: "maxLength",
                        params: { limit: 255 },
                        message: "must NOT have more than 255 characters",
                      };
                      if (vErrors === null) {
                        vErrors = [err36];
                      } else {
                        vErrors.push(err36);
                      }
                      errors++;
                    }
                    if (func4(data12) < 1) {
                      const err37 = {
                        instancePath: instancePath + "/projects/" + i0 + "/found/baseBranch",
                        schemaPath: "#/properties/projects/items/properties/found/properties/baseBranch/minLength",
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
                      instancePath: instancePath + "/projects/" + i0 + "/found/baseBranch",
                      schemaPath: "#/properties/projects/items/properties/found/properties/baseBranch/type",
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
                if (data9.team !== undefined) {
                  let data13 = data9.team;
                  if (data13 && typeof data13 == "object" && !Array.isArray(data13)) {
                    if (data13.key === undefined) {
                      const err39 = {
                        instancePath: instancePath + "/projects/" + i0 + "/found/team",
                        schemaPath: "urn:factory:projects:ProjectTeamMatch:1/required",
                        keyword: "required",
                        params: { missingProperty: "key" },
                        message: "must have required property '" + "key" + "'",
                      };
                      if (vErrors === null) {
                        vErrors = [err39];
                      } else {
                        vErrors.push(err39);
                      }
                      errors++;
                    }
                    if (data13.name === undefined) {
                      const err40 = {
                        instancePath: instancePath + "/projects/" + i0 + "/found/team",
                        schemaPath: "urn:factory:projects:ProjectTeamMatch:1/required",
                        keyword: "required",
                        params: { missingProperty: "name" },
                        message: "must have required property '" + "name" + "'",
                      };
                      if (vErrors === null) {
                        vErrors = [err40];
                      } else {
                        vErrors.push(err40);
                      }
                      errors++;
                    }
                    for (const key3 in data13) {
                      if (!(key3 === "key" || key3 === "name")) {
                        const err41 = {
                          instancePath: instancePath + "/projects/" + i0 + "/found/team",
                          schemaPath: "urn:factory:projects:ProjectTeamMatch:1/additionalProperties",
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
                    if (data13.key !== undefined) {
                      let data14 = data13.key;
                      if (typeof data14 === "string") {
                        if (func4(data14) > 100) {
                          const err42 = {
                            instancePath: instancePath + "/projects/" + i0 + "/found/team/key",
                            schemaPath: "urn:factory:projects:ProjectTeamMatch:1/properties/key/maxLength",
                            keyword: "maxLength",
                            params: { limit: 100 },
                            message: "must NOT have more than 100 characters",
                          };
                          if (vErrors === null) {
                            vErrors = [err42];
                          } else {
                            vErrors.push(err42);
                          }
                          errors++;
                        }
                        if (func4(data14) < 1) {
                          const err43 = {
                            instancePath: instancePath + "/projects/" + i0 + "/found/team/key",
                            schemaPath: "urn:factory:projects:ProjectTeamMatch:1/properties/key/minLength",
                            keyword: "minLength",
                            params: { limit: 1 },
                            message: "must NOT have fewer than 1 characters",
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
                          instancePath: instancePath + "/projects/" + i0 + "/found/team/key",
                          schemaPath: "urn:factory:projects:ProjectTeamMatch:1/properties/key/type",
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
                    if (data13.name !== undefined) {
                      let data15 = data13.name;
                      if (typeof data15 === "string") {
                        if (func4(data15) > 100) {
                          const err45 = {
                            instancePath: instancePath + "/projects/" + i0 + "/found/team/name",
                            schemaPath: "urn:factory:projects:ProjectTeamMatch:1/properties/name/maxLength",
                            keyword: "maxLength",
                            params: { limit: 100 },
                            message: "must NOT have more than 100 characters",
                          };
                          if (vErrors === null) {
                            vErrors = [err45];
                          } else {
                            vErrors.push(err45);
                          }
                          errors++;
                        }
                        if (func4(data15) < 1) {
                          const err46 = {
                            instancePath: instancePath + "/projects/" + i0 + "/found/team/name",
                            schemaPath: "urn:factory:projects:ProjectTeamMatch:1/properties/name/minLength",
                            keyword: "minLength",
                            params: { limit: 1 },
                            message: "must NOT have fewer than 1 characters",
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
                          instancePath: instancePath + "/projects/" + i0 + "/found/team/name",
                          schemaPath: "urn:factory:projects:ProjectTeamMatch:1/properties/name/type",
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
                      instancePath: instancePath + "/projects/" + i0 + "/found/team",
                      schemaPath: "urn:factory:projects:ProjectTeamMatch:1/type",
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
                if (data9.profile !== undefined) {
                  let data16 = data9.profile;
                  if (typeof data16 === "string") {
                    if (!pattern5.test(data16)) {
                      const err49 = {
                        instancePath: instancePath + "/projects/" + i0 + "/found/profile",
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
                      instancePath: instancePath + "/projects/" + i0 + "/found/profile",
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
                if (data9.model !== undefined) {
                  let data17 = data9.model;
                  if (typeof data17 === "string") {
                    if (func4(data17) > 128) {
                      const err51 = {
                        instancePath: instancePath + "/projects/" + i0 + "/found/model",
                        schemaPath: "#/properties/projects/items/properties/found/properties/model/maxLength",
                        keyword: "maxLength",
                        params: { limit: 128 },
                        message: "must NOT have more than 128 characters",
                      };
                      if (vErrors === null) {
                        vErrors = [err51];
                      } else {
                        vErrors.push(err51);
                      }
                      errors++;
                    }
                    if (func4(data17) < 1) {
                      const err52 = {
                        instancePath: instancePath + "/projects/" + i0 + "/found/model",
                        schemaPath: "#/properties/projects/items/properties/found/properties/model/minLength",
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
                      instancePath: instancePath + "/projects/" + i0 + "/found/model",
                      schemaPath: "#/properties/projects/items/properties/found/properties/model/type",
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
                if (data9.workType !== undefined) {
                  let data18 = data9.workType;
                  if (typeof data18 !== "string") {
                    const err54 = {
                      instancePath: instancePath + "/projects/" + i0 + "/found/workType",
                      schemaPath: "#/properties/projects/items/properties/found/properties/workType/type",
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
                  if (!(data18 === "ticket_without_validation" || data18 === "ticket_with_review")) {
                    const err55 = {
                      instancePath: instancePath + "/projects/" + i0 + "/found/workType",
                      schemaPath: "#/properties/projects/items/properties/found/properties/workType/enum",
                      keyword: "enum",
                      params: {
                        allowedValues: schema40.properties.projects.items.properties.found.properties.workType.enum,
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
                if (data9.allowedHosts !== undefined) {
                  let data19 = data9.allowedHosts;
                  if (Array.isArray(data19)) {
                    const len1 = data19.length;
                    for (let i1 = 0; i1 < len1; i1++) {
                      let data20 = data19[i1];
                      if (typeof data20 === "string") {
                        if (func4(data20) > 253) {
                          const err56 = {
                            instancePath: instancePath + "/projects/" + i0 + "/found/allowedHosts/" + i1,
                            schemaPath:
                              "#/properties/projects/items/properties/found/properties/allowedHosts/items/maxLength",
                            keyword: "maxLength",
                            params: { limit: 253 },
                            message: "must NOT have more than 253 characters",
                          };
                          if (vErrors === null) {
                            vErrors = [err56];
                          } else {
                            vErrors.push(err56);
                          }
                          errors++;
                        }
                        if (func4(data20) < 1) {
                          const err57 = {
                            instancePath: instancePath + "/projects/" + i0 + "/found/allowedHosts/" + i1,
                            schemaPath:
                              "#/properties/projects/items/properties/found/properties/allowedHosts/items/minLength",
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
                          instancePath: instancePath + "/projects/" + i0 + "/found/allowedHosts/" + i1,
                          schemaPath: "#/properties/projects/items/properties/found/properties/allowedHosts/items/type",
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
                  } else {
                    const err59 = {
                      instancePath: instancePath + "/projects/" + i0 + "/found/allowedHosts",
                      schemaPath: "#/properties/projects/items/properties/found/properties/allowedHosts/type",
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
                if (data9.skippedPaths !== undefined) {
                  let data21 = data9.skippedPaths;
                  if (Array.isArray(data21)) {
                    const len2 = data21.length;
                    for (let i2 = 0; i2 < len2; i2++) {
                      let data22 = data21[i2];
                      if (typeof data22 === "string") {
                        if (func4(data22) < 1) {
                          const err60 = {
                            instancePath: instancePath + "/projects/" + i0 + "/found/skippedPaths/" + i2,
                            schemaPath:
                              "#/properties/projects/items/properties/found/properties/skippedPaths/items/minLength",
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
                          instancePath: instancePath + "/projects/" + i0 + "/found/skippedPaths/" + i2,
                          schemaPath: "#/properties/projects/items/properties/found/properties/skippedPaths/items/type",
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
                  } else {
                    const err62 = {
                      instancePath: instancePath + "/projects/" + i0 + "/found/skippedPaths",
                      schemaPath: "#/properties/projects/items/properties/found/properties/skippedPaths/type",
                      keyword: "type",
                      params: { type: "array" },
                      message: "must be array",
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
                  instancePath: instancePath + "/projects/" + i0 + "/found",
                  schemaPath: "#/properties/projects/items/properties/found/type",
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
            }
            if (data3.problem !== undefined) {
              let data23 = data3.problem;
              if (data23 && typeof data23 == "object" && !Array.isArray(data23)) {
                if (data23.step === undefined) {
                  const err64 = {
                    instancePath: instancePath + "/projects/" + i0 + "/problem",
                    schemaPath: "#/properties/projects/items/properties/problem/required",
                    keyword: "required",
                    params: { missingProperty: "step" },
                    message: "must have required property '" + "step" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err64];
                  } else {
                    vErrors.push(err64);
                  }
                  errors++;
                }
                if (data23.code === undefined) {
                  const err65 = {
                    instancePath: instancePath + "/projects/" + i0 + "/problem",
                    schemaPath: "#/properties/projects/items/properties/problem/required",
                    keyword: "required",
                    params: { missingProperty: "code" },
                    message: "must have required property '" + "code" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err65];
                  } else {
                    vErrors.push(err65);
                  }
                  errors++;
                }
                for (const key4 in data23) {
                  if (!(key4 === "step" || key4 === "code" || key4 === "subject" || key4 === "matches")) {
                    const err66 = {
                      instancePath: instancePath + "/projects/" + i0 + "/problem",
                      schemaPath: "#/properties/projects/items/properties/problem/additionalProperties",
                      keyword: "additionalProperties",
                      params: { additionalProperty: key4 },
                      message: "must NOT have additional properties",
                    };
                    if (vErrors === null) {
                      vErrors = [err66];
                    } else {
                      vErrors.push(err66);
                    }
                    errors++;
                  }
                }
                if (data23.step !== undefined) {
                  let data24 = data23.step;
                  if (typeof data24 === "string") {
                    if (!pattern14.test(data24)) {
                      const err67 = {
                        instancePath: instancePath + "/projects/" + i0 + "/problem/step",
                        schemaPath: "#/properties/projects/items/properties/problem/properties/step/pattern",
                        keyword: "pattern",
                        params: { pattern: "^[a-z][a-z0-9_]{0,63}$" },
                        message: 'must match pattern "' + "^[a-z][a-z0-9_]{0,63}$" + '"',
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
                      instancePath: instancePath + "/projects/" + i0 + "/problem/step",
                      schemaPath: "#/properties/projects/items/properties/problem/properties/step/type",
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
                if (data23.code !== undefined) {
                  let data25 = data23.code;
                  if (typeof data25 !== "string") {
                    const err69 = {
                      instancePath: instancePath + "/projects/" + i0 + "/problem/code",
                      schemaPath: "urn:factory:projects:ProjectRequestProblemCode:1/type",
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
                  if (
                    !(
                      data25 === "repository_not_found" ||
                      data25 === "repository_empty" ||
                      data25 === "no_push_access" ||
                      data25 === "github_login" ||
                      data25 === "linear_login" ||
                      data25 === "team_not_found" ||
                      data25 === "team_ambiguous" ||
                      data25 === "team_in_use" ||
                      data25 === "repository_in_use" ||
                      data25 === "name_in_use" ||
                      data25 === "too_many_projects" ||
                      data25 === "passthrough_on" ||
                      data25 === "project_files_invalid" ||
                      data25 === "factory_outdated" ||
                      data25 === "setup_failed"
                    )
                  ) {
                    const err70 = {
                      instancePath: instancePath + "/projects/" + i0 + "/problem/code",
                      schemaPath: "urn:factory:projects:ProjectRequestProblemCode:1/enum",
                      keyword: "enum",
                      params: { allowedValues: schema47.enum },
                      message: "must be equal to one of the allowed values",
                    };
                    if (vErrors === null) {
                      vErrors = [err70];
                    } else {
                      vErrors.push(err70);
                    }
                    errors++;
                  }
                }
                if (data23.subject !== undefined) {
                  let data26 = data23.subject;
                  if (typeof data26 === "string") {
                    if (!pattern4.test(data26)) {
                      const err71 = {
                        instancePath: instancePath + "/projects/" + i0 + "/problem/subject",
                        schemaPath: "urn:factory:projects:ProjectName:1/pattern",
                        keyword: "pattern",
                        params: { pattern: "^[a-z][a-z0-9-]{0,63}$" },
                        message: 'must match pattern "' + "^[a-z][a-z0-9-]{0,63}$" + '"',
                      };
                      if (vErrors === null) {
                        vErrors = [err71];
                      } else {
                        vErrors.push(err71);
                      }
                      errors++;
                    }
                  } else {
                    const err72 = {
                      instancePath: instancePath + "/projects/" + i0 + "/problem/subject",
                      schemaPath: "urn:factory:projects:ProjectName:1/type",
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
                }
                if (data23.matches !== undefined) {
                  let data27 = data23.matches;
                  if (Array.isArray(data27)) {
                    const len3 = data27.length;
                    for (let i3 = 0; i3 < len3; i3++) {
                      let data28 = data27[i3];
                      if (data28 && typeof data28 == "object" && !Array.isArray(data28)) {
                        if (data28.key === undefined) {
                          const err73 = {
                            instancePath: instancePath + "/projects/" + i0 + "/problem/matches/" + i3,
                            schemaPath: "urn:factory:projects:ProjectTeamMatch:1/required",
                            keyword: "required",
                            params: { missingProperty: "key" },
                            message: "must have required property '" + "key" + "'",
                          };
                          if (vErrors === null) {
                            vErrors = [err73];
                          } else {
                            vErrors.push(err73);
                          }
                          errors++;
                        }
                        if (data28.name === undefined) {
                          const err74 = {
                            instancePath: instancePath + "/projects/" + i0 + "/problem/matches/" + i3,
                            schemaPath: "urn:factory:projects:ProjectTeamMatch:1/required",
                            keyword: "required",
                            params: { missingProperty: "name" },
                            message: "must have required property '" + "name" + "'",
                          };
                          if (vErrors === null) {
                            vErrors = [err74];
                          } else {
                            vErrors.push(err74);
                          }
                          errors++;
                        }
                        for (const key5 in data28) {
                          if (!(key5 === "key" || key5 === "name")) {
                            const err75 = {
                              instancePath: instancePath + "/projects/" + i0 + "/problem/matches/" + i3,
                              schemaPath: "urn:factory:projects:ProjectTeamMatch:1/additionalProperties",
                              keyword: "additionalProperties",
                              params: { additionalProperty: key5 },
                              message: "must NOT have additional properties",
                            };
                            if (vErrors === null) {
                              vErrors = [err75];
                            } else {
                              vErrors.push(err75);
                            }
                            errors++;
                          }
                        }
                        if (data28.key !== undefined) {
                          let data29 = data28.key;
                          if (typeof data29 === "string") {
                            if (func4(data29) > 100) {
                              const err76 = {
                                instancePath: instancePath + "/projects/" + i0 + "/problem/matches/" + i3 + "/key",
                                schemaPath: "urn:factory:projects:ProjectTeamMatch:1/properties/key/maxLength",
                                keyword: "maxLength",
                                params: { limit: 100 },
                                message: "must NOT have more than 100 characters",
                              };
                              if (vErrors === null) {
                                vErrors = [err76];
                              } else {
                                vErrors.push(err76);
                              }
                              errors++;
                            }
                            if (func4(data29) < 1) {
                              const err77 = {
                                instancePath: instancePath + "/projects/" + i0 + "/problem/matches/" + i3 + "/key",
                                schemaPath: "urn:factory:projects:ProjectTeamMatch:1/properties/key/minLength",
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
                              instancePath: instancePath + "/projects/" + i0 + "/problem/matches/" + i3 + "/key",
                              schemaPath: "urn:factory:projects:ProjectTeamMatch:1/properties/key/type",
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
                        if (data28.name !== undefined) {
                          let data30 = data28.name;
                          if (typeof data30 === "string") {
                            if (func4(data30) > 100) {
                              const err79 = {
                                instancePath: instancePath + "/projects/" + i0 + "/problem/matches/" + i3 + "/name",
                                schemaPath: "urn:factory:projects:ProjectTeamMatch:1/properties/name/maxLength",
                                keyword: "maxLength",
                                params: { limit: 100 },
                                message: "must NOT have more than 100 characters",
                              };
                              if (vErrors === null) {
                                vErrors = [err79];
                              } else {
                                vErrors.push(err79);
                              }
                              errors++;
                            }
                            if (func4(data30) < 1) {
                              const err80 = {
                                instancePath: instancePath + "/projects/" + i0 + "/problem/matches/" + i3 + "/name",
                                schemaPath: "urn:factory:projects:ProjectTeamMatch:1/properties/name/minLength",
                                keyword: "minLength",
                                params: { limit: 1 },
                                message: "must NOT have fewer than 1 characters",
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
                              instancePath: instancePath + "/projects/" + i0 + "/problem/matches/" + i3 + "/name",
                              schemaPath: "urn:factory:projects:ProjectTeamMatch:1/properties/name/type",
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
                          instancePath: instancePath + "/projects/" + i0 + "/problem/matches/" + i3,
                          schemaPath: "urn:factory:projects:ProjectTeamMatch:1/type",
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
                    }
                  } else {
                    const err83 = {
                      instancePath: instancePath + "/projects/" + i0 + "/problem/matches",
                      schemaPath: "#/properties/projects/items/properties/problem/properties/matches/type",
                      keyword: "type",
                      params: { type: "array" },
                      message: "must be array",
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
                  instancePath: instancePath + "/projects/" + i0 + "/problem",
                  schemaPath: "#/properties/projects/items/properties/problem/type",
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
              instancePath: instancePath + "/projects/" + i0,
              schemaPath: "#/properties/projects/items/type",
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
        }
      } else {
        const err86 = {
          instancePath: instancePath + "/projects",
          schemaPath: "#/properties/projects/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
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
      instancePath,
      schemaPath: "#/type",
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
  validate23.errors = vErrors;
  return errors === 0;
}
validate23.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateNonProjectOperationId = validate24;
function validate24(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:projects:NonProjectOperationId:1" */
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
  validate24.errors = vErrors;
  return errors === 0;
}
validate24.evaluated = { dynamicProps: false, dynamicItems: false };
export const validateProjectCapabilities = validate25;
const schema51 = {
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
const schema55 = {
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
    "CancelWork",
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
    "GetSettingsChallenge",
    "GetSpend",
    "GetTicket",
    "GetTicketQueue",
    "GetWorkContext",
    "GetWorkProgress",
    "GetWorkReason",
    "GetWorkReview",
    "GetWorkStatus",
    "GetWriterConversation",
    "GetWriterTalk",
    "HumanReport",
    "IssueApprovalChallenge",
    "IssueSettingsChallenge",
    "ListHumanSteps",
    "ListLeases",
    "ListWork",
    "PauseWork",
    "PrepareEnrollment",
    "RegisterResource",
    "ReleaseLease",
    "RenewLease",
    "RequestInteractiveAttach",
    "ResumeWork",
    "RetireResource",
    "SendBackApproval",
    "StopWork",
    "SubmitApprovalDecision",
    "SubmitAttachInstruction",
    "SubmitDirection",
    "SubmitIntake",
    "SubmitSteer",
    "UpdateProjectSettings",
    "UploadEnrollmentSecret",
    "VerifySettingsChallenge",
    "WithdrawApproval",
  ],
};
function validate25(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:projects:ProjectCapabilities:1" */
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
                  params: { allowedValues: schema51.properties.channels.items.properties.delivery.enum },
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
  validate25.errors = vErrors;
  return errors === 0;
}
validate25.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateProjectCreated = validate26;
const schema58 = {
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
function validate26(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:projects:ProjectCreated:1" */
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
        if (!pattern12.test(data1)) {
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
        if (!formats2(data1)) {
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
  validate26.errors = vErrors;
  return errors === 0;
}
validate26.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateProjectLifecycleCommand = validate27;
const schema61 = {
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
function validate27(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:projects:ProjectLifecycleCommand:1" */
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
  validate27.errors = vErrors;
  evaluated0.props = props0;
  return errors === 0;
}
validate27.evaluated = { dynamicProps: true, dynamicItems: false };
export const validateProjectName = validate28;
function validate28(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:projects:ProjectName:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate28.evaluated;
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
  validate28.errors = vErrors;
  return errors === 0;
}
validate28.evaluated = { dynamicProps: false, dynamicItems: false };
export const validateProjectOperationId = validate29;
function validate29(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:projects:ProjectOperationId:1" */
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
  validate29.errors = vErrors;
  return errors === 0;
}
validate29.evaluated = { dynamicProps: false, dynamicItems: false };
export const validateProjectRequestProblemCode = validate30;
function validate30(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:projects:ProjectRequestProblemCode:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate30.evaluated;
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
      data === "repository_not_found" ||
      data === "repository_empty" ||
      data === "no_push_access" ||
      data === "github_login" ||
      data === "linear_login" ||
      data === "team_not_found" ||
      data === "team_ambiguous" ||
      data === "team_in_use" ||
      data === "repository_in_use" ||
      data === "name_in_use" ||
      data === "too_many_projects" ||
      data === "passthrough_on" ||
      data === "project_files_invalid" ||
      data === "factory_outdated" ||
      data === "setup_failed"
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
  validate30.errors = vErrors;
  return errors === 0;
}
validate30.evaluated = { dynamicProps: false, dynamicItems: false };
export const validateProjectTeamMatch = validate31;
function validate31(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:projects:ProjectTeamMatch:1" */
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
    for (const key0 in data) {
      if (!(key0 === "key" || key0 === "name")) {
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
    if (data.key !== undefined) {
      let data0 = data.key;
      if (typeof data0 === "string") {
        if (func4(data0) > 100) {
          const err3 = {
            instancePath: instancePath + "/key",
            schemaPath: "#/properties/key/maxLength",
            keyword: "maxLength",
            params: { limit: 100 },
            message: "must NOT have more than 100 characters",
          };
          if (vErrors === null) {
            vErrors = [err3];
          } else {
            vErrors.push(err3);
          }
          errors++;
        }
        if (func4(data0) < 1) {
          const err4 = {
            instancePath: instancePath + "/key",
            schemaPath: "#/properties/key/minLength",
            keyword: "minLength",
            params: { limit: 1 },
            message: "must NOT have fewer than 1 characters",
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
          instancePath: instancePath + "/key",
          schemaPath: "#/properties/key/type",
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
        if (func4(data1) > 100) {
          const err6 = {
            instancePath: instancePath + "/name",
            schemaPath: "#/properties/name/maxLength",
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
        if (func4(data1) < 1) {
          const err7 = {
            instancePath: instancePath + "/name",
            schemaPath: "#/properties/name/minLength",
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
          instancePath: instancePath + "/name",
          schemaPath: "#/properties/name/type",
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
  validate31.errors = vErrors;
  return errors === 0;
}
validate31.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateRequestProjectInput = validate32;
const schema68 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:projects:RequestProjectInput:1",
  title: "RequestProjectInput",
  $comment: "lifecycle: draft.",
  description:
    "Request a project from a GitHub repository and a Linear team. Reusing the client-generated requestId with the same content returns the same request. Reusing it with different content gives IDEMPOTENCY_CONFLICT.",
  type: "object",
  additionalProperties: false,
  required: ["requestId", "repository", "linearTeam"],
  properties: {
    requestId: { type: "string", format: "uuid" },
    repository: {
      type: "string",
      minLength: 3,
      maxLength: 159,
      pattern:
        "^(?:https://github\\.com/)?[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?/(?!\\.{1,2}$)[A-Za-z0-9._-]{1,100}$",
    },
    linearTeam: {
      type: "string",
      minLength: 1,
      maxLength: 100,
      pattern: "^[^\\p{C}\\p{Z}](?:[^\\p{C}\\p{Zl}\\p{Zp}]*[^\\p{C}\\p{Z}])?$",
    },
    name: { $ref: "urn:factory:projects:ProjectName:1" },
  },
};
const pattern29 = new RegExp(
  "^(?:https://github\\.com/)?[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?/(?!\\.{1,2}$)[A-Za-z0-9._-]{1,100}$",
  "u",
);
const pattern30 = new RegExp("^[^\\p{C}\\p{Z}](?:[^\\p{C}\\p{Zl}\\p{Zp}]*[^\\p{C}\\p{Z}])?$", "u");
function validate32(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:projects:RequestProjectInput:1" */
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
      if (!(key0 === "requestId" || key0 === "repository" || key0 === "linearTeam" || key0 === "name")) {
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
        if (!formats0(data0)) {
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
        if (func4(data1) > 159) {
          const err6 = {
            instancePath: instancePath + "/repository",
            schemaPath: "#/properties/repository/maxLength",
            keyword: "maxLength",
            params: { limit: 159 },
            message: "must NOT have more than 159 characters",
          };
          if (vErrors === null) {
            vErrors = [err6];
          } else {
            vErrors.push(err6);
          }
          errors++;
        }
        if (func4(data1) < 3) {
          const err7 = {
            instancePath: instancePath + "/repository",
            schemaPath: "#/properties/repository/minLength",
            keyword: "minLength",
            params: { limit: 3 },
            message: "must NOT have fewer than 3 characters",
          };
          if (vErrors === null) {
            vErrors = [err7];
          } else {
            vErrors.push(err7);
          }
          errors++;
        }
        if (!pattern29.test(data1)) {
          const err8 = {
            instancePath: instancePath + "/repository",
            schemaPath: "#/properties/repository/pattern",
            keyword: "pattern",
            params: {
              pattern:
                "^(?:https://github\\.com/)?[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?/(?!\\.{1,2}$)[A-Za-z0-9._-]{1,100}$",
            },
            message:
              'must match pattern "' +
              "^(?:https://github\\.com/)?[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?/(?!\\.{1,2}$)[A-Za-z0-9._-]{1,100}$" +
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
          instancePath: instancePath + "/repository",
          schemaPath: "#/properties/repository/type",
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
    if (data.linearTeam !== undefined) {
      let data2 = data.linearTeam;
      if (typeof data2 === "string") {
        if (func4(data2) > 100) {
          const err10 = {
            instancePath: instancePath + "/linearTeam",
            schemaPath: "#/properties/linearTeam/maxLength",
            keyword: "maxLength",
            params: { limit: 100 },
            message: "must NOT have more than 100 characters",
          };
          if (vErrors === null) {
            vErrors = [err10];
          } else {
            vErrors.push(err10);
          }
          errors++;
        }
        if (func4(data2) < 1) {
          const err11 = {
            instancePath: instancePath + "/linearTeam",
            schemaPath: "#/properties/linearTeam/minLength",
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
        if (!pattern30.test(data2)) {
          const err12 = {
            instancePath: instancePath + "/linearTeam",
            schemaPath: "#/properties/linearTeam/pattern",
            keyword: "pattern",
            params: { pattern: "^[^\\p{C}\\p{Z}](?:[^\\p{C}\\p{Zl}\\p{Zp}]*[^\\p{C}\\p{Z}])?$" },
            message: 'must match pattern "' + "^[^\\p{C}\\p{Z}](?:[^\\p{C}\\p{Zl}\\p{Zp}]*[^\\p{C}\\p{Z}])?$" + '"',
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
          instancePath: instancePath + "/linearTeam",
          schemaPath: "#/properties/linearTeam/type",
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
    if (data.name !== undefined) {
      let data3 = data.name;
      if (typeof data3 === "string") {
        if (!pattern4.test(data3)) {
          const err14 = {
            instancePath: instancePath + "/name",
            schemaPath: "urn:factory:projects:ProjectName:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[a-z][a-z0-9-]{0,63}$" },
            message: 'must match pattern "' + "^[a-z][a-z0-9-]{0,63}$" + '"',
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
          instancePath: instancePath + "/name",
          schemaPath: "urn:factory:projects:ProjectName:1/type",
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
  validate32.errors = vErrors;
  return errors === 0;
}
validate32.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateRequestProjectResult = validate33;
const schema70 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:projects:RequestProjectResult:1",
  title: "RequestProjectResult",
  $comment: "lifecycle: draft.",
  description: "The status of the accepted request, also visible on the instance project list.",
  type: "object",
  additionalProperties: false,
  required: ["requestId", "name", "state", "since"],
  properties: {
    requestId: { type: "string", format: "uuid" },
    name: { $ref: "urn:factory:projects:ProjectName:1" },
    state: { $ref: "urn:factory:projects:InstanceProjectState:1" },
    since: { $ref: "urn:factory:common:Instant:1" },
  },
};
function validate33(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:projects:RequestProjectResult:1" */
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
    for (const key0 in data) {
      if (!(key0 === "requestId" || key0 === "name" || key0 === "state" || key0 === "since")) {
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
    if (data.requestId !== undefined) {
      let data0 = data.requestId;
      if (typeof data0 === "string") {
        if (!formats0(data0)) {
          const err5 = {
            instancePath: instancePath + "/requestId",
            schemaPath: "#/properties/requestId/format",
            keyword: "format",
            params: { format: "uuid" },
            message: 'must match format "' + "uuid" + '"',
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
          schemaPath: "#/properties/requestId/type",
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
    if (data.name !== undefined) {
      let data1 = data.name;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
          const err7 = {
            instancePath: instancePath + "/name",
            schemaPath: "urn:factory:projects:ProjectName:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[a-z][a-z0-9-]{0,63}$" },
            message: 'must match pattern "' + "^[a-z][a-z0-9-]{0,63}$" + '"',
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
          instancePath: instancePath + "/name",
          schemaPath: "urn:factory:projects:ProjectName:1/type",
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
    if (data.state !== undefined) {
      let data2 = data.state;
      if (typeof data2 !== "string") {
        const err9 = {
          instancePath: instancePath + "/state",
          schemaPath: "urn:factory:projects:InstanceProjectState:1/type",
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
      if (
        !(
          data2 === "checking" ||
          data2 === "setting_up" ||
          data2 === "starting" ||
          data2 === "ready" ||
          data2 === "down" ||
          data2 === "paused" ||
          data2 === "refused" ||
          data2 === "archived"
        )
      ) {
        const err10 = {
          instancePath: instancePath + "/state",
          schemaPath: "urn:factory:projects:InstanceProjectState:1/enum",
          keyword: "enum",
          params: { allowedValues: schema39.enum },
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
    if (data.since !== undefined) {
      let data3 = data.since;
      if (typeof data3 === "string") {
        if (!pattern12.test(data3)) {
          const err11 = {
            instancePath: instancePath + "/since",
            schemaPath: "urn:factory:common:Instant:1/pattern",
            keyword: "pattern",
            params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
            message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err11];
          } else {
            vErrors.push(err11);
          }
          errors++;
        }
        if (!formats2(data3)) {
          const err12 = {
            instancePath: instancePath + "/since",
            schemaPath: "urn:factory:common:Instant:1/format",
            keyword: "format",
            params: { format: "date-time" },
            message: 'must match format "' + "date-time" + '"',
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
          instancePath: instancePath + "/since",
          schemaPath: "urn:factory:common:Instant:1/type",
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
  validate33.errors = vErrors;
  return errors === 0;
}
validate33.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
