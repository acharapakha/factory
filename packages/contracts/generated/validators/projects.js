import * as req0__ns from "ajv/dist/runtime/equal.js";

const req0 = req0__ns.default ?? req0__ns;

import * as req1__ns from "../../src/formats.ts";

const req1 = req1__ns.default ?? req1__ns;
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
  required: ["versions", "authorizedChoices"],
  properties: {
    versions: { $ref: "urn:factory:bootstrap:VersionsResponse:1" },
    authorizedChoices: {
      description: "Only projects the caller can currently see and select. An empty list exposes no other projects.",
      type: "array",
      items: { $ref: "urn:factory:common:ProjectId:1" },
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
const pattern4 = new RegExp("^[a-z][a-z0-9-]{0,63}$", "u");
const pattern5 = new RegExp("^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$", "u");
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
    for (const key0 in data) {
      if (!(key0 === "versions" || key0 === "authorizedChoices")) {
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
    if (data.versions !== undefined) {
      let data0 = data.versions;
      if (data0 && typeof data0 == "object" && !Array.isArray(data0)) {
        if (data0.bootstrap === undefined) {
          const err3 = {
            instancePath: instancePath + "/versions",
            schemaPath: "urn:factory:bootstrap:VersionsResponse:1/required",
            keyword: "required",
            params: { missingProperty: "bootstrap" },
            message: "must have required property '" + "bootstrap" + "'",
          };
          if (vErrors === null) {
            vErrors = [err3];
          } else {
            vErrors.push(err3);
          }
          errors++;
        }
        if (data0.families === undefined) {
          const err4 = {
            instancePath: instancePath + "/versions",
            schemaPath: "urn:factory:bootstrap:VersionsResponse:1/required",
            keyword: "required",
            params: { missingProperty: "families" },
            message: "must have required property '" + "families" + "'",
          };
          if (vErrors === null) {
            vErrors = [err4];
          } else {
            vErrors.push(err4);
          }
          errors++;
        }
        for (const key1 in data0) {
          if (!(key1 === "bootstrap" || key1 === "families")) {
            const err5 = {
              instancePath: instancePath + "/versions",
              schemaPath: "urn:factory:bootstrap:VersionsResponse:1/additionalProperties",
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
        if (data0.bootstrap !== undefined) {
          if (1 !== data0.bootstrap) {
            const err6 = {
              instancePath: instancePath + "/versions/bootstrap",
              schemaPath: "urn:factory:bootstrap:VersionsResponse:1/properties/bootstrap/const",
              keyword: "const",
              params: { allowedValue: 1 },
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
        if (data0.families !== undefined) {
          let data2 = data0.families;
          if (Array.isArray(data2)) {
            const len0 = data2.length;
            for (let i0 = 0; i0 < len0; i0++) {
              let data3 = data2[i0];
              if (data3 && typeof data3 == "object" && !Array.isArray(data3)) {
                if (data3.family === undefined) {
                  const err7 = {
                    instancePath: instancePath + "/versions/families/" + i0,
                    schemaPath: "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/required",
                    keyword: "required",
                    params: { missingProperty: "family" },
                    message: "must have required property '" + "family" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err7];
                  } else {
                    vErrors.push(err7);
                  }
                  errors++;
                }
                if (data3.majors === undefined) {
                  const err8 = {
                    instancePath: instancePath + "/versions/families/" + i0,
                    schemaPath: "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/required",
                    keyword: "required",
                    params: { missingProperty: "majors" },
                    message: "must have required property '" + "majors" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err8];
                  } else {
                    vErrors.push(err8);
                  }
                  errors++;
                }
                if (data3.current === undefined) {
                  const err9 = {
                    instancePath: instancePath + "/versions/families/" + i0,
                    schemaPath: "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/required",
                    keyword: "required",
                    params: { missingProperty: "current" },
                    message: "must have required property '" + "current" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err9];
                  } else {
                    vErrors.push(err9);
                  }
                  errors++;
                }
                if (data3.deprecated === undefined) {
                  const err10 = {
                    instancePath: instancePath + "/versions/families/" + i0,
                    schemaPath: "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/required",
                    keyword: "required",
                    params: { missingProperty: "deprecated" },
                    message: "must have required property '" + "deprecated" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err10];
                  } else {
                    vErrors.push(err10);
                  }
                  errors++;
                }
                for (const key2 in data3) {
                  if (!(key2 === "family" || key2 === "majors" || key2 === "current" || key2 === "deprecated")) {
                    const err11 = {
                      instancePath: instancePath + "/versions/families/" + i0,
                      schemaPath:
                        "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/additionalProperties",
                      keyword: "additionalProperties",
                      params: { additionalProperty: key2 },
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
                if (data3.family !== undefined) {
                  let data4 = data3.family;
                  if (typeof data4 === "string") {
                    if (!pattern4.test(data4)) {
                      const err12 = {
                        instancePath: instancePath + "/versions/families/" + i0 + "/family",
                        schemaPath:
                          "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/properties/family/pattern",
                        keyword: "pattern",
                        params: { pattern: "^[a-z][a-z0-9-]{0,63}$" },
                        message: 'must match pattern "' + "^[a-z][a-z0-9-]{0,63}$" + '"',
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
                      instancePath: instancePath + "/versions/families/" + i0 + "/family",
                      schemaPath:
                        "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/properties/family/type",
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
                if (data3.majors !== undefined) {
                  let data5 = data3.majors;
                  if (Array.isArray(data5)) {
                    if (data5.length < 1) {
                      const err14 = {
                        instancePath: instancePath + "/versions/families/" + i0 + "/majors",
                        schemaPath:
                          "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/properties/majors/minItems",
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
                    const len1 = data5.length;
                    for (let i1 = 0; i1 < len1; i1++) {
                      let data6 = data5[i1];
                      if (!(typeof data6 == "number" && !(data6 % 1) && !isNaN(data6) && isFinite(data6))) {
                        const err15 = {
                          instancePath: instancePath + "/versions/families/" + i0 + "/majors/" + i1,
                          schemaPath:
                            "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/properties/majors/items/type",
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
                      if (typeof data6 == "number" && isFinite(data6)) {
                        if (data6 > 9007199254740991 || isNaN(data6)) {
                          const err16 = {
                            instancePath: instancePath + "/versions/families/" + i0 + "/majors/" + i1,
                            schemaPath:
                              "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/properties/majors/items/maximum",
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
                        if (data6 < 1 || isNaN(data6)) {
                          const err17 = {
                            instancePath: instancePath + "/versions/families/" + i0 + "/majors/" + i1,
                            schemaPath:
                              "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/properties/majors/items/minimum",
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
                          const err18 = {
                            instancePath: instancePath + "/versions/families/" + i0 + "/majors",
                            schemaPath:
                              "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/properties/majors/uniqueItems",
                            keyword: "uniqueItems",
                            params: { i: i2, j: j0 },
                            message: "must NOT have duplicate items (items ## " + j0 + " and " + i2 + " are identical)",
                          };
                          if (vErrors === null) {
                            vErrors = [err18];
                          } else {
                            vErrors.push(err18);
                          }
                          errors++;
                          break;
                        }
                        indices0[item0] = i2;
                      }
                    }
                  } else {
                    const err19 = {
                      instancePath: instancePath + "/versions/families/" + i0 + "/majors",
                      schemaPath:
                        "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/properties/majors/type",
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
                if (data3.current !== undefined) {
                  let data7 = data3.current;
                  if (!(typeof data7 == "number" && !(data7 % 1) && !isNaN(data7) && isFinite(data7))) {
                    const err20 = {
                      instancePath: instancePath + "/versions/families/" + i0 + "/current",
                      schemaPath:
                        "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/properties/current/type",
                      keyword: "type",
                      params: { type: "integer" },
                      message: "must be integer",
                    };
                    if (vErrors === null) {
                      vErrors = [err20];
                    } else {
                      vErrors.push(err20);
                    }
                    errors++;
                  }
                  if (typeof data7 == "number" && isFinite(data7)) {
                    if (data7 > 9007199254740991 || isNaN(data7)) {
                      const err21 = {
                        instancePath: instancePath + "/versions/families/" + i0 + "/current",
                        schemaPath:
                          "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/properties/current/maximum",
                        keyword: "maximum",
                        params: { comparison: "<=", limit: 9007199254740991 },
                        message: "must be <= 9007199254740991",
                      };
                      if (vErrors === null) {
                        vErrors = [err21];
                      } else {
                        vErrors.push(err21);
                      }
                      errors++;
                    }
                    if (data7 < 1 || isNaN(data7)) {
                      const err22 = {
                        instancePath: instancePath + "/versions/families/" + i0 + "/current",
                        schemaPath:
                          "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/properties/current/minimum",
                        keyword: "minimum",
                        params: { comparison: ">=", limit: 1 },
                        message: "must be >= 1",
                      };
                      if (vErrors === null) {
                        vErrors = [err22];
                      } else {
                        vErrors.push(err22);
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
                        const err23 = {
                          instancePath: instancePath + "/versions/families/" + i0 + "/deprecated/" + i3,
                          schemaPath:
                            "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/properties/deprecated/items/type",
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
                      if (typeof data9 == "number" && isFinite(data9)) {
                        if (data9 > 9007199254740991 || isNaN(data9)) {
                          const err24 = {
                            instancePath: instancePath + "/versions/families/" + i0 + "/deprecated/" + i3,
                            schemaPath:
                              "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/properties/deprecated/items/maximum",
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
                        if (data9 < 1 || isNaN(data9)) {
                          const err25 = {
                            instancePath: instancePath + "/versions/families/" + i0 + "/deprecated/" + i3,
                            schemaPath:
                              "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/properties/deprecated/items/minimum",
                            keyword: "minimum",
                            params: { comparison: ">=", limit: 1 },
                            message: "must be >= 1",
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
                          const err26 = {
                            instancePath: instancePath + "/versions/families/" + i0 + "/deprecated",
                            schemaPath:
                              "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/properties/deprecated/uniqueItems",
                            keyword: "uniqueItems",
                            params: { i: i4, j: j1 },
                            message: "must NOT have duplicate items (items ## " + j1 + " and " + i4 + " are identical)",
                          };
                          if (vErrors === null) {
                            vErrors = [err26];
                          } else {
                            vErrors.push(err26);
                          }
                          errors++;
                          break;
                        }
                        indices1[item1] = i4;
                      }
                    }
                  } else {
                    const err27 = {
                      instancePath: instancePath + "/versions/families/" + i0 + "/deprecated",
                      schemaPath:
                        "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/properties/deprecated/type",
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
              } else {
                const err28 = {
                  instancePath: instancePath + "/versions/families/" + i0,
                  schemaPath: "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/type",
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
              instancePath: instancePath + "/versions/families",
              schemaPath: "urn:factory:bootstrap:VersionsResponse:1/properties/families/type",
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
          instancePath: instancePath + "/versions",
          schemaPath: "urn:factory:bootstrap:VersionsResponse:1/type",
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
    if (data.authorizedChoices !== undefined) {
      let data10 = data.authorizedChoices;
      if (Array.isArray(data10)) {
        const len3 = data10.length;
        for (let i5 = 0; i5 < len3; i5++) {
          let data11 = data10[i5];
          if (typeof data11 === "string") {
            if (!pattern5.test(data11)) {
              const err31 = {
                instancePath: instancePath + "/authorizedChoices/" + i5,
                schemaPath: "urn:factory:common:ProjectId:1/pattern",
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
              instancePath: instancePath + "/authorizedChoices/" + i5,
              schemaPath: "urn:factory:common:ProjectId:1/type",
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
        let i6 = data10.length;
        let j2;
        if (i6 > 1) {
          outer0: for (; i6--; ) {
            for (j2 = i6; j2--; ) {
              if (func0(data10[i6], data10[j2])) {
                const err33 = {
                  instancePath: instancePath + "/authorizedChoices",
                  schemaPath: "#/properties/authorizedChoices/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i6, j: j2 },
                  message: "must NOT have duplicate items (items ## " + j2 + " and " + i6 + " are identical)",
                };
                if (vErrors === null) {
                  vErrors = [err33];
                } else {
                  vErrors.push(err33);
                }
                errors++;
                break outer0;
              }
            }
          }
        }
      } else {
        const err34 = {
          instancePath: instancePath + "/authorizedChoices",
          schemaPath: "#/properties/authorizedChoices/type",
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
export const validateCreateProjectRequest = validate21;
const schema34 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:projects:CreateProjectRequest:1",
  title: "CreateProjectRequest",
  $comment: "lifecycle: draft. The owning feature sets the final fields before it moves to published.",
  description:
    "Input to projects.create.v1: create an isolated project with its kind and optional initial settings reference. requestId is the key that keeps a repeated request one request.",
  type: "object",
  additionalProperties: false,
  required: ["requestId", "name", "kind"],
  properties: {
    requestId: { $ref: "urn:factory:common:Id:1" },
    name: { type: "string", pattern: "^[a-z][a-z0-9-]{0,63}$" },
    kind: { type: "string", enum: ["ordinary", "evaluation"] },
    initialSettingsRef: { $ref: "urn:factory:common:Id:1" },
  },
};
const schema35 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:Id:1",
  title: "Id",
  description:
    "An opaque identifier with no kernel brand. ASCII only, so a digest never depends on Unicode normalization.",
  type: "string",
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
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
            schemaPath: "#/properties/name/pattern",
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
          schemaPath: "#/properties/name/type",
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
          params: { allowedValues: schema34.properties.kind.enum },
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
export const validateProjectCapabilities = validate22;
const schema37 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:projects:ProjectCapabilities:1",
  title: "ProjectCapabilities",
  description:
    "Current capabilities for the authenticated caller in this project. The response confers no authority. Each use still requires live authorization and eligibility checks.",
  type: "object",
  additionalProperties: false,
  required: ["projectId", "versions", "operations", "channels"],
  properties: {
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    versions: { $ref: "urn:factory:bootstrap:VersionsResponse:1" },
    operations: {
      description:
        "Published HTTP operation IDs with a bound handler that are currently available to this caller in this project.",
      type: "array",
      items: { type: "string", pattern: "^[A-Z][A-Za-z0-9]{0,63}$" },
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
const pattern11 = new RegExp("^[A-Z][A-Za-z0-9]{0,63}$", "u");
function validate22(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:projects:ProjectCapabilities:1" */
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
    if (data.versions === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "versions" },
        message: "must have required property '" + "versions" + "'",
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
    if (data.channels === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "channels" },
        message: "must have required property '" + "channels" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "projectId" || key0 === "versions" || key0 === "operations" || key0 === "channels")) {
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
    if (data.projectId !== undefined) {
      let data0 = data.projectId;
      if (typeof data0 === "string") {
        if (!pattern5.test(data0)) {
          const err5 = {
            instancePath: instancePath + "/projectId",
            schemaPath: "urn:factory:common:ProjectId:1/pattern",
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
          instancePath: instancePath + "/projectId",
          schemaPath: "urn:factory:common:ProjectId:1/type",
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
    if (data.versions !== undefined) {
      let data1 = data.versions;
      if (data1 && typeof data1 == "object" && !Array.isArray(data1)) {
        if (data1.bootstrap === undefined) {
          const err7 = {
            instancePath: instancePath + "/versions",
            schemaPath: "urn:factory:bootstrap:VersionsResponse:1/required",
            keyword: "required",
            params: { missingProperty: "bootstrap" },
            message: "must have required property '" + "bootstrap" + "'",
          };
          if (vErrors === null) {
            vErrors = [err7];
          } else {
            vErrors.push(err7);
          }
          errors++;
        }
        if (data1.families === undefined) {
          const err8 = {
            instancePath: instancePath + "/versions",
            schemaPath: "urn:factory:bootstrap:VersionsResponse:1/required",
            keyword: "required",
            params: { missingProperty: "families" },
            message: "must have required property '" + "families" + "'",
          };
          if (vErrors === null) {
            vErrors = [err8];
          } else {
            vErrors.push(err8);
          }
          errors++;
        }
        for (const key1 in data1) {
          if (!(key1 === "bootstrap" || key1 === "families")) {
            const err9 = {
              instancePath: instancePath + "/versions",
              schemaPath: "urn:factory:bootstrap:VersionsResponse:1/additionalProperties",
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
        if (data1.bootstrap !== undefined) {
          if (1 !== data1.bootstrap) {
            const err10 = {
              instancePath: instancePath + "/versions/bootstrap",
              schemaPath: "urn:factory:bootstrap:VersionsResponse:1/properties/bootstrap/const",
              keyword: "const",
              params: { allowedValue: 1 },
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
        if (data1.families !== undefined) {
          let data3 = data1.families;
          if (Array.isArray(data3)) {
            const len0 = data3.length;
            for (let i0 = 0; i0 < len0; i0++) {
              let data4 = data3[i0];
              if (data4 && typeof data4 == "object" && !Array.isArray(data4)) {
                if (data4.family === undefined) {
                  const err11 = {
                    instancePath: instancePath + "/versions/families/" + i0,
                    schemaPath: "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/required",
                    keyword: "required",
                    params: { missingProperty: "family" },
                    message: "must have required property '" + "family" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err11];
                  } else {
                    vErrors.push(err11);
                  }
                  errors++;
                }
                if (data4.majors === undefined) {
                  const err12 = {
                    instancePath: instancePath + "/versions/families/" + i0,
                    schemaPath: "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/required",
                    keyword: "required",
                    params: { missingProperty: "majors" },
                    message: "must have required property '" + "majors" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err12];
                  } else {
                    vErrors.push(err12);
                  }
                  errors++;
                }
                if (data4.current === undefined) {
                  const err13 = {
                    instancePath: instancePath + "/versions/families/" + i0,
                    schemaPath: "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/required",
                    keyword: "required",
                    params: { missingProperty: "current" },
                    message: "must have required property '" + "current" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err13];
                  } else {
                    vErrors.push(err13);
                  }
                  errors++;
                }
                if (data4.deprecated === undefined) {
                  const err14 = {
                    instancePath: instancePath + "/versions/families/" + i0,
                    schemaPath: "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/required",
                    keyword: "required",
                    params: { missingProperty: "deprecated" },
                    message: "must have required property '" + "deprecated" + "'",
                  };
                  if (vErrors === null) {
                    vErrors = [err14];
                  } else {
                    vErrors.push(err14);
                  }
                  errors++;
                }
                for (const key2 in data4) {
                  if (!(key2 === "family" || key2 === "majors" || key2 === "current" || key2 === "deprecated")) {
                    const err15 = {
                      instancePath: instancePath + "/versions/families/" + i0,
                      schemaPath:
                        "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/additionalProperties",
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
                if (data4.family !== undefined) {
                  let data5 = data4.family;
                  if (typeof data5 === "string") {
                    if (!pattern4.test(data5)) {
                      const err16 = {
                        instancePath: instancePath + "/versions/families/" + i0 + "/family",
                        schemaPath:
                          "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/properties/family/pattern",
                        keyword: "pattern",
                        params: { pattern: "^[a-z][a-z0-9-]{0,63}$" },
                        message: 'must match pattern "' + "^[a-z][a-z0-9-]{0,63}$" + '"',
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
                      instancePath: instancePath + "/versions/families/" + i0 + "/family",
                      schemaPath:
                        "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/properties/family/type",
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
                if (data4.majors !== undefined) {
                  let data6 = data4.majors;
                  if (Array.isArray(data6)) {
                    if (data6.length < 1) {
                      const err18 = {
                        instancePath: instancePath + "/versions/families/" + i0 + "/majors",
                        schemaPath:
                          "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/properties/majors/minItems",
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
                    const len1 = data6.length;
                    for (let i1 = 0; i1 < len1; i1++) {
                      let data7 = data6[i1];
                      if (!(typeof data7 == "number" && !(data7 % 1) && !isNaN(data7) && isFinite(data7))) {
                        const err19 = {
                          instancePath: instancePath + "/versions/families/" + i0 + "/majors/" + i1,
                          schemaPath:
                            "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/properties/majors/items/type",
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
                      if (typeof data7 == "number" && isFinite(data7)) {
                        if (data7 > 9007199254740991 || isNaN(data7)) {
                          const err20 = {
                            instancePath: instancePath + "/versions/families/" + i0 + "/majors/" + i1,
                            schemaPath:
                              "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/properties/majors/items/maximum",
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
                        if (data7 < 1 || isNaN(data7)) {
                          const err21 = {
                            instancePath: instancePath + "/versions/families/" + i0 + "/majors/" + i1,
                            schemaPath:
                              "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/properties/majors/items/minimum",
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
                    let i2 = data6.length;
                    let j0;
                    if (i2 > 1) {
                      const indices0 = {};
                      for (; i2--; ) {
                        let item0 = data6[i2];
                        if (!(typeof item0 == "number" && !(item0 % 1) && !isNaN(item0) && isFinite(item0))) {
                          continue;
                        }
                        if (typeof indices0[item0] == "number") {
                          j0 = indices0[item0];
                          const err22 = {
                            instancePath: instancePath + "/versions/families/" + i0 + "/majors",
                            schemaPath:
                              "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/properties/majors/uniqueItems",
                            keyword: "uniqueItems",
                            params: { i: i2, j: j0 },
                            message: "must NOT have duplicate items (items ## " + j0 + " and " + i2 + " are identical)",
                          };
                          if (vErrors === null) {
                            vErrors = [err22];
                          } else {
                            vErrors.push(err22);
                          }
                          errors++;
                          break;
                        }
                        indices0[item0] = i2;
                      }
                    }
                  } else {
                    const err23 = {
                      instancePath: instancePath + "/versions/families/" + i0 + "/majors",
                      schemaPath:
                        "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/properties/majors/type",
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
                if (data4.current !== undefined) {
                  let data8 = data4.current;
                  if (!(typeof data8 == "number" && !(data8 % 1) && !isNaN(data8) && isFinite(data8))) {
                    const err24 = {
                      instancePath: instancePath + "/versions/families/" + i0 + "/current",
                      schemaPath:
                        "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/properties/current/type",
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
                  if (typeof data8 == "number" && isFinite(data8)) {
                    if (data8 > 9007199254740991 || isNaN(data8)) {
                      const err25 = {
                        instancePath: instancePath + "/versions/families/" + i0 + "/current",
                        schemaPath:
                          "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/properties/current/maximum",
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
                    if (data8 < 1 || isNaN(data8)) {
                      const err26 = {
                        instancePath: instancePath + "/versions/families/" + i0 + "/current",
                        schemaPath:
                          "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/properties/current/minimum",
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
                if (data4.deprecated !== undefined) {
                  let data9 = data4.deprecated;
                  if (Array.isArray(data9)) {
                    const len2 = data9.length;
                    for (let i3 = 0; i3 < len2; i3++) {
                      let data10 = data9[i3];
                      if (!(typeof data10 == "number" && !(data10 % 1) && !isNaN(data10) && isFinite(data10))) {
                        const err27 = {
                          instancePath: instancePath + "/versions/families/" + i0 + "/deprecated/" + i3,
                          schemaPath:
                            "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/properties/deprecated/items/type",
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
                      if (typeof data10 == "number" && isFinite(data10)) {
                        if (data10 > 9007199254740991 || isNaN(data10)) {
                          const err28 = {
                            instancePath: instancePath + "/versions/families/" + i0 + "/deprecated/" + i3,
                            schemaPath:
                              "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/properties/deprecated/items/maximum",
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
                        if (data10 < 1 || isNaN(data10)) {
                          const err29 = {
                            instancePath: instancePath + "/versions/families/" + i0 + "/deprecated/" + i3,
                            schemaPath:
                              "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/properties/deprecated/items/minimum",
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
                    let i4 = data9.length;
                    let j1;
                    if (i4 > 1) {
                      const indices1 = {};
                      for (; i4--; ) {
                        let item1 = data9[i4];
                        if (!(typeof item1 == "number" && !(item1 % 1) && !isNaN(item1) && isFinite(item1))) {
                          continue;
                        }
                        if (typeof indices1[item1] == "number") {
                          j1 = indices1[item1];
                          const err30 = {
                            instancePath: instancePath + "/versions/families/" + i0 + "/deprecated",
                            schemaPath:
                              "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/properties/deprecated/uniqueItems",
                            keyword: "uniqueItems",
                            params: { i: i4, j: j1 },
                            message: "must NOT have duplicate items (items ## " + j1 + " and " + i4 + " are identical)",
                          };
                          if (vErrors === null) {
                            vErrors = [err30];
                          } else {
                            vErrors.push(err30);
                          }
                          errors++;
                          break;
                        }
                        indices1[item1] = i4;
                      }
                    }
                  } else {
                    const err31 = {
                      instancePath: instancePath + "/versions/families/" + i0 + "/deprecated",
                      schemaPath:
                        "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/properties/deprecated/type",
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
              } else {
                const err32 = {
                  instancePath: instancePath + "/versions/families/" + i0,
                  schemaPath: "urn:factory:bootstrap:VersionsResponse:1/properties/families/items/type",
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
            }
          } else {
            const err33 = {
              instancePath: instancePath + "/versions/families",
              schemaPath: "urn:factory:bootstrap:VersionsResponse:1/properties/families/type",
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
          instancePath: instancePath + "/versions",
          schemaPath: "urn:factory:bootstrap:VersionsResponse:1/type",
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
    if (data.operations !== undefined) {
      let data11 = data.operations;
      if (Array.isArray(data11)) {
        const len3 = data11.length;
        for (let i5 = 0; i5 < len3; i5++) {
          let data12 = data11[i5];
          if (typeof data12 === "string") {
            if (!pattern11.test(data12)) {
              const err35 = {
                instancePath: instancePath + "/operations/" + i5,
                schemaPath: "#/properties/operations/items/pattern",
                keyword: "pattern",
                params: { pattern: "^[A-Z][A-Za-z0-9]{0,63}$" },
                message: 'must match pattern "' + "^[A-Z][A-Za-z0-9]{0,63}$" + '"',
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
              instancePath: instancePath + "/operations/" + i5,
              schemaPath: "#/properties/operations/items/type",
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
        let i6 = data11.length;
        let j2;
        if (i6 > 1) {
          const indices2 = {};
          for (; i6--; ) {
            let item2 = data11[i6];
            if (typeof item2 !== "string") {
              continue;
            }
            if (typeof indices2[item2] == "number") {
              j2 = indices2[item2];
              const err37 = {
                instancePath: instancePath + "/operations",
                schemaPath: "#/properties/operations/uniqueItems",
                keyword: "uniqueItems",
                params: { i: i6, j: j2 },
                message: "must NOT have duplicate items (items ## " + j2 + " and " + i6 + " are identical)",
              };
              if (vErrors === null) {
                vErrors = [err37];
              } else {
                vErrors.push(err37);
              }
              errors++;
              break;
            }
            indices2[item2] = i6;
          }
        }
      } else {
        const err38 = {
          instancePath: instancePath + "/operations",
          schemaPath: "#/properties/operations/type",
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
    if (data.channels !== undefined) {
      let data13 = data.channels;
      if (Array.isArray(data13)) {
        const len4 = data13.length;
        for (let i7 = 0; i7 < len4; i7++) {
          let data14 = data13[i7];
          if (data14 && typeof data14 == "object" && !Array.isArray(data14)) {
            if (data14.bindingId === undefined) {
              const err39 = {
                instancePath: instancePath + "/channels/" + i7,
                schemaPath: "#/properties/channels/items/required",
                keyword: "required",
                params: { missingProperty: "bindingId" },
                message: "must have required property '" + "bindingId" + "'",
              };
              if (vErrors === null) {
                vErrors = [err39];
              } else {
                vErrors.push(err39);
              }
              errors++;
            }
            if (data14.connectorId === undefined) {
              const err40 = {
                instancePath: instancePath + "/channels/" + i7,
                schemaPath: "#/properties/channels/items/required",
                keyword: "required",
                params: { missingProperty: "connectorId" },
                message: "must have required property '" + "connectorId" + "'",
              };
              if (vErrors === null) {
                vErrors = [err40];
              } else {
                vErrors.push(err40);
              }
              errors++;
            }
            if (data14.buttons === undefined) {
              const err41 = {
                instancePath: instancePath + "/channels/" + i7,
                schemaPath: "#/properties/channels/items/required",
                keyword: "required",
                params: { missingProperty: "buttons" },
                message: "must have required property '" + "buttons" + "'",
              };
              if (vErrors === null) {
                vErrors = [err41];
              } else {
                vErrors.push(err41);
              }
              errors++;
            }
            if (data14.threads === undefined) {
              const err42 = {
                instancePath: instancePath + "/channels/" + i7,
                schemaPath: "#/properties/channels/items/required",
                keyword: "required",
                params: { missingProperty: "threads" },
                message: "must have required property '" + "threads" + "'",
              };
              if (vErrors === null) {
                vErrors = [err42];
              } else {
                vErrors.push(err42);
              }
              errors++;
            }
            if (data14.richContent === undefined) {
              const err43 = {
                instancePath: instancePath + "/channels/" + i7,
                schemaPath: "#/properties/channels/items/required",
                keyword: "required",
                params: { missingProperty: "richContent" },
                message: "must have required property '" + "richContent" + "'",
              };
              if (vErrors === null) {
                vErrors = [err43];
              } else {
                vErrors.push(err43);
              }
              errors++;
            }
            if (data14.push === undefined) {
              const err44 = {
                instancePath: instancePath + "/channels/" + i7,
                schemaPath: "#/properties/channels/items/required",
                keyword: "required",
                params: { missingProperty: "push" },
                message: "must have required property '" + "push" + "'",
              };
              if (vErrors === null) {
                vErrors = [err44];
              } else {
                vErrors.push(err44);
              }
              errors++;
            }
            if (data14.maxBytes === undefined) {
              const err45 = {
                instancePath: instancePath + "/channels/" + i7,
                schemaPath: "#/properties/channels/items/required",
                keyword: "required",
                params: { missingProperty: "maxBytes" },
                message: "must have required property '" + "maxBytes" + "'",
              };
              if (vErrors === null) {
                vErrors = [err45];
              } else {
                vErrors.push(err45);
              }
              errors++;
            }
            if (data14.delivery === undefined) {
              const err46 = {
                instancePath: instancePath + "/channels/" + i7,
                schemaPath: "#/properties/channels/items/required",
                keyword: "required",
                params: { missingProperty: "delivery" },
                message: "must have required property '" + "delivery" + "'",
              };
              if (vErrors === null) {
                vErrors = [err46];
              } else {
                vErrors.push(err46);
              }
              errors++;
            }
            for (const key3 in data14) {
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
                const err47 = {
                  instancePath: instancePath + "/channels/" + i7,
                  schemaPath: "#/properties/channels/items/additionalProperties",
                  keyword: "additionalProperties",
                  params: { additionalProperty: key3 },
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
            if (data14.bindingId !== undefined) {
              let data15 = data14.bindingId;
              if (typeof data15 === "string") {
                if (!pattern5.test(data15)) {
                  const err48 = {
                    instancePath: instancePath + "/channels/" + i7 + "/bindingId",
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
                  instancePath: instancePath + "/channels/" + i7 + "/bindingId",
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
            if (data14.connectorId !== undefined) {
              let data16 = data14.connectorId;
              if (typeof data16 === "string") {
                if (!pattern5.test(data16)) {
                  const err50 = {
                    instancePath: instancePath + "/channels/" + i7 + "/connectorId",
                    schemaPath: "urn:factory:common:Id:1/pattern",
                    keyword: "pattern",
                    params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                    message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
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
                  instancePath: instancePath + "/channels/" + i7 + "/connectorId",
                  schemaPath: "urn:factory:common:Id:1/type",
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
            if (data14.buttons !== undefined) {
              if (typeof data14.buttons !== "boolean") {
                const err52 = {
                  instancePath: instancePath + "/channels/" + i7 + "/buttons",
                  schemaPath: "#/properties/channels/items/properties/buttons/type",
                  keyword: "type",
                  params: { type: "boolean" },
                  message: "must be boolean",
                };
                if (vErrors === null) {
                  vErrors = [err52];
                } else {
                  vErrors.push(err52);
                }
                errors++;
              }
            }
            if (data14.threads !== undefined) {
              if (typeof data14.threads !== "boolean") {
                const err53 = {
                  instancePath: instancePath + "/channels/" + i7 + "/threads",
                  schemaPath: "#/properties/channels/items/properties/threads/type",
                  keyword: "type",
                  params: { type: "boolean" },
                  message: "must be boolean",
                };
                if (vErrors === null) {
                  vErrors = [err53];
                } else {
                  vErrors.push(err53);
                }
                errors++;
              }
            }
            if (data14.richContent !== undefined) {
              if (typeof data14.richContent !== "boolean") {
                const err54 = {
                  instancePath: instancePath + "/channels/" + i7 + "/richContent",
                  schemaPath: "#/properties/channels/items/properties/richContent/type",
                  keyword: "type",
                  params: { type: "boolean" },
                  message: "must be boolean",
                };
                if (vErrors === null) {
                  vErrors = [err54];
                } else {
                  vErrors.push(err54);
                }
                errors++;
              }
            }
            if (data14.push !== undefined) {
              if (typeof data14.push !== "boolean") {
                const err55 = {
                  instancePath: instancePath + "/channels/" + i7 + "/push",
                  schemaPath: "#/properties/channels/items/properties/push/type",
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
            if (data14.maxBytes !== undefined) {
              let data21 = data14.maxBytes;
              if (!(typeof data21 == "number" && !(data21 % 1) && !isNaN(data21) && isFinite(data21))) {
                const err56 = {
                  instancePath: instancePath + "/channels/" + i7 + "/maxBytes",
                  schemaPath: "#/properties/channels/items/properties/maxBytes/type",
                  keyword: "type",
                  params: { type: "integer" },
                  message: "must be integer",
                };
                if (vErrors === null) {
                  vErrors = [err56];
                } else {
                  vErrors.push(err56);
                }
                errors++;
              }
              if (typeof data21 == "number" && isFinite(data21)) {
                if (data21 > 9007199254740991 || isNaN(data21)) {
                  const err57 = {
                    instancePath: instancePath + "/channels/" + i7 + "/maxBytes",
                    schemaPath: "#/properties/channels/items/properties/maxBytes/maximum",
                    keyword: "maximum",
                    params: { comparison: "<=", limit: 9007199254740991 },
                    message: "must be <= 9007199254740991",
                  };
                  if (vErrors === null) {
                    vErrors = [err57];
                  } else {
                    vErrors.push(err57);
                  }
                  errors++;
                }
                if (data21 < 1 || isNaN(data21)) {
                  const err58 = {
                    instancePath: instancePath + "/channels/" + i7 + "/maxBytes",
                    schemaPath: "#/properties/channels/items/properties/maxBytes/minimum",
                    keyword: "minimum",
                    params: { comparison: ">=", limit: 1 },
                    message: "must be >= 1",
                  };
                  if (vErrors === null) {
                    vErrors = [err58];
                  } else {
                    vErrors.push(err58);
                  }
                  errors++;
                }
              }
            }
            if (data14.delivery !== undefined) {
              let data22 = data14.delivery;
              if (typeof data22 !== "string") {
                const err59 = {
                  instancePath: instancePath + "/channels/" + i7 + "/delivery",
                  schemaPath: "#/properties/channels/items/properties/delivery/type",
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
              if (!(data22 === "available" || data22 === "unavailable")) {
                const err60 = {
                  instancePath: instancePath + "/channels/" + i7 + "/delivery",
                  schemaPath: "#/properties/channels/items/properties/delivery/enum",
                  keyword: "enum",
                  params: { allowedValues: schema37.properties.channels.items.properties.delivery.enum },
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
          } else {
            const err61 = {
              instancePath: instancePath + "/channels/" + i7,
              schemaPath: "#/properties/channels/items/type",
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
        }
      } else {
        const err62 = {
          instancePath: instancePath + "/channels",
          schemaPath: "#/properties/channels/type",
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
      instancePath,
      schemaPath: "#/type",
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
  validate22.errors = vErrors;
  return errors === 0;
}
validate22.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateProjectCreated = validate23;
const schema42 = {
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
const pattern15 = new RegExp("^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$", "u");
const formats0 = req1["date-time"];
function validate23(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:projects:ProjectCreated:1" */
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
        if (!pattern15.test(data1)) {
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
  validate23.errors = vErrors;
  return errors === 0;
}
validate23.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
