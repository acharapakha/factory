import * as req0__ns from "ajv/dist/runtime/ucs2length.js";

const req0 = typeof req0__ns.default === "function" ? req0__ns : (req0__ns.default ?? req0__ns);

import * as req1__ns from "../../src/formats.ts";

const req1 = typeof req1__ns.default === "function" ? req1__ns : (req1__ns.default ?? req1__ns);
("use strict");
export const validateBootstrapProblem = validate20;
const schema31 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:bootstrap:BootstrapProblem:1",
  title: "BootstrapProblem",
  description:
    "The authentication and version-negotiation error, served as application/problem+json (RFC 9457). Frozen at major 1 so a client of any age decodes it: it refers to no other family, and the bootstrap-frozen check allows no change but new code values and documentation. Its code is open: a client keeps an unknown code as a string.",
  type: "object",
  additionalProperties: false,
  required: ["type", "title", "status", "code", "retryable", "correlationId"],
  properties: {
    type: {
      description: "urn:factory:problem:<code>.",
      type: "string",
      format: "uri",
      pattern: "^urn:factory:problem:[A-Za-z][A-Za-z0-9_]{0,63}$",
    },
    title: {
      description: "A short summary of the code; the same for every occurrence (RFC 9457 §3.1.3).",
      type: "string",
      minLength: 1,
      maxLength: 200,
    },
    status: {
      description: "The HTTP status of the response that carries it.",
      type: "integer",
      minimum: 400,
      maximum: 599,
    },
    code: {
      description:
        "rate_limited is reserved; nothing produces it in major 1. For login_unavailable, the caller's login could not be checked, it may still be valid.",
      type: "string",
      pattern: "^[A-Za-z][A-Za-z0-9_]{0,63}$",
      "x-factory-open": true,
      "x-extensible-enum": [
        "unauthenticated",
        "login_unavailable",
        "client_too_old",
        "unsupported_version",
        "invalid_request",
        "access_denied",
        "rate_limited",
        "scan_timeout",
      ],
    },
    retryable: { type: "boolean" },
    correlationId: { type: "string", pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
    requestedMajor: { type: "integer", minimum: 0, maximum: 9007199254740991 },
    minimumSupportedMajor: { type: "integer", minimum: 1, maximum: 9007199254740991 },
    currentMajor: { type: "integer", minimum: 1, maximum: 9007199254740991 },
    family: { type: "string", pattern: "^[a-z][a-z0-9-]{0,63}$" },
    upgradeHint: { type: "string", minLength: 1, maxLength: 500 },
    retryAfterMs: { type: "integer", minimum: 0, maximum: 9007199254740991 },
  },
};
const func1 = Object.prototype.hasOwnProperty;
const func2 = req0.default;
const formats0 = req1.uri;
const pattern4 = new RegExp("^urn:factory:problem:[A-Za-z][A-Za-z0-9_]{0,63}$", "u");
const pattern5 = new RegExp("^[A-Za-z][A-Za-z0-9_]{0,63}$", "u");
const pattern6 = new RegExp("^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$", "u");
const pattern7 = new RegExp("^[a-z][a-z0-9-]{0,63}$", "u");
function validate20(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:bootstrap:BootstrapProblem:1" */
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
    if (data.type === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "type" },
        message: "must have required property '" + "type" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.title === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "title" },
        message: "must have required property '" + "title" + "'",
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
    if (data.code === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "code" },
        message: "must have required property '" + "code" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.retryable === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "retryable" },
        message: "must have required property '" + "retryable" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.correlationId === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "correlationId" },
        message: "must have required property '" + "correlationId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err5];
      } else {
        vErrors.push(err5);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!func1.call(schema31.properties, key0)) {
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
    if (data.type !== undefined) {
      let data0 = data.type;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
          const err7 = {
            instancePath: instancePath + "/type",
            schemaPath: "#/properties/type/pattern",
            keyword: "pattern",
            params: { pattern: "^urn:factory:problem:[A-Za-z][A-Za-z0-9_]{0,63}$" },
            message: 'must match pattern "' + "^urn:factory:problem:[A-Za-z][A-Za-z0-9_]{0,63}$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err7];
          } else {
            vErrors.push(err7);
          }
          errors++;
        }
        if (!formats0(data0)) {
          const err8 = {
            instancePath: instancePath + "/type",
            schemaPath: "#/properties/type/format",
            keyword: "format",
            params: { format: "uri" },
            message: 'must match format "' + "uri" + '"',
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
          instancePath: instancePath + "/type",
          schemaPath: "#/properties/type/type",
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
    if (data.title !== undefined) {
      let data1 = data.title;
      if (typeof data1 === "string") {
        if (func2(data1) > 200) {
          const err10 = {
            instancePath: instancePath + "/title",
            schemaPath: "#/properties/title/maxLength",
            keyword: "maxLength",
            params: { limit: 200 },
            message: "must NOT have more than 200 characters",
          };
          if (vErrors === null) {
            vErrors = [err10];
          } else {
            vErrors.push(err10);
          }
          errors++;
        }
        if (func2(data1) < 1) {
          const err11 = {
            instancePath: instancePath + "/title",
            schemaPath: "#/properties/title/minLength",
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
      } else {
        const err12 = {
          instancePath: instancePath + "/title",
          schemaPath: "#/properties/title/type",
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
      let data2 = data.status;
      if (!(typeof data2 == "number" && !(data2 % 1) && !isNaN(data2) && isFinite(data2))) {
        const err13 = {
          instancePath: instancePath + "/status",
          schemaPath: "#/properties/status/type",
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
      if (typeof data2 == "number" && isFinite(data2)) {
        if (data2 > 599 || isNaN(data2)) {
          const err14 = {
            instancePath: instancePath + "/status",
            schemaPath: "#/properties/status/maximum",
            keyword: "maximum",
            params: { comparison: "<=", limit: 599 },
            message: "must be <= 599",
          };
          if (vErrors === null) {
            vErrors = [err14];
          } else {
            vErrors.push(err14);
          }
          errors++;
        }
        if (data2 < 400 || isNaN(data2)) {
          const err15 = {
            instancePath: instancePath + "/status",
            schemaPath: "#/properties/status/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 400 },
            message: "must be >= 400",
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
    if (data.code !== undefined) {
      let data3 = data.code;
      if (typeof data3 === "string") {
        if (!pattern5.test(data3)) {
          const err16 = {
            instancePath: instancePath + "/code",
            schemaPath: "#/properties/code/pattern",
            keyword: "pattern",
            params: { pattern: "^[A-Za-z][A-Za-z0-9_]{0,63}$" },
            message: 'must match pattern "' + "^[A-Za-z][A-Za-z0-9_]{0,63}$" + '"',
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
          instancePath: instancePath + "/code",
          schemaPath: "#/properties/code/type",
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
    if (data.retryable !== undefined) {
      if (typeof data.retryable !== "boolean") {
        const err18 = {
          instancePath: instancePath + "/retryable",
          schemaPath: "#/properties/retryable/type",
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
    if (data.correlationId !== undefined) {
      let data5 = data.correlationId;
      if (typeof data5 === "string") {
        if (!pattern6.test(data5)) {
          const err19 = {
            instancePath: instancePath + "/correlationId",
            schemaPath: "#/properties/correlationId/pattern",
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
          instancePath: instancePath + "/correlationId",
          schemaPath: "#/properties/correlationId/type",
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
    if (data.requestedMajor !== undefined) {
      let data6 = data.requestedMajor;
      if (!(typeof data6 == "number" && !(data6 % 1) && !isNaN(data6) && isFinite(data6))) {
        const err21 = {
          instancePath: instancePath + "/requestedMajor",
          schemaPath: "#/properties/requestedMajor/type",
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
      if (typeof data6 == "number" && isFinite(data6)) {
        if (data6 > 9007199254740991 || isNaN(data6)) {
          const err22 = {
            instancePath: instancePath + "/requestedMajor",
            schemaPath: "#/properties/requestedMajor/maximum",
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
        if (data6 < 0 || isNaN(data6)) {
          const err23 = {
            instancePath: instancePath + "/requestedMajor",
            schemaPath: "#/properties/requestedMajor/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 0 },
            message: "must be >= 0",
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
    if (data.minimumSupportedMajor !== undefined) {
      let data7 = data.minimumSupportedMajor;
      if (!(typeof data7 == "number" && !(data7 % 1) && !isNaN(data7) && isFinite(data7))) {
        const err24 = {
          instancePath: instancePath + "/minimumSupportedMajor",
          schemaPath: "#/properties/minimumSupportedMajor/type",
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
      if (typeof data7 == "number" && isFinite(data7)) {
        if (data7 > 9007199254740991 || isNaN(data7)) {
          const err25 = {
            instancePath: instancePath + "/minimumSupportedMajor",
            schemaPath: "#/properties/minimumSupportedMajor/maximum",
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
        if (data7 < 1 || isNaN(data7)) {
          const err26 = {
            instancePath: instancePath + "/minimumSupportedMajor",
            schemaPath: "#/properties/minimumSupportedMajor/minimum",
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
    if (data.currentMajor !== undefined) {
      let data8 = data.currentMajor;
      if (!(typeof data8 == "number" && !(data8 % 1) && !isNaN(data8) && isFinite(data8))) {
        const err27 = {
          instancePath: instancePath + "/currentMajor",
          schemaPath: "#/properties/currentMajor/type",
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
      if (typeof data8 == "number" && isFinite(data8)) {
        if (data8 > 9007199254740991 || isNaN(data8)) {
          const err28 = {
            instancePath: instancePath + "/currentMajor",
            schemaPath: "#/properties/currentMajor/maximum",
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
        if (data8 < 1 || isNaN(data8)) {
          const err29 = {
            instancePath: instancePath + "/currentMajor",
            schemaPath: "#/properties/currentMajor/minimum",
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
    if (data.family !== undefined) {
      let data9 = data.family;
      if (typeof data9 === "string") {
        if (!pattern7.test(data9)) {
          const err30 = {
            instancePath: instancePath + "/family",
            schemaPath: "#/properties/family/pattern",
            keyword: "pattern",
            params: { pattern: "^[a-z][a-z0-9-]{0,63}$" },
            message: 'must match pattern "' + "^[a-z][a-z0-9-]{0,63}$" + '"',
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
          instancePath: instancePath + "/family",
          schemaPath: "#/properties/family/type",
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
    if (data.upgradeHint !== undefined) {
      let data10 = data.upgradeHint;
      if (typeof data10 === "string") {
        if (func2(data10) > 500) {
          const err32 = {
            instancePath: instancePath + "/upgradeHint",
            schemaPath: "#/properties/upgradeHint/maxLength",
            keyword: "maxLength",
            params: { limit: 500 },
            message: "must NOT have more than 500 characters",
          };
          if (vErrors === null) {
            vErrors = [err32];
          } else {
            vErrors.push(err32);
          }
          errors++;
        }
        if (func2(data10) < 1) {
          const err33 = {
            instancePath: instancePath + "/upgradeHint",
            schemaPath: "#/properties/upgradeHint/minLength",
            keyword: "minLength",
            params: { limit: 1 },
            message: "must NOT have fewer than 1 characters",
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
          instancePath: instancePath + "/upgradeHint",
          schemaPath: "#/properties/upgradeHint/type",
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
    if (data.retryAfterMs !== undefined) {
      let data11 = data.retryAfterMs;
      if (!(typeof data11 == "number" && !(data11 % 1) && !isNaN(data11) && isFinite(data11))) {
        const err35 = {
          instancePath: instancePath + "/retryAfterMs",
          schemaPath: "#/properties/retryAfterMs/type",
          keyword: "type",
          params: { type: "integer" },
          message: "must be integer",
        };
        if (vErrors === null) {
          vErrors = [err35];
        } else {
          vErrors.push(err35);
        }
        errors++;
      }
      if (typeof data11 == "number" && isFinite(data11)) {
        if (data11 > 9007199254740991 || isNaN(data11)) {
          const err36 = {
            instancePath: instancePath + "/retryAfterMs",
            schemaPath: "#/properties/retryAfterMs/maximum",
            keyword: "maximum",
            params: { comparison: "<=", limit: 9007199254740991 },
            message: "must be <= 9007199254740991",
          };
          if (vErrors === null) {
            vErrors = [err36];
          } else {
            vErrors.push(err36);
          }
          errors++;
        }
        if (data11 < 0 || isNaN(data11)) {
          const err37 = {
            instancePath: instancePath + "/retryAfterMs",
            schemaPath: "#/properties/retryAfterMs/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 0 },
            message: "must be >= 0",
          };
          if (vErrors === null) {
            vErrors = [err37];
          } else {
            vErrors.push(err37);
          }
          errors++;
        }
      }
    }
  } else {
    const err38 = {
      instancePath,
      schemaPath: "#/type",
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
  validate20.errors = vErrors;
  return errors === 0;
}
validate20.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateVersionsResponse = validate21;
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
function validate21(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:bootstrap:VersionsResponse:1" */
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
    if (data.bootstrap === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "bootstrap" },
        message: "must have required property '" + "bootstrap" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.families === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "families" },
        message: "must have required property '" + "families" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "bootstrap" || key0 === "families")) {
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
    if (data.bootstrap !== undefined) {
      if (1 !== data.bootstrap) {
        const err3 = {
          instancePath: instancePath + "/bootstrap",
          schemaPath: "#/properties/bootstrap/const",
          keyword: "const",
          params: { allowedValue: 1 },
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
    if (data.families !== undefined) {
      let data1 = data.families;
      if (Array.isArray(data1)) {
        const len0 = data1.length;
        for (let i0 = 0; i0 < len0; i0++) {
          let data2 = data1[i0];
          if (data2 && typeof data2 == "object" && !Array.isArray(data2)) {
            if (data2.family === undefined) {
              const err4 = {
                instancePath: instancePath + "/families/" + i0,
                schemaPath: "#/properties/families/items/required",
                keyword: "required",
                params: { missingProperty: "family" },
                message: "must have required property '" + "family" + "'",
              };
              if (vErrors === null) {
                vErrors = [err4];
              } else {
                vErrors.push(err4);
              }
              errors++;
            }
            if (data2.majors === undefined) {
              const err5 = {
                instancePath: instancePath + "/families/" + i0,
                schemaPath: "#/properties/families/items/required",
                keyword: "required",
                params: { missingProperty: "majors" },
                message: "must have required property '" + "majors" + "'",
              };
              if (vErrors === null) {
                vErrors = [err5];
              } else {
                vErrors.push(err5);
              }
              errors++;
            }
            if (data2.current === undefined) {
              const err6 = {
                instancePath: instancePath + "/families/" + i0,
                schemaPath: "#/properties/families/items/required",
                keyword: "required",
                params: { missingProperty: "current" },
                message: "must have required property '" + "current" + "'",
              };
              if (vErrors === null) {
                vErrors = [err6];
              } else {
                vErrors.push(err6);
              }
              errors++;
            }
            if (data2.deprecated === undefined) {
              const err7 = {
                instancePath: instancePath + "/families/" + i0,
                schemaPath: "#/properties/families/items/required",
                keyword: "required",
                params: { missingProperty: "deprecated" },
                message: "must have required property '" + "deprecated" + "'",
              };
              if (vErrors === null) {
                vErrors = [err7];
              } else {
                vErrors.push(err7);
              }
              errors++;
            }
            for (const key1 in data2) {
              if (!(key1 === "family" || key1 === "majors" || key1 === "current" || key1 === "deprecated")) {
                const err8 = {
                  instancePath: instancePath + "/families/" + i0,
                  schemaPath: "#/properties/families/items/additionalProperties",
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
            if (data2.family !== undefined) {
              let data3 = data2.family;
              if (typeof data3 === "string") {
                if (!pattern7.test(data3)) {
                  const err9 = {
                    instancePath: instancePath + "/families/" + i0 + "/family",
                    schemaPath: "#/properties/families/items/properties/family/pattern",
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
                  instancePath: instancePath + "/families/" + i0 + "/family",
                  schemaPath: "#/properties/families/items/properties/family/type",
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
            if (data2.majors !== undefined) {
              let data4 = data2.majors;
              if (Array.isArray(data4)) {
                if (data4.length < 1) {
                  const err11 = {
                    instancePath: instancePath + "/families/" + i0 + "/majors",
                    schemaPath: "#/properties/families/items/properties/majors/minItems",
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
                const len1 = data4.length;
                for (let i1 = 0; i1 < len1; i1++) {
                  let data5 = data4[i1];
                  if (!(typeof data5 == "number" && !(data5 % 1) && !isNaN(data5) && isFinite(data5))) {
                    const err12 = {
                      instancePath: instancePath + "/families/" + i0 + "/majors/" + i1,
                      schemaPath: "#/properties/families/items/properties/majors/items/type",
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
                    if (data5 > 9007199254740991 || isNaN(data5)) {
                      const err13 = {
                        instancePath: instancePath + "/families/" + i0 + "/majors/" + i1,
                        schemaPath: "#/properties/families/items/properties/majors/items/maximum",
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
                    if (data5 < 1 || isNaN(data5)) {
                      const err14 = {
                        instancePath: instancePath + "/families/" + i0 + "/majors/" + i1,
                        schemaPath: "#/properties/families/items/properties/majors/items/minimum",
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
                let i2 = data4.length;
                let j0;
                if (i2 > 1) {
                  const indices0 = {};
                  for (; i2--; ) {
                    let item0 = data4[i2];
                    if (!(typeof item0 == "number" && !(item0 % 1) && !isNaN(item0) && isFinite(item0))) {
                      continue;
                    }
                    if (typeof indices0[item0] == "number") {
                      j0 = indices0[item0];
                      const err15 = {
                        instancePath: instancePath + "/families/" + i0 + "/majors",
                        schemaPath: "#/properties/families/items/properties/majors/uniqueItems",
                        keyword: "uniqueItems",
                        params: { i: i2, j: j0 },
                        message: "must NOT have duplicate items (items ## " + j0 + " and " + i2 + " are identical)",
                      };
                      if (vErrors === null) {
                        vErrors = [err15];
                      } else {
                        vErrors.push(err15);
                      }
                      errors++;
                      break;
                    }
                    indices0[item0] = i2;
                  }
                }
              } else {
                const err16 = {
                  instancePath: instancePath + "/families/" + i0 + "/majors",
                  schemaPath: "#/properties/families/items/properties/majors/type",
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
            if (data2.current !== undefined) {
              let data6 = data2.current;
              if (!(typeof data6 == "number" && !(data6 % 1) && !isNaN(data6) && isFinite(data6))) {
                const err17 = {
                  instancePath: instancePath + "/families/" + i0 + "/current",
                  schemaPath: "#/properties/families/items/properties/current/type",
                  keyword: "type",
                  params: { type: "integer" },
                  message: "must be integer",
                };
                if (vErrors === null) {
                  vErrors = [err17];
                } else {
                  vErrors.push(err17);
                }
                errors++;
              }
              if (typeof data6 == "number" && isFinite(data6)) {
                if (data6 > 9007199254740991 || isNaN(data6)) {
                  const err18 = {
                    instancePath: instancePath + "/families/" + i0 + "/current",
                    schemaPath: "#/properties/families/items/properties/current/maximum",
                    keyword: "maximum",
                    params: { comparison: "<=", limit: 9007199254740991 },
                    message: "must be <= 9007199254740991",
                  };
                  if (vErrors === null) {
                    vErrors = [err18];
                  } else {
                    vErrors.push(err18);
                  }
                  errors++;
                }
                if (data6 < 1 || isNaN(data6)) {
                  const err19 = {
                    instancePath: instancePath + "/families/" + i0 + "/current",
                    schemaPath: "#/properties/families/items/properties/current/minimum",
                    keyword: "minimum",
                    params: { comparison: ">=", limit: 1 },
                    message: "must be >= 1",
                  };
                  if (vErrors === null) {
                    vErrors = [err19];
                  } else {
                    vErrors.push(err19);
                  }
                  errors++;
                }
              }
            }
            if (data2.deprecated !== undefined) {
              let data7 = data2.deprecated;
              if (Array.isArray(data7)) {
                const len2 = data7.length;
                for (let i3 = 0; i3 < len2; i3++) {
                  let data8 = data7[i3];
                  if (!(typeof data8 == "number" && !(data8 % 1) && !isNaN(data8) && isFinite(data8))) {
                    const err20 = {
                      instancePath: instancePath + "/families/" + i0 + "/deprecated/" + i3,
                      schemaPath: "#/properties/families/items/properties/deprecated/items/type",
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
                  if (typeof data8 == "number" && isFinite(data8)) {
                    if (data8 > 9007199254740991 || isNaN(data8)) {
                      const err21 = {
                        instancePath: instancePath + "/families/" + i0 + "/deprecated/" + i3,
                        schemaPath: "#/properties/families/items/properties/deprecated/items/maximum",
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
                    if (data8 < 1 || isNaN(data8)) {
                      const err22 = {
                        instancePath: instancePath + "/families/" + i0 + "/deprecated/" + i3,
                        schemaPath: "#/properties/families/items/properties/deprecated/items/minimum",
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
                let i4 = data7.length;
                let j1;
                if (i4 > 1) {
                  const indices1 = {};
                  for (; i4--; ) {
                    let item1 = data7[i4];
                    if (!(typeof item1 == "number" && !(item1 % 1) && !isNaN(item1) && isFinite(item1))) {
                      continue;
                    }
                    if (typeof indices1[item1] == "number") {
                      j1 = indices1[item1];
                      const err23 = {
                        instancePath: instancePath + "/families/" + i0 + "/deprecated",
                        schemaPath: "#/properties/families/items/properties/deprecated/uniqueItems",
                        keyword: "uniqueItems",
                        params: { i: i4, j: j1 },
                        message: "must NOT have duplicate items (items ## " + j1 + " and " + i4 + " are identical)",
                      };
                      if (vErrors === null) {
                        vErrors = [err23];
                      } else {
                        vErrors.push(err23);
                      }
                      errors++;
                      break;
                    }
                    indices1[item1] = i4;
                  }
                }
              } else {
                const err24 = {
                  instancePath: instancePath + "/families/" + i0 + "/deprecated",
                  schemaPath: "#/properties/families/items/properties/deprecated/type",
                  keyword: "type",
                  params: { type: "array" },
                  message: "must be array",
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
              instancePath: instancePath + "/families/" + i0,
              schemaPath: "#/properties/families/items/type",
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
        }
      } else {
        const err26 = {
          instancePath: instancePath + "/families",
          schemaPath: "#/properties/families/type",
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
  validate21.errors = vErrors;
  return errors === 0;
}
validate21.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
