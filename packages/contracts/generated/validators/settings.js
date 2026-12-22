import * as req0__ns from "ajv/dist/runtime/equal.js";

const req0 = req0__ns.default ?? req0__ns;

import * as req1__ns from "../../src/formats.ts";

const req1 = req1__ns.default ?? req1__ns;

import * as req2__ns from "ajv/dist/runtime/ucs2length.js";

const req2 = req2__ns.default ?? req2__ns;
("use strict");
export const validateEnrollmentCheck = validate20;
const schema31 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:settings:EnrollmentCheck:1",
  title: "EnrollmentCheck",
  $comment: "lifecycle: draft.",
  description: "Observed verification metadata for one enrollment generation and its configuration.",
  type: "object",
  additionalProperties: false,
  required: ["projectId", "connectorInstanceId", "generation", "configDigest", "status", "capabilities", "observedAt"],
  properties: {
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    connectorInstanceId: { $ref: "urn:factory:common:Id:1" },
    generation: { type: "integer", minimum: 1, maximum: 9007199254740991 },
    configDigest: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "canonical" },
    status: {
      type: "string",
      enum: [
        "ok",
        "pending_account",
        "no_credential",
        "wrong_identity",
        "scope_mismatch",
        "unsupported",
        "unavailable",
      ],
    },
    capabilities: {
      type: "array",
      uniqueItems: true,
      "x-factory-set": true,
      items: { $ref: "urn:factory:common:Id:1" },
    },
    observedAt: { $ref: "urn:factory:common:Instant:1" },
    evidenceRef: { $ref: "urn:factory:common:Id:1" },
  },
};
const schema32 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:ProjectId:1",
  title: "ProjectId",
  description:
    "The project an object belongs to (kernel ProjectId). Every project record and every nested reference carries it.",
  type: "string",
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
  "x-factory-brand": "ProjectId",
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
const schema34 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:Digest:1",
  title: "Digest",
  description:
    'A SHA-256 digest: "sha256:" and 64 lowercase hex digits, over the RFC 8785 canonical JSON of a value or over raw bytes. A field that holds one says which with x-factory-digest.',
  type: "string",
  pattern: "^sha256:[0-9a-f]{64}$",
};
const schema36 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:Instant:1",
  title: "Instant",
  description:
    "A UTC instant in its one spelling, exactly what Date.prototype.toISOString produces. The wire form is this string, not the kernel Instant (epoch milliseconds).",
  type: "string",
  format: "date-time",
  pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$",
};
const pattern4 = new RegExp("^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$", "u");
const pattern6 = new RegExp("^sha256:[0-9a-f]{64}$", "u");
const pattern8 = new RegExp("^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$", "u");
const func0 = req0.default;
const formats0 = req1["date-time"];
function validate20(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:settings:EnrollmentCheck:1" */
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
    if (data.connectorInstanceId === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "connectorInstanceId" },
        message: "must have required property '" + "connectorInstanceId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.generation === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "generation" },
        message: "must have required property '" + "generation" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.configDigest === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "configDigest" },
        message: "must have required property '" + "configDigest" + "'",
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
    if (data.capabilities === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "capabilities" },
        message: "must have required property '" + "capabilities" + "'",
      };
      if (vErrors === null) {
        vErrors = [err5];
      } else {
        vErrors.push(err5);
      }
      errors++;
    }
    if (data.observedAt === undefined) {
      const err6 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "observedAt" },
        message: "must have required property '" + "observedAt" + "'",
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
          key0 === "projectId" ||
          key0 === "connectorInstanceId" ||
          key0 === "generation" ||
          key0 === "configDigest" ||
          key0 === "status" ||
          key0 === "capabilities" ||
          key0 === "observedAt" ||
          key0 === "evidenceRef"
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
    if (data.projectId !== undefined) {
      let data0 = data.projectId;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
          const err8 = {
            instancePath: instancePath + "/projectId",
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
          instancePath: instancePath + "/projectId",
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
    if (data.connectorInstanceId !== undefined) {
      let data1 = data.connectorInstanceId;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
          const err10 = {
            instancePath: instancePath + "/connectorInstanceId",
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
          instancePath: instancePath + "/connectorInstanceId",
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
    if (data.generation !== undefined) {
      let data2 = data.generation;
      if (!(typeof data2 == "number" && !(data2 % 1) && !isNaN(data2) && isFinite(data2))) {
        const err12 = {
          instancePath: instancePath + "/generation",
          schemaPath: "#/properties/generation/type",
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
      if (typeof data2 == "number" && isFinite(data2)) {
        if (data2 > 9007199254740991 || isNaN(data2)) {
          const err13 = {
            instancePath: instancePath + "/generation",
            schemaPath: "#/properties/generation/maximum",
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
        if (data2 < 1 || isNaN(data2)) {
          const err14 = {
            instancePath: instancePath + "/generation",
            schemaPath: "#/properties/generation/minimum",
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
    if (data.configDigest !== undefined) {
      let data3 = data.configDigest;
      if (typeof data3 === "string") {
        if (!pattern6.test(data3)) {
          const err15 = {
            instancePath: instancePath + "/configDigest",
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
          instancePath: instancePath + "/configDigest",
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
    if (data.status !== undefined) {
      let data4 = data.status;
      if (typeof data4 !== "string") {
        const err17 = {
          instancePath: instancePath + "/status",
          schemaPath: "#/properties/status/type",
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
          data4 === "ok" ||
          data4 === "pending_account" ||
          data4 === "no_credential" ||
          data4 === "wrong_identity" ||
          data4 === "scope_mismatch" ||
          data4 === "unsupported" ||
          data4 === "unavailable"
        )
      ) {
        const err18 = {
          instancePath: instancePath + "/status",
          schemaPath: "#/properties/status/enum",
          keyword: "enum",
          params: { allowedValues: schema31.properties.status.enum },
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
    if (data.capabilities !== undefined) {
      let data5 = data.capabilities;
      if (Array.isArray(data5)) {
        const len0 = data5.length;
        for (let i0 = 0; i0 < len0; i0++) {
          let data6 = data5[i0];
          if (typeof data6 === "string") {
            if (!pattern4.test(data6)) {
              const err19 = {
                instancePath: instancePath + "/capabilities/" + i0,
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
              instancePath: instancePath + "/capabilities/" + i0,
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
                  instancePath: instancePath + "/capabilities",
                  schemaPath: "#/properties/capabilities/uniqueItems",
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
          instancePath: instancePath + "/capabilities",
          schemaPath: "#/properties/capabilities/type",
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
    if (data.observedAt !== undefined) {
      let data7 = data.observedAt;
      if (typeof data7 === "string") {
        if (!pattern8.test(data7)) {
          const err23 = {
            instancePath: instancePath + "/observedAt",
            schemaPath: "urn:factory:common:Instant:1/pattern",
            keyword: "pattern",
            params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
            message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err23];
          } else {
            vErrors.push(err23);
          }
          errors++;
        }
        if (!formats0(data7)) {
          const err24 = {
            instancePath: instancePath + "/observedAt",
            schemaPath: "urn:factory:common:Instant:1/format",
            keyword: "format",
            params: { format: "date-time" },
            message: 'must match format "' + "date-time" + '"',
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
          instancePath: instancePath + "/observedAt",
          schemaPath: "urn:factory:common:Instant:1/type",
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
    if (data.evidenceRef !== undefined) {
      let data8 = data.evidenceRef;
      if (typeof data8 === "string") {
        if (!pattern4.test(data8)) {
          const err26 = {
            instancePath: instancePath + "/evidenceRef",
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
          instancePath: instancePath + "/evidenceRef",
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
  validate20.errors = vErrors;
  return errors === 0;
}
validate20.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateEnrollmentControl = validate21;
const schema38 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:settings:EnrollmentControl:1",
  title: "EnrollmentControl",
  $comment: "lifecycle: draft.",
  description:
    "Request verification, cancellation, or disablement of the enrollment named in the route at the expected revision. The server resolves its generation.",
  type: "object",
  additionalProperties: false,
  required: ["variant", "connectorInstanceId"],
  properties: {
    variant: { type: "string", enum: ["verify", "cancel", "disable"] },
    connectorInstanceId: { $ref: "urn:factory:common:Id:1" },
  },
};
function validate21(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:settings:EnrollmentControl:1" */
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
    if (data.variant === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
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
    if (data.connectorInstanceId === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "connectorInstanceId" },
        message: "must have required property '" + "connectorInstanceId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "variant" || key0 === "connectorInstanceId")) {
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
    if (data.variant !== undefined) {
      let data0 = data.variant;
      if (typeof data0 !== "string") {
        const err3 = {
          instancePath: instancePath + "/variant",
          schemaPath: "#/properties/variant/type",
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
      if (!(data0 === "verify" || data0 === "cancel" || data0 === "disable")) {
        const err4 = {
          instancePath: instancePath + "/variant",
          schemaPath: "#/properties/variant/enum",
          keyword: "enum",
          params: { allowedValues: schema38.properties.variant.enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err4];
        } else {
          vErrors.push(err4);
        }
        errors++;
      }
    }
    if (data.connectorInstanceId !== undefined) {
      let data1 = data.connectorInstanceId;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
          const err5 = {
            instancePath: instancePath + "/connectorInstanceId",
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
          instancePath: instancePath + "/connectorInstanceId",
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
  validate21.errors = vErrors;
  return errors === 0;
}
validate21.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateInstanceSettingsChallenge = validate22;
const schema40 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:settings:InstanceSettingsChallenge:1",
  title: "InstanceSettingsChallenge",
  $comment: "lifecycle: draft.",
  description: "Instance challenge status and the references available while verified.",
  type: "object",
  additionalProperties: false,
  required: ["subject", "challengeId", "method", "expiresAt", "state"],
  properties: {
    subject: { $ref: "urn:factory:settings:IssueInstanceSettingsChallenge:1" },
    challengeId: { $ref: "urn:factory:common:Id:1" },
    method: { const: "totp" },
    expiresAt: { $ref: "urn:factory:common:Instant:1" },
    state: { type: "string", enum: ["issued", "verified", "locked", "expired", "cancelled", "consumed"] },
    stepUpProof: { $ref: "urn:factory:common:Id:1" },
    privilegedGrantRef: { $ref: "urn:factory:common:Id:1" },
  },
};
const schema41 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:settings:IssueInstanceSettingsChallenge:1",
  title: "IssueInstanceSettingsChallenge",
  $comment: "lifecycle: draft.",
  description: "Request one proof for a user or machine settings write, or for an atomic grant and write.",
  type: "object",
  discriminator: { propertyName: "variant" },
  oneOf: [
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "operation", "targetCommandId", "expectedDigest"],
      properties: {
        variant: { const: "settings_write" },
        operation: { type: "string", enum: ["UpdateUserSettings", "UpdateMachineSettings"] },
        targetCommandId: { $ref: "urn:factory:common:CommandId:1" },
        expectedDigest: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "canonical" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "operation", "targetCommandId", "expectedDigest", "citationRef"],
      properties: {
        variant: { const: "privileged_grant" },
        operation: { type: "string", enum: ["UpdateUserSettings", "UpdateMachineSettings"] },
        targetCommandId: { $ref: "urn:factory:common:CommandId:1" },
        expectedDigest: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "canonical" },
        citationRef: { $ref: "urn:factory:common:Id:1" },
      },
    },
  ],
};
const schema42 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:CommandId:1",
  title: "CommandId",
  description: "A command's identity (kernel CommandId).",
  type: "string",
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
  "x-factory-brand": "CommandId",
};
function validate23(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:settings:IssueInstanceSettingsChallenge:1" */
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
    const tag0 = data.variant;
    if (typeof tag0 == "string") {
      if (tag0 === "settings_write") {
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
          if (data.operation === undefined) {
            const err1 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "operation" },
              message: "must have required property '" + "operation" + "'",
            };
            if (vErrors === null) {
              vErrors = [err1];
            } else {
              vErrors.push(err1);
            }
            errors++;
          }
          if (data.targetCommandId === undefined) {
            const err2 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "targetCommandId" },
              message: "must have required property '" + "targetCommandId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err2];
            } else {
              vErrors.push(err2);
            }
            errors++;
          }
          if (data.expectedDigest === undefined) {
            const err3 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "expectedDigest" },
              message: "must have required property '" + "expectedDigest" + "'",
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
              !(key0 === "variant" || key0 === "operation" || key0 === "targetCommandId" || key0 === "expectedDigest")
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
            if ("settings_write" !== data.variant) {
              const err5 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/0/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "settings_write" },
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
          if (data.operation !== undefined) {
            let data1 = data.operation;
            if (typeof data1 !== "string") {
              const err6 = {
                instancePath: instancePath + "/operation",
                schemaPath: "#/oneOf/0/properties/operation/type",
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
            if (!(data1 === "UpdateUserSettings" || data1 === "UpdateMachineSettings")) {
              const err7 = {
                instancePath: instancePath + "/operation",
                schemaPath: "#/oneOf/0/properties/operation/enum",
                keyword: "enum",
                params: { allowedValues: schema41.oneOf[0].properties.operation.enum },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err7];
              } else {
                vErrors.push(err7);
              }
              errors++;
            }
          }
          if (data.targetCommandId !== undefined) {
            let data2 = data.targetCommandId;
            if (typeof data2 === "string") {
              if (!pattern4.test(data2)) {
                const err8 = {
                  instancePath: instancePath + "/targetCommandId",
                  schemaPath: "urn:factory:common:CommandId:1/pattern",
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
                instancePath: instancePath + "/targetCommandId",
                schemaPath: "urn:factory:common:CommandId:1/type",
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
          if (data.expectedDigest !== undefined) {
            let data3 = data.expectedDigest;
            if (typeof data3 === "string") {
              if (!pattern6.test(data3)) {
                const err10 = {
                  instancePath: instancePath + "/expectedDigest",
                  schemaPath: "urn:factory:common:Digest:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^sha256:[0-9a-f]{64}$" },
                  message: 'must match pattern "' + "^sha256:[0-9a-f]{64}$" + '"',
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
                instancePath: instancePath + "/expectedDigest",
                schemaPath: "urn:factory:common:Digest:1/type",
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
            schemaPath: "#/oneOf/0/type",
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
      } else if (tag0 === "privileged_grant") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.variant === undefined) {
            const err13 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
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
          if (data.operation === undefined) {
            const err14 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "operation" },
              message: "must have required property '" + "operation" + "'",
            };
            if (vErrors === null) {
              vErrors = [err14];
            } else {
              vErrors.push(err14);
            }
            errors++;
          }
          if (data.targetCommandId === undefined) {
            const err15 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "targetCommandId" },
              message: "must have required property '" + "targetCommandId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err15];
            } else {
              vErrors.push(err15);
            }
            errors++;
          }
          if (data.expectedDigest === undefined) {
            const err16 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "expectedDigest" },
              message: "must have required property '" + "expectedDigest" + "'",
            };
            if (vErrors === null) {
              vErrors = [err16];
            } else {
              vErrors.push(err16);
            }
            errors++;
          }
          if (data.citationRef === undefined) {
            const err17 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "citationRef" },
              message: "must have required property '" + "citationRef" + "'",
            };
            if (vErrors === null) {
              vErrors = [err17];
            } else {
              vErrors.push(err17);
            }
            errors++;
          }
          for (const key1 in data) {
            if (
              !(
                key1 === "variant" ||
                key1 === "operation" ||
                key1 === "targetCommandId" ||
                key1 === "expectedDigest" ||
                key1 === "citationRef"
              )
            ) {
              const err18 = {
                instancePath,
                schemaPath: "#/oneOf/1/additionalProperties",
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
          if (data.variant !== undefined) {
            if ("privileged_grant" !== data.variant) {
              const err19 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/1/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "privileged_grant" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err19];
              } else {
                vErrors.push(err19);
              }
              errors++;
            }
          }
          if (data.operation !== undefined) {
            let data5 = data.operation;
            if (typeof data5 !== "string") {
              const err20 = {
                instancePath: instancePath + "/operation",
                schemaPath: "#/oneOf/1/properties/operation/type",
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
            if (!(data5 === "UpdateUserSettings" || data5 === "UpdateMachineSettings")) {
              const err21 = {
                instancePath: instancePath + "/operation",
                schemaPath: "#/oneOf/1/properties/operation/enum",
                keyword: "enum",
                params: { allowedValues: schema41.oneOf[1].properties.operation.enum },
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
          if (data.targetCommandId !== undefined) {
            let data6 = data.targetCommandId;
            if (typeof data6 === "string") {
              if (!pattern4.test(data6)) {
                const err22 = {
                  instancePath: instancePath + "/targetCommandId",
                  schemaPath: "urn:factory:common:CommandId:1/pattern",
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
                instancePath: instancePath + "/targetCommandId",
                schemaPath: "urn:factory:common:CommandId:1/type",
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
          if (data.expectedDigest !== undefined) {
            let data7 = data.expectedDigest;
            if (typeof data7 === "string") {
              if (!pattern6.test(data7)) {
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
          if (data.citationRef !== undefined) {
            let data8 = data.citationRef;
            if (typeof data8 === "string") {
              if (!pattern4.test(data8)) {
                const err26 = {
                  instancePath: instancePath + "/citationRef",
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
                instancePath: instancePath + "/citationRef",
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
        } else {
          const err28 = {
            instancePath,
            schemaPath: "#/oneOf/1/type",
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
        if (props0 !== true) {
          props0 = true;
        }
      } else {
        const err29 = {
          instancePath,
          schemaPath: "#/discriminator",
          keyword: "discriminator",
          params: { error: "mapping", tag: "variant", tagValue: tag0 },
          message: 'value of tag "variant" must be in oneOf',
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
        instancePath,
        schemaPath: "#/discriminator",
        keyword: "discriminator",
        params: { error: "tag", tag: "variant", tagValue: tag0 },
        message: 'tag "variant" must be string',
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
  validate23.errors = vErrors;
  evaluated0.props = props0;
  return errors === 0;
}
validate23.evaluated = { dynamicProps: true, dynamicItems: false };
function validate22(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:settings:InstanceSettingsChallenge:1" */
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
    if (data.subject === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "subject" },
        message: "must have required property '" + "subject" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.challengeId === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "challengeId" },
        message: "must have required property '" + "challengeId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.method === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "method" },
        message: "must have required property '" + "method" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.expiresAt === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "expiresAt" },
        message: "must have required property '" + "expiresAt" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.state === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "state" },
        message: "must have required property '" + "state" + "'",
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
          key0 === "subject" ||
          key0 === "challengeId" ||
          key0 === "method" ||
          key0 === "expiresAt" ||
          key0 === "state" ||
          key0 === "stepUpProof" ||
          key0 === "privilegedGrantRef"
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
    if (data.subject !== undefined) {
      if (
        !validate23(data.subject, {
          instancePath: instancePath + "/subject",
          parentData: data,
          parentDataProperty: "subject",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate23.errors : vErrors.concat(validate23.errors);
        errors = vErrors.length;
      }
    }
    if (data.challengeId !== undefined) {
      let data1 = data.challengeId;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
          const err6 = {
            instancePath: instancePath + "/challengeId",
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
          instancePath: instancePath + "/challengeId",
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
    if (data.method !== undefined) {
      if ("totp" !== data.method) {
        const err8 = {
          instancePath: instancePath + "/method",
          schemaPath: "#/properties/method/const",
          keyword: "const",
          params: { allowedValue: "totp" },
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
    if (data.expiresAt !== undefined) {
      let data3 = data.expiresAt;
      if (typeof data3 === "string") {
        if (!pattern8.test(data3)) {
          const err9 = {
            instancePath: instancePath + "/expiresAt",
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
            instancePath: instancePath + "/expiresAt",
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
          instancePath: instancePath + "/expiresAt",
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
    if (data.state !== undefined) {
      let data4 = data.state;
      if (typeof data4 !== "string") {
        const err12 = {
          instancePath: instancePath + "/state",
          schemaPath: "#/properties/state/type",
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
          data4 === "issued" ||
          data4 === "verified" ||
          data4 === "locked" ||
          data4 === "expired" ||
          data4 === "cancelled" ||
          data4 === "consumed"
        )
      ) {
        const err13 = {
          instancePath: instancePath + "/state",
          schemaPath: "#/properties/state/enum",
          keyword: "enum",
          params: { allowedValues: schema40.properties.state.enum },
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
    if (data.stepUpProof !== undefined) {
      let data5 = data.stepUpProof;
      if (typeof data5 === "string") {
        if (!pattern4.test(data5)) {
          const err14 = {
            instancePath: instancePath + "/stepUpProof",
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
          instancePath: instancePath + "/stepUpProof",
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
    if (data.privilegedGrantRef !== undefined) {
      let data6 = data.privilegedGrantRef;
      if (typeof data6 === "string") {
        if (!pattern4.test(data6)) {
          const err16 = {
            instancePath: instancePath + "/privilegedGrantRef",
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
          instancePath: instancePath + "/privilegedGrantRef",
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
  validate22.errors = vErrors;
  return errors === 0;
}
validate22.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateIssueInstanceSettingsChallenge = validate23;
export const validateIssueSettingsChallenge = validate25;
const schema51 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:settings:IssueSettingsChallenge:1",
  title: "IssueSettingsChallenge",
  $comment: "lifecycle: draft.",
  description:
    "Request one proof for a project settings or lifecycle command, or for an atomic grant and project settings write.",
  type: "object",
  discriminator: { propertyName: "variant" },
  oneOf: [
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "operation", "targetCommandId", "expectedDigest"],
      properties: {
        variant: { const: "settings_write" },
        operation: { type: "string", enum: ["UpdateProjectSettings", "ControlProjectLifecycle"] },
        targetCommandId: { $ref: "urn:factory:common:CommandId:1" },
        expectedDigest: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "canonical" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "operation", "targetCommandId", "expectedDigest", "citationRef"],
      properties: {
        variant: { const: "privileged_grant" },
        operation: { const: "UpdateProjectSettings" },
        targetCommandId: { $ref: "urn:factory:common:CommandId:1" },
        expectedDigest: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "canonical" },
        citationRef: { $ref: "urn:factory:common:Id:1" },
      },
    },
  ],
};
function validate25(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:settings:IssueSettingsChallenge:1" */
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
    const tag0 = data.variant;
    if (typeof tag0 == "string") {
      if (tag0 === "settings_write") {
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
          if (data.operation === undefined) {
            const err1 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "operation" },
              message: "must have required property '" + "operation" + "'",
            };
            if (vErrors === null) {
              vErrors = [err1];
            } else {
              vErrors.push(err1);
            }
            errors++;
          }
          if (data.targetCommandId === undefined) {
            const err2 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "targetCommandId" },
              message: "must have required property '" + "targetCommandId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err2];
            } else {
              vErrors.push(err2);
            }
            errors++;
          }
          if (data.expectedDigest === undefined) {
            const err3 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "expectedDigest" },
              message: "must have required property '" + "expectedDigest" + "'",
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
              !(key0 === "variant" || key0 === "operation" || key0 === "targetCommandId" || key0 === "expectedDigest")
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
            if ("settings_write" !== data.variant) {
              const err5 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/0/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "settings_write" },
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
          if (data.operation !== undefined) {
            let data1 = data.operation;
            if (typeof data1 !== "string") {
              const err6 = {
                instancePath: instancePath + "/operation",
                schemaPath: "#/oneOf/0/properties/operation/type",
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
            if (!(data1 === "UpdateProjectSettings" || data1 === "ControlProjectLifecycle")) {
              const err7 = {
                instancePath: instancePath + "/operation",
                schemaPath: "#/oneOf/0/properties/operation/enum",
                keyword: "enum",
                params: { allowedValues: schema51.oneOf[0].properties.operation.enum },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err7];
              } else {
                vErrors.push(err7);
              }
              errors++;
            }
          }
          if (data.targetCommandId !== undefined) {
            let data2 = data.targetCommandId;
            if (typeof data2 === "string") {
              if (!pattern4.test(data2)) {
                const err8 = {
                  instancePath: instancePath + "/targetCommandId",
                  schemaPath: "urn:factory:common:CommandId:1/pattern",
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
                instancePath: instancePath + "/targetCommandId",
                schemaPath: "urn:factory:common:CommandId:1/type",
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
          if (data.expectedDigest !== undefined) {
            let data3 = data.expectedDigest;
            if (typeof data3 === "string") {
              if (!pattern6.test(data3)) {
                const err10 = {
                  instancePath: instancePath + "/expectedDigest",
                  schemaPath: "urn:factory:common:Digest:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^sha256:[0-9a-f]{64}$" },
                  message: 'must match pattern "' + "^sha256:[0-9a-f]{64}$" + '"',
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
                instancePath: instancePath + "/expectedDigest",
                schemaPath: "urn:factory:common:Digest:1/type",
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
            schemaPath: "#/oneOf/0/type",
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
      } else if (tag0 === "privileged_grant") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.variant === undefined) {
            const err13 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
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
          if (data.operation === undefined) {
            const err14 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "operation" },
              message: "must have required property '" + "operation" + "'",
            };
            if (vErrors === null) {
              vErrors = [err14];
            } else {
              vErrors.push(err14);
            }
            errors++;
          }
          if (data.targetCommandId === undefined) {
            const err15 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "targetCommandId" },
              message: "must have required property '" + "targetCommandId" + "'",
            };
            if (vErrors === null) {
              vErrors = [err15];
            } else {
              vErrors.push(err15);
            }
            errors++;
          }
          if (data.expectedDigest === undefined) {
            const err16 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "expectedDigest" },
              message: "must have required property '" + "expectedDigest" + "'",
            };
            if (vErrors === null) {
              vErrors = [err16];
            } else {
              vErrors.push(err16);
            }
            errors++;
          }
          if (data.citationRef === undefined) {
            const err17 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "citationRef" },
              message: "must have required property '" + "citationRef" + "'",
            };
            if (vErrors === null) {
              vErrors = [err17];
            } else {
              vErrors.push(err17);
            }
            errors++;
          }
          for (const key1 in data) {
            if (
              !(
                key1 === "variant" ||
                key1 === "operation" ||
                key1 === "targetCommandId" ||
                key1 === "expectedDigest" ||
                key1 === "citationRef"
              )
            ) {
              const err18 = {
                instancePath,
                schemaPath: "#/oneOf/1/additionalProperties",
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
          if (data.variant !== undefined) {
            if ("privileged_grant" !== data.variant) {
              const err19 = {
                instancePath: instancePath + "/variant",
                schemaPath: "#/oneOf/1/properties/variant/const",
                keyword: "const",
                params: { allowedValue: "privileged_grant" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err19];
              } else {
                vErrors.push(err19);
              }
              errors++;
            }
          }
          if (data.operation !== undefined) {
            if ("UpdateProjectSettings" !== data.operation) {
              const err20 = {
                instancePath: instancePath + "/operation",
                schemaPath: "#/oneOf/1/properties/operation/const",
                keyword: "const",
                params: { allowedValue: "UpdateProjectSettings" },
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
          if (data.targetCommandId !== undefined) {
            let data6 = data.targetCommandId;
            if (typeof data6 === "string") {
              if (!pattern4.test(data6)) {
                const err21 = {
                  instancePath: instancePath + "/targetCommandId",
                  schemaPath: "urn:factory:common:CommandId:1/pattern",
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
                instancePath: instancePath + "/targetCommandId",
                schemaPath: "urn:factory:common:CommandId:1/type",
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
          if (data.expectedDigest !== undefined) {
            let data7 = data.expectedDigest;
            if (typeof data7 === "string") {
              if (!pattern6.test(data7)) {
                const err23 = {
                  instancePath: instancePath + "/expectedDigest",
                  schemaPath: "urn:factory:common:Digest:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^sha256:[0-9a-f]{64}$" },
                  message: 'must match pattern "' + "^sha256:[0-9a-f]{64}$" + '"',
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
                instancePath: instancePath + "/expectedDigest",
                schemaPath: "urn:factory:common:Digest:1/type",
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
          if (data.citationRef !== undefined) {
            let data8 = data.citationRef;
            if (typeof data8 === "string") {
              if (!pattern4.test(data8)) {
                const err25 = {
                  instancePath: instancePath + "/citationRef",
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
                instancePath: instancePath + "/citationRef",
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
        } else {
          const err27 = {
            instancePath,
            schemaPath: "#/oneOf/1/type",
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
        if (props0 !== true) {
          props0 = true;
        }
      } else {
        const err28 = {
          instancePath,
          schemaPath: "#/discriminator",
          keyword: "discriminator",
          params: { error: "mapping", tag: "variant", tagValue: tag0 },
          message: 'value of tag "variant" must be in oneOf',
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
        schemaPath: "#/discriminator",
        keyword: "discriminator",
        params: { error: "tag", tag: "variant", tagValue: tag0 },
        message: 'tag "variant" must be string',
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
  validate25.errors = vErrors;
  evaluated0.props = props0;
  return errors === 0;
}
validate25.evaluated = { dynamicProps: true, dynamicItems: false };
export const validateItemExtensionReceipt = validate26;
const schema57 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:settings:ItemExtensionReceipt:1",
  title: "ItemExtensionReceipt",
  $comment: "lifecycle: draft. The owning feature sets the final fields before it moves to published.",
  description: "Result of settings.recordItemExtension.v1: the recorded extension ID, revision and timestamp.",
  type: "object",
  additionalProperties: false,
  required: ["extensionId", "revision", "recordedAt"],
  properties: {
    extensionId: { $ref: "urn:factory:common:Id:1" },
    revision: { type: "integer", minimum: 0, maximum: 9007199254740991 },
    recordedAt: { $ref: "urn:factory:common:Instant:1" },
  },
};
function validate26(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:settings:ItemExtensionReceipt:1" */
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
    if (data.extensionId === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "extensionId" },
        message: "must have required property '" + "extensionId" + "'",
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
    if (data.recordedAt === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "recordedAt" },
        message: "must have required property '" + "recordedAt" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "extensionId" || key0 === "revision" || key0 === "recordedAt")) {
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
    if (data.extensionId !== undefined) {
      let data0 = data.extensionId;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
          const err4 = {
            instancePath: instancePath + "/extensionId",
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
          instancePath: instancePath + "/extensionId",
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
      if (!(typeof data1 == "number" && !(data1 % 1) && !isNaN(data1) && isFinite(data1))) {
        const err6 = {
          instancePath: instancePath + "/revision",
          schemaPath: "#/properties/revision/type",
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
            instancePath: instancePath + "/revision",
            schemaPath: "#/properties/revision/maximum",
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
            instancePath: instancePath + "/revision",
            schemaPath: "#/properties/revision/minimum",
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
    if (data.recordedAt !== undefined) {
      let data2 = data.recordedAt;
      if (typeof data2 === "string") {
        if (!pattern8.test(data2)) {
          const err9 = {
            instancePath: instancePath + "/recordedAt",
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
        if (!formats0(data2)) {
          const err10 = {
            instancePath: instancePath + "/recordedAt",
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
          instancePath: instancePath + "/recordedAt",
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
  validate26.errors = vErrors;
  return errors === 0;
}
validate26.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateItemExtensionRequest = validate27;
const schema60 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:settings:ItemExtensionRequest:1",
  title: "ItemExtensionRequest",
  $comment: "lifecycle: draft. The owning feature sets the final fields before it moves to published.",
  description:
    "Input to settings.recordItemExtension.v1: record a cited per-item settings extension. requestId is the key that keeps a repeated request one request.",
  type: "object",
  additionalProperties: false,
  required: ["requestId", "projectId", "itemId", "extensionKey", "valueRef", "citationRef"],
  properties: {
    requestId: { $ref: "urn:factory:common:Id:1" },
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    itemId: { $ref: "urn:factory:common:ItemId:1" },
    extensionKey: { $ref: "urn:factory:settings:SettingsKey:1" },
    valueRef: { $ref: "urn:factory:common:Id:1" },
    citationRef: { $ref: "urn:factory:common:Id:1" },
  },
};
const schema63 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:ItemId:1",
  title: "ItemId",
  description: "A work item (kernel ItemId).",
  type: "string",
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
  "x-factory-brand": "ItemId",
};
const schema64 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:settings:SettingsKey:1",
  title: "SettingsKey",
  description: "A key of the settings catalogue; a template key names the whole map.",
  type: "string",
  enum: [
    "project.skills.follow",
    "project.skills.source",
    "runtime.resolve_at",
    "project.work_types.{id}.pack_version",
    "pack.work_type.{id}.migrate_in_flight",
    "promotion.strategy.{kind}",
    "machine.release.channel",
    "project.release.allow_canary",
    "user.release.canary_scope",
    "user.release.promote_after",
    "user.release.rollback_on",
    "user.release.auto_rollback",
    "user.release.max_live_builds",
    "user.evals.schedule",
    "providers.cli_update_cadence",
    "contracts.supported_majors",
    "machine.parallelism.max_sessions",
    "machine.parallelism.provider.claude",
    "machine.parallelism.provider.codex",
    "machine.parallelism.provider.agy",
    "machine.concurrency.communicator_reserve",
    "user.parallelism.global_max",
    "project.parallelism.max_sessions",
    "project.parallelism.per_item",
    "leases.max_wait_hold",
    "items.max_lineage_depth",
    "work_type.{id}.loop_caps.{edge}",
    "limits.max_transitions",
    "poc.box_action",
    "poc.time_box",
    "bug.needs_info.auto_close_after",
    "intake.self_improvement.enabled",
    "project.intake.untrusted_comments",
    "project.missing_credential.route",
    "project.release.on_partial",
    "project.incident.auto_rollback",
    "run.turns_per_history",
    "run.idle_sandbox_ttl",
    "run.max_recoveries",
    "run.on_backbone_unavailable",
    "item.history_soft_limit",
    "pack.runs.resume_policy",
    "channel.delivery",
    "redirect_on_dead_addressee",
    "channel.ask_deadline",
    "channel.spawn_on_ask",
    "project.channel.steer_from_roles",
    "project.steer.verify",
    "project.steer.on_violation",
    "user.attach.default_mode",
    "project.attach.interactive_allowed",
    "machine.attach.transport",
    "user.communication.steer_confirm",
    "communicator.live_checkin",
    "spend.warn_thresholds",
    "spend.hard_cap",
    "session.skills",
    "session.tools",
    "check_in.triggers",
    "human_step.remind_schedule",
    "machine.providers.claude.cli_version",
    "machine.providers.codex.cli_version",
    "machine.providers.agy.cli_version",
    "machine.providers.claude.self_test",
    "machine.providers.codex.self_test",
    "machine.providers.agy.self_test",
    "machine.providers.claude",
    "machine.providers.codex",
    "machine.providers.agy",
    "machine.capabilities",
    "user.model_profiles.{id}",
    "project.bindings.{role}",
    "project.bindings.removal_mode",
    "failover.wait_under",
    "failover.on_exhausted",
    "project.placement",
    "policy.preset",
    "policy.hard_deny",
    "policy.protected_paths",
    "policy.approval.action_ttl",
    "policy.cache_max_age",
    "policy.approval.t2_quorum_allowed",
    "approvals.approver",
    "approvals.structured_facts_model",
    "project.ship_gate.policy",
    "project.boundary",
    "project.trust.sources",
    "taint.pinned_dependencies",
    "ci.tainted_mode",
    "project.ci.runners",
    "research.sensitive_web",
    "research.release.max_bytes",
    "research.trusted_origins",
    "policy.research.mode",
    "secrets.on_detect",
    "project.knowledge.shared_scopes",
    "temporal.namespace_mode",
    "evidence.commit_timeout",
    "evidence.journal.max_bytes",
    "evidence.journal.ingest_interval",
    "reconcile.interval",
    "recovery.boot_deadline",
    "outbox.relay_interval",
    "outbox.stale_after",
    "outbox.retention",
    "retention.transcripts",
    "retention.summaries",
    "observability.capture_content",
    "observability.trace_retention",
    "usage.quota.stale_after",
    "ledger.chain",
    "artifacts.root",
    "project.configuration",
    "decide.local.endpoint",
    "decide.local.model",
    "decide.chains.{kind}",
    "decide.thresholds.{kind}",
    "decide.ship_gate.quorum_voters",
    "auth.allow_token_in_sandbox.claude",
    "auth.allow_token_in_sandbox.codex",
    "auth.allow_token_in_sandbox.agy",
    "decide.hosted.enabled",
    "policy.widen.{ruleId}",
  ],
};
function validate27(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:settings:ItemExtensionRequest:1" */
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
    if (data.extensionKey === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "extensionKey" },
        message: "must have required property '" + "extensionKey" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.valueRef === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "valueRef" },
        message: "must have required property '" + "valueRef" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.citationRef === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "citationRef" },
        message: "must have required property '" + "citationRef" + "'",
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
          key0 === "projectId" ||
          key0 === "itemId" ||
          key0 === "extensionKey" ||
          key0 === "valueRef" ||
          key0 === "citationRef"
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
    if (data.projectId !== undefined) {
      let data1 = data.projectId;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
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
        if (!pattern4.test(data2)) {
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
    if (data.extensionKey !== undefined) {
      let data3 = data.extensionKey;
      if (typeof data3 !== "string") {
        const err13 = {
          instancePath: instancePath + "/extensionKey",
          schemaPath: "urn:factory:settings:SettingsKey:1/type",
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
      if (
        !(
          data3 === "project.skills.follow" ||
          data3 === "project.skills.source" ||
          data3 === "runtime.resolve_at" ||
          data3 === "project.work_types.{id}.pack_version" ||
          data3 === "pack.work_type.{id}.migrate_in_flight" ||
          data3 === "promotion.strategy.{kind}" ||
          data3 === "machine.release.channel" ||
          data3 === "project.release.allow_canary" ||
          data3 === "user.release.canary_scope" ||
          data3 === "user.release.promote_after" ||
          data3 === "user.release.rollback_on" ||
          data3 === "user.release.auto_rollback" ||
          data3 === "user.release.max_live_builds" ||
          data3 === "user.evals.schedule" ||
          data3 === "providers.cli_update_cadence" ||
          data3 === "contracts.supported_majors" ||
          data3 === "machine.parallelism.max_sessions" ||
          data3 === "machine.parallelism.provider.claude" ||
          data3 === "machine.parallelism.provider.codex" ||
          data3 === "machine.parallelism.provider.agy" ||
          data3 === "machine.concurrency.communicator_reserve" ||
          data3 === "user.parallelism.global_max" ||
          data3 === "project.parallelism.max_sessions" ||
          data3 === "project.parallelism.per_item" ||
          data3 === "leases.max_wait_hold" ||
          data3 === "items.max_lineage_depth" ||
          data3 === "work_type.{id}.loop_caps.{edge}" ||
          data3 === "limits.max_transitions" ||
          data3 === "poc.box_action" ||
          data3 === "poc.time_box" ||
          data3 === "bug.needs_info.auto_close_after" ||
          data3 === "intake.self_improvement.enabled" ||
          data3 === "project.intake.untrusted_comments" ||
          data3 === "project.missing_credential.route" ||
          data3 === "project.release.on_partial" ||
          data3 === "project.incident.auto_rollback" ||
          data3 === "run.turns_per_history" ||
          data3 === "run.idle_sandbox_ttl" ||
          data3 === "run.max_recoveries" ||
          data3 === "run.on_backbone_unavailable" ||
          data3 === "item.history_soft_limit" ||
          data3 === "pack.runs.resume_policy" ||
          data3 === "channel.delivery" ||
          data3 === "redirect_on_dead_addressee" ||
          data3 === "channel.ask_deadline" ||
          data3 === "channel.spawn_on_ask" ||
          data3 === "project.channel.steer_from_roles" ||
          data3 === "project.steer.verify" ||
          data3 === "project.steer.on_violation" ||
          data3 === "user.attach.default_mode" ||
          data3 === "project.attach.interactive_allowed" ||
          data3 === "machine.attach.transport" ||
          data3 === "user.communication.steer_confirm" ||
          data3 === "communicator.live_checkin" ||
          data3 === "spend.warn_thresholds" ||
          data3 === "spend.hard_cap" ||
          data3 === "session.skills" ||
          data3 === "session.tools" ||
          data3 === "check_in.triggers" ||
          data3 === "human_step.remind_schedule" ||
          data3 === "machine.providers.claude.cli_version" ||
          data3 === "machine.providers.codex.cli_version" ||
          data3 === "machine.providers.agy.cli_version" ||
          data3 === "machine.providers.claude.self_test" ||
          data3 === "machine.providers.codex.self_test" ||
          data3 === "machine.providers.agy.self_test" ||
          data3 === "machine.providers.claude" ||
          data3 === "machine.providers.codex" ||
          data3 === "machine.providers.agy" ||
          data3 === "machine.capabilities" ||
          data3 === "user.model_profiles.{id}" ||
          data3 === "project.bindings.{role}" ||
          data3 === "project.bindings.removal_mode" ||
          data3 === "failover.wait_under" ||
          data3 === "failover.on_exhausted" ||
          data3 === "project.placement" ||
          data3 === "policy.preset" ||
          data3 === "policy.hard_deny" ||
          data3 === "policy.protected_paths" ||
          data3 === "policy.approval.action_ttl" ||
          data3 === "policy.cache_max_age" ||
          data3 === "policy.approval.t2_quorum_allowed" ||
          data3 === "approvals.approver" ||
          data3 === "approvals.structured_facts_model" ||
          data3 === "project.ship_gate.policy" ||
          data3 === "project.boundary" ||
          data3 === "project.trust.sources" ||
          data3 === "taint.pinned_dependencies" ||
          data3 === "ci.tainted_mode" ||
          data3 === "project.ci.runners" ||
          data3 === "research.sensitive_web" ||
          data3 === "research.release.max_bytes" ||
          data3 === "research.trusted_origins" ||
          data3 === "policy.research.mode" ||
          data3 === "secrets.on_detect" ||
          data3 === "project.knowledge.shared_scopes" ||
          data3 === "temporal.namespace_mode" ||
          data3 === "evidence.commit_timeout" ||
          data3 === "evidence.journal.max_bytes" ||
          data3 === "evidence.journal.ingest_interval" ||
          data3 === "reconcile.interval" ||
          data3 === "recovery.boot_deadline" ||
          data3 === "outbox.relay_interval" ||
          data3 === "outbox.stale_after" ||
          data3 === "outbox.retention" ||
          data3 === "retention.transcripts" ||
          data3 === "retention.summaries" ||
          data3 === "observability.capture_content" ||
          data3 === "observability.trace_retention" ||
          data3 === "usage.quota.stale_after" ||
          data3 === "ledger.chain" ||
          data3 === "artifacts.root" ||
          data3 === "project.configuration" ||
          data3 === "decide.local.endpoint" ||
          data3 === "decide.local.model" ||
          data3 === "decide.chains.{kind}" ||
          data3 === "decide.thresholds.{kind}" ||
          data3 === "decide.ship_gate.quorum_voters" ||
          data3 === "auth.allow_token_in_sandbox.claude" ||
          data3 === "auth.allow_token_in_sandbox.codex" ||
          data3 === "auth.allow_token_in_sandbox.agy" ||
          data3 === "decide.hosted.enabled" ||
          data3 === "policy.widen.{ruleId}"
        )
      ) {
        const err14 = {
          instancePath: instancePath + "/extensionKey",
          schemaPath: "urn:factory:settings:SettingsKey:1/enum",
          keyword: "enum",
          params: { allowedValues: schema64.enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err14];
        } else {
          vErrors.push(err14);
        }
        errors++;
      }
    }
    if (data.valueRef !== undefined) {
      let data4 = data.valueRef;
      if (typeof data4 === "string") {
        if (!pattern4.test(data4)) {
          const err15 = {
            instancePath: instancePath + "/valueRef",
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
          instancePath: instancePath + "/valueRef",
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
    if (data.citationRef !== undefined) {
      let data5 = data.citationRef;
      if (typeof data5 === "string") {
        if (!pattern4.test(data5)) {
          const err17 = {
            instancePath: instancePath + "/citationRef",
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
          instancePath: instancePath + "/citationRef",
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
      schemaPath: "#/type",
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
  validate27.errors = vErrors;
  return errors === 0;
}
validate27.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validatePolicyWidenDelta = validate28;
const schema67 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:settings:PolicyWidenDelta:1",
  title: "PolicyWidenDelta",
  description:
    "An explicit project widening of one policy key relative to the pack preset baseline; never above a stricter user value.",
  type: "object",
  oneOf: [
    {
      type: "object",
      additionalProperties: false,
      required: ["widen", "targetKey", "fromBaseline", "toValue", "reason", "citationRef"],
      properties: {
        widen: { const: true },
        targetKey: { const: "policy.preset" },
        fromBaseline: { type: "string", enum: ["observe", "restricted", "supervised", "standard"] },
        toValue: { type: "string", enum: ["observe", "restricted", "supervised", "standard"] },
        reason: { type: "string", minLength: 1 },
        citationRef: { $ref: "urn:factory:common:Id:1" },
        expiresAt: { $ref: "urn:factory:common:Instant:1" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["widen", "targetKey", "fromBaseline", "toValue", "reason", "citationRef"],
      properties: {
        widen: { const: true },
        targetKey: { const: "policy.approval.t2_quorum_allowed" },
        fromBaseline: { type: "boolean" },
        toValue: { type: "boolean" },
        reason: { type: "string", minLength: 1 },
        citationRef: { $ref: "urn:factory:common:Id:1" },
        expiresAt: { $ref: "urn:factory:common:Instant:1" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["widen", "targetKey", "fromBaseline", "toValue", "reason", "citationRef"],
      properties: {
        widen: { const: true },
        targetKey: { const: "approvals.approver" },
        fromBaseline: { type: "string", enum: ["owner", "delegated_role"] },
        toValue: { type: "string", enum: ["owner", "delegated_role"] },
        reason: { type: "string", minLength: 1 },
        citationRef: { $ref: "urn:factory:common:Id:1" },
        expiresAt: { $ref: "urn:factory:common:Instant:1" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["widen", "targetKey", "fromBaseline", "toValue", "reason", "citationRef"],
      properties: {
        widen: { const: true },
        targetKey: { const: "project.ship_gate.policy" },
        fromBaseline: { type: "string", enum: ["always_ask", "two_way_auto"] },
        toValue: { type: "string", enum: ["always_ask", "two_way_auto"] },
        reason: { type: "string", minLength: 1 },
        citationRef: { $ref: "urn:factory:common:Id:1" },
        expiresAt: { $ref: "urn:factory:common:Instant:1" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["widen", "targetKey", "fromBaseline", "toValue", "reason", "citationRef"],
      properties: {
        widen: { const: true },
        targetKey: { const: "project.boundary" },
        fromBaseline: {
          type: "array",
          uniqueItems: true,
          "x-factory-set": true,
          items: { $ref: "urn:factory:common:Id:1" },
        },
        toValue: {
          type: "array",
          uniqueItems: true,
          "x-factory-set": true,
          items: { $ref: "urn:factory:common:Id:1" },
        },
        reason: { type: "string", minLength: 1 },
        citationRef: { $ref: "urn:factory:common:Id:1" },
        expiresAt: { $ref: "urn:factory:common:Instant:1" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["widen", "targetKey", "fromBaseline", "toValue", "reason", "citationRef"],
      properties: {
        widen: { const: true },
        targetKey: { const: "project.trust.sources" },
        fromBaseline: {
          type: "array",
          uniqueItems: true,
          "x-factory-set": true,
          items: { $ref: "urn:factory:common:Id:1" },
        },
        toValue: {
          type: "array",
          uniqueItems: true,
          "x-factory-set": true,
          items: { $ref: "urn:factory:common:Id:1" },
        },
        reason: { type: "string", minLength: 1 },
        citationRef: { $ref: "urn:factory:common:Id:1" },
        expiresAt: { $ref: "urn:factory:common:Instant:1" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["widen", "targetKey", "fromBaseline", "toValue", "reason", "citationRef"],
      properties: {
        widen: { const: true },
        targetKey: { const: "taint.pinned_dependencies" },
        fromBaseline: { type: "string", enum: ["untrusted", "trusted"] },
        toValue: { type: "string", enum: ["untrusted", "trusted"] },
        reason: { type: "string", minLength: 1 },
        citationRef: { $ref: "urn:factory:common:Id:1" },
        expiresAt: { $ref: "urn:factory:common:Instant:1" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["widen", "targetKey", "fromBaseline", "toValue", "reason", "citationRef"],
      properties: {
        widen: { const: true },
        targetKey: { const: "ci.tainted_mode" },
        fromBaseline: { type: "string", enum: ["deny", "after_approval", "restricted_runner"] },
        toValue: { type: "string", enum: ["deny", "after_approval", "restricted_runner"] },
        reason: { type: "string", minLength: 1 },
        citationRef: { $ref: "urn:factory:common:Id:1" },
        expiresAt: { $ref: "urn:factory:common:Instant:1" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["widen", "targetKey", "fromBaseline", "toValue", "reason", "citationRef"],
      properties: {
        widen: { const: true },
        targetKey: { const: "project.ci.runners" },
        fromBaseline: {
          type: "array",
          uniqueItems: true,
          "x-factory-set": true,
          items: { $ref: "urn:factory:common:Id:1" },
        },
        toValue: {
          type: "array",
          uniqueItems: true,
          "x-factory-set": true,
          items: { $ref: "urn:factory:common:Id:1" },
        },
        reason: { type: "string", minLength: 1 },
        citationRef: { $ref: "urn:factory:common:Id:1" },
        expiresAt: { $ref: "urn:factory:common:Instant:1" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["widen", "targetKey", "fromBaseline", "toValue", "reason", "citationRef"],
      properties: {
        widen: { const: true },
        targetKey: { const: "research.sensitive_web" },
        fromBaseline: { type: "string", enum: ["deny", "release", "trusted_origins", "deterministic_release"] },
        toValue: { type: "string", enum: ["deny", "release", "trusted_origins", "deterministic_release"] },
        reason: { type: "string", minLength: 1 },
        citationRef: { $ref: "urn:factory:common:Id:1" },
        expiresAt: { $ref: "urn:factory:common:Instant:1" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["widen", "targetKey", "fromBaseline", "toValue", "reason", "citationRef"],
      properties: {
        widen: { const: true },
        targetKey: { const: "research.release.max_bytes" },
        fromBaseline: { type: "integer", minimum: 1, maximum: 9007199254740991 },
        toValue: { type: "integer", minimum: 1, maximum: 9007199254740991 },
        reason: { type: "string", minLength: 1 },
        citationRef: { $ref: "urn:factory:common:Id:1" },
        expiresAt: { $ref: "urn:factory:common:Instant:1" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["widen", "targetKey", "fromBaseline", "toValue", "reason", "citationRef"],
      properties: {
        widen: { const: true },
        targetKey: { const: "research.trusted_origins" },
        fromBaseline: {
          type: "array",
          uniqueItems: true,
          "x-factory-set": true,
          items: { type: "string", pattern: "^https://[A-Za-z0-9*.-]+(:[0-9]{1,5})?$" },
        },
        toValue: {
          type: "array",
          uniqueItems: true,
          "x-factory-set": true,
          items: { type: "string", pattern: "^https://[A-Za-z0-9*.-]+(:[0-9]{1,5})?$" },
        },
        reason: { type: "string", minLength: 1 },
        citationRef: { $ref: "urn:factory:common:Id:1" },
        expiresAt: { $ref: "urn:factory:common:Instant:1" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["widen", "targetKey", "fromBaseline", "toValue", "reason", "citationRef"],
      properties: {
        widen: { const: true },
        targetKey: { const: "policy.research.mode" },
        fromBaseline: { type: "string", enum: ["code_only", "code_first", "web_only"] },
        toValue: { type: "string", enum: ["code_only", "code_first", "web_only"] },
        reason: { type: "string", minLength: 1 },
        citationRef: { $ref: "urn:factory:common:Id:1" },
        expiresAt: { $ref: "urn:factory:common:Instant:1" },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["widen", "targetKey", "fromBaseline", "toValue", "reason", "citationRef"],
      properties: {
        widen: { const: true },
        targetKey: { const: "project.knowledge.shared_scopes" },
        fromBaseline: {
          type: "array",
          uniqueItems: true,
          "x-factory-set": true,
          items: { $ref: "urn:factory:common:Id:1" },
        },
        toValue: {
          type: "array",
          uniqueItems: true,
          "x-factory-set": true,
          items: { $ref: "urn:factory:common:Id:1" },
        },
        reason: { type: "string", minLength: 1 },
        citationRef: { $ref: "urn:factory:common:Id:1" },
        expiresAt: { $ref: "urn:factory:common:Instant:1" },
      },
    },
  ],
  discriminator: { propertyName: "targetKey" },
};
const func2 = req2.default;
const pattern60 = new RegExp("^https://[A-Za-z0-9*.-]+(:[0-9]{1,5})?$", "u");
function validate28(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:settings:PolicyWidenDelta:1" */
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
    const tag0 = data.targetKey;
    if (typeof tag0 == "string") {
      if (tag0 === "policy.preset") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.widen === undefined) {
            const err0 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "widen" },
              message: "must have required property '" + "widen" + "'",
            };
            if (vErrors === null) {
              vErrors = [err0];
            } else {
              vErrors.push(err0);
            }
            errors++;
          }
          if (data.targetKey === undefined) {
            const err1 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "targetKey" },
              message: "must have required property '" + "targetKey" + "'",
            };
            if (vErrors === null) {
              vErrors = [err1];
            } else {
              vErrors.push(err1);
            }
            errors++;
          }
          if (data.fromBaseline === undefined) {
            const err2 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "fromBaseline" },
              message: "must have required property '" + "fromBaseline" + "'",
            };
            if (vErrors === null) {
              vErrors = [err2];
            } else {
              vErrors.push(err2);
            }
            errors++;
          }
          if (data.toValue === undefined) {
            const err3 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "toValue" },
              message: "must have required property '" + "toValue" + "'",
            };
            if (vErrors === null) {
              vErrors = [err3];
            } else {
              vErrors.push(err3);
            }
            errors++;
          }
          if (data.reason === undefined) {
            const err4 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "reason" },
              message: "must have required property '" + "reason" + "'",
            };
            if (vErrors === null) {
              vErrors = [err4];
            } else {
              vErrors.push(err4);
            }
            errors++;
          }
          if (data.citationRef === undefined) {
            const err5 = {
              instancePath,
              schemaPath: "#/oneOf/0/required",
              keyword: "required",
              params: { missingProperty: "citationRef" },
              message: "must have required property '" + "citationRef" + "'",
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
                key0 === "widen" ||
                key0 === "targetKey" ||
                key0 === "fromBaseline" ||
                key0 === "toValue" ||
                key0 === "reason" ||
                key0 === "citationRef" ||
                key0 === "expiresAt"
              )
            ) {
              const err6 = {
                instancePath,
                schemaPath: "#/oneOf/0/additionalProperties",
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
          if (data.widen !== undefined) {
            if (true !== data.widen) {
              const err7 = {
                instancePath: instancePath + "/widen",
                schemaPath: "#/oneOf/0/properties/widen/const",
                keyword: "const",
                params: { allowedValue: true },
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
          if (data.targetKey !== undefined) {
            if ("policy.preset" !== data.targetKey) {
              const err8 = {
                instancePath: instancePath + "/targetKey",
                schemaPath: "#/oneOf/0/properties/targetKey/const",
                keyword: "const",
                params: { allowedValue: "policy.preset" },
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
          if (data.fromBaseline !== undefined) {
            let data2 = data.fromBaseline;
            if (typeof data2 !== "string") {
              const err9 = {
                instancePath: instancePath + "/fromBaseline",
                schemaPath: "#/oneOf/0/properties/fromBaseline/type",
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
            if (!(data2 === "observe" || data2 === "restricted" || data2 === "supervised" || data2 === "standard")) {
              const err10 = {
                instancePath: instancePath + "/fromBaseline",
                schemaPath: "#/oneOf/0/properties/fromBaseline/enum",
                keyword: "enum",
                params: { allowedValues: schema67.oneOf[0].properties.fromBaseline.enum },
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
          if (data.toValue !== undefined) {
            let data3 = data.toValue;
            if (typeof data3 !== "string") {
              const err11 = {
                instancePath: instancePath + "/toValue",
                schemaPath: "#/oneOf/0/properties/toValue/type",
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
            if (!(data3 === "observe" || data3 === "restricted" || data3 === "supervised" || data3 === "standard")) {
              const err12 = {
                instancePath: instancePath + "/toValue",
                schemaPath: "#/oneOf/0/properties/toValue/enum",
                keyword: "enum",
                params: { allowedValues: schema67.oneOf[0].properties.toValue.enum },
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
          if (data.reason !== undefined) {
            let data4 = data.reason;
            if (typeof data4 === "string") {
              if (func2(data4) < 1) {
                const err13 = {
                  instancePath: instancePath + "/reason",
                  schemaPath: "#/oneOf/0/properties/reason/minLength",
                  keyword: "minLength",
                  params: { limit: 1 },
                  message: "must NOT have fewer than 1 characters",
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
                instancePath: instancePath + "/reason",
                schemaPath: "#/oneOf/0/properties/reason/type",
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
          if (data.citationRef !== undefined) {
            let data5 = data.citationRef;
            if (typeof data5 === "string") {
              if (!pattern4.test(data5)) {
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
          if (data.expiresAt !== undefined) {
            let data6 = data.expiresAt;
            if (typeof data6 === "string") {
              if (!pattern8.test(data6)) {
                const err17 = {
                  instancePath: instancePath + "/expiresAt",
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
              if (!formats0(data6)) {
                const err18 = {
                  instancePath: instancePath + "/expiresAt",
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
                instancePath: instancePath + "/expiresAt",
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
        } else {
          const err20 = {
            instancePath,
            schemaPath: "#/oneOf/0/type",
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
        var props0 = true;
      } else if (tag0 === "policy.approval.t2_quorum_allowed") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.widen === undefined) {
            const err21 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "widen" },
              message: "must have required property '" + "widen" + "'",
            };
            if (vErrors === null) {
              vErrors = [err21];
            } else {
              vErrors.push(err21);
            }
            errors++;
          }
          if (data.targetKey === undefined) {
            const err22 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "targetKey" },
              message: "must have required property '" + "targetKey" + "'",
            };
            if (vErrors === null) {
              vErrors = [err22];
            } else {
              vErrors.push(err22);
            }
            errors++;
          }
          if (data.fromBaseline === undefined) {
            const err23 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "fromBaseline" },
              message: "must have required property '" + "fromBaseline" + "'",
            };
            if (vErrors === null) {
              vErrors = [err23];
            } else {
              vErrors.push(err23);
            }
            errors++;
          }
          if (data.toValue === undefined) {
            const err24 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "toValue" },
              message: "must have required property '" + "toValue" + "'",
            };
            if (vErrors === null) {
              vErrors = [err24];
            } else {
              vErrors.push(err24);
            }
            errors++;
          }
          if (data.reason === undefined) {
            const err25 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "reason" },
              message: "must have required property '" + "reason" + "'",
            };
            if (vErrors === null) {
              vErrors = [err25];
            } else {
              vErrors.push(err25);
            }
            errors++;
          }
          if (data.citationRef === undefined) {
            const err26 = {
              instancePath,
              schemaPath: "#/oneOf/1/required",
              keyword: "required",
              params: { missingProperty: "citationRef" },
              message: "must have required property '" + "citationRef" + "'",
            };
            if (vErrors === null) {
              vErrors = [err26];
            } else {
              vErrors.push(err26);
            }
            errors++;
          }
          for (const key1 in data) {
            if (
              !(
                key1 === "widen" ||
                key1 === "targetKey" ||
                key1 === "fromBaseline" ||
                key1 === "toValue" ||
                key1 === "reason" ||
                key1 === "citationRef" ||
                key1 === "expiresAt"
              )
            ) {
              const err27 = {
                instancePath,
                schemaPath: "#/oneOf/1/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key1 },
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
          if (data.widen !== undefined) {
            if (true !== data.widen) {
              const err28 = {
                instancePath: instancePath + "/widen",
                schemaPath: "#/oneOf/1/properties/widen/const",
                keyword: "const",
                params: { allowedValue: true },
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
          if (data.targetKey !== undefined) {
            if ("policy.approval.t2_quorum_allowed" !== data.targetKey) {
              const err29 = {
                instancePath: instancePath + "/targetKey",
                schemaPath: "#/oneOf/1/properties/targetKey/const",
                keyword: "const",
                params: { allowedValue: "policy.approval.t2_quorum_allowed" },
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
          if (data.fromBaseline !== undefined) {
            if (typeof data.fromBaseline !== "boolean") {
              const err30 = {
                instancePath: instancePath + "/fromBaseline",
                schemaPath: "#/oneOf/1/properties/fromBaseline/type",
                keyword: "type",
                params: { type: "boolean" },
                message: "must be boolean",
              };
              if (vErrors === null) {
                vErrors = [err30];
              } else {
                vErrors.push(err30);
              }
              errors++;
            }
          }
          if (data.toValue !== undefined) {
            if (typeof data.toValue !== "boolean") {
              const err31 = {
                instancePath: instancePath + "/toValue",
                schemaPath: "#/oneOf/1/properties/toValue/type",
                keyword: "type",
                params: { type: "boolean" },
                message: "must be boolean",
              };
              if (vErrors === null) {
                vErrors = [err31];
              } else {
                vErrors.push(err31);
              }
              errors++;
            }
          }
          if (data.reason !== undefined) {
            let data11 = data.reason;
            if (typeof data11 === "string") {
              if (func2(data11) < 1) {
                const err32 = {
                  instancePath: instancePath + "/reason",
                  schemaPath: "#/oneOf/1/properties/reason/minLength",
                  keyword: "minLength",
                  params: { limit: 1 },
                  message: "must NOT have fewer than 1 characters",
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
                instancePath: instancePath + "/reason",
                schemaPath: "#/oneOf/1/properties/reason/type",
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
          if (data.citationRef !== undefined) {
            let data12 = data.citationRef;
            if (typeof data12 === "string") {
              if (!pattern4.test(data12)) {
                const err34 = {
                  instancePath: instancePath + "/citationRef",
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
                instancePath: instancePath + "/citationRef",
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
          if (data.expiresAt !== undefined) {
            let data13 = data.expiresAt;
            if (typeof data13 === "string") {
              if (!pattern8.test(data13)) {
                const err36 = {
                  instancePath: instancePath + "/expiresAt",
                  schemaPath: "urn:factory:common:Instant:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
                  message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err36];
                } else {
                  vErrors.push(err36);
                }
                errors++;
              }
              if (!formats0(data13)) {
                const err37 = {
                  instancePath: instancePath + "/expiresAt",
                  schemaPath: "urn:factory:common:Instant:1/format",
                  keyword: "format",
                  params: { format: "date-time" },
                  message: 'must match format "' + "date-time" + '"',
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
                instancePath: instancePath + "/expiresAt",
                schemaPath: "urn:factory:common:Instant:1/type",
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
            schemaPath: "#/oneOf/1/type",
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
      } else if (tag0 === "approvals.approver") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.widen === undefined) {
            const err40 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "widen" },
              message: "must have required property '" + "widen" + "'",
            };
            if (vErrors === null) {
              vErrors = [err40];
            } else {
              vErrors.push(err40);
            }
            errors++;
          }
          if (data.targetKey === undefined) {
            const err41 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "targetKey" },
              message: "must have required property '" + "targetKey" + "'",
            };
            if (vErrors === null) {
              vErrors = [err41];
            } else {
              vErrors.push(err41);
            }
            errors++;
          }
          if (data.fromBaseline === undefined) {
            const err42 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "fromBaseline" },
              message: "must have required property '" + "fromBaseline" + "'",
            };
            if (vErrors === null) {
              vErrors = [err42];
            } else {
              vErrors.push(err42);
            }
            errors++;
          }
          if (data.toValue === undefined) {
            const err43 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "toValue" },
              message: "must have required property '" + "toValue" + "'",
            };
            if (vErrors === null) {
              vErrors = [err43];
            } else {
              vErrors.push(err43);
            }
            errors++;
          }
          if (data.reason === undefined) {
            const err44 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "reason" },
              message: "must have required property '" + "reason" + "'",
            };
            if (vErrors === null) {
              vErrors = [err44];
            } else {
              vErrors.push(err44);
            }
            errors++;
          }
          if (data.citationRef === undefined) {
            const err45 = {
              instancePath,
              schemaPath: "#/oneOf/2/required",
              keyword: "required",
              params: { missingProperty: "citationRef" },
              message: "must have required property '" + "citationRef" + "'",
            };
            if (vErrors === null) {
              vErrors = [err45];
            } else {
              vErrors.push(err45);
            }
            errors++;
          }
          for (const key2 in data) {
            if (
              !(
                key2 === "widen" ||
                key2 === "targetKey" ||
                key2 === "fromBaseline" ||
                key2 === "toValue" ||
                key2 === "reason" ||
                key2 === "citationRef" ||
                key2 === "expiresAt"
              )
            ) {
              const err46 = {
                instancePath,
                schemaPath: "#/oneOf/2/additionalProperties",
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
          if (data.widen !== undefined) {
            if (true !== data.widen) {
              const err47 = {
                instancePath: instancePath + "/widen",
                schemaPath: "#/oneOf/2/properties/widen/const",
                keyword: "const",
                params: { allowedValue: true },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err47];
              } else {
                vErrors.push(err47);
              }
              errors++;
            }
          }
          if (data.targetKey !== undefined) {
            if ("approvals.approver" !== data.targetKey) {
              const err48 = {
                instancePath: instancePath + "/targetKey",
                schemaPath: "#/oneOf/2/properties/targetKey/const",
                keyword: "const",
                params: { allowedValue: "approvals.approver" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err48];
              } else {
                vErrors.push(err48);
              }
              errors++;
            }
          }
          if (data.fromBaseline !== undefined) {
            let data16 = data.fromBaseline;
            if (typeof data16 !== "string") {
              const err49 = {
                instancePath: instancePath + "/fromBaseline",
                schemaPath: "#/oneOf/2/properties/fromBaseline/type",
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
            if (!(data16 === "owner" || data16 === "delegated_role")) {
              const err50 = {
                instancePath: instancePath + "/fromBaseline",
                schemaPath: "#/oneOf/2/properties/fromBaseline/enum",
                keyword: "enum",
                params: { allowedValues: schema67.oneOf[2].properties.fromBaseline.enum },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err50];
              } else {
                vErrors.push(err50);
              }
              errors++;
            }
          }
          if (data.toValue !== undefined) {
            let data17 = data.toValue;
            if (typeof data17 !== "string") {
              const err51 = {
                instancePath: instancePath + "/toValue",
                schemaPath: "#/oneOf/2/properties/toValue/type",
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
            if (!(data17 === "owner" || data17 === "delegated_role")) {
              const err52 = {
                instancePath: instancePath + "/toValue",
                schemaPath: "#/oneOf/2/properties/toValue/enum",
                keyword: "enum",
                params: { allowedValues: schema67.oneOf[2].properties.toValue.enum },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err52];
              } else {
                vErrors.push(err52);
              }
              errors++;
            }
          }
          if (data.reason !== undefined) {
            let data18 = data.reason;
            if (typeof data18 === "string") {
              if (func2(data18) < 1) {
                const err53 = {
                  instancePath: instancePath + "/reason",
                  schemaPath: "#/oneOf/2/properties/reason/minLength",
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
                instancePath: instancePath + "/reason",
                schemaPath: "#/oneOf/2/properties/reason/type",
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
          if (data.citationRef !== undefined) {
            let data19 = data.citationRef;
            if (typeof data19 === "string") {
              if (!pattern4.test(data19)) {
                const err55 = {
                  instancePath: instancePath + "/citationRef",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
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
                instancePath: instancePath + "/citationRef",
                schemaPath: "urn:factory:common:Id:1/type",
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
          if (data.expiresAt !== undefined) {
            let data20 = data.expiresAt;
            if (typeof data20 === "string") {
              if (!pattern8.test(data20)) {
                const err57 = {
                  instancePath: instancePath + "/expiresAt",
                  schemaPath: "urn:factory:common:Instant:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
                  message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err57];
                } else {
                  vErrors.push(err57);
                }
                errors++;
              }
              if (!formats0(data20)) {
                const err58 = {
                  instancePath: instancePath + "/expiresAt",
                  schemaPath: "urn:factory:common:Instant:1/format",
                  keyword: "format",
                  params: { format: "date-time" },
                  message: 'must match format "' + "date-time" + '"',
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
                instancePath: instancePath + "/expiresAt",
                schemaPath: "urn:factory:common:Instant:1/type",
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
            instancePath,
            schemaPath: "#/oneOf/2/type",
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
        if (props0 !== true) {
          props0 = true;
        }
      } else if (tag0 === "project.ship_gate.policy") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.widen === undefined) {
            const err61 = {
              instancePath,
              schemaPath: "#/oneOf/3/required",
              keyword: "required",
              params: { missingProperty: "widen" },
              message: "must have required property '" + "widen" + "'",
            };
            if (vErrors === null) {
              vErrors = [err61];
            } else {
              vErrors.push(err61);
            }
            errors++;
          }
          if (data.targetKey === undefined) {
            const err62 = {
              instancePath,
              schemaPath: "#/oneOf/3/required",
              keyword: "required",
              params: { missingProperty: "targetKey" },
              message: "must have required property '" + "targetKey" + "'",
            };
            if (vErrors === null) {
              vErrors = [err62];
            } else {
              vErrors.push(err62);
            }
            errors++;
          }
          if (data.fromBaseline === undefined) {
            const err63 = {
              instancePath,
              schemaPath: "#/oneOf/3/required",
              keyword: "required",
              params: { missingProperty: "fromBaseline" },
              message: "must have required property '" + "fromBaseline" + "'",
            };
            if (vErrors === null) {
              vErrors = [err63];
            } else {
              vErrors.push(err63);
            }
            errors++;
          }
          if (data.toValue === undefined) {
            const err64 = {
              instancePath,
              schemaPath: "#/oneOf/3/required",
              keyword: "required",
              params: { missingProperty: "toValue" },
              message: "must have required property '" + "toValue" + "'",
            };
            if (vErrors === null) {
              vErrors = [err64];
            } else {
              vErrors.push(err64);
            }
            errors++;
          }
          if (data.reason === undefined) {
            const err65 = {
              instancePath,
              schemaPath: "#/oneOf/3/required",
              keyword: "required",
              params: { missingProperty: "reason" },
              message: "must have required property '" + "reason" + "'",
            };
            if (vErrors === null) {
              vErrors = [err65];
            } else {
              vErrors.push(err65);
            }
            errors++;
          }
          if (data.citationRef === undefined) {
            const err66 = {
              instancePath,
              schemaPath: "#/oneOf/3/required",
              keyword: "required",
              params: { missingProperty: "citationRef" },
              message: "must have required property '" + "citationRef" + "'",
            };
            if (vErrors === null) {
              vErrors = [err66];
            } else {
              vErrors.push(err66);
            }
            errors++;
          }
          for (const key3 in data) {
            if (
              !(
                key3 === "widen" ||
                key3 === "targetKey" ||
                key3 === "fromBaseline" ||
                key3 === "toValue" ||
                key3 === "reason" ||
                key3 === "citationRef" ||
                key3 === "expiresAt"
              )
            ) {
              const err67 = {
                instancePath,
                schemaPath: "#/oneOf/3/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key3 },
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
          if (data.widen !== undefined) {
            if (true !== data.widen) {
              const err68 = {
                instancePath: instancePath + "/widen",
                schemaPath: "#/oneOf/3/properties/widen/const",
                keyword: "const",
                params: { allowedValue: true },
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
          if (data.targetKey !== undefined) {
            if ("project.ship_gate.policy" !== data.targetKey) {
              const err69 = {
                instancePath: instancePath + "/targetKey",
                schemaPath: "#/oneOf/3/properties/targetKey/const",
                keyword: "const",
                params: { allowedValue: "project.ship_gate.policy" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err69];
              } else {
                vErrors.push(err69);
              }
              errors++;
            }
          }
          if (data.fromBaseline !== undefined) {
            let data23 = data.fromBaseline;
            if (typeof data23 !== "string") {
              const err70 = {
                instancePath: instancePath + "/fromBaseline",
                schemaPath: "#/oneOf/3/properties/fromBaseline/type",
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
            if (!(data23 === "always_ask" || data23 === "two_way_auto")) {
              const err71 = {
                instancePath: instancePath + "/fromBaseline",
                schemaPath: "#/oneOf/3/properties/fromBaseline/enum",
                keyword: "enum",
                params: { allowedValues: schema67.oneOf[3].properties.fromBaseline.enum },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err71];
              } else {
                vErrors.push(err71);
              }
              errors++;
            }
          }
          if (data.toValue !== undefined) {
            let data24 = data.toValue;
            if (typeof data24 !== "string") {
              const err72 = {
                instancePath: instancePath + "/toValue",
                schemaPath: "#/oneOf/3/properties/toValue/type",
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
            if (!(data24 === "always_ask" || data24 === "two_way_auto")) {
              const err73 = {
                instancePath: instancePath + "/toValue",
                schemaPath: "#/oneOf/3/properties/toValue/enum",
                keyword: "enum",
                params: { allowedValues: schema67.oneOf[3].properties.toValue.enum },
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
          if (data.reason !== undefined) {
            let data25 = data.reason;
            if (typeof data25 === "string") {
              if (func2(data25) < 1) {
                const err74 = {
                  instancePath: instancePath + "/reason",
                  schemaPath: "#/oneOf/3/properties/reason/minLength",
                  keyword: "minLength",
                  params: { limit: 1 },
                  message: "must NOT have fewer than 1 characters",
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
                instancePath: instancePath + "/reason",
                schemaPath: "#/oneOf/3/properties/reason/type",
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
          if (data.citationRef !== undefined) {
            let data26 = data.citationRef;
            if (typeof data26 === "string") {
              if (!pattern4.test(data26)) {
                const err76 = {
                  instancePath: instancePath + "/citationRef",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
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
                instancePath: instancePath + "/citationRef",
                schemaPath: "urn:factory:common:Id:1/type",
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
          if (data.expiresAt !== undefined) {
            let data27 = data.expiresAt;
            if (typeof data27 === "string") {
              if (!pattern8.test(data27)) {
                const err78 = {
                  instancePath: instancePath + "/expiresAt",
                  schemaPath: "urn:factory:common:Instant:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
                  message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err78];
                } else {
                  vErrors.push(err78);
                }
                errors++;
              }
              if (!formats0(data27)) {
                const err79 = {
                  instancePath: instancePath + "/expiresAt",
                  schemaPath: "urn:factory:common:Instant:1/format",
                  keyword: "format",
                  params: { format: "date-time" },
                  message: 'must match format "' + "date-time" + '"',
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
                instancePath: instancePath + "/expiresAt",
                schemaPath: "urn:factory:common:Instant:1/type",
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
        } else {
          const err81 = {
            instancePath,
            schemaPath: "#/oneOf/3/type",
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
        if (props0 !== true) {
          props0 = true;
        }
      } else if (tag0 === "project.boundary") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.widen === undefined) {
            const err82 = {
              instancePath,
              schemaPath: "#/oneOf/4/required",
              keyword: "required",
              params: { missingProperty: "widen" },
              message: "must have required property '" + "widen" + "'",
            };
            if (vErrors === null) {
              vErrors = [err82];
            } else {
              vErrors.push(err82);
            }
            errors++;
          }
          if (data.targetKey === undefined) {
            const err83 = {
              instancePath,
              schemaPath: "#/oneOf/4/required",
              keyword: "required",
              params: { missingProperty: "targetKey" },
              message: "must have required property '" + "targetKey" + "'",
            };
            if (vErrors === null) {
              vErrors = [err83];
            } else {
              vErrors.push(err83);
            }
            errors++;
          }
          if (data.fromBaseline === undefined) {
            const err84 = {
              instancePath,
              schemaPath: "#/oneOf/4/required",
              keyword: "required",
              params: { missingProperty: "fromBaseline" },
              message: "must have required property '" + "fromBaseline" + "'",
            };
            if (vErrors === null) {
              vErrors = [err84];
            } else {
              vErrors.push(err84);
            }
            errors++;
          }
          if (data.toValue === undefined) {
            const err85 = {
              instancePath,
              schemaPath: "#/oneOf/4/required",
              keyword: "required",
              params: { missingProperty: "toValue" },
              message: "must have required property '" + "toValue" + "'",
            };
            if (vErrors === null) {
              vErrors = [err85];
            } else {
              vErrors.push(err85);
            }
            errors++;
          }
          if (data.reason === undefined) {
            const err86 = {
              instancePath,
              schemaPath: "#/oneOf/4/required",
              keyword: "required",
              params: { missingProperty: "reason" },
              message: "must have required property '" + "reason" + "'",
            };
            if (vErrors === null) {
              vErrors = [err86];
            } else {
              vErrors.push(err86);
            }
            errors++;
          }
          if (data.citationRef === undefined) {
            const err87 = {
              instancePath,
              schemaPath: "#/oneOf/4/required",
              keyword: "required",
              params: { missingProperty: "citationRef" },
              message: "must have required property '" + "citationRef" + "'",
            };
            if (vErrors === null) {
              vErrors = [err87];
            } else {
              vErrors.push(err87);
            }
            errors++;
          }
          for (const key4 in data) {
            if (
              !(
                key4 === "widen" ||
                key4 === "targetKey" ||
                key4 === "fromBaseline" ||
                key4 === "toValue" ||
                key4 === "reason" ||
                key4 === "citationRef" ||
                key4 === "expiresAt"
              )
            ) {
              const err88 = {
                instancePath,
                schemaPath: "#/oneOf/4/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key4 },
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
          if (data.widen !== undefined) {
            if (true !== data.widen) {
              const err89 = {
                instancePath: instancePath + "/widen",
                schemaPath: "#/oneOf/4/properties/widen/const",
                keyword: "const",
                params: { allowedValue: true },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err89];
              } else {
                vErrors.push(err89);
              }
              errors++;
            }
          }
          if (data.targetKey !== undefined) {
            if ("project.boundary" !== data.targetKey) {
              const err90 = {
                instancePath: instancePath + "/targetKey",
                schemaPath: "#/oneOf/4/properties/targetKey/const",
                keyword: "const",
                params: { allowedValue: "project.boundary" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err90];
              } else {
                vErrors.push(err90);
              }
              errors++;
            }
          }
          if (data.fromBaseline !== undefined) {
            let data30 = data.fromBaseline;
            if (Array.isArray(data30)) {
              const len0 = data30.length;
              for (let i0 = 0; i0 < len0; i0++) {
                let data31 = data30[i0];
                if (typeof data31 === "string") {
                  if (!pattern4.test(data31)) {
                    const err91 = {
                      instancePath: instancePath + "/fromBaseline/" + i0,
                      schemaPath: "urn:factory:common:Id:1/pattern",
                      keyword: "pattern",
                      params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                      message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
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
                    instancePath: instancePath + "/fromBaseline/" + i0,
                    schemaPath: "urn:factory:common:Id:1/type",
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
              let i1 = data30.length;
              let j0;
              if (i1 > 1) {
                outer0: for (; i1--; ) {
                  for (j0 = i1; j0--; ) {
                    if (func0(data30[i1], data30[j0])) {
                      const err93 = {
                        instancePath: instancePath + "/fromBaseline",
                        schemaPath: "#/oneOf/4/properties/fromBaseline/uniqueItems",
                        keyword: "uniqueItems",
                        params: { i: i1, j: j0 },
                        message: "must NOT have duplicate items (items ## " + j0 + " and " + i1 + " are identical)",
                      };
                      if (vErrors === null) {
                        vErrors = [err93];
                      } else {
                        vErrors.push(err93);
                      }
                      errors++;
                      break outer0;
                    }
                  }
                }
              }
            } else {
              const err94 = {
                instancePath: instancePath + "/fromBaseline",
                schemaPath: "#/oneOf/4/properties/fromBaseline/type",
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
          if (data.toValue !== undefined) {
            let data32 = data.toValue;
            if (Array.isArray(data32)) {
              const len1 = data32.length;
              for (let i2 = 0; i2 < len1; i2++) {
                let data33 = data32[i2];
                if (typeof data33 === "string") {
                  if (!pattern4.test(data33)) {
                    const err95 = {
                      instancePath: instancePath + "/toValue/" + i2,
                      schemaPath: "urn:factory:common:Id:1/pattern",
                      keyword: "pattern",
                      params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                      message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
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
                    instancePath: instancePath + "/toValue/" + i2,
                    schemaPath: "urn:factory:common:Id:1/type",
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
              let i3 = data32.length;
              let j1;
              if (i3 > 1) {
                outer1: for (; i3--; ) {
                  for (j1 = i3; j1--; ) {
                    if (func0(data32[i3], data32[j1])) {
                      const err97 = {
                        instancePath: instancePath + "/toValue",
                        schemaPath: "#/oneOf/4/properties/toValue/uniqueItems",
                        keyword: "uniqueItems",
                        params: { i: i3, j: j1 },
                        message: "must NOT have duplicate items (items ## " + j1 + " and " + i3 + " are identical)",
                      };
                      if (vErrors === null) {
                        vErrors = [err97];
                      } else {
                        vErrors.push(err97);
                      }
                      errors++;
                      break outer1;
                    }
                  }
                }
              }
            } else {
              const err98 = {
                instancePath: instancePath + "/toValue",
                schemaPath: "#/oneOf/4/properties/toValue/type",
                keyword: "type",
                params: { type: "array" },
                message: "must be array",
              };
              if (vErrors === null) {
                vErrors = [err98];
              } else {
                vErrors.push(err98);
              }
              errors++;
            }
          }
          if (data.reason !== undefined) {
            let data34 = data.reason;
            if (typeof data34 === "string") {
              if (func2(data34) < 1) {
                const err99 = {
                  instancePath: instancePath + "/reason",
                  schemaPath: "#/oneOf/4/properties/reason/minLength",
                  keyword: "minLength",
                  params: { limit: 1 },
                  message: "must NOT have fewer than 1 characters",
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
                instancePath: instancePath + "/reason",
                schemaPath: "#/oneOf/4/properties/reason/type",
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
          if (data.citationRef !== undefined) {
            let data35 = data.citationRef;
            if (typeof data35 === "string") {
              if (!pattern4.test(data35)) {
                const err101 = {
                  instancePath: instancePath + "/citationRef",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err101];
                } else {
                  vErrors.push(err101);
                }
                errors++;
              }
            } else {
              const err102 = {
                instancePath: instancePath + "/citationRef",
                schemaPath: "urn:factory:common:Id:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err102];
              } else {
                vErrors.push(err102);
              }
              errors++;
            }
          }
          if (data.expiresAt !== undefined) {
            let data36 = data.expiresAt;
            if (typeof data36 === "string") {
              if (!pattern8.test(data36)) {
                const err103 = {
                  instancePath: instancePath + "/expiresAt",
                  schemaPath: "urn:factory:common:Instant:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
                  message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err103];
                } else {
                  vErrors.push(err103);
                }
                errors++;
              }
              if (!formats0(data36)) {
                const err104 = {
                  instancePath: instancePath + "/expiresAt",
                  schemaPath: "urn:factory:common:Instant:1/format",
                  keyword: "format",
                  params: { format: "date-time" },
                  message: 'must match format "' + "date-time" + '"',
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
                instancePath: instancePath + "/expiresAt",
                schemaPath: "urn:factory:common:Instant:1/type",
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
            instancePath,
            schemaPath: "#/oneOf/4/type",
            keyword: "type",
            params: { type: "object" },
            message: "must be object",
          };
          if (vErrors === null) {
            vErrors = [err106];
          } else {
            vErrors.push(err106);
          }
          errors++;
        }
        if (props0 !== true) {
          props0 = true;
        }
      } else if (tag0 === "project.trust.sources") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.widen === undefined) {
            const err107 = {
              instancePath,
              schemaPath: "#/oneOf/5/required",
              keyword: "required",
              params: { missingProperty: "widen" },
              message: "must have required property '" + "widen" + "'",
            };
            if (vErrors === null) {
              vErrors = [err107];
            } else {
              vErrors.push(err107);
            }
            errors++;
          }
          if (data.targetKey === undefined) {
            const err108 = {
              instancePath,
              schemaPath: "#/oneOf/5/required",
              keyword: "required",
              params: { missingProperty: "targetKey" },
              message: "must have required property '" + "targetKey" + "'",
            };
            if (vErrors === null) {
              vErrors = [err108];
            } else {
              vErrors.push(err108);
            }
            errors++;
          }
          if (data.fromBaseline === undefined) {
            const err109 = {
              instancePath,
              schemaPath: "#/oneOf/5/required",
              keyword: "required",
              params: { missingProperty: "fromBaseline" },
              message: "must have required property '" + "fromBaseline" + "'",
            };
            if (vErrors === null) {
              vErrors = [err109];
            } else {
              vErrors.push(err109);
            }
            errors++;
          }
          if (data.toValue === undefined) {
            const err110 = {
              instancePath,
              schemaPath: "#/oneOf/5/required",
              keyword: "required",
              params: { missingProperty: "toValue" },
              message: "must have required property '" + "toValue" + "'",
            };
            if (vErrors === null) {
              vErrors = [err110];
            } else {
              vErrors.push(err110);
            }
            errors++;
          }
          if (data.reason === undefined) {
            const err111 = {
              instancePath,
              schemaPath: "#/oneOf/5/required",
              keyword: "required",
              params: { missingProperty: "reason" },
              message: "must have required property '" + "reason" + "'",
            };
            if (vErrors === null) {
              vErrors = [err111];
            } else {
              vErrors.push(err111);
            }
            errors++;
          }
          if (data.citationRef === undefined) {
            const err112 = {
              instancePath,
              schemaPath: "#/oneOf/5/required",
              keyword: "required",
              params: { missingProperty: "citationRef" },
              message: "must have required property '" + "citationRef" + "'",
            };
            if (vErrors === null) {
              vErrors = [err112];
            } else {
              vErrors.push(err112);
            }
            errors++;
          }
          for (const key5 in data) {
            if (
              !(
                key5 === "widen" ||
                key5 === "targetKey" ||
                key5 === "fromBaseline" ||
                key5 === "toValue" ||
                key5 === "reason" ||
                key5 === "citationRef" ||
                key5 === "expiresAt"
              )
            ) {
              const err113 = {
                instancePath,
                schemaPath: "#/oneOf/5/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key5 },
                message: "must NOT have additional properties",
              };
              if (vErrors === null) {
                vErrors = [err113];
              } else {
                vErrors.push(err113);
              }
              errors++;
            }
          }
          if (data.widen !== undefined) {
            if (true !== data.widen) {
              const err114 = {
                instancePath: instancePath + "/widen",
                schemaPath: "#/oneOf/5/properties/widen/const",
                keyword: "const",
                params: { allowedValue: true },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err114];
              } else {
                vErrors.push(err114);
              }
              errors++;
            }
          }
          if (data.targetKey !== undefined) {
            if ("project.trust.sources" !== data.targetKey) {
              const err115 = {
                instancePath: instancePath + "/targetKey",
                schemaPath: "#/oneOf/5/properties/targetKey/const",
                keyword: "const",
                params: { allowedValue: "project.trust.sources" },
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
          if (data.fromBaseline !== undefined) {
            let data39 = data.fromBaseline;
            if (Array.isArray(data39)) {
              const len2 = data39.length;
              for (let i4 = 0; i4 < len2; i4++) {
                let data40 = data39[i4];
                if (typeof data40 === "string") {
                  if (!pattern4.test(data40)) {
                    const err116 = {
                      instancePath: instancePath + "/fromBaseline/" + i4,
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
                    instancePath: instancePath + "/fromBaseline/" + i4,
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
              let i5 = data39.length;
              let j2;
              if (i5 > 1) {
                outer2: for (; i5--; ) {
                  for (j2 = i5; j2--; ) {
                    if (func0(data39[i5], data39[j2])) {
                      const err118 = {
                        instancePath: instancePath + "/fromBaseline",
                        schemaPath: "#/oneOf/5/properties/fromBaseline/uniqueItems",
                        keyword: "uniqueItems",
                        params: { i: i5, j: j2 },
                        message: "must NOT have duplicate items (items ## " + j2 + " and " + i5 + " are identical)",
                      };
                      if (vErrors === null) {
                        vErrors = [err118];
                      } else {
                        vErrors.push(err118);
                      }
                      errors++;
                      break outer2;
                    }
                  }
                }
              }
            } else {
              const err119 = {
                instancePath: instancePath + "/fromBaseline",
                schemaPath: "#/oneOf/5/properties/fromBaseline/type",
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
          if (data.toValue !== undefined) {
            let data41 = data.toValue;
            if (Array.isArray(data41)) {
              const len3 = data41.length;
              for (let i6 = 0; i6 < len3; i6++) {
                let data42 = data41[i6];
                if (typeof data42 === "string") {
                  if (!pattern4.test(data42)) {
                    const err120 = {
                      instancePath: instancePath + "/toValue/" + i6,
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
                    instancePath: instancePath + "/toValue/" + i6,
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
              let i7 = data41.length;
              let j3;
              if (i7 > 1) {
                outer3: for (; i7--; ) {
                  for (j3 = i7; j3--; ) {
                    if (func0(data41[i7], data41[j3])) {
                      const err122 = {
                        instancePath: instancePath + "/toValue",
                        schemaPath: "#/oneOf/5/properties/toValue/uniqueItems",
                        keyword: "uniqueItems",
                        params: { i: i7, j: j3 },
                        message: "must NOT have duplicate items (items ## " + j3 + " and " + i7 + " are identical)",
                      };
                      if (vErrors === null) {
                        vErrors = [err122];
                      } else {
                        vErrors.push(err122);
                      }
                      errors++;
                      break outer3;
                    }
                  }
                }
              }
            } else {
              const err123 = {
                instancePath: instancePath + "/toValue",
                schemaPath: "#/oneOf/5/properties/toValue/type",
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
          if (data.reason !== undefined) {
            let data43 = data.reason;
            if (typeof data43 === "string") {
              if (func2(data43) < 1) {
                const err124 = {
                  instancePath: instancePath + "/reason",
                  schemaPath: "#/oneOf/5/properties/reason/minLength",
                  keyword: "minLength",
                  params: { limit: 1 },
                  message: "must NOT have fewer than 1 characters",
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
                instancePath: instancePath + "/reason",
                schemaPath: "#/oneOf/5/properties/reason/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err125];
              } else {
                vErrors.push(err125);
              }
              errors++;
            }
          }
          if (data.citationRef !== undefined) {
            let data44 = data.citationRef;
            if (typeof data44 === "string") {
              if (!pattern4.test(data44)) {
                const err126 = {
                  instancePath: instancePath + "/citationRef",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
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
                instancePath: instancePath + "/citationRef",
                schemaPath: "urn:factory:common:Id:1/type",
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
          if (data.expiresAt !== undefined) {
            let data45 = data.expiresAt;
            if (typeof data45 === "string") {
              if (!pattern8.test(data45)) {
                const err128 = {
                  instancePath: instancePath + "/expiresAt",
                  schemaPath: "urn:factory:common:Instant:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
                  message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err128];
                } else {
                  vErrors.push(err128);
                }
                errors++;
              }
              if (!formats0(data45)) {
                const err129 = {
                  instancePath: instancePath + "/expiresAt",
                  schemaPath: "urn:factory:common:Instant:1/format",
                  keyword: "format",
                  params: { format: "date-time" },
                  message: 'must match format "' + "date-time" + '"',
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
                instancePath: instancePath + "/expiresAt",
                schemaPath: "urn:factory:common:Instant:1/type",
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
        } else {
          const err131 = {
            instancePath,
            schemaPath: "#/oneOf/5/type",
            keyword: "type",
            params: { type: "object" },
            message: "must be object",
          };
          if (vErrors === null) {
            vErrors = [err131];
          } else {
            vErrors.push(err131);
          }
          errors++;
        }
        if (props0 !== true) {
          props0 = true;
        }
      } else if (tag0 === "taint.pinned_dependencies") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.widen === undefined) {
            const err132 = {
              instancePath,
              schemaPath: "#/oneOf/6/required",
              keyword: "required",
              params: { missingProperty: "widen" },
              message: "must have required property '" + "widen" + "'",
            };
            if (vErrors === null) {
              vErrors = [err132];
            } else {
              vErrors.push(err132);
            }
            errors++;
          }
          if (data.targetKey === undefined) {
            const err133 = {
              instancePath,
              schemaPath: "#/oneOf/6/required",
              keyword: "required",
              params: { missingProperty: "targetKey" },
              message: "must have required property '" + "targetKey" + "'",
            };
            if (vErrors === null) {
              vErrors = [err133];
            } else {
              vErrors.push(err133);
            }
            errors++;
          }
          if (data.fromBaseline === undefined) {
            const err134 = {
              instancePath,
              schemaPath: "#/oneOf/6/required",
              keyword: "required",
              params: { missingProperty: "fromBaseline" },
              message: "must have required property '" + "fromBaseline" + "'",
            };
            if (vErrors === null) {
              vErrors = [err134];
            } else {
              vErrors.push(err134);
            }
            errors++;
          }
          if (data.toValue === undefined) {
            const err135 = {
              instancePath,
              schemaPath: "#/oneOf/6/required",
              keyword: "required",
              params: { missingProperty: "toValue" },
              message: "must have required property '" + "toValue" + "'",
            };
            if (vErrors === null) {
              vErrors = [err135];
            } else {
              vErrors.push(err135);
            }
            errors++;
          }
          if (data.reason === undefined) {
            const err136 = {
              instancePath,
              schemaPath: "#/oneOf/6/required",
              keyword: "required",
              params: { missingProperty: "reason" },
              message: "must have required property '" + "reason" + "'",
            };
            if (vErrors === null) {
              vErrors = [err136];
            } else {
              vErrors.push(err136);
            }
            errors++;
          }
          if (data.citationRef === undefined) {
            const err137 = {
              instancePath,
              schemaPath: "#/oneOf/6/required",
              keyword: "required",
              params: { missingProperty: "citationRef" },
              message: "must have required property '" + "citationRef" + "'",
            };
            if (vErrors === null) {
              vErrors = [err137];
            } else {
              vErrors.push(err137);
            }
            errors++;
          }
          for (const key6 in data) {
            if (
              !(
                key6 === "widen" ||
                key6 === "targetKey" ||
                key6 === "fromBaseline" ||
                key6 === "toValue" ||
                key6 === "reason" ||
                key6 === "citationRef" ||
                key6 === "expiresAt"
              )
            ) {
              const err138 = {
                instancePath,
                schemaPath: "#/oneOf/6/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key6 },
                message: "must NOT have additional properties",
              };
              if (vErrors === null) {
                vErrors = [err138];
              } else {
                vErrors.push(err138);
              }
              errors++;
            }
          }
          if (data.widen !== undefined) {
            if (true !== data.widen) {
              const err139 = {
                instancePath: instancePath + "/widen",
                schemaPath: "#/oneOf/6/properties/widen/const",
                keyword: "const",
                params: { allowedValue: true },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err139];
              } else {
                vErrors.push(err139);
              }
              errors++;
            }
          }
          if (data.targetKey !== undefined) {
            if ("taint.pinned_dependencies" !== data.targetKey) {
              const err140 = {
                instancePath: instancePath + "/targetKey",
                schemaPath: "#/oneOf/6/properties/targetKey/const",
                keyword: "const",
                params: { allowedValue: "taint.pinned_dependencies" },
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
          if (data.fromBaseline !== undefined) {
            let data48 = data.fromBaseline;
            if (typeof data48 !== "string") {
              const err141 = {
                instancePath: instancePath + "/fromBaseline",
                schemaPath: "#/oneOf/6/properties/fromBaseline/type",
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
            if (!(data48 === "untrusted" || data48 === "trusted")) {
              const err142 = {
                instancePath: instancePath + "/fromBaseline",
                schemaPath: "#/oneOf/6/properties/fromBaseline/enum",
                keyword: "enum",
                params: { allowedValues: schema67.oneOf[6].properties.fromBaseline.enum },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err142];
              } else {
                vErrors.push(err142);
              }
              errors++;
            }
          }
          if (data.toValue !== undefined) {
            let data49 = data.toValue;
            if (typeof data49 !== "string") {
              const err143 = {
                instancePath: instancePath + "/toValue",
                schemaPath: "#/oneOf/6/properties/toValue/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err143];
              } else {
                vErrors.push(err143);
              }
              errors++;
            }
            if (!(data49 === "untrusted" || data49 === "trusted")) {
              const err144 = {
                instancePath: instancePath + "/toValue",
                schemaPath: "#/oneOf/6/properties/toValue/enum",
                keyword: "enum",
                params: { allowedValues: schema67.oneOf[6].properties.toValue.enum },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err144];
              } else {
                vErrors.push(err144);
              }
              errors++;
            }
          }
          if (data.reason !== undefined) {
            let data50 = data.reason;
            if (typeof data50 === "string") {
              if (func2(data50) < 1) {
                const err145 = {
                  instancePath: instancePath + "/reason",
                  schemaPath: "#/oneOf/6/properties/reason/minLength",
                  keyword: "minLength",
                  params: { limit: 1 },
                  message: "must NOT have fewer than 1 characters",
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
                instancePath: instancePath + "/reason",
                schemaPath: "#/oneOf/6/properties/reason/type",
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
          if (data.citationRef !== undefined) {
            let data51 = data.citationRef;
            if (typeof data51 === "string") {
              if (!pattern4.test(data51)) {
                const err147 = {
                  instancePath: instancePath + "/citationRef",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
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
                instancePath: instancePath + "/citationRef",
                schemaPath: "urn:factory:common:Id:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err148];
              } else {
                vErrors.push(err148);
              }
              errors++;
            }
          }
          if (data.expiresAt !== undefined) {
            let data52 = data.expiresAt;
            if (typeof data52 === "string") {
              if (!pattern8.test(data52)) {
                const err149 = {
                  instancePath: instancePath + "/expiresAt",
                  schemaPath: "urn:factory:common:Instant:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
                  message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err149];
                } else {
                  vErrors.push(err149);
                }
                errors++;
              }
              if (!formats0(data52)) {
                const err150 = {
                  instancePath: instancePath + "/expiresAt",
                  schemaPath: "urn:factory:common:Instant:1/format",
                  keyword: "format",
                  params: { format: "date-time" },
                  message: 'must match format "' + "date-time" + '"',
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
                instancePath: instancePath + "/expiresAt",
                schemaPath: "urn:factory:common:Instant:1/type",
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
            instancePath,
            schemaPath: "#/oneOf/6/type",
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
        if (props0 !== true) {
          props0 = true;
        }
      } else if (tag0 === "ci.tainted_mode") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.widen === undefined) {
            const err153 = {
              instancePath,
              schemaPath: "#/oneOf/7/required",
              keyword: "required",
              params: { missingProperty: "widen" },
              message: "must have required property '" + "widen" + "'",
            };
            if (vErrors === null) {
              vErrors = [err153];
            } else {
              vErrors.push(err153);
            }
            errors++;
          }
          if (data.targetKey === undefined) {
            const err154 = {
              instancePath,
              schemaPath: "#/oneOf/7/required",
              keyword: "required",
              params: { missingProperty: "targetKey" },
              message: "must have required property '" + "targetKey" + "'",
            };
            if (vErrors === null) {
              vErrors = [err154];
            } else {
              vErrors.push(err154);
            }
            errors++;
          }
          if (data.fromBaseline === undefined) {
            const err155 = {
              instancePath,
              schemaPath: "#/oneOf/7/required",
              keyword: "required",
              params: { missingProperty: "fromBaseline" },
              message: "must have required property '" + "fromBaseline" + "'",
            };
            if (vErrors === null) {
              vErrors = [err155];
            } else {
              vErrors.push(err155);
            }
            errors++;
          }
          if (data.toValue === undefined) {
            const err156 = {
              instancePath,
              schemaPath: "#/oneOf/7/required",
              keyword: "required",
              params: { missingProperty: "toValue" },
              message: "must have required property '" + "toValue" + "'",
            };
            if (vErrors === null) {
              vErrors = [err156];
            } else {
              vErrors.push(err156);
            }
            errors++;
          }
          if (data.reason === undefined) {
            const err157 = {
              instancePath,
              schemaPath: "#/oneOf/7/required",
              keyword: "required",
              params: { missingProperty: "reason" },
              message: "must have required property '" + "reason" + "'",
            };
            if (vErrors === null) {
              vErrors = [err157];
            } else {
              vErrors.push(err157);
            }
            errors++;
          }
          if (data.citationRef === undefined) {
            const err158 = {
              instancePath,
              schemaPath: "#/oneOf/7/required",
              keyword: "required",
              params: { missingProperty: "citationRef" },
              message: "must have required property '" + "citationRef" + "'",
            };
            if (vErrors === null) {
              vErrors = [err158];
            } else {
              vErrors.push(err158);
            }
            errors++;
          }
          for (const key7 in data) {
            if (
              !(
                key7 === "widen" ||
                key7 === "targetKey" ||
                key7 === "fromBaseline" ||
                key7 === "toValue" ||
                key7 === "reason" ||
                key7 === "citationRef" ||
                key7 === "expiresAt"
              )
            ) {
              const err159 = {
                instancePath,
                schemaPath: "#/oneOf/7/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key7 },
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
          if (data.widen !== undefined) {
            if (true !== data.widen) {
              const err160 = {
                instancePath: instancePath + "/widen",
                schemaPath: "#/oneOf/7/properties/widen/const",
                keyword: "const",
                params: { allowedValue: true },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err160];
              } else {
                vErrors.push(err160);
              }
              errors++;
            }
          }
          if (data.targetKey !== undefined) {
            if ("ci.tainted_mode" !== data.targetKey) {
              const err161 = {
                instancePath: instancePath + "/targetKey",
                schemaPath: "#/oneOf/7/properties/targetKey/const",
                keyword: "const",
                params: { allowedValue: "ci.tainted_mode" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err161];
              } else {
                vErrors.push(err161);
              }
              errors++;
            }
          }
          if (data.fromBaseline !== undefined) {
            let data55 = data.fromBaseline;
            if (typeof data55 !== "string") {
              const err162 = {
                instancePath: instancePath + "/fromBaseline",
                schemaPath: "#/oneOf/7/properties/fromBaseline/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err162];
              } else {
                vErrors.push(err162);
              }
              errors++;
            }
            if (!(data55 === "deny" || data55 === "after_approval" || data55 === "restricted_runner")) {
              const err163 = {
                instancePath: instancePath + "/fromBaseline",
                schemaPath: "#/oneOf/7/properties/fromBaseline/enum",
                keyword: "enum",
                params: { allowedValues: schema67.oneOf[7].properties.fromBaseline.enum },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err163];
              } else {
                vErrors.push(err163);
              }
              errors++;
            }
          }
          if (data.toValue !== undefined) {
            let data56 = data.toValue;
            if (typeof data56 !== "string") {
              const err164 = {
                instancePath: instancePath + "/toValue",
                schemaPath: "#/oneOf/7/properties/toValue/type",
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
            if (!(data56 === "deny" || data56 === "after_approval" || data56 === "restricted_runner")) {
              const err165 = {
                instancePath: instancePath + "/toValue",
                schemaPath: "#/oneOf/7/properties/toValue/enum",
                keyword: "enum",
                params: { allowedValues: schema67.oneOf[7].properties.toValue.enum },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err165];
              } else {
                vErrors.push(err165);
              }
              errors++;
            }
          }
          if (data.reason !== undefined) {
            let data57 = data.reason;
            if (typeof data57 === "string") {
              if (func2(data57) < 1) {
                const err166 = {
                  instancePath: instancePath + "/reason",
                  schemaPath: "#/oneOf/7/properties/reason/minLength",
                  keyword: "minLength",
                  params: { limit: 1 },
                  message: "must NOT have fewer than 1 characters",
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
                instancePath: instancePath + "/reason",
                schemaPath: "#/oneOf/7/properties/reason/type",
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
          if (data.citationRef !== undefined) {
            let data58 = data.citationRef;
            if (typeof data58 === "string") {
              if (!pattern4.test(data58)) {
                const err168 = {
                  instancePath: instancePath + "/citationRef",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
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
                instancePath: instancePath + "/citationRef",
                schemaPath: "urn:factory:common:Id:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err169];
              } else {
                vErrors.push(err169);
              }
              errors++;
            }
          }
          if (data.expiresAt !== undefined) {
            let data59 = data.expiresAt;
            if (typeof data59 === "string") {
              if (!pattern8.test(data59)) {
                const err170 = {
                  instancePath: instancePath + "/expiresAt",
                  schemaPath: "urn:factory:common:Instant:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
                  message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err170];
                } else {
                  vErrors.push(err170);
                }
                errors++;
              }
              if (!formats0(data59)) {
                const err171 = {
                  instancePath: instancePath + "/expiresAt",
                  schemaPath: "urn:factory:common:Instant:1/format",
                  keyword: "format",
                  params: { format: "date-time" },
                  message: 'must match format "' + "date-time" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err171];
                } else {
                  vErrors.push(err171);
                }
                errors++;
              }
            } else {
              const err172 = {
                instancePath: instancePath + "/expiresAt",
                schemaPath: "urn:factory:common:Instant:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err172];
              } else {
                vErrors.push(err172);
              }
              errors++;
            }
          }
        } else {
          const err173 = {
            instancePath,
            schemaPath: "#/oneOf/7/type",
            keyword: "type",
            params: { type: "object" },
            message: "must be object",
          };
          if (vErrors === null) {
            vErrors = [err173];
          } else {
            vErrors.push(err173);
          }
          errors++;
        }
        if (props0 !== true) {
          props0 = true;
        }
      } else if (tag0 === "project.ci.runners") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.widen === undefined) {
            const err174 = {
              instancePath,
              schemaPath: "#/oneOf/8/required",
              keyword: "required",
              params: { missingProperty: "widen" },
              message: "must have required property '" + "widen" + "'",
            };
            if (vErrors === null) {
              vErrors = [err174];
            } else {
              vErrors.push(err174);
            }
            errors++;
          }
          if (data.targetKey === undefined) {
            const err175 = {
              instancePath,
              schemaPath: "#/oneOf/8/required",
              keyword: "required",
              params: { missingProperty: "targetKey" },
              message: "must have required property '" + "targetKey" + "'",
            };
            if (vErrors === null) {
              vErrors = [err175];
            } else {
              vErrors.push(err175);
            }
            errors++;
          }
          if (data.fromBaseline === undefined) {
            const err176 = {
              instancePath,
              schemaPath: "#/oneOf/8/required",
              keyword: "required",
              params: { missingProperty: "fromBaseline" },
              message: "must have required property '" + "fromBaseline" + "'",
            };
            if (vErrors === null) {
              vErrors = [err176];
            } else {
              vErrors.push(err176);
            }
            errors++;
          }
          if (data.toValue === undefined) {
            const err177 = {
              instancePath,
              schemaPath: "#/oneOf/8/required",
              keyword: "required",
              params: { missingProperty: "toValue" },
              message: "must have required property '" + "toValue" + "'",
            };
            if (vErrors === null) {
              vErrors = [err177];
            } else {
              vErrors.push(err177);
            }
            errors++;
          }
          if (data.reason === undefined) {
            const err178 = {
              instancePath,
              schemaPath: "#/oneOf/8/required",
              keyword: "required",
              params: { missingProperty: "reason" },
              message: "must have required property '" + "reason" + "'",
            };
            if (vErrors === null) {
              vErrors = [err178];
            } else {
              vErrors.push(err178);
            }
            errors++;
          }
          if (data.citationRef === undefined) {
            const err179 = {
              instancePath,
              schemaPath: "#/oneOf/8/required",
              keyword: "required",
              params: { missingProperty: "citationRef" },
              message: "must have required property '" + "citationRef" + "'",
            };
            if (vErrors === null) {
              vErrors = [err179];
            } else {
              vErrors.push(err179);
            }
            errors++;
          }
          for (const key8 in data) {
            if (
              !(
                key8 === "widen" ||
                key8 === "targetKey" ||
                key8 === "fromBaseline" ||
                key8 === "toValue" ||
                key8 === "reason" ||
                key8 === "citationRef" ||
                key8 === "expiresAt"
              )
            ) {
              const err180 = {
                instancePath,
                schemaPath: "#/oneOf/8/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key8 },
                message: "must NOT have additional properties",
              };
              if (vErrors === null) {
                vErrors = [err180];
              } else {
                vErrors.push(err180);
              }
              errors++;
            }
          }
          if (data.widen !== undefined) {
            if (true !== data.widen) {
              const err181 = {
                instancePath: instancePath + "/widen",
                schemaPath: "#/oneOf/8/properties/widen/const",
                keyword: "const",
                params: { allowedValue: true },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err181];
              } else {
                vErrors.push(err181);
              }
              errors++;
            }
          }
          if (data.targetKey !== undefined) {
            if ("project.ci.runners" !== data.targetKey) {
              const err182 = {
                instancePath: instancePath + "/targetKey",
                schemaPath: "#/oneOf/8/properties/targetKey/const",
                keyword: "const",
                params: { allowedValue: "project.ci.runners" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err182];
              } else {
                vErrors.push(err182);
              }
              errors++;
            }
          }
          if (data.fromBaseline !== undefined) {
            let data62 = data.fromBaseline;
            if (Array.isArray(data62)) {
              const len4 = data62.length;
              for (let i8 = 0; i8 < len4; i8++) {
                let data63 = data62[i8];
                if (typeof data63 === "string") {
                  if (!pattern4.test(data63)) {
                    const err183 = {
                      instancePath: instancePath + "/fromBaseline/" + i8,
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
                    instancePath: instancePath + "/fromBaseline/" + i8,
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
              let i9 = data62.length;
              let j4;
              if (i9 > 1) {
                outer4: for (; i9--; ) {
                  for (j4 = i9; j4--; ) {
                    if (func0(data62[i9], data62[j4])) {
                      const err185 = {
                        instancePath: instancePath + "/fromBaseline",
                        schemaPath: "#/oneOf/8/properties/fromBaseline/uniqueItems",
                        keyword: "uniqueItems",
                        params: { i: i9, j: j4 },
                        message: "must NOT have duplicate items (items ## " + j4 + " and " + i9 + " are identical)",
                      };
                      if (vErrors === null) {
                        vErrors = [err185];
                      } else {
                        vErrors.push(err185);
                      }
                      errors++;
                      break outer4;
                    }
                  }
                }
              }
            } else {
              const err186 = {
                instancePath: instancePath + "/fromBaseline",
                schemaPath: "#/oneOf/8/properties/fromBaseline/type",
                keyword: "type",
                params: { type: "array" },
                message: "must be array",
              };
              if (vErrors === null) {
                vErrors = [err186];
              } else {
                vErrors.push(err186);
              }
              errors++;
            }
          }
          if (data.toValue !== undefined) {
            let data64 = data.toValue;
            if (Array.isArray(data64)) {
              const len5 = data64.length;
              for (let i10 = 0; i10 < len5; i10++) {
                let data65 = data64[i10];
                if (typeof data65 === "string") {
                  if (!pattern4.test(data65)) {
                    const err187 = {
                      instancePath: instancePath + "/toValue/" + i10,
                      schemaPath: "urn:factory:common:Id:1/pattern",
                      keyword: "pattern",
                      params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                      message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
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
                    instancePath: instancePath + "/toValue/" + i10,
                    schemaPath: "urn:factory:common:Id:1/type",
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
              let i11 = data64.length;
              let j5;
              if (i11 > 1) {
                outer5: for (; i11--; ) {
                  for (j5 = i11; j5--; ) {
                    if (func0(data64[i11], data64[j5])) {
                      const err189 = {
                        instancePath: instancePath + "/toValue",
                        schemaPath: "#/oneOf/8/properties/toValue/uniqueItems",
                        keyword: "uniqueItems",
                        params: { i: i11, j: j5 },
                        message: "must NOT have duplicate items (items ## " + j5 + " and " + i11 + " are identical)",
                      };
                      if (vErrors === null) {
                        vErrors = [err189];
                      } else {
                        vErrors.push(err189);
                      }
                      errors++;
                      break outer5;
                    }
                  }
                }
              }
            } else {
              const err190 = {
                instancePath: instancePath + "/toValue",
                schemaPath: "#/oneOf/8/properties/toValue/type",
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
          if (data.reason !== undefined) {
            let data66 = data.reason;
            if (typeof data66 === "string") {
              if (func2(data66) < 1) {
                const err191 = {
                  instancePath: instancePath + "/reason",
                  schemaPath: "#/oneOf/8/properties/reason/minLength",
                  keyword: "minLength",
                  params: { limit: 1 },
                  message: "must NOT have fewer than 1 characters",
                };
                if (vErrors === null) {
                  vErrors = [err191];
                } else {
                  vErrors.push(err191);
                }
                errors++;
              }
            } else {
              const err192 = {
                instancePath: instancePath + "/reason",
                schemaPath: "#/oneOf/8/properties/reason/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err192];
              } else {
                vErrors.push(err192);
              }
              errors++;
            }
          }
          if (data.citationRef !== undefined) {
            let data67 = data.citationRef;
            if (typeof data67 === "string") {
              if (!pattern4.test(data67)) {
                const err193 = {
                  instancePath: instancePath + "/citationRef",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err193];
                } else {
                  vErrors.push(err193);
                }
                errors++;
              }
            } else {
              const err194 = {
                instancePath: instancePath + "/citationRef",
                schemaPath: "urn:factory:common:Id:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err194];
              } else {
                vErrors.push(err194);
              }
              errors++;
            }
          }
          if (data.expiresAt !== undefined) {
            let data68 = data.expiresAt;
            if (typeof data68 === "string") {
              if (!pattern8.test(data68)) {
                const err195 = {
                  instancePath: instancePath + "/expiresAt",
                  schemaPath: "urn:factory:common:Instant:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
                  message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err195];
                } else {
                  vErrors.push(err195);
                }
                errors++;
              }
              if (!formats0(data68)) {
                const err196 = {
                  instancePath: instancePath + "/expiresAt",
                  schemaPath: "urn:factory:common:Instant:1/format",
                  keyword: "format",
                  params: { format: "date-time" },
                  message: 'must match format "' + "date-time" + '"',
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
                instancePath: instancePath + "/expiresAt",
                schemaPath: "urn:factory:common:Instant:1/type",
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
        } else {
          const err198 = {
            instancePath,
            schemaPath: "#/oneOf/8/type",
            keyword: "type",
            params: { type: "object" },
            message: "must be object",
          };
          if (vErrors === null) {
            vErrors = [err198];
          } else {
            vErrors.push(err198);
          }
          errors++;
        }
        if (props0 !== true) {
          props0 = true;
        }
      } else if (tag0 === "research.sensitive_web") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.widen === undefined) {
            const err199 = {
              instancePath,
              schemaPath: "#/oneOf/9/required",
              keyword: "required",
              params: { missingProperty: "widen" },
              message: "must have required property '" + "widen" + "'",
            };
            if (vErrors === null) {
              vErrors = [err199];
            } else {
              vErrors.push(err199);
            }
            errors++;
          }
          if (data.targetKey === undefined) {
            const err200 = {
              instancePath,
              schemaPath: "#/oneOf/9/required",
              keyword: "required",
              params: { missingProperty: "targetKey" },
              message: "must have required property '" + "targetKey" + "'",
            };
            if (vErrors === null) {
              vErrors = [err200];
            } else {
              vErrors.push(err200);
            }
            errors++;
          }
          if (data.fromBaseline === undefined) {
            const err201 = {
              instancePath,
              schemaPath: "#/oneOf/9/required",
              keyword: "required",
              params: { missingProperty: "fromBaseline" },
              message: "must have required property '" + "fromBaseline" + "'",
            };
            if (vErrors === null) {
              vErrors = [err201];
            } else {
              vErrors.push(err201);
            }
            errors++;
          }
          if (data.toValue === undefined) {
            const err202 = {
              instancePath,
              schemaPath: "#/oneOf/9/required",
              keyword: "required",
              params: { missingProperty: "toValue" },
              message: "must have required property '" + "toValue" + "'",
            };
            if (vErrors === null) {
              vErrors = [err202];
            } else {
              vErrors.push(err202);
            }
            errors++;
          }
          if (data.reason === undefined) {
            const err203 = {
              instancePath,
              schemaPath: "#/oneOf/9/required",
              keyword: "required",
              params: { missingProperty: "reason" },
              message: "must have required property '" + "reason" + "'",
            };
            if (vErrors === null) {
              vErrors = [err203];
            } else {
              vErrors.push(err203);
            }
            errors++;
          }
          if (data.citationRef === undefined) {
            const err204 = {
              instancePath,
              schemaPath: "#/oneOf/9/required",
              keyword: "required",
              params: { missingProperty: "citationRef" },
              message: "must have required property '" + "citationRef" + "'",
            };
            if (vErrors === null) {
              vErrors = [err204];
            } else {
              vErrors.push(err204);
            }
            errors++;
          }
          for (const key9 in data) {
            if (
              !(
                key9 === "widen" ||
                key9 === "targetKey" ||
                key9 === "fromBaseline" ||
                key9 === "toValue" ||
                key9 === "reason" ||
                key9 === "citationRef" ||
                key9 === "expiresAt"
              )
            ) {
              const err205 = {
                instancePath,
                schemaPath: "#/oneOf/9/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key9 },
                message: "must NOT have additional properties",
              };
              if (vErrors === null) {
                vErrors = [err205];
              } else {
                vErrors.push(err205);
              }
              errors++;
            }
          }
          if (data.widen !== undefined) {
            if (true !== data.widen) {
              const err206 = {
                instancePath: instancePath + "/widen",
                schemaPath: "#/oneOf/9/properties/widen/const",
                keyword: "const",
                params: { allowedValue: true },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err206];
              } else {
                vErrors.push(err206);
              }
              errors++;
            }
          }
          if (data.targetKey !== undefined) {
            if ("research.sensitive_web" !== data.targetKey) {
              const err207 = {
                instancePath: instancePath + "/targetKey",
                schemaPath: "#/oneOf/9/properties/targetKey/const",
                keyword: "const",
                params: { allowedValue: "research.sensitive_web" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err207];
              } else {
                vErrors.push(err207);
              }
              errors++;
            }
          }
          if (data.fromBaseline !== undefined) {
            let data71 = data.fromBaseline;
            if (typeof data71 !== "string") {
              const err208 = {
                instancePath: instancePath + "/fromBaseline",
                schemaPath: "#/oneOf/9/properties/fromBaseline/type",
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
            if (
              !(
                data71 === "deny" ||
                data71 === "release" ||
                data71 === "trusted_origins" ||
                data71 === "deterministic_release"
              )
            ) {
              const err209 = {
                instancePath: instancePath + "/fromBaseline",
                schemaPath: "#/oneOf/9/properties/fromBaseline/enum",
                keyword: "enum",
                params: { allowedValues: schema67.oneOf[9].properties.fromBaseline.enum },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err209];
              } else {
                vErrors.push(err209);
              }
              errors++;
            }
          }
          if (data.toValue !== undefined) {
            let data72 = data.toValue;
            if (typeof data72 !== "string") {
              const err210 = {
                instancePath: instancePath + "/toValue",
                schemaPath: "#/oneOf/9/properties/toValue/type",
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
            if (
              !(
                data72 === "deny" ||
                data72 === "release" ||
                data72 === "trusted_origins" ||
                data72 === "deterministic_release"
              )
            ) {
              const err211 = {
                instancePath: instancePath + "/toValue",
                schemaPath: "#/oneOf/9/properties/toValue/enum",
                keyword: "enum",
                params: { allowedValues: schema67.oneOf[9].properties.toValue.enum },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err211];
              } else {
                vErrors.push(err211);
              }
              errors++;
            }
          }
          if (data.reason !== undefined) {
            let data73 = data.reason;
            if (typeof data73 === "string") {
              if (func2(data73) < 1) {
                const err212 = {
                  instancePath: instancePath + "/reason",
                  schemaPath: "#/oneOf/9/properties/reason/minLength",
                  keyword: "minLength",
                  params: { limit: 1 },
                  message: "must NOT have fewer than 1 characters",
                };
                if (vErrors === null) {
                  vErrors = [err212];
                } else {
                  vErrors.push(err212);
                }
                errors++;
              }
            } else {
              const err213 = {
                instancePath: instancePath + "/reason",
                schemaPath: "#/oneOf/9/properties/reason/type",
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
          if (data.citationRef !== undefined) {
            let data74 = data.citationRef;
            if (typeof data74 === "string") {
              if (!pattern4.test(data74)) {
                const err214 = {
                  instancePath: instancePath + "/citationRef",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err214];
                } else {
                  vErrors.push(err214);
                }
                errors++;
              }
            } else {
              const err215 = {
                instancePath: instancePath + "/citationRef",
                schemaPath: "urn:factory:common:Id:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err215];
              } else {
                vErrors.push(err215);
              }
              errors++;
            }
          }
          if (data.expiresAt !== undefined) {
            let data75 = data.expiresAt;
            if (typeof data75 === "string") {
              if (!pattern8.test(data75)) {
                const err216 = {
                  instancePath: instancePath + "/expiresAt",
                  schemaPath: "urn:factory:common:Instant:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
                  message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err216];
                } else {
                  vErrors.push(err216);
                }
                errors++;
              }
              if (!formats0(data75)) {
                const err217 = {
                  instancePath: instancePath + "/expiresAt",
                  schemaPath: "urn:factory:common:Instant:1/format",
                  keyword: "format",
                  params: { format: "date-time" },
                  message: 'must match format "' + "date-time" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err217];
                } else {
                  vErrors.push(err217);
                }
                errors++;
              }
            } else {
              const err218 = {
                instancePath: instancePath + "/expiresAt",
                schemaPath: "urn:factory:common:Instant:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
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
            instancePath,
            schemaPath: "#/oneOf/9/type",
            keyword: "type",
            params: { type: "object" },
            message: "must be object",
          };
          if (vErrors === null) {
            vErrors = [err219];
          } else {
            vErrors.push(err219);
          }
          errors++;
        }
        if (props0 !== true) {
          props0 = true;
        }
      } else if (tag0 === "research.release.max_bytes") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.widen === undefined) {
            const err220 = {
              instancePath,
              schemaPath: "#/oneOf/10/required",
              keyword: "required",
              params: { missingProperty: "widen" },
              message: "must have required property '" + "widen" + "'",
            };
            if (vErrors === null) {
              vErrors = [err220];
            } else {
              vErrors.push(err220);
            }
            errors++;
          }
          if (data.targetKey === undefined) {
            const err221 = {
              instancePath,
              schemaPath: "#/oneOf/10/required",
              keyword: "required",
              params: { missingProperty: "targetKey" },
              message: "must have required property '" + "targetKey" + "'",
            };
            if (vErrors === null) {
              vErrors = [err221];
            } else {
              vErrors.push(err221);
            }
            errors++;
          }
          if (data.fromBaseline === undefined) {
            const err222 = {
              instancePath,
              schemaPath: "#/oneOf/10/required",
              keyword: "required",
              params: { missingProperty: "fromBaseline" },
              message: "must have required property '" + "fromBaseline" + "'",
            };
            if (vErrors === null) {
              vErrors = [err222];
            } else {
              vErrors.push(err222);
            }
            errors++;
          }
          if (data.toValue === undefined) {
            const err223 = {
              instancePath,
              schemaPath: "#/oneOf/10/required",
              keyword: "required",
              params: { missingProperty: "toValue" },
              message: "must have required property '" + "toValue" + "'",
            };
            if (vErrors === null) {
              vErrors = [err223];
            } else {
              vErrors.push(err223);
            }
            errors++;
          }
          if (data.reason === undefined) {
            const err224 = {
              instancePath,
              schemaPath: "#/oneOf/10/required",
              keyword: "required",
              params: { missingProperty: "reason" },
              message: "must have required property '" + "reason" + "'",
            };
            if (vErrors === null) {
              vErrors = [err224];
            } else {
              vErrors.push(err224);
            }
            errors++;
          }
          if (data.citationRef === undefined) {
            const err225 = {
              instancePath,
              schemaPath: "#/oneOf/10/required",
              keyword: "required",
              params: { missingProperty: "citationRef" },
              message: "must have required property '" + "citationRef" + "'",
            };
            if (vErrors === null) {
              vErrors = [err225];
            } else {
              vErrors.push(err225);
            }
            errors++;
          }
          for (const key10 in data) {
            if (
              !(
                key10 === "widen" ||
                key10 === "targetKey" ||
                key10 === "fromBaseline" ||
                key10 === "toValue" ||
                key10 === "reason" ||
                key10 === "citationRef" ||
                key10 === "expiresAt"
              )
            ) {
              const err226 = {
                instancePath,
                schemaPath: "#/oneOf/10/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key10 },
                message: "must NOT have additional properties",
              };
              if (vErrors === null) {
                vErrors = [err226];
              } else {
                vErrors.push(err226);
              }
              errors++;
            }
          }
          if (data.widen !== undefined) {
            if (true !== data.widen) {
              const err227 = {
                instancePath: instancePath + "/widen",
                schemaPath: "#/oneOf/10/properties/widen/const",
                keyword: "const",
                params: { allowedValue: true },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err227];
              } else {
                vErrors.push(err227);
              }
              errors++;
            }
          }
          if (data.targetKey !== undefined) {
            if ("research.release.max_bytes" !== data.targetKey) {
              const err228 = {
                instancePath: instancePath + "/targetKey",
                schemaPath: "#/oneOf/10/properties/targetKey/const",
                keyword: "const",
                params: { allowedValue: "research.release.max_bytes" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err228];
              } else {
                vErrors.push(err228);
              }
              errors++;
            }
          }
          if (data.fromBaseline !== undefined) {
            let data78 = data.fromBaseline;
            if (!(typeof data78 == "number" && !(data78 % 1) && !isNaN(data78) && isFinite(data78))) {
              const err229 = {
                instancePath: instancePath + "/fromBaseline",
                schemaPath: "#/oneOf/10/properties/fromBaseline/type",
                keyword: "type",
                params: { type: "integer" },
                message: "must be integer",
              };
              if (vErrors === null) {
                vErrors = [err229];
              } else {
                vErrors.push(err229);
              }
              errors++;
            }
            if (typeof data78 == "number" && isFinite(data78)) {
              if (data78 > 9007199254740991 || isNaN(data78)) {
                const err230 = {
                  instancePath: instancePath + "/fromBaseline",
                  schemaPath: "#/oneOf/10/properties/fromBaseline/maximum",
                  keyword: "maximum",
                  params: { comparison: "<=", limit: 9007199254740991 },
                  message: "must be <= 9007199254740991",
                };
                if (vErrors === null) {
                  vErrors = [err230];
                } else {
                  vErrors.push(err230);
                }
                errors++;
              }
              if (data78 < 1 || isNaN(data78)) {
                const err231 = {
                  instancePath: instancePath + "/fromBaseline",
                  schemaPath: "#/oneOf/10/properties/fromBaseline/minimum",
                  keyword: "minimum",
                  params: { comparison: ">=", limit: 1 },
                  message: "must be >= 1",
                };
                if (vErrors === null) {
                  vErrors = [err231];
                } else {
                  vErrors.push(err231);
                }
                errors++;
              }
            }
          }
          if (data.toValue !== undefined) {
            let data79 = data.toValue;
            if (!(typeof data79 == "number" && !(data79 % 1) && !isNaN(data79) && isFinite(data79))) {
              const err232 = {
                instancePath: instancePath + "/toValue",
                schemaPath: "#/oneOf/10/properties/toValue/type",
                keyword: "type",
                params: { type: "integer" },
                message: "must be integer",
              };
              if (vErrors === null) {
                vErrors = [err232];
              } else {
                vErrors.push(err232);
              }
              errors++;
            }
            if (typeof data79 == "number" && isFinite(data79)) {
              if (data79 > 9007199254740991 || isNaN(data79)) {
                const err233 = {
                  instancePath: instancePath + "/toValue",
                  schemaPath: "#/oneOf/10/properties/toValue/maximum",
                  keyword: "maximum",
                  params: { comparison: "<=", limit: 9007199254740991 },
                  message: "must be <= 9007199254740991",
                };
                if (vErrors === null) {
                  vErrors = [err233];
                } else {
                  vErrors.push(err233);
                }
                errors++;
              }
              if (data79 < 1 || isNaN(data79)) {
                const err234 = {
                  instancePath: instancePath + "/toValue",
                  schemaPath: "#/oneOf/10/properties/toValue/minimum",
                  keyword: "minimum",
                  params: { comparison: ">=", limit: 1 },
                  message: "must be >= 1",
                };
                if (vErrors === null) {
                  vErrors = [err234];
                } else {
                  vErrors.push(err234);
                }
                errors++;
              }
            }
          }
          if (data.reason !== undefined) {
            let data80 = data.reason;
            if (typeof data80 === "string") {
              if (func2(data80) < 1) {
                const err235 = {
                  instancePath: instancePath + "/reason",
                  schemaPath: "#/oneOf/10/properties/reason/minLength",
                  keyword: "minLength",
                  params: { limit: 1 },
                  message: "must NOT have fewer than 1 characters",
                };
                if (vErrors === null) {
                  vErrors = [err235];
                } else {
                  vErrors.push(err235);
                }
                errors++;
              }
            } else {
              const err236 = {
                instancePath: instancePath + "/reason",
                schemaPath: "#/oneOf/10/properties/reason/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err236];
              } else {
                vErrors.push(err236);
              }
              errors++;
            }
          }
          if (data.citationRef !== undefined) {
            let data81 = data.citationRef;
            if (typeof data81 === "string") {
              if (!pattern4.test(data81)) {
                const err237 = {
                  instancePath: instancePath + "/citationRef",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err237];
                } else {
                  vErrors.push(err237);
                }
                errors++;
              }
            } else {
              const err238 = {
                instancePath: instancePath + "/citationRef",
                schemaPath: "urn:factory:common:Id:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err238];
              } else {
                vErrors.push(err238);
              }
              errors++;
            }
          }
          if (data.expiresAt !== undefined) {
            let data82 = data.expiresAt;
            if (typeof data82 === "string") {
              if (!pattern8.test(data82)) {
                const err239 = {
                  instancePath: instancePath + "/expiresAt",
                  schemaPath: "urn:factory:common:Instant:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
                  message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err239];
                } else {
                  vErrors.push(err239);
                }
                errors++;
              }
              if (!formats0(data82)) {
                const err240 = {
                  instancePath: instancePath + "/expiresAt",
                  schemaPath: "urn:factory:common:Instant:1/format",
                  keyword: "format",
                  params: { format: "date-time" },
                  message: 'must match format "' + "date-time" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err240];
                } else {
                  vErrors.push(err240);
                }
                errors++;
              }
            } else {
              const err241 = {
                instancePath: instancePath + "/expiresAt",
                schemaPath: "urn:factory:common:Instant:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err241];
              } else {
                vErrors.push(err241);
              }
              errors++;
            }
          }
        } else {
          const err242 = {
            instancePath,
            schemaPath: "#/oneOf/10/type",
            keyword: "type",
            params: { type: "object" },
            message: "must be object",
          };
          if (vErrors === null) {
            vErrors = [err242];
          } else {
            vErrors.push(err242);
          }
          errors++;
        }
        if (props0 !== true) {
          props0 = true;
        }
      } else if (tag0 === "research.trusted_origins") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.widen === undefined) {
            const err243 = {
              instancePath,
              schemaPath: "#/oneOf/11/required",
              keyword: "required",
              params: { missingProperty: "widen" },
              message: "must have required property '" + "widen" + "'",
            };
            if (vErrors === null) {
              vErrors = [err243];
            } else {
              vErrors.push(err243);
            }
            errors++;
          }
          if (data.targetKey === undefined) {
            const err244 = {
              instancePath,
              schemaPath: "#/oneOf/11/required",
              keyword: "required",
              params: { missingProperty: "targetKey" },
              message: "must have required property '" + "targetKey" + "'",
            };
            if (vErrors === null) {
              vErrors = [err244];
            } else {
              vErrors.push(err244);
            }
            errors++;
          }
          if (data.fromBaseline === undefined) {
            const err245 = {
              instancePath,
              schemaPath: "#/oneOf/11/required",
              keyword: "required",
              params: { missingProperty: "fromBaseline" },
              message: "must have required property '" + "fromBaseline" + "'",
            };
            if (vErrors === null) {
              vErrors = [err245];
            } else {
              vErrors.push(err245);
            }
            errors++;
          }
          if (data.toValue === undefined) {
            const err246 = {
              instancePath,
              schemaPath: "#/oneOf/11/required",
              keyword: "required",
              params: { missingProperty: "toValue" },
              message: "must have required property '" + "toValue" + "'",
            };
            if (vErrors === null) {
              vErrors = [err246];
            } else {
              vErrors.push(err246);
            }
            errors++;
          }
          if (data.reason === undefined) {
            const err247 = {
              instancePath,
              schemaPath: "#/oneOf/11/required",
              keyword: "required",
              params: { missingProperty: "reason" },
              message: "must have required property '" + "reason" + "'",
            };
            if (vErrors === null) {
              vErrors = [err247];
            } else {
              vErrors.push(err247);
            }
            errors++;
          }
          if (data.citationRef === undefined) {
            const err248 = {
              instancePath,
              schemaPath: "#/oneOf/11/required",
              keyword: "required",
              params: { missingProperty: "citationRef" },
              message: "must have required property '" + "citationRef" + "'",
            };
            if (vErrors === null) {
              vErrors = [err248];
            } else {
              vErrors.push(err248);
            }
            errors++;
          }
          for (const key11 in data) {
            if (
              !(
                key11 === "widen" ||
                key11 === "targetKey" ||
                key11 === "fromBaseline" ||
                key11 === "toValue" ||
                key11 === "reason" ||
                key11 === "citationRef" ||
                key11 === "expiresAt"
              )
            ) {
              const err249 = {
                instancePath,
                schemaPath: "#/oneOf/11/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key11 },
                message: "must NOT have additional properties",
              };
              if (vErrors === null) {
                vErrors = [err249];
              } else {
                vErrors.push(err249);
              }
              errors++;
            }
          }
          if (data.widen !== undefined) {
            if (true !== data.widen) {
              const err250 = {
                instancePath: instancePath + "/widen",
                schemaPath: "#/oneOf/11/properties/widen/const",
                keyword: "const",
                params: { allowedValue: true },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err250];
              } else {
                vErrors.push(err250);
              }
              errors++;
            }
          }
          if (data.targetKey !== undefined) {
            if ("research.trusted_origins" !== data.targetKey) {
              const err251 = {
                instancePath: instancePath + "/targetKey",
                schemaPath: "#/oneOf/11/properties/targetKey/const",
                keyword: "const",
                params: { allowedValue: "research.trusted_origins" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err251];
              } else {
                vErrors.push(err251);
              }
              errors++;
            }
          }
          if (data.fromBaseline !== undefined) {
            let data85 = data.fromBaseline;
            if (Array.isArray(data85)) {
              const len6 = data85.length;
              for (let i12 = 0; i12 < len6; i12++) {
                let data86 = data85[i12];
                if (typeof data86 === "string") {
                  if (!pattern60.test(data86)) {
                    const err252 = {
                      instancePath: instancePath + "/fromBaseline/" + i12,
                      schemaPath: "#/oneOf/11/properties/fromBaseline/items/pattern",
                      keyword: "pattern",
                      params: { pattern: "^https://[A-Za-z0-9*.-]+(:[0-9]{1,5})?$" },
                      message: 'must match pattern "' + "^https://[A-Za-z0-9*.-]+(:[0-9]{1,5})?$" + '"',
                    };
                    if (vErrors === null) {
                      vErrors = [err252];
                    } else {
                      vErrors.push(err252);
                    }
                    errors++;
                  }
                } else {
                  const err253 = {
                    instancePath: instancePath + "/fromBaseline/" + i12,
                    schemaPath: "#/oneOf/11/properties/fromBaseline/items/type",
                    keyword: "type",
                    params: { type: "string" },
                    message: "must be string",
                  };
                  if (vErrors === null) {
                    vErrors = [err253];
                  } else {
                    vErrors.push(err253);
                  }
                  errors++;
                }
              }
              let i13 = data85.length;
              let j6;
              if (i13 > 1) {
                const indices0 = {};
                for (; i13--; ) {
                  let item0 = data85[i13];
                  if (typeof item0 !== "string") {
                    continue;
                  }
                  if (typeof indices0[item0] == "number") {
                    j6 = indices0[item0];
                    const err254 = {
                      instancePath: instancePath + "/fromBaseline",
                      schemaPath: "#/oneOf/11/properties/fromBaseline/uniqueItems",
                      keyword: "uniqueItems",
                      params: { i: i13, j: j6 },
                      message: "must NOT have duplicate items (items ## " + j6 + " and " + i13 + " are identical)",
                    };
                    if (vErrors === null) {
                      vErrors = [err254];
                    } else {
                      vErrors.push(err254);
                    }
                    errors++;
                    break;
                  }
                  indices0[item0] = i13;
                }
              }
            } else {
              const err255 = {
                instancePath: instancePath + "/fromBaseline",
                schemaPath: "#/oneOf/11/properties/fromBaseline/type",
                keyword: "type",
                params: { type: "array" },
                message: "must be array",
              };
              if (vErrors === null) {
                vErrors = [err255];
              } else {
                vErrors.push(err255);
              }
              errors++;
            }
          }
          if (data.toValue !== undefined) {
            let data87 = data.toValue;
            if (Array.isArray(data87)) {
              const len7 = data87.length;
              for (let i14 = 0; i14 < len7; i14++) {
                let data88 = data87[i14];
                if (typeof data88 === "string") {
                  if (!pattern60.test(data88)) {
                    const err256 = {
                      instancePath: instancePath + "/toValue/" + i14,
                      schemaPath: "#/oneOf/11/properties/toValue/items/pattern",
                      keyword: "pattern",
                      params: { pattern: "^https://[A-Za-z0-9*.-]+(:[0-9]{1,5})?$" },
                      message: 'must match pattern "' + "^https://[A-Za-z0-9*.-]+(:[0-9]{1,5})?$" + '"',
                    };
                    if (vErrors === null) {
                      vErrors = [err256];
                    } else {
                      vErrors.push(err256);
                    }
                    errors++;
                  }
                } else {
                  const err257 = {
                    instancePath: instancePath + "/toValue/" + i14,
                    schemaPath: "#/oneOf/11/properties/toValue/items/type",
                    keyword: "type",
                    params: { type: "string" },
                    message: "must be string",
                  };
                  if (vErrors === null) {
                    vErrors = [err257];
                  } else {
                    vErrors.push(err257);
                  }
                  errors++;
                }
              }
              let i15 = data87.length;
              let j7;
              if (i15 > 1) {
                const indices1 = {};
                for (; i15--; ) {
                  let item1 = data87[i15];
                  if (typeof item1 !== "string") {
                    continue;
                  }
                  if (typeof indices1[item1] == "number") {
                    j7 = indices1[item1];
                    const err258 = {
                      instancePath: instancePath + "/toValue",
                      schemaPath: "#/oneOf/11/properties/toValue/uniqueItems",
                      keyword: "uniqueItems",
                      params: { i: i15, j: j7 },
                      message: "must NOT have duplicate items (items ## " + j7 + " and " + i15 + " are identical)",
                    };
                    if (vErrors === null) {
                      vErrors = [err258];
                    } else {
                      vErrors.push(err258);
                    }
                    errors++;
                    break;
                  }
                  indices1[item1] = i15;
                }
              }
            } else {
              const err259 = {
                instancePath: instancePath + "/toValue",
                schemaPath: "#/oneOf/11/properties/toValue/type",
                keyword: "type",
                params: { type: "array" },
                message: "must be array",
              };
              if (vErrors === null) {
                vErrors = [err259];
              } else {
                vErrors.push(err259);
              }
              errors++;
            }
          }
          if (data.reason !== undefined) {
            let data89 = data.reason;
            if (typeof data89 === "string") {
              if (func2(data89) < 1) {
                const err260 = {
                  instancePath: instancePath + "/reason",
                  schemaPath: "#/oneOf/11/properties/reason/minLength",
                  keyword: "minLength",
                  params: { limit: 1 },
                  message: "must NOT have fewer than 1 characters",
                };
                if (vErrors === null) {
                  vErrors = [err260];
                } else {
                  vErrors.push(err260);
                }
                errors++;
              }
            } else {
              const err261 = {
                instancePath: instancePath + "/reason",
                schemaPath: "#/oneOf/11/properties/reason/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err261];
              } else {
                vErrors.push(err261);
              }
              errors++;
            }
          }
          if (data.citationRef !== undefined) {
            let data90 = data.citationRef;
            if (typeof data90 === "string") {
              if (!pattern4.test(data90)) {
                const err262 = {
                  instancePath: instancePath + "/citationRef",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err262];
                } else {
                  vErrors.push(err262);
                }
                errors++;
              }
            } else {
              const err263 = {
                instancePath: instancePath + "/citationRef",
                schemaPath: "urn:factory:common:Id:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err263];
              } else {
                vErrors.push(err263);
              }
              errors++;
            }
          }
          if (data.expiresAt !== undefined) {
            let data91 = data.expiresAt;
            if (typeof data91 === "string") {
              if (!pattern8.test(data91)) {
                const err264 = {
                  instancePath: instancePath + "/expiresAt",
                  schemaPath: "urn:factory:common:Instant:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
                  message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err264];
                } else {
                  vErrors.push(err264);
                }
                errors++;
              }
              if (!formats0(data91)) {
                const err265 = {
                  instancePath: instancePath + "/expiresAt",
                  schemaPath: "urn:factory:common:Instant:1/format",
                  keyword: "format",
                  params: { format: "date-time" },
                  message: 'must match format "' + "date-time" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err265];
                } else {
                  vErrors.push(err265);
                }
                errors++;
              }
            } else {
              const err266 = {
                instancePath: instancePath + "/expiresAt",
                schemaPath: "urn:factory:common:Instant:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err266];
              } else {
                vErrors.push(err266);
              }
              errors++;
            }
          }
        } else {
          const err267 = {
            instancePath,
            schemaPath: "#/oneOf/11/type",
            keyword: "type",
            params: { type: "object" },
            message: "must be object",
          };
          if (vErrors === null) {
            vErrors = [err267];
          } else {
            vErrors.push(err267);
          }
          errors++;
        }
        if (props0 !== true) {
          props0 = true;
        }
      } else if (tag0 === "policy.research.mode") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.widen === undefined) {
            const err268 = {
              instancePath,
              schemaPath: "#/oneOf/12/required",
              keyword: "required",
              params: { missingProperty: "widen" },
              message: "must have required property '" + "widen" + "'",
            };
            if (vErrors === null) {
              vErrors = [err268];
            } else {
              vErrors.push(err268);
            }
            errors++;
          }
          if (data.targetKey === undefined) {
            const err269 = {
              instancePath,
              schemaPath: "#/oneOf/12/required",
              keyword: "required",
              params: { missingProperty: "targetKey" },
              message: "must have required property '" + "targetKey" + "'",
            };
            if (vErrors === null) {
              vErrors = [err269];
            } else {
              vErrors.push(err269);
            }
            errors++;
          }
          if (data.fromBaseline === undefined) {
            const err270 = {
              instancePath,
              schemaPath: "#/oneOf/12/required",
              keyword: "required",
              params: { missingProperty: "fromBaseline" },
              message: "must have required property '" + "fromBaseline" + "'",
            };
            if (vErrors === null) {
              vErrors = [err270];
            } else {
              vErrors.push(err270);
            }
            errors++;
          }
          if (data.toValue === undefined) {
            const err271 = {
              instancePath,
              schemaPath: "#/oneOf/12/required",
              keyword: "required",
              params: { missingProperty: "toValue" },
              message: "must have required property '" + "toValue" + "'",
            };
            if (vErrors === null) {
              vErrors = [err271];
            } else {
              vErrors.push(err271);
            }
            errors++;
          }
          if (data.reason === undefined) {
            const err272 = {
              instancePath,
              schemaPath: "#/oneOf/12/required",
              keyword: "required",
              params: { missingProperty: "reason" },
              message: "must have required property '" + "reason" + "'",
            };
            if (vErrors === null) {
              vErrors = [err272];
            } else {
              vErrors.push(err272);
            }
            errors++;
          }
          if (data.citationRef === undefined) {
            const err273 = {
              instancePath,
              schemaPath: "#/oneOf/12/required",
              keyword: "required",
              params: { missingProperty: "citationRef" },
              message: "must have required property '" + "citationRef" + "'",
            };
            if (vErrors === null) {
              vErrors = [err273];
            } else {
              vErrors.push(err273);
            }
            errors++;
          }
          for (const key12 in data) {
            if (
              !(
                key12 === "widen" ||
                key12 === "targetKey" ||
                key12 === "fromBaseline" ||
                key12 === "toValue" ||
                key12 === "reason" ||
                key12 === "citationRef" ||
                key12 === "expiresAt"
              )
            ) {
              const err274 = {
                instancePath,
                schemaPath: "#/oneOf/12/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key12 },
                message: "must NOT have additional properties",
              };
              if (vErrors === null) {
                vErrors = [err274];
              } else {
                vErrors.push(err274);
              }
              errors++;
            }
          }
          if (data.widen !== undefined) {
            if (true !== data.widen) {
              const err275 = {
                instancePath: instancePath + "/widen",
                schemaPath: "#/oneOf/12/properties/widen/const",
                keyword: "const",
                params: { allowedValue: true },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err275];
              } else {
                vErrors.push(err275);
              }
              errors++;
            }
          }
          if (data.targetKey !== undefined) {
            if ("policy.research.mode" !== data.targetKey) {
              const err276 = {
                instancePath: instancePath + "/targetKey",
                schemaPath: "#/oneOf/12/properties/targetKey/const",
                keyword: "const",
                params: { allowedValue: "policy.research.mode" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err276];
              } else {
                vErrors.push(err276);
              }
              errors++;
            }
          }
          if (data.fromBaseline !== undefined) {
            let data94 = data.fromBaseline;
            if (typeof data94 !== "string") {
              const err277 = {
                instancePath: instancePath + "/fromBaseline",
                schemaPath: "#/oneOf/12/properties/fromBaseline/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err277];
              } else {
                vErrors.push(err277);
              }
              errors++;
            }
            if (!(data94 === "code_only" || data94 === "code_first" || data94 === "web_only")) {
              const err278 = {
                instancePath: instancePath + "/fromBaseline",
                schemaPath: "#/oneOf/12/properties/fromBaseline/enum",
                keyword: "enum",
                params: { allowedValues: schema67.oneOf[12].properties.fromBaseline.enum },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err278];
              } else {
                vErrors.push(err278);
              }
              errors++;
            }
          }
          if (data.toValue !== undefined) {
            let data95 = data.toValue;
            if (typeof data95 !== "string") {
              const err279 = {
                instancePath: instancePath + "/toValue",
                schemaPath: "#/oneOf/12/properties/toValue/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err279];
              } else {
                vErrors.push(err279);
              }
              errors++;
            }
            if (!(data95 === "code_only" || data95 === "code_first" || data95 === "web_only")) {
              const err280 = {
                instancePath: instancePath + "/toValue",
                schemaPath: "#/oneOf/12/properties/toValue/enum",
                keyword: "enum",
                params: { allowedValues: schema67.oneOf[12].properties.toValue.enum },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err280];
              } else {
                vErrors.push(err280);
              }
              errors++;
            }
          }
          if (data.reason !== undefined) {
            let data96 = data.reason;
            if (typeof data96 === "string") {
              if (func2(data96) < 1) {
                const err281 = {
                  instancePath: instancePath + "/reason",
                  schemaPath: "#/oneOf/12/properties/reason/minLength",
                  keyword: "minLength",
                  params: { limit: 1 },
                  message: "must NOT have fewer than 1 characters",
                };
                if (vErrors === null) {
                  vErrors = [err281];
                } else {
                  vErrors.push(err281);
                }
                errors++;
              }
            } else {
              const err282 = {
                instancePath: instancePath + "/reason",
                schemaPath: "#/oneOf/12/properties/reason/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err282];
              } else {
                vErrors.push(err282);
              }
              errors++;
            }
          }
          if (data.citationRef !== undefined) {
            let data97 = data.citationRef;
            if (typeof data97 === "string") {
              if (!pattern4.test(data97)) {
                const err283 = {
                  instancePath: instancePath + "/citationRef",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err283];
                } else {
                  vErrors.push(err283);
                }
                errors++;
              }
            } else {
              const err284 = {
                instancePath: instancePath + "/citationRef",
                schemaPath: "urn:factory:common:Id:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err284];
              } else {
                vErrors.push(err284);
              }
              errors++;
            }
          }
          if (data.expiresAt !== undefined) {
            let data98 = data.expiresAt;
            if (typeof data98 === "string") {
              if (!pattern8.test(data98)) {
                const err285 = {
                  instancePath: instancePath + "/expiresAt",
                  schemaPath: "urn:factory:common:Instant:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
                  message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err285];
                } else {
                  vErrors.push(err285);
                }
                errors++;
              }
              if (!formats0(data98)) {
                const err286 = {
                  instancePath: instancePath + "/expiresAt",
                  schemaPath: "urn:factory:common:Instant:1/format",
                  keyword: "format",
                  params: { format: "date-time" },
                  message: 'must match format "' + "date-time" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err286];
                } else {
                  vErrors.push(err286);
                }
                errors++;
              }
            } else {
              const err287 = {
                instancePath: instancePath + "/expiresAt",
                schemaPath: "urn:factory:common:Instant:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err287];
              } else {
                vErrors.push(err287);
              }
              errors++;
            }
          }
        } else {
          const err288 = {
            instancePath,
            schemaPath: "#/oneOf/12/type",
            keyword: "type",
            params: { type: "object" },
            message: "must be object",
          };
          if (vErrors === null) {
            vErrors = [err288];
          } else {
            vErrors.push(err288);
          }
          errors++;
        }
        if (props0 !== true) {
          props0 = true;
        }
      } else if (tag0 === "project.knowledge.shared_scopes") {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.widen === undefined) {
            const err289 = {
              instancePath,
              schemaPath: "#/oneOf/13/required",
              keyword: "required",
              params: { missingProperty: "widen" },
              message: "must have required property '" + "widen" + "'",
            };
            if (vErrors === null) {
              vErrors = [err289];
            } else {
              vErrors.push(err289);
            }
            errors++;
          }
          if (data.targetKey === undefined) {
            const err290 = {
              instancePath,
              schemaPath: "#/oneOf/13/required",
              keyword: "required",
              params: { missingProperty: "targetKey" },
              message: "must have required property '" + "targetKey" + "'",
            };
            if (vErrors === null) {
              vErrors = [err290];
            } else {
              vErrors.push(err290);
            }
            errors++;
          }
          if (data.fromBaseline === undefined) {
            const err291 = {
              instancePath,
              schemaPath: "#/oneOf/13/required",
              keyword: "required",
              params: { missingProperty: "fromBaseline" },
              message: "must have required property '" + "fromBaseline" + "'",
            };
            if (vErrors === null) {
              vErrors = [err291];
            } else {
              vErrors.push(err291);
            }
            errors++;
          }
          if (data.toValue === undefined) {
            const err292 = {
              instancePath,
              schemaPath: "#/oneOf/13/required",
              keyword: "required",
              params: { missingProperty: "toValue" },
              message: "must have required property '" + "toValue" + "'",
            };
            if (vErrors === null) {
              vErrors = [err292];
            } else {
              vErrors.push(err292);
            }
            errors++;
          }
          if (data.reason === undefined) {
            const err293 = {
              instancePath,
              schemaPath: "#/oneOf/13/required",
              keyword: "required",
              params: { missingProperty: "reason" },
              message: "must have required property '" + "reason" + "'",
            };
            if (vErrors === null) {
              vErrors = [err293];
            } else {
              vErrors.push(err293);
            }
            errors++;
          }
          if (data.citationRef === undefined) {
            const err294 = {
              instancePath,
              schemaPath: "#/oneOf/13/required",
              keyword: "required",
              params: { missingProperty: "citationRef" },
              message: "must have required property '" + "citationRef" + "'",
            };
            if (vErrors === null) {
              vErrors = [err294];
            } else {
              vErrors.push(err294);
            }
            errors++;
          }
          for (const key13 in data) {
            if (
              !(
                key13 === "widen" ||
                key13 === "targetKey" ||
                key13 === "fromBaseline" ||
                key13 === "toValue" ||
                key13 === "reason" ||
                key13 === "citationRef" ||
                key13 === "expiresAt"
              )
            ) {
              const err295 = {
                instancePath,
                schemaPath: "#/oneOf/13/additionalProperties",
                keyword: "additionalProperties",
                params: { additionalProperty: key13 },
                message: "must NOT have additional properties",
              };
              if (vErrors === null) {
                vErrors = [err295];
              } else {
                vErrors.push(err295);
              }
              errors++;
            }
          }
          if (data.widen !== undefined) {
            if (true !== data.widen) {
              const err296 = {
                instancePath: instancePath + "/widen",
                schemaPath: "#/oneOf/13/properties/widen/const",
                keyword: "const",
                params: { allowedValue: true },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err296];
              } else {
                vErrors.push(err296);
              }
              errors++;
            }
          }
          if (data.targetKey !== undefined) {
            if ("project.knowledge.shared_scopes" !== data.targetKey) {
              const err297 = {
                instancePath: instancePath + "/targetKey",
                schemaPath: "#/oneOf/13/properties/targetKey/const",
                keyword: "const",
                params: { allowedValue: "project.knowledge.shared_scopes" },
                message: "must be equal to constant",
              };
              if (vErrors === null) {
                vErrors = [err297];
              } else {
                vErrors.push(err297);
              }
              errors++;
            }
          }
          if (data.fromBaseline !== undefined) {
            let data101 = data.fromBaseline;
            if (Array.isArray(data101)) {
              const len8 = data101.length;
              for (let i16 = 0; i16 < len8; i16++) {
                let data102 = data101[i16];
                if (typeof data102 === "string") {
                  if (!pattern4.test(data102)) {
                    const err298 = {
                      instancePath: instancePath + "/fromBaseline/" + i16,
                      schemaPath: "urn:factory:common:Id:1/pattern",
                      keyword: "pattern",
                      params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                      message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                    };
                    if (vErrors === null) {
                      vErrors = [err298];
                    } else {
                      vErrors.push(err298);
                    }
                    errors++;
                  }
                } else {
                  const err299 = {
                    instancePath: instancePath + "/fromBaseline/" + i16,
                    schemaPath: "urn:factory:common:Id:1/type",
                    keyword: "type",
                    params: { type: "string" },
                    message: "must be string",
                  };
                  if (vErrors === null) {
                    vErrors = [err299];
                  } else {
                    vErrors.push(err299);
                  }
                  errors++;
                }
              }
              let i17 = data101.length;
              let j8;
              if (i17 > 1) {
                outer6: for (; i17--; ) {
                  for (j8 = i17; j8--; ) {
                    if (func0(data101[i17], data101[j8])) {
                      const err300 = {
                        instancePath: instancePath + "/fromBaseline",
                        schemaPath: "#/oneOf/13/properties/fromBaseline/uniqueItems",
                        keyword: "uniqueItems",
                        params: { i: i17, j: j8 },
                        message: "must NOT have duplicate items (items ## " + j8 + " and " + i17 + " are identical)",
                      };
                      if (vErrors === null) {
                        vErrors = [err300];
                      } else {
                        vErrors.push(err300);
                      }
                      errors++;
                      break outer6;
                    }
                  }
                }
              }
            } else {
              const err301 = {
                instancePath: instancePath + "/fromBaseline",
                schemaPath: "#/oneOf/13/properties/fromBaseline/type",
                keyword: "type",
                params: { type: "array" },
                message: "must be array",
              };
              if (vErrors === null) {
                vErrors = [err301];
              } else {
                vErrors.push(err301);
              }
              errors++;
            }
          }
          if (data.toValue !== undefined) {
            let data103 = data.toValue;
            if (Array.isArray(data103)) {
              const len9 = data103.length;
              for (let i18 = 0; i18 < len9; i18++) {
                let data104 = data103[i18];
                if (typeof data104 === "string") {
                  if (!pattern4.test(data104)) {
                    const err302 = {
                      instancePath: instancePath + "/toValue/" + i18,
                      schemaPath: "urn:factory:common:Id:1/pattern",
                      keyword: "pattern",
                      params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                      message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                    };
                    if (vErrors === null) {
                      vErrors = [err302];
                    } else {
                      vErrors.push(err302);
                    }
                    errors++;
                  }
                } else {
                  const err303 = {
                    instancePath: instancePath + "/toValue/" + i18,
                    schemaPath: "urn:factory:common:Id:1/type",
                    keyword: "type",
                    params: { type: "string" },
                    message: "must be string",
                  };
                  if (vErrors === null) {
                    vErrors = [err303];
                  } else {
                    vErrors.push(err303);
                  }
                  errors++;
                }
              }
              let i19 = data103.length;
              let j9;
              if (i19 > 1) {
                outer7: for (; i19--; ) {
                  for (j9 = i19; j9--; ) {
                    if (func0(data103[i19], data103[j9])) {
                      const err304 = {
                        instancePath: instancePath + "/toValue",
                        schemaPath: "#/oneOf/13/properties/toValue/uniqueItems",
                        keyword: "uniqueItems",
                        params: { i: i19, j: j9 },
                        message: "must NOT have duplicate items (items ## " + j9 + " and " + i19 + " are identical)",
                      };
                      if (vErrors === null) {
                        vErrors = [err304];
                      } else {
                        vErrors.push(err304);
                      }
                      errors++;
                      break outer7;
                    }
                  }
                }
              }
            } else {
              const err305 = {
                instancePath: instancePath + "/toValue",
                schemaPath: "#/oneOf/13/properties/toValue/type",
                keyword: "type",
                params: { type: "array" },
                message: "must be array",
              };
              if (vErrors === null) {
                vErrors = [err305];
              } else {
                vErrors.push(err305);
              }
              errors++;
            }
          }
          if (data.reason !== undefined) {
            let data105 = data.reason;
            if (typeof data105 === "string") {
              if (func2(data105) < 1) {
                const err306 = {
                  instancePath: instancePath + "/reason",
                  schemaPath: "#/oneOf/13/properties/reason/minLength",
                  keyword: "minLength",
                  params: { limit: 1 },
                  message: "must NOT have fewer than 1 characters",
                };
                if (vErrors === null) {
                  vErrors = [err306];
                } else {
                  vErrors.push(err306);
                }
                errors++;
              }
            } else {
              const err307 = {
                instancePath: instancePath + "/reason",
                schemaPath: "#/oneOf/13/properties/reason/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err307];
              } else {
                vErrors.push(err307);
              }
              errors++;
            }
          }
          if (data.citationRef !== undefined) {
            let data106 = data.citationRef;
            if (typeof data106 === "string") {
              if (!pattern4.test(data106)) {
                const err308 = {
                  instancePath: instancePath + "/citationRef",
                  schemaPath: "urn:factory:common:Id:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                  message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err308];
                } else {
                  vErrors.push(err308);
                }
                errors++;
              }
            } else {
              const err309 = {
                instancePath: instancePath + "/citationRef",
                schemaPath: "urn:factory:common:Id:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err309];
              } else {
                vErrors.push(err309);
              }
              errors++;
            }
          }
          if (data.expiresAt !== undefined) {
            let data107 = data.expiresAt;
            if (typeof data107 === "string") {
              if (!pattern8.test(data107)) {
                const err310 = {
                  instancePath: instancePath + "/expiresAt",
                  schemaPath: "urn:factory:common:Instant:1/pattern",
                  keyword: "pattern",
                  params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" },
                  message: 'must match pattern "' + "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err310];
                } else {
                  vErrors.push(err310);
                }
                errors++;
              }
              if (!formats0(data107)) {
                const err311 = {
                  instancePath: instancePath + "/expiresAt",
                  schemaPath: "urn:factory:common:Instant:1/format",
                  keyword: "format",
                  params: { format: "date-time" },
                  message: 'must match format "' + "date-time" + '"',
                };
                if (vErrors === null) {
                  vErrors = [err311];
                } else {
                  vErrors.push(err311);
                }
                errors++;
              }
            } else {
              const err312 = {
                instancePath: instancePath + "/expiresAt",
                schemaPath: "urn:factory:common:Instant:1/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err312];
              } else {
                vErrors.push(err312);
              }
              errors++;
            }
          }
        } else {
          const err313 = {
            instancePath,
            schemaPath: "#/oneOf/13/type",
            keyword: "type",
            params: { type: "object" },
            message: "must be object",
          };
          if (vErrors === null) {
            vErrors = [err313];
          } else {
            vErrors.push(err313);
          }
          errors++;
        }
        if (props0 !== true) {
          props0 = true;
        }
      } else {
        const err314 = {
          instancePath,
          schemaPath: "#/discriminator",
          keyword: "discriminator",
          params: { error: "mapping", tag: "targetKey", tagValue: tag0 },
          message: 'value of tag "targetKey" must be in oneOf',
        };
        if (vErrors === null) {
          vErrors = [err314];
        } else {
          vErrors.push(err314);
        }
        errors++;
      }
    } else {
      const err315 = {
        instancePath,
        schemaPath: "#/discriminator",
        keyword: "discriminator",
        params: { error: "tag", tag: "targetKey", tagValue: tag0 },
        message: 'tag "targetKey" must be string',
      };
      if (vErrors === null) {
        vErrors = [err315];
      } else {
        vErrors.push(err315);
      }
      errors++;
    }
  } else {
    const err316 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "object" },
      message: "must be object",
    };
    if (vErrors === null) {
      vErrors = [err316];
    } else {
      vErrors.push(err316);
    }
    errors++;
  }
  validate28.errors = vErrors;
  evaluated0.props = props0;
  return errors === 0;
}
validate28.evaluated = { dynamicProps: true, dynamicItems: false };
export const validateSettingsApplyPoint = validate29;
const schema104 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:settings:SettingsApplyPoint:1",
  title: "SettingsApplyPoint",
  description: "When a changed settings value takes effect.",
  type: "string",
  enum: [
    "immediate",
    "next_tool_call",
    "next_egress",
    "next_dispatch",
    "next_turn",
    "next_session",
    "next_stage",
    "new_items",
  ],
};
function validate29(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:settings:SettingsApplyPoint:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate29.evaluated;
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
      data === "immediate" ||
      data === "next_tool_call" ||
      data === "next_egress" ||
      data === "next_dispatch" ||
      data === "next_turn" ||
      data === "next_session" ||
      data === "next_stage" ||
      data === "new_items"
    )
  ) {
    const err1 = {
      instancePath,
      schemaPath: "#/enum",
      keyword: "enum",
      params: { allowedValues: schema104.enum },
      message: "must be equal to one of the allowed values",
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
export const validateSettingsChallenge = validate30;
const schema105 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:settings:SettingsChallenge:1",
  title: "SettingsChallenge",
  $comment: "lifecycle: draft.",
  description: "Project challenge status and the references available while verified.",
  type: "object",
  additionalProperties: false,
  required: ["projectId", "subject", "challengeId", "method", "expiresAt", "state"],
  properties: {
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    subject: { $ref: "urn:factory:settings:IssueSettingsChallenge:1" },
    challengeId: { $ref: "urn:factory:common:Id:1" },
    method: { const: "totp" },
    expiresAt: { $ref: "urn:factory:common:Instant:1" },
    state: { type: "string", enum: ["issued", "verified", "locked", "expired", "cancelled", "consumed"] },
    stepUpProof: { $ref: "urn:factory:common:Id:1" },
    privilegedGrantRef: { $ref: "urn:factory:common:Id:1" },
  },
};
function validate30(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:settings:SettingsChallenge:1" */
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
    if (data.subject === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "subject" },
        message: "must have required property '" + "subject" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.challengeId === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "challengeId" },
        message: "must have required property '" + "challengeId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.method === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "method" },
        message: "must have required property '" + "method" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.expiresAt === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "expiresAt" },
        message: "must have required property '" + "expiresAt" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.state === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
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
    for (const key0 in data) {
      if (
        !(
          key0 === "projectId" ||
          key0 === "subject" ||
          key0 === "challengeId" ||
          key0 === "method" ||
          key0 === "expiresAt" ||
          key0 === "state" ||
          key0 === "stepUpProof" ||
          key0 === "privilegedGrantRef"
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
    if (data.subject !== undefined) {
      if (
        !validate25(data.subject, {
          instancePath: instancePath + "/subject",
          parentData: data,
          parentDataProperty: "subject",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate25.errors : vErrors.concat(validate25.errors);
        errors = vErrors.length;
      }
    }
    if (data.challengeId !== undefined) {
      let data2 = data.challengeId;
      if (typeof data2 === "string") {
        if (!pattern4.test(data2)) {
          const err9 = {
            instancePath: instancePath + "/challengeId",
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
          instancePath: instancePath + "/challengeId",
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
    if (data.method !== undefined) {
      if ("totp" !== data.method) {
        const err11 = {
          instancePath: instancePath + "/method",
          schemaPath: "#/properties/method/const",
          keyword: "const",
          params: { allowedValue: "totp" },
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
    if (data.expiresAt !== undefined) {
      let data4 = data.expiresAt;
      if (typeof data4 === "string") {
        if (!pattern8.test(data4)) {
          const err12 = {
            instancePath: instancePath + "/expiresAt",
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
            instancePath: instancePath + "/expiresAt",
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
          instancePath: instancePath + "/expiresAt",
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
    if (data.state !== undefined) {
      let data5 = data.state;
      if (typeof data5 !== "string") {
        const err15 = {
          instancePath: instancePath + "/state",
          schemaPath: "#/properties/state/type",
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
          data5 === "issued" ||
          data5 === "verified" ||
          data5 === "locked" ||
          data5 === "expired" ||
          data5 === "cancelled" ||
          data5 === "consumed"
        )
      ) {
        const err16 = {
          instancePath: instancePath + "/state",
          schemaPath: "#/properties/state/enum",
          keyword: "enum",
          params: { allowedValues: schema105.properties.state.enum },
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
    if (data.stepUpProof !== undefined) {
      let data6 = data.stepUpProof;
      if (typeof data6 === "string") {
        if (!pattern4.test(data6)) {
          const err17 = {
            instancePath: instancePath + "/stepUpProof",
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
          instancePath: instancePath + "/stepUpProof",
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
    if (data.privilegedGrantRef !== undefined) {
      let data7 = data.privilegedGrantRef;
      if (typeof data7 === "string") {
        if (!pattern4.test(data7)) {
          const err19 = {
            instancePath: instancePath + "/privilegedGrantRef",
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
          instancePath: instancePath + "/privilegedGrantRef",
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
      schemaPath: "#/type",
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
  validate30.errors = vErrors;
  return errors === 0;
}
validate30.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateSettingsKey = validate32;
function validate32(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:settings:SettingsKey:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate32.evaluated;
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
      data === "project.skills.follow" ||
      data === "project.skills.source" ||
      data === "runtime.resolve_at" ||
      data === "project.work_types.{id}.pack_version" ||
      data === "pack.work_type.{id}.migrate_in_flight" ||
      data === "promotion.strategy.{kind}" ||
      data === "machine.release.channel" ||
      data === "project.release.allow_canary" ||
      data === "user.release.canary_scope" ||
      data === "user.release.promote_after" ||
      data === "user.release.rollback_on" ||
      data === "user.release.auto_rollback" ||
      data === "user.release.max_live_builds" ||
      data === "user.evals.schedule" ||
      data === "providers.cli_update_cadence" ||
      data === "contracts.supported_majors" ||
      data === "machine.parallelism.max_sessions" ||
      data === "machine.parallelism.provider.claude" ||
      data === "machine.parallelism.provider.codex" ||
      data === "machine.parallelism.provider.agy" ||
      data === "machine.concurrency.communicator_reserve" ||
      data === "user.parallelism.global_max" ||
      data === "project.parallelism.max_sessions" ||
      data === "project.parallelism.per_item" ||
      data === "leases.max_wait_hold" ||
      data === "items.max_lineage_depth" ||
      data === "work_type.{id}.loop_caps.{edge}" ||
      data === "limits.max_transitions" ||
      data === "poc.box_action" ||
      data === "poc.time_box" ||
      data === "bug.needs_info.auto_close_after" ||
      data === "intake.self_improvement.enabled" ||
      data === "project.intake.untrusted_comments" ||
      data === "project.missing_credential.route" ||
      data === "project.release.on_partial" ||
      data === "project.incident.auto_rollback" ||
      data === "run.turns_per_history" ||
      data === "run.idle_sandbox_ttl" ||
      data === "run.max_recoveries" ||
      data === "run.on_backbone_unavailable" ||
      data === "item.history_soft_limit" ||
      data === "pack.runs.resume_policy" ||
      data === "channel.delivery" ||
      data === "redirect_on_dead_addressee" ||
      data === "channel.ask_deadline" ||
      data === "channel.spawn_on_ask" ||
      data === "project.channel.steer_from_roles" ||
      data === "project.steer.verify" ||
      data === "project.steer.on_violation" ||
      data === "user.attach.default_mode" ||
      data === "project.attach.interactive_allowed" ||
      data === "machine.attach.transport" ||
      data === "user.communication.steer_confirm" ||
      data === "communicator.live_checkin" ||
      data === "spend.warn_thresholds" ||
      data === "spend.hard_cap" ||
      data === "session.skills" ||
      data === "session.tools" ||
      data === "check_in.triggers" ||
      data === "human_step.remind_schedule" ||
      data === "machine.providers.claude.cli_version" ||
      data === "machine.providers.codex.cli_version" ||
      data === "machine.providers.agy.cli_version" ||
      data === "machine.providers.claude.self_test" ||
      data === "machine.providers.codex.self_test" ||
      data === "machine.providers.agy.self_test" ||
      data === "machine.providers.claude" ||
      data === "machine.providers.codex" ||
      data === "machine.providers.agy" ||
      data === "machine.capabilities" ||
      data === "user.model_profiles.{id}" ||
      data === "project.bindings.{role}" ||
      data === "project.bindings.removal_mode" ||
      data === "failover.wait_under" ||
      data === "failover.on_exhausted" ||
      data === "project.placement" ||
      data === "policy.preset" ||
      data === "policy.hard_deny" ||
      data === "policy.protected_paths" ||
      data === "policy.approval.action_ttl" ||
      data === "policy.cache_max_age" ||
      data === "policy.approval.t2_quorum_allowed" ||
      data === "approvals.approver" ||
      data === "approvals.structured_facts_model" ||
      data === "project.ship_gate.policy" ||
      data === "project.boundary" ||
      data === "project.trust.sources" ||
      data === "taint.pinned_dependencies" ||
      data === "ci.tainted_mode" ||
      data === "project.ci.runners" ||
      data === "research.sensitive_web" ||
      data === "research.release.max_bytes" ||
      data === "research.trusted_origins" ||
      data === "policy.research.mode" ||
      data === "secrets.on_detect" ||
      data === "project.knowledge.shared_scopes" ||
      data === "temporal.namespace_mode" ||
      data === "evidence.commit_timeout" ||
      data === "evidence.journal.max_bytes" ||
      data === "evidence.journal.ingest_interval" ||
      data === "reconcile.interval" ||
      data === "recovery.boot_deadline" ||
      data === "outbox.relay_interval" ||
      data === "outbox.stale_after" ||
      data === "outbox.retention" ||
      data === "retention.transcripts" ||
      data === "retention.summaries" ||
      data === "observability.capture_content" ||
      data === "observability.trace_retention" ||
      data === "usage.quota.stale_after" ||
      data === "ledger.chain" ||
      data === "artifacts.root" ||
      data === "project.configuration" ||
      data === "decide.local.endpoint" ||
      data === "decide.local.model" ||
      data === "decide.chains.{kind}" ||
      data === "decide.thresholds.{kind}" ||
      data === "decide.ship_gate.quorum_voters" ||
      data === "auth.allow_token_in_sandbox.claude" ||
      data === "auth.allow_token_in_sandbox.codex" ||
      data === "auth.allow_token_in_sandbox.agy" ||
      data === "decide.hosted.enabled" ||
      data === "policy.widen.{ruleId}"
    )
  ) {
    const err1 = {
      instancePath,
      schemaPath: "#/enum",
      keyword: "enum",
      params: { allowedValues: schema64.enum },
      message: "must be equal to one of the allowed values",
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
export const validateSettingsKeyProvenance = validate33;
const schema112 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:settings:SettingsKeyProvenance:1",
  title: "SettingsKeyProvenance",
  description: "Where one resolved settings value came from.",
  type: "object",
  additionalProperties: false,
  required: ["layer", "revision", "mergeRule", "widenGate"],
  properties: {
    layer: { $ref: "urn:factory:settings:SettingsLayer:1" },
    revision: { type: "integer", minimum: 0, maximum: 9007199254740991 },
    mergeRule: { type: "string", enum: ["override", "min", "restrict", "union_deny", "set_union_minus_deny"] },
    widenGate: { type: "string", enum: ["none", "t3", "t3_citation"] },
    presetOrigin: { $ref: "urn:factory:common:Id:1" },
    grantRef: { $ref: "urn:factory:common:Id:1" },
  },
};
const schema113 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:settings:SettingsLayer:1",
  title: "SettingsLayer",
  description: "A settings layer, lowest first; defaults is written only by release promotion.",
  type: "string",
  enum: ["defaults", "machine", "user", "project", "work_type", "role", "stage", "session"],
};
function validate33(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:settings:SettingsKeyProvenance:1" */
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
    if (data.layer === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "layer" },
        message: "must have required property '" + "layer" + "'",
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
    if (data.mergeRule === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "mergeRule" },
        message: "must have required property '" + "mergeRule" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.widenGate === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "widenGate" },
        message: "must have required property '" + "widenGate" + "'",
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
          key0 === "layer" ||
          key0 === "revision" ||
          key0 === "mergeRule" ||
          key0 === "widenGate" ||
          key0 === "presetOrigin" ||
          key0 === "grantRef"
        )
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
    if (data.layer !== undefined) {
      let data0 = data.layer;
      if (typeof data0 !== "string") {
        const err5 = {
          instancePath: instancePath + "/layer",
          schemaPath: "urn:factory:settings:SettingsLayer:1/type",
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
      if (
        !(
          data0 === "defaults" ||
          data0 === "machine" ||
          data0 === "user" ||
          data0 === "project" ||
          data0 === "work_type" ||
          data0 === "role" ||
          data0 === "stage" ||
          data0 === "session"
        )
      ) {
        const err6 = {
          instancePath: instancePath + "/layer",
          schemaPath: "urn:factory:settings:SettingsLayer:1/enum",
          keyword: "enum",
          params: { allowedValues: schema113.enum },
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
    if (data.revision !== undefined) {
      let data1 = data.revision;
      if (!(typeof data1 == "number" && !(data1 % 1) && !isNaN(data1) && isFinite(data1))) {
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
      if (typeof data1 == "number" && isFinite(data1)) {
        if (data1 > 9007199254740991 || isNaN(data1)) {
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
        if (data1 < 0 || isNaN(data1)) {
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
    if (data.mergeRule !== undefined) {
      let data2 = data.mergeRule;
      if (typeof data2 !== "string") {
        const err10 = {
          instancePath: instancePath + "/mergeRule",
          schemaPath: "#/properties/mergeRule/type",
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
      if (
        !(
          data2 === "override" ||
          data2 === "min" ||
          data2 === "restrict" ||
          data2 === "union_deny" ||
          data2 === "set_union_minus_deny"
        )
      ) {
        const err11 = {
          instancePath: instancePath + "/mergeRule",
          schemaPath: "#/properties/mergeRule/enum",
          keyword: "enum",
          params: { allowedValues: schema112.properties.mergeRule.enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err11];
        } else {
          vErrors.push(err11);
        }
        errors++;
      }
    }
    if (data.widenGate !== undefined) {
      let data3 = data.widenGate;
      if (typeof data3 !== "string") {
        const err12 = {
          instancePath: instancePath + "/widenGate",
          schemaPath: "#/properties/widenGate/type",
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
      if (!(data3 === "none" || data3 === "t3" || data3 === "t3_citation")) {
        const err13 = {
          instancePath: instancePath + "/widenGate",
          schemaPath: "#/properties/widenGate/enum",
          keyword: "enum",
          params: { allowedValues: schema112.properties.widenGate.enum },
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
    if (data.presetOrigin !== undefined) {
      let data4 = data.presetOrigin;
      if (typeof data4 === "string") {
        if (!pattern4.test(data4)) {
          const err14 = {
            instancePath: instancePath + "/presetOrigin",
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
          instancePath: instancePath + "/presetOrigin",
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
    if (data.grantRef !== undefined) {
      let data5 = data.grantRef;
      if (typeof data5 === "string") {
        if (!pattern4.test(data5)) {
          const err16 = {
            instancePath: instancePath + "/grantRef",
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
          instancePath: instancePath + "/grantRef",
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
  validate33.errors = vErrors;
  return errors === 0;
}
validate33.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateSettingsLayer = validate34;
function validate34(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:settings:SettingsLayer:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate34.evaluated;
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
      data === "defaults" ||
      data === "machine" ||
      data === "user" ||
      data === "project" ||
      data === "work_type" ||
      data === "role" ||
      data === "stage" ||
      data === "session"
    )
  ) {
    const err1 = {
      instancePath,
      schemaPath: "#/enum",
      keyword: "enum",
      params: { allowedValues: schema113.enum },
      message: "must be equal to one of the allowed values",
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
export const validateSettingsProvenance = validate35;
const schema117 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:settings:SettingsProvenance:1",
  title: "SettingsProvenance",
  description: "The provenance of every resolved settings value, keyed as SettingsValues is.",
  type: "object",
  additionalProperties: false,
  required: [
    "project.skills.follow",
    "project.skills.source",
    "runtime.resolve_at",
    "project.work_types.{id}.pack_version",
    "pack.work_type.{id}.migrate_in_flight",
    "promotion.strategy.{kind}",
    "machine.release.channel",
    "project.release.allow_canary",
    "user.release.canary_scope",
    "user.release.promote_after",
    "user.release.rollback_on",
    "user.release.auto_rollback",
    "user.release.max_live_builds",
    "user.evals.schedule",
    "providers.cli_update_cadence",
    "contracts.supported_majors",
    "machine.parallelism.max_sessions",
    "machine.parallelism.provider.claude",
    "machine.parallelism.provider.codex",
    "machine.parallelism.provider.agy",
    "machine.concurrency.communicator_reserve",
    "user.parallelism.global_max",
    "project.parallelism.max_sessions",
    "project.parallelism.per_item",
    "leases.max_wait_hold",
    "items.max_lineage_depth",
    "work_type.{id}.loop_caps.{edge}",
    "limits.max_transitions",
    "poc.box_action",
    "poc.time_box",
    "bug.needs_info.auto_close_after",
    "intake.self_improvement.enabled",
    "project.intake.untrusted_comments",
    "project.missing_credential.route",
    "project.release.on_partial",
    "project.incident.auto_rollback",
    "run.turns_per_history",
    "run.idle_sandbox_ttl",
    "run.max_recoveries",
    "run.on_backbone_unavailable",
    "item.history_soft_limit",
    "pack.runs.resume_policy",
    "channel.delivery",
    "redirect_on_dead_addressee",
    "channel.ask_deadline",
    "channel.spawn_on_ask",
    "project.channel.steer_from_roles",
    "project.steer.verify",
    "project.steer.on_violation",
    "user.attach.default_mode",
    "project.attach.interactive_allowed",
    "machine.attach.transport",
    "user.communication.steer_confirm",
    "communicator.live_checkin",
    "spend.warn_thresholds",
    "spend.hard_cap",
    "session.skills",
    "session.tools",
    "check_in.triggers",
    "human_step.remind_schedule",
    "machine.providers.claude.cli_version",
    "machine.providers.codex.cli_version",
    "machine.providers.agy.cli_version",
    "machine.providers.claude.self_test",
    "machine.providers.codex.self_test",
    "machine.providers.agy.self_test",
    "machine.providers.claude",
    "machine.providers.codex",
    "machine.providers.agy",
    "machine.capabilities",
    "user.model_profiles.{id}",
    "project.bindings.{role}",
    "project.bindings.removal_mode",
    "failover.wait_under",
    "failover.on_exhausted",
    "project.placement",
    "policy.preset",
    "policy.hard_deny",
    "policy.protected_paths",
    "policy.approval.action_ttl",
    "policy.cache_max_age",
    "policy.approval.t2_quorum_allowed",
    "approvals.approver",
    "approvals.structured_facts_model",
    "project.ship_gate.policy",
    "project.boundary",
    "project.trust.sources",
    "taint.pinned_dependencies",
    "ci.tainted_mode",
    "project.ci.runners",
    "research.sensitive_web",
    "research.release.max_bytes",
    "research.trusted_origins",
    "policy.research.mode",
    "secrets.on_detect",
    "project.knowledge.shared_scopes",
    "temporal.namespace_mode",
    "evidence.commit_timeout",
    "evidence.journal.max_bytes",
    "evidence.journal.ingest_interval",
    "reconcile.interval",
    "recovery.boot_deadline",
    "outbox.relay_interval",
    "outbox.stale_after",
    "outbox.retention",
    "retention.transcripts",
    "retention.summaries",
    "observability.capture_content",
    "observability.trace_retention",
    "usage.quota.stale_after",
    "ledger.chain",
    "artifacts.root",
    "project.configuration",
    "decide.local.endpoint",
    "decide.local.model",
    "decide.chains.{kind}",
    "decide.thresholds.{kind}",
    "decide.ship_gate.quorum_voters",
    "auth.allow_token_in_sandbox.claude",
    "auth.allow_token_in_sandbox.codex",
    "auth.allow_token_in_sandbox.agy",
    "decide.hosted.enabled",
    "policy.widen.{ruleId}",
  ],
  properties: {
    "project.skills.follow": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "project.skills.source": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "runtime.resolve_at": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "project.work_types.{id}.pack_version": {
      type: "object",
      "x-factory-map": {
        key: "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
      },
      patternProperties: {
        "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$":
          { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
      },
      additionalProperties: false,
    },
    "pack.work_type.{id}.migrate_in_flight": {
      type: "object",
      "x-factory-map": {
        key: "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
      },
      patternProperties: {
        "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$":
          { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
      },
      additionalProperties: false,
    },
    "promotion.strategy.{kind}": {
      type: "object",
      "x-factory-map": {
        key: "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
      },
      patternProperties: {
        "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$":
          { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
      },
      additionalProperties: false,
    },
    "machine.release.channel": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "project.release.allow_canary": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "user.release.canary_scope": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "user.release.promote_after": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "user.release.rollback_on": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "user.release.auto_rollback": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "user.release.max_live_builds": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "user.evals.schedule": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "providers.cli_update_cadence": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "contracts.supported_majors": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "machine.parallelism.max_sessions": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "machine.parallelism.provider.claude": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "machine.parallelism.provider.codex": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "machine.parallelism.provider.agy": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "machine.concurrency.communicator_reserve": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "user.parallelism.global_max": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "project.parallelism.max_sessions": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "project.parallelism.per_item": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "leases.max_wait_hold": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "items.max_lineage_depth": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "work_type.{id}.loop_caps.{edge}": {
      type: "object",
      "x-factory-map": {
        key: "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})\\.(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
      },
      patternProperties: {
        "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})\\.(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$":
          { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
      },
      additionalProperties: false,
    },
    "limits.max_transitions": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "poc.box_action": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "poc.time_box": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "bug.needs_info.auto_close_after": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "intake.self_improvement.enabled": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "project.intake.untrusted_comments": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "project.missing_credential.route": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "project.release.on_partial": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "project.incident.auto_rollback": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "run.turns_per_history": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "run.idle_sandbox_ttl": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "run.max_recoveries": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "run.on_backbone_unavailable": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "item.history_soft_limit": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "pack.runs.resume_policy": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "channel.delivery": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    redirect_on_dead_addressee: { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "channel.ask_deadline": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "channel.spawn_on_ask": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "project.channel.steer_from_roles": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "project.steer.verify": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "project.steer.on_violation": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "user.attach.default_mode": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "project.attach.interactive_allowed": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "machine.attach.transport": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "user.communication.steer_confirm": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "communicator.live_checkin": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "spend.warn_thresholds": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "spend.hard_cap": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "session.skills": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "session.tools": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "check_in.triggers": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "human_step.remind_schedule": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "machine.providers.claude.cli_version": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "machine.providers.codex.cli_version": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "machine.providers.agy.cli_version": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "machine.providers.claude.self_test": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "machine.providers.codex.self_test": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "machine.providers.agy.self_test": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "machine.providers.claude": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "machine.providers.codex": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "machine.providers.agy": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "machine.capabilities": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "user.model_profiles.{id}": {
      type: "object",
      "x-factory-map": {
        key: "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
      },
      patternProperties: {
        "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$":
          { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
      },
      additionalProperties: false,
    },
    "project.bindings.{role}": {
      type: "object",
      "x-factory-map": {
        key: "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
      },
      patternProperties: {
        "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$":
          { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
      },
      additionalProperties: false,
    },
    "project.bindings.removal_mode": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "failover.wait_under": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "failover.on_exhausted": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "project.placement": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "policy.preset": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "policy.hard_deny": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "policy.protected_paths": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "policy.approval.action_ttl": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "policy.cache_max_age": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "policy.approval.t2_quorum_allowed": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "approvals.approver": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "approvals.structured_facts_model": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "project.ship_gate.policy": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "project.boundary": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "project.trust.sources": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "taint.pinned_dependencies": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "ci.tainted_mode": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "project.ci.runners": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "research.sensitive_web": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "research.release.max_bytes": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "research.trusted_origins": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "policy.research.mode": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "secrets.on_detect": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "project.knowledge.shared_scopes": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "temporal.namespace_mode": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "evidence.commit_timeout": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "evidence.journal.max_bytes": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "evidence.journal.ingest_interval": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "reconcile.interval": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "recovery.boot_deadline": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "outbox.relay_interval": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "outbox.stale_after": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "outbox.retention": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "retention.transcripts": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "retention.summaries": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "observability.capture_content": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "observability.trace_retention": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "usage.quota.stale_after": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "ledger.chain": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "artifacts.root": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "project.configuration": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "decide.local.endpoint": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "decide.local.model": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "decide.chains.{kind}": {
      type: "object",
      "x-factory-map": {
        key: "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
      },
      patternProperties: {
        "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$":
          { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
      },
      additionalProperties: false,
    },
    "decide.thresholds.{kind}": {
      type: "object",
      "x-factory-map": {
        key: "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
      },
      patternProperties: {
        "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$":
          { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
      },
      additionalProperties: false,
    },
    "decide.ship_gate.quorum_voters": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "auth.allow_token_in_sandbox.claude": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "auth.allow_token_in_sandbox.codex": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "auth.allow_token_in_sandbox.agy": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "decide.hosted.enabled": { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
    "policy.widen.{ruleId}": {
      type: "object",
      "x-factory-map": {
        key: "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
      },
      patternProperties: {
        "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$":
          { $ref: "urn:factory:settings:SettingsKeyProvenance:1" },
      },
      additionalProperties: false,
    },
  },
};
const func24 = Object.prototype.hasOwnProperty;
const pattern77 = new RegExp(
  "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
  "u",
);
const pattern83 = new RegExp(
  "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})\\.(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
  "u",
);
function validate35(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:settings:SettingsProvenance:1" */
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
    if (data["project.skills.follow"] === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "project.skills.follow" },
        message: "must have required property '" + "project.skills.follow" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data["project.skills.source"] === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "project.skills.source" },
        message: "must have required property '" + "project.skills.source" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data["runtime.resolve_at"] === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "runtime.resolve_at" },
        message: "must have required property '" + "runtime.resolve_at" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data["project.work_types.{id}.pack_version"] === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "project.work_types.{id}.pack_version" },
        message: "must have required property '" + "project.work_types.{id}.pack_version" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data["pack.work_type.{id}.migrate_in_flight"] === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "pack.work_type.{id}.migrate_in_flight" },
        message: "must have required property '" + "pack.work_type.{id}.migrate_in_flight" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data["promotion.strategy.{kind}"] === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "promotion.strategy.{kind}" },
        message: "must have required property '" + "promotion.strategy.{kind}" + "'",
      };
      if (vErrors === null) {
        vErrors = [err5];
      } else {
        vErrors.push(err5);
      }
      errors++;
    }
    if (data["machine.release.channel"] === undefined) {
      const err6 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "machine.release.channel" },
        message: "must have required property '" + "machine.release.channel" + "'",
      };
      if (vErrors === null) {
        vErrors = [err6];
      } else {
        vErrors.push(err6);
      }
      errors++;
    }
    if (data["project.release.allow_canary"] === undefined) {
      const err7 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "project.release.allow_canary" },
        message: "must have required property '" + "project.release.allow_canary" + "'",
      };
      if (vErrors === null) {
        vErrors = [err7];
      } else {
        vErrors.push(err7);
      }
      errors++;
    }
    if (data["user.release.canary_scope"] === undefined) {
      const err8 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "user.release.canary_scope" },
        message: "must have required property '" + "user.release.canary_scope" + "'",
      };
      if (vErrors === null) {
        vErrors = [err8];
      } else {
        vErrors.push(err8);
      }
      errors++;
    }
    if (data["user.release.promote_after"] === undefined) {
      const err9 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "user.release.promote_after" },
        message: "must have required property '" + "user.release.promote_after" + "'",
      };
      if (vErrors === null) {
        vErrors = [err9];
      } else {
        vErrors.push(err9);
      }
      errors++;
    }
    if (data["user.release.rollback_on"] === undefined) {
      const err10 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "user.release.rollback_on" },
        message: "must have required property '" + "user.release.rollback_on" + "'",
      };
      if (vErrors === null) {
        vErrors = [err10];
      } else {
        vErrors.push(err10);
      }
      errors++;
    }
    if (data["user.release.auto_rollback"] === undefined) {
      const err11 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "user.release.auto_rollback" },
        message: "must have required property '" + "user.release.auto_rollback" + "'",
      };
      if (vErrors === null) {
        vErrors = [err11];
      } else {
        vErrors.push(err11);
      }
      errors++;
    }
    if (data["user.release.max_live_builds"] === undefined) {
      const err12 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "user.release.max_live_builds" },
        message: "must have required property '" + "user.release.max_live_builds" + "'",
      };
      if (vErrors === null) {
        vErrors = [err12];
      } else {
        vErrors.push(err12);
      }
      errors++;
    }
    if (data["user.evals.schedule"] === undefined) {
      const err13 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "user.evals.schedule" },
        message: "must have required property '" + "user.evals.schedule" + "'",
      };
      if (vErrors === null) {
        vErrors = [err13];
      } else {
        vErrors.push(err13);
      }
      errors++;
    }
    if (data["providers.cli_update_cadence"] === undefined) {
      const err14 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "providers.cli_update_cadence" },
        message: "must have required property '" + "providers.cli_update_cadence" + "'",
      };
      if (vErrors === null) {
        vErrors = [err14];
      } else {
        vErrors.push(err14);
      }
      errors++;
    }
    if (data["contracts.supported_majors"] === undefined) {
      const err15 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "contracts.supported_majors" },
        message: "must have required property '" + "contracts.supported_majors" + "'",
      };
      if (vErrors === null) {
        vErrors = [err15];
      } else {
        vErrors.push(err15);
      }
      errors++;
    }
    if (data["machine.parallelism.max_sessions"] === undefined) {
      const err16 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "machine.parallelism.max_sessions" },
        message: "must have required property '" + "machine.parallelism.max_sessions" + "'",
      };
      if (vErrors === null) {
        vErrors = [err16];
      } else {
        vErrors.push(err16);
      }
      errors++;
    }
    if (data["machine.parallelism.provider.claude"] === undefined) {
      const err17 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "machine.parallelism.provider.claude" },
        message: "must have required property '" + "machine.parallelism.provider.claude" + "'",
      };
      if (vErrors === null) {
        vErrors = [err17];
      } else {
        vErrors.push(err17);
      }
      errors++;
    }
    if (data["machine.parallelism.provider.codex"] === undefined) {
      const err18 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "machine.parallelism.provider.codex" },
        message: "must have required property '" + "machine.parallelism.provider.codex" + "'",
      };
      if (vErrors === null) {
        vErrors = [err18];
      } else {
        vErrors.push(err18);
      }
      errors++;
    }
    if (data["machine.parallelism.provider.agy"] === undefined) {
      const err19 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "machine.parallelism.provider.agy" },
        message: "must have required property '" + "machine.parallelism.provider.agy" + "'",
      };
      if (vErrors === null) {
        vErrors = [err19];
      } else {
        vErrors.push(err19);
      }
      errors++;
    }
    if (data["machine.concurrency.communicator_reserve"] === undefined) {
      const err20 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "machine.concurrency.communicator_reserve" },
        message: "must have required property '" + "machine.concurrency.communicator_reserve" + "'",
      };
      if (vErrors === null) {
        vErrors = [err20];
      } else {
        vErrors.push(err20);
      }
      errors++;
    }
    if (data["user.parallelism.global_max"] === undefined) {
      const err21 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "user.parallelism.global_max" },
        message: "must have required property '" + "user.parallelism.global_max" + "'",
      };
      if (vErrors === null) {
        vErrors = [err21];
      } else {
        vErrors.push(err21);
      }
      errors++;
    }
    if (data["project.parallelism.max_sessions"] === undefined) {
      const err22 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "project.parallelism.max_sessions" },
        message: "must have required property '" + "project.parallelism.max_sessions" + "'",
      };
      if (vErrors === null) {
        vErrors = [err22];
      } else {
        vErrors.push(err22);
      }
      errors++;
    }
    if (data["project.parallelism.per_item"] === undefined) {
      const err23 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "project.parallelism.per_item" },
        message: "must have required property '" + "project.parallelism.per_item" + "'",
      };
      if (vErrors === null) {
        vErrors = [err23];
      } else {
        vErrors.push(err23);
      }
      errors++;
    }
    if (data["leases.max_wait_hold"] === undefined) {
      const err24 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "leases.max_wait_hold" },
        message: "must have required property '" + "leases.max_wait_hold" + "'",
      };
      if (vErrors === null) {
        vErrors = [err24];
      } else {
        vErrors.push(err24);
      }
      errors++;
    }
    if (data["items.max_lineage_depth"] === undefined) {
      const err25 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "items.max_lineage_depth" },
        message: "must have required property '" + "items.max_lineage_depth" + "'",
      };
      if (vErrors === null) {
        vErrors = [err25];
      } else {
        vErrors.push(err25);
      }
      errors++;
    }
    if (data["work_type.{id}.loop_caps.{edge}"] === undefined) {
      const err26 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "work_type.{id}.loop_caps.{edge}" },
        message: "must have required property '" + "work_type.{id}.loop_caps.{edge}" + "'",
      };
      if (vErrors === null) {
        vErrors = [err26];
      } else {
        vErrors.push(err26);
      }
      errors++;
    }
    if (data["limits.max_transitions"] === undefined) {
      const err27 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "limits.max_transitions" },
        message: "must have required property '" + "limits.max_transitions" + "'",
      };
      if (vErrors === null) {
        vErrors = [err27];
      } else {
        vErrors.push(err27);
      }
      errors++;
    }
    if (data["poc.box_action"] === undefined) {
      const err28 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "poc.box_action" },
        message: "must have required property '" + "poc.box_action" + "'",
      };
      if (vErrors === null) {
        vErrors = [err28];
      } else {
        vErrors.push(err28);
      }
      errors++;
    }
    if (data["poc.time_box"] === undefined) {
      const err29 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "poc.time_box" },
        message: "must have required property '" + "poc.time_box" + "'",
      };
      if (vErrors === null) {
        vErrors = [err29];
      } else {
        vErrors.push(err29);
      }
      errors++;
    }
    if (data["bug.needs_info.auto_close_after"] === undefined) {
      const err30 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "bug.needs_info.auto_close_after" },
        message: "must have required property '" + "bug.needs_info.auto_close_after" + "'",
      };
      if (vErrors === null) {
        vErrors = [err30];
      } else {
        vErrors.push(err30);
      }
      errors++;
    }
    if (data["intake.self_improvement.enabled"] === undefined) {
      const err31 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "intake.self_improvement.enabled" },
        message: "must have required property '" + "intake.self_improvement.enabled" + "'",
      };
      if (vErrors === null) {
        vErrors = [err31];
      } else {
        vErrors.push(err31);
      }
      errors++;
    }
    if (data["project.intake.untrusted_comments"] === undefined) {
      const err32 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "project.intake.untrusted_comments" },
        message: "must have required property '" + "project.intake.untrusted_comments" + "'",
      };
      if (vErrors === null) {
        vErrors = [err32];
      } else {
        vErrors.push(err32);
      }
      errors++;
    }
    if (data["project.missing_credential.route"] === undefined) {
      const err33 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "project.missing_credential.route" },
        message: "must have required property '" + "project.missing_credential.route" + "'",
      };
      if (vErrors === null) {
        vErrors = [err33];
      } else {
        vErrors.push(err33);
      }
      errors++;
    }
    if (data["project.release.on_partial"] === undefined) {
      const err34 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "project.release.on_partial" },
        message: "must have required property '" + "project.release.on_partial" + "'",
      };
      if (vErrors === null) {
        vErrors = [err34];
      } else {
        vErrors.push(err34);
      }
      errors++;
    }
    if (data["project.incident.auto_rollback"] === undefined) {
      const err35 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "project.incident.auto_rollback" },
        message: "must have required property '" + "project.incident.auto_rollback" + "'",
      };
      if (vErrors === null) {
        vErrors = [err35];
      } else {
        vErrors.push(err35);
      }
      errors++;
    }
    if (data["run.turns_per_history"] === undefined) {
      const err36 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "run.turns_per_history" },
        message: "must have required property '" + "run.turns_per_history" + "'",
      };
      if (vErrors === null) {
        vErrors = [err36];
      } else {
        vErrors.push(err36);
      }
      errors++;
    }
    if (data["run.idle_sandbox_ttl"] === undefined) {
      const err37 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "run.idle_sandbox_ttl" },
        message: "must have required property '" + "run.idle_sandbox_ttl" + "'",
      };
      if (vErrors === null) {
        vErrors = [err37];
      } else {
        vErrors.push(err37);
      }
      errors++;
    }
    if (data["run.max_recoveries"] === undefined) {
      const err38 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "run.max_recoveries" },
        message: "must have required property '" + "run.max_recoveries" + "'",
      };
      if (vErrors === null) {
        vErrors = [err38];
      } else {
        vErrors.push(err38);
      }
      errors++;
    }
    if (data["run.on_backbone_unavailable"] === undefined) {
      const err39 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "run.on_backbone_unavailable" },
        message: "must have required property '" + "run.on_backbone_unavailable" + "'",
      };
      if (vErrors === null) {
        vErrors = [err39];
      } else {
        vErrors.push(err39);
      }
      errors++;
    }
    if (data["item.history_soft_limit"] === undefined) {
      const err40 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "item.history_soft_limit" },
        message: "must have required property '" + "item.history_soft_limit" + "'",
      };
      if (vErrors === null) {
        vErrors = [err40];
      } else {
        vErrors.push(err40);
      }
      errors++;
    }
    if (data["pack.runs.resume_policy"] === undefined) {
      const err41 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "pack.runs.resume_policy" },
        message: "must have required property '" + "pack.runs.resume_policy" + "'",
      };
      if (vErrors === null) {
        vErrors = [err41];
      } else {
        vErrors.push(err41);
      }
      errors++;
    }
    if (data["channel.delivery"] === undefined) {
      const err42 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "channel.delivery" },
        message: "must have required property '" + "channel.delivery" + "'",
      };
      if (vErrors === null) {
        vErrors = [err42];
      } else {
        vErrors.push(err42);
      }
      errors++;
    }
    if (data.redirect_on_dead_addressee === undefined) {
      const err43 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "redirect_on_dead_addressee" },
        message: "must have required property '" + "redirect_on_dead_addressee" + "'",
      };
      if (vErrors === null) {
        vErrors = [err43];
      } else {
        vErrors.push(err43);
      }
      errors++;
    }
    if (data["channel.ask_deadline"] === undefined) {
      const err44 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "channel.ask_deadline" },
        message: "must have required property '" + "channel.ask_deadline" + "'",
      };
      if (vErrors === null) {
        vErrors = [err44];
      } else {
        vErrors.push(err44);
      }
      errors++;
    }
    if (data["channel.spawn_on_ask"] === undefined) {
      const err45 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "channel.spawn_on_ask" },
        message: "must have required property '" + "channel.spawn_on_ask" + "'",
      };
      if (vErrors === null) {
        vErrors = [err45];
      } else {
        vErrors.push(err45);
      }
      errors++;
    }
    if (data["project.channel.steer_from_roles"] === undefined) {
      const err46 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "project.channel.steer_from_roles" },
        message: "must have required property '" + "project.channel.steer_from_roles" + "'",
      };
      if (vErrors === null) {
        vErrors = [err46];
      } else {
        vErrors.push(err46);
      }
      errors++;
    }
    if (data["project.steer.verify"] === undefined) {
      const err47 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "project.steer.verify" },
        message: "must have required property '" + "project.steer.verify" + "'",
      };
      if (vErrors === null) {
        vErrors = [err47];
      } else {
        vErrors.push(err47);
      }
      errors++;
    }
    if (data["project.steer.on_violation"] === undefined) {
      const err48 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "project.steer.on_violation" },
        message: "must have required property '" + "project.steer.on_violation" + "'",
      };
      if (vErrors === null) {
        vErrors = [err48];
      } else {
        vErrors.push(err48);
      }
      errors++;
    }
    if (data["user.attach.default_mode"] === undefined) {
      const err49 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "user.attach.default_mode" },
        message: "must have required property '" + "user.attach.default_mode" + "'",
      };
      if (vErrors === null) {
        vErrors = [err49];
      } else {
        vErrors.push(err49);
      }
      errors++;
    }
    if (data["project.attach.interactive_allowed"] === undefined) {
      const err50 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "project.attach.interactive_allowed" },
        message: "must have required property '" + "project.attach.interactive_allowed" + "'",
      };
      if (vErrors === null) {
        vErrors = [err50];
      } else {
        vErrors.push(err50);
      }
      errors++;
    }
    if (data["machine.attach.transport"] === undefined) {
      const err51 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "machine.attach.transport" },
        message: "must have required property '" + "machine.attach.transport" + "'",
      };
      if (vErrors === null) {
        vErrors = [err51];
      } else {
        vErrors.push(err51);
      }
      errors++;
    }
    if (data["user.communication.steer_confirm"] === undefined) {
      const err52 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "user.communication.steer_confirm" },
        message: "must have required property '" + "user.communication.steer_confirm" + "'",
      };
      if (vErrors === null) {
        vErrors = [err52];
      } else {
        vErrors.push(err52);
      }
      errors++;
    }
    if (data["communicator.live_checkin"] === undefined) {
      const err53 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "communicator.live_checkin" },
        message: "must have required property '" + "communicator.live_checkin" + "'",
      };
      if (vErrors === null) {
        vErrors = [err53];
      } else {
        vErrors.push(err53);
      }
      errors++;
    }
    if (data["spend.warn_thresholds"] === undefined) {
      const err54 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "spend.warn_thresholds" },
        message: "must have required property '" + "spend.warn_thresholds" + "'",
      };
      if (vErrors === null) {
        vErrors = [err54];
      } else {
        vErrors.push(err54);
      }
      errors++;
    }
    if (data["spend.hard_cap"] === undefined) {
      const err55 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "spend.hard_cap" },
        message: "must have required property '" + "spend.hard_cap" + "'",
      };
      if (vErrors === null) {
        vErrors = [err55];
      } else {
        vErrors.push(err55);
      }
      errors++;
    }
    if (data["session.skills"] === undefined) {
      const err56 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "session.skills" },
        message: "must have required property '" + "session.skills" + "'",
      };
      if (vErrors === null) {
        vErrors = [err56];
      } else {
        vErrors.push(err56);
      }
      errors++;
    }
    if (data["session.tools"] === undefined) {
      const err57 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "session.tools" },
        message: "must have required property '" + "session.tools" + "'",
      };
      if (vErrors === null) {
        vErrors = [err57];
      } else {
        vErrors.push(err57);
      }
      errors++;
    }
    if (data["check_in.triggers"] === undefined) {
      const err58 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "check_in.triggers" },
        message: "must have required property '" + "check_in.triggers" + "'",
      };
      if (vErrors === null) {
        vErrors = [err58];
      } else {
        vErrors.push(err58);
      }
      errors++;
    }
    if (data["human_step.remind_schedule"] === undefined) {
      const err59 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "human_step.remind_schedule" },
        message: "must have required property '" + "human_step.remind_schedule" + "'",
      };
      if (vErrors === null) {
        vErrors = [err59];
      } else {
        vErrors.push(err59);
      }
      errors++;
    }
    if (data["machine.providers.claude.cli_version"] === undefined) {
      const err60 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "machine.providers.claude.cli_version" },
        message: "must have required property '" + "machine.providers.claude.cli_version" + "'",
      };
      if (vErrors === null) {
        vErrors = [err60];
      } else {
        vErrors.push(err60);
      }
      errors++;
    }
    if (data["machine.providers.codex.cli_version"] === undefined) {
      const err61 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "machine.providers.codex.cli_version" },
        message: "must have required property '" + "machine.providers.codex.cli_version" + "'",
      };
      if (vErrors === null) {
        vErrors = [err61];
      } else {
        vErrors.push(err61);
      }
      errors++;
    }
    if (data["machine.providers.agy.cli_version"] === undefined) {
      const err62 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "machine.providers.agy.cli_version" },
        message: "must have required property '" + "machine.providers.agy.cli_version" + "'",
      };
      if (vErrors === null) {
        vErrors = [err62];
      } else {
        vErrors.push(err62);
      }
      errors++;
    }
    if (data["machine.providers.claude.self_test"] === undefined) {
      const err63 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "machine.providers.claude.self_test" },
        message: "must have required property '" + "machine.providers.claude.self_test" + "'",
      };
      if (vErrors === null) {
        vErrors = [err63];
      } else {
        vErrors.push(err63);
      }
      errors++;
    }
    if (data["machine.providers.codex.self_test"] === undefined) {
      const err64 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "machine.providers.codex.self_test" },
        message: "must have required property '" + "machine.providers.codex.self_test" + "'",
      };
      if (vErrors === null) {
        vErrors = [err64];
      } else {
        vErrors.push(err64);
      }
      errors++;
    }
    if (data["machine.providers.agy.self_test"] === undefined) {
      const err65 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "machine.providers.agy.self_test" },
        message: "must have required property '" + "machine.providers.agy.self_test" + "'",
      };
      if (vErrors === null) {
        vErrors = [err65];
      } else {
        vErrors.push(err65);
      }
      errors++;
    }
    if (data["machine.providers.claude"] === undefined) {
      const err66 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "machine.providers.claude" },
        message: "must have required property '" + "machine.providers.claude" + "'",
      };
      if (vErrors === null) {
        vErrors = [err66];
      } else {
        vErrors.push(err66);
      }
      errors++;
    }
    if (data["machine.providers.codex"] === undefined) {
      const err67 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "machine.providers.codex" },
        message: "must have required property '" + "machine.providers.codex" + "'",
      };
      if (vErrors === null) {
        vErrors = [err67];
      } else {
        vErrors.push(err67);
      }
      errors++;
    }
    if (data["machine.providers.agy"] === undefined) {
      const err68 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "machine.providers.agy" },
        message: "must have required property '" + "machine.providers.agy" + "'",
      };
      if (vErrors === null) {
        vErrors = [err68];
      } else {
        vErrors.push(err68);
      }
      errors++;
    }
    if (data["machine.capabilities"] === undefined) {
      const err69 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "machine.capabilities" },
        message: "must have required property '" + "machine.capabilities" + "'",
      };
      if (vErrors === null) {
        vErrors = [err69];
      } else {
        vErrors.push(err69);
      }
      errors++;
    }
    if (data["user.model_profiles.{id}"] === undefined) {
      const err70 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "user.model_profiles.{id}" },
        message: "must have required property '" + "user.model_profiles.{id}" + "'",
      };
      if (vErrors === null) {
        vErrors = [err70];
      } else {
        vErrors.push(err70);
      }
      errors++;
    }
    if (data["project.bindings.{role}"] === undefined) {
      const err71 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "project.bindings.{role}" },
        message: "must have required property '" + "project.bindings.{role}" + "'",
      };
      if (vErrors === null) {
        vErrors = [err71];
      } else {
        vErrors.push(err71);
      }
      errors++;
    }
    if (data["project.bindings.removal_mode"] === undefined) {
      const err72 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "project.bindings.removal_mode" },
        message: "must have required property '" + "project.bindings.removal_mode" + "'",
      };
      if (vErrors === null) {
        vErrors = [err72];
      } else {
        vErrors.push(err72);
      }
      errors++;
    }
    if (data["failover.wait_under"] === undefined) {
      const err73 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "failover.wait_under" },
        message: "must have required property '" + "failover.wait_under" + "'",
      };
      if (vErrors === null) {
        vErrors = [err73];
      } else {
        vErrors.push(err73);
      }
      errors++;
    }
    if (data["failover.on_exhausted"] === undefined) {
      const err74 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "failover.on_exhausted" },
        message: "must have required property '" + "failover.on_exhausted" + "'",
      };
      if (vErrors === null) {
        vErrors = [err74];
      } else {
        vErrors.push(err74);
      }
      errors++;
    }
    if (data["project.placement"] === undefined) {
      const err75 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "project.placement" },
        message: "must have required property '" + "project.placement" + "'",
      };
      if (vErrors === null) {
        vErrors = [err75];
      } else {
        vErrors.push(err75);
      }
      errors++;
    }
    if (data["policy.preset"] === undefined) {
      const err76 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "policy.preset" },
        message: "must have required property '" + "policy.preset" + "'",
      };
      if (vErrors === null) {
        vErrors = [err76];
      } else {
        vErrors.push(err76);
      }
      errors++;
    }
    if (data["policy.hard_deny"] === undefined) {
      const err77 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "policy.hard_deny" },
        message: "must have required property '" + "policy.hard_deny" + "'",
      };
      if (vErrors === null) {
        vErrors = [err77];
      } else {
        vErrors.push(err77);
      }
      errors++;
    }
    if (data["policy.protected_paths"] === undefined) {
      const err78 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "policy.protected_paths" },
        message: "must have required property '" + "policy.protected_paths" + "'",
      };
      if (vErrors === null) {
        vErrors = [err78];
      } else {
        vErrors.push(err78);
      }
      errors++;
    }
    if (data["policy.approval.action_ttl"] === undefined) {
      const err79 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "policy.approval.action_ttl" },
        message: "must have required property '" + "policy.approval.action_ttl" + "'",
      };
      if (vErrors === null) {
        vErrors = [err79];
      } else {
        vErrors.push(err79);
      }
      errors++;
    }
    if (data["policy.cache_max_age"] === undefined) {
      const err80 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "policy.cache_max_age" },
        message: "must have required property '" + "policy.cache_max_age" + "'",
      };
      if (vErrors === null) {
        vErrors = [err80];
      } else {
        vErrors.push(err80);
      }
      errors++;
    }
    if (data["policy.approval.t2_quorum_allowed"] === undefined) {
      const err81 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "policy.approval.t2_quorum_allowed" },
        message: "must have required property '" + "policy.approval.t2_quorum_allowed" + "'",
      };
      if (vErrors === null) {
        vErrors = [err81];
      } else {
        vErrors.push(err81);
      }
      errors++;
    }
    if (data["approvals.approver"] === undefined) {
      const err82 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "approvals.approver" },
        message: "must have required property '" + "approvals.approver" + "'",
      };
      if (vErrors === null) {
        vErrors = [err82];
      } else {
        vErrors.push(err82);
      }
      errors++;
    }
    if (data["approvals.structured_facts_model"] === undefined) {
      const err83 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "approvals.structured_facts_model" },
        message: "must have required property '" + "approvals.structured_facts_model" + "'",
      };
      if (vErrors === null) {
        vErrors = [err83];
      } else {
        vErrors.push(err83);
      }
      errors++;
    }
    if (data["project.ship_gate.policy"] === undefined) {
      const err84 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "project.ship_gate.policy" },
        message: "must have required property '" + "project.ship_gate.policy" + "'",
      };
      if (vErrors === null) {
        vErrors = [err84];
      } else {
        vErrors.push(err84);
      }
      errors++;
    }
    if (data["project.boundary"] === undefined) {
      const err85 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "project.boundary" },
        message: "must have required property '" + "project.boundary" + "'",
      };
      if (vErrors === null) {
        vErrors = [err85];
      } else {
        vErrors.push(err85);
      }
      errors++;
    }
    if (data["project.trust.sources"] === undefined) {
      const err86 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "project.trust.sources" },
        message: "must have required property '" + "project.trust.sources" + "'",
      };
      if (vErrors === null) {
        vErrors = [err86];
      } else {
        vErrors.push(err86);
      }
      errors++;
    }
    if (data["taint.pinned_dependencies"] === undefined) {
      const err87 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "taint.pinned_dependencies" },
        message: "must have required property '" + "taint.pinned_dependencies" + "'",
      };
      if (vErrors === null) {
        vErrors = [err87];
      } else {
        vErrors.push(err87);
      }
      errors++;
    }
    if (data["ci.tainted_mode"] === undefined) {
      const err88 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "ci.tainted_mode" },
        message: "must have required property '" + "ci.tainted_mode" + "'",
      };
      if (vErrors === null) {
        vErrors = [err88];
      } else {
        vErrors.push(err88);
      }
      errors++;
    }
    if (data["project.ci.runners"] === undefined) {
      const err89 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "project.ci.runners" },
        message: "must have required property '" + "project.ci.runners" + "'",
      };
      if (vErrors === null) {
        vErrors = [err89];
      } else {
        vErrors.push(err89);
      }
      errors++;
    }
    if (data["research.sensitive_web"] === undefined) {
      const err90 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "research.sensitive_web" },
        message: "must have required property '" + "research.sensitive_web" + "'",
      };
      if (vErrors === null) {
        vErrors = [err90];
      } else {
        vErrors.push(err90);
      }
      errors++;
    }
    if (data["research.release.max_bytes"] === undefined) {
      const err91 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "research.release.max_bytes" },
        message: "must have required property '" + "research.release.max_bytes" + "'",
      };
      if (vErrors === null) {
        vErrors = [err91];
      } else {
        vErrors.push(err91);
      }
      errors++;
    }
    if (data["research.trusted_origins"] === undefined) {
      const err92 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "research.trusted_origins" },
        message: "must have required property '" + "research.trusted_origins" + "'",
      };
      if (vErrors === null) {
        vErrors = [err92];
      } else {
        vErrors.push(err92);
      }
      errors++;
    }
    if (data["policy.research.mode"] === undefined) {
      const err93 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "policy.research.mode" },
        message: "must have required property '" + "policy.research.mode" + "'",
      };
      if (vErrors === null) {
        vErrors = [err93];
      } else {
        vErrors.push(err93);
      }
      errors++;
    }
    if (data["secrets.on_detect"] === undefined) {
      const err94 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "secrets.on_detect" },
        message: "must have required property '" + "secrets.on_detect" + "'",
      };
      if (vErrors === null) {
        vErrors = [err94];
      } else {
        vErrors.push(err94);
      }
      errors++;
    }
    if (data["project.knowledge.shared_scopes"] === undefined) {
      const err95 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "project.knowledge.shared_scopes" },
        message: "must have required property '" + "project.knowledge.shared_scopes" + "'",
      };
      if (vErrors === null) {
        vErrors = [err95];
      } else {
        vErrors.push(err95);
      }
      errors++;
    }
    if (data["temporal.namespace_mode"] === undefined) {
      const err96 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "temporal.namespace_mode" },
        message: "must have required property '" + "temporal.namespace_mode" + "'",
      };
      if (vErrors === null) {
        vErrors = [err96];
      } else {
        vErrors.push(err96);
      }
      errors++;
    }
    if (data["evidence.commit_timeout"] === undefined) {
      const err97 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "evidence.commit_timeout" },
        message: "must have required property '" + "evidence.commit_timeout" + "'",
      };
      if (vErrors === null) {
        vErrors = [err97];
      } else {
        vErrors.push(err97);
      }
      errors++;
    }
    if (data["evidence.journal.max_bytes"] === undefined) {
      const err98 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "evidence.journal.max_bytes" },
        message: "must have required property '" + "evidence.journal.max_bytes" + "'",
      };
      if (vErrors === null) {
        vErrors = [err98];
      } else {
        vErrors.push(err98);
      }
      errors++;
    }
    if (data["evidence.journal.ingest_interval"] === undefined) {
      const err99 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "evidence.journal.ingest_interval" },
        message: "must have required property '" + "evidence.journal.ingest_interval" + "'",
      };
      if (vErrors === null) {
        vErrors = [err99];
      } else {
        vErrors.push(err99);
      }
      errors++;
    }
    if (data["reconcile.interval"] === undefined) {
      const err100 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "reconcile.interval" },
        message: "must have required property '" + "reconcile.interval" + "'",
      };
      if (vErrors === null) {
        vErrors = [err100];
      } else {
        vErrors.push(err100);
      }
      errors++;
    }
    if (data["recovery.boot_deadline"] === undefined) {
      const err101 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "recovery.boot_deadline" },
        message: "must have required property '" + "recovery.boot_deadline" + "'",
      };
      if (vErrors === null) {
        vErrors = [err101];
      } else {
        vErrors.push(err101);
      }
      errors++;
    }
    if (data["outbox.relay_interval"] === undefined) {
      const err102 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "outbox.relay_interval" },
        message: "must have required property '" + "outbox.relay_interval" + "'",
      };
      if (vErrors === null) {
        vErrors = [err102];
      } else {
        vErrors.push(err102);
      }
      errors++;
    }
    if (data["outbox.stale_after"] === undefined) {
      const err103 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "outbox.stale_after" },
        message: "must have required property '" + "outbox.stale_after" + "'",
      };
      if (vErrors === null) {
        vErrors = [err103];
      } else {
        vErrors.push(err103);
      }
      errors++;
    }
    if (data["outbox.retention"] === undefined) {
      const err104 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "outbox.retention" },
        message: "must have required property '" + "outbox.retention" + "'",
      };
      if (vErrors === null) {
        vErrors = [err104];
      } else {
        vErrors.push(err104);
      }
      errors++;
    }
    if (data["retention.transcripts"] === undefined) {
      const err105 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "retention.transcripts" },
        message: "must have required property '" + "retention.transcripts" + "'",
      };
      if (vErrors === null) {
        vErrors = [err105];
      } else {
        vErrors.push(err105);
      }
      errors++;
    }
    if (data["retention.summaries"] === undefined) {
      const err106 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "retention.summaries" },
        message: "must have required property '" + "retention.summaries" + "'",
      };
      if (vErrors === null) {
        vErrors = [err106];
      } else {
        vErrors.push(err106);
      }
      errors++;
    }
    if (data["observability.capture_content"] === undefined) {
      const err107 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "observability.capture_content" },
        message: "must have required property '" + "observability.capture_content" + "'",
      };
      if (vErrors === null) {
        vErrors = [err107];
      } else {
        vErrors.push(err107);
      }
      errors++;
    }
    if (data["observability.trace_retention"] === undefined) {
      const err108 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "observability.trace_retention" },
        message: "must have required property '" + "observability.trace_retention" + "'",
      };
      if (vErrors === null) {
        vErrors = [err108];
      } else {
        vErrors.push(err108);
      }
      errors++;
    }
    if (data["usage.quota.stale_after"] === undefined) {
      const err109 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "usage.quota.stale_after" },
        message: "must have required property '" + "usage.quota.stale_after" + "'",
      };
      if (vErrors === null) {
        vErrors = [err109];
      } else {
        vErrors.push(err109);
      }
      errors++;
    }
    if (data["ledger.chain"] === undefined) {
      const err110 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "ledger.chain" },
        message: "must have required property '" + "ledger.chain" + "'",
      };
      if (vErrors === null) {
        vErrors = [err110];
      } else {
        vErrors.push(err110);
      }
      errors++;
    }
    if (data["artifacts.root"] === undefined) {
      const err111 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "artifacts.root" },
        message: "must have required property '" + "artifacts.root" + "'",
      };
      if (vErrors === null) {
        vErrors = [err111];
      } else {
        vErrors.push(err111);
      }
      errors++;
    }
    if (data["project.configuration"] === undefined) {
      const err112 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "project.configuration" },
        message: "must have required property '" + "project.configuration" + "'",
      };
      if (vErrors === null) {
        vErrors = [err112];
      } else {
        vErrors.push(err112);
      }
      errors++;
    }
    if (data["decide.local.endpoint"] === undefined) {
      const err113 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "decide.local.endpoint" },
        message: "must have required property '" + "decide.local.endpoint" + "'",
      };
      if (vErrors === null) {
        vErrors = [err113];
      } else {
        vErrors.push(err113);
      }
      errors++;
    }
    if (data["decide.local.model"] === undefined) {
      const err114 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "decide.local.model" },
        message: "must have required property '" + "decide.local.model" + "'",
      };
      if (vErrors === null) {
        vErrors = [err114];
      } else {
        vErrors.push(err114);
      }
      errors++;
    }
    if (data["decide.chains.{kind}"] === undefined) {
      const err115 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "decide.chains.{kind}" },
        message: "must have required property '" + "decide.chains.{kind}" + "'",
      };
      if (vErrors === null) {
        vErrors = [err115];
      } else {
        vErrors.push(err115);
      }
      errors++;
    }
    if (data["decide.thresholds.{kind}"] === undefined) {
      const err116 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "decide.thresholds.{kind}" },
        message: "must have required property '" + "decide.thresholds.{kind}" + "'",
      };
      if (vErrors === null) {
        vErrors = [err116];
      } else {
        vErrors.push(err116);
      }
      errors++;
    }
    if (data["decide.ship_gate.quorum_voters"] === undefined) {
      const err117 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "decide.ship_gate.quorum_voters" },
        message: "must have required property '" + "decide.ship_gate.quorum_voters" + "'",
      };
      if (vErrors === null) {
        vErrors = [err117];
      } else {
        vErrors.push(err117);
      }
      errors++;
    }
    if (data["auth.allow_token_in_sandbox.claude"] === undefined) {
      const err118 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "auth.allow_token_in_sandbox.claude" },
        message: "must have required property '" + "auth.allow_token_in_sandbox.claude" + "'",
      };
      if (vErrors === null) {
        vErrors = [err118];
      } else {
        vErrors.push(err118);
      }
      errors++;
    }
    if (data["auth.allow_token_in_sandbox.codex"] === undefined) {
      const err119 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "auth.allow_token_in_sandbox.codex" },
        message: "must have required property '" + "auth.allow_token_in_sandbox.codex" + "'",
      };
      if (vErrors === null) {
        vErrors = [err119];
      } else {
        vErrors.push(err119);
      }
      errors++;
    }
    if (data["auth.allow_token_in_sandbox.agy"] === undefined) {
      const err120 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "auth.allow_token_in_sandbox.agy" },
        message: "must have required property '" + "auth.allow_token_in_sandbox.agy" + "'",
      };
      if (vErrors === null) {
        vErrors = [err120];
      } else {
        vErrors.push(err120);
      }
      errors++;
    }
    if (data["decide.hosted.enabled"] === undefined) {
      const err121 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "decide.hosted.enabled" },
        message: "must have required property '" + "decide.hosted.enabled" + "'",
      };
      if (vErrors === null) {
        vErrors = [err121];
      } else {
        vErrors.push(err121);
      }
      errors++;
    }
    if (data["policy.widen.{ruleId}"] === undefined) {
      const err122 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "policy.widen.{ruleId}" },
        message: "must have required property '" + "policy.widen.{ruleId}" + "'",
      };
      if (vErrors === null) {
        vErrors = [err122];
      } else {
        vErrors.push(err122);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!func24.call(schema117.properties, key0)) {
        const err123 = {
          instancePath,
          schemaPath: "#/additionalProperties",
          keyword: "additionalProperties",
          params: { additionalProperty: key0 },
          message: "must NOT have additional properties",
        };
        if (vErrors === null) {
          vErrors = [err123];
        } else {
          vErrors.push(err123);
        }
        errors++;
      }
    }
    if (data["project.skills.follow"] !== undefined) {
      if (
        !validate33(data["project.skills.follow"], {
          instancePath: instancePath + "/project.skills.follow",
          parentData: data,
          parentDataProperty: "project.skills.follow",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["project.skills.source"] !== undefined) {
      if (
        !validate33(data["project.skills.source"], {
          instancePath: instancePath + "/project.skills.source",
          parentData: data,
          parentDataProperty: "project.skills.source",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["runtime.resolve_at"] !== undefined) {
      if (
        !validate33(data["runtime.resolve_at"], {
          instancePath: instancePath + "/runtime.resolve_at",
          parentData: data,
          parentDataProperty: "runtime.resolve_at",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["project.work_types.{id}.pack_version"] !== undefined) {
      let data3 = data["project.work_types.{id}.pack_version"];
      if (data3 && typeof data3 == "object" && !Array.isArray(data3)) {
        for (const key1 in data3) {
          if (!pattern77.test(key1)) {
            const err124 = {
              instancePath: instancePath + "/project.work_types.{id}.pack_version",
              schemaPath: "#/properties/project.work_types.%7Bid%7D.pack_version/additionalProperties",
              keyword: "additionalProperties",
              params: { additionalProperty: key1 },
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
        for (const key2 in data3) {
          if (pattern77.test(key2)) {
            if (
              !validate33(data3[key2], {
                instancePath:
                  instancePath +
                  "/project.work_types.{id}.pack_version/" +
                  key2.replace(/~/g, "~0").replace(/\//g, "~1"),
                parentData: data3,
                parentDataProperty: key2,
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
              errors = vErrors.length;
            }
          }
        }
      } else {
        const err125 = {
          instancePath: instancePath + "/project.work_types.{id}.pack_version",
          schemaPath: "#/properties/project.work_types.%7Bid%7D.pack_version/type",
          keyword: "type",
          params: { type: "object" },
          message: "must be object",
        };
        if (vErrors === null) {
          vErrors = [err125];
        } else {
          vErrors.push(err125);
        }
        errors++;
      }
    }
    if (data["pack.work_type.{id}.migrate_in_flight"] !== undefined) {
      let data5 = data["pack.work_type.{id}.migrate_in_flight"];
      if (data5 && typeof data5 == "object" && !Array.isArray(data5)) {
        for (const key3 in data5) {
          if (!pattern77.test(key3)) {
            const err126 = {
              instancePath: instancePath + "/pack.work_type.{id}.migrate_in_flight",
              schemaPath: "#/properties/pack.work_type.%7Bid%7D.migrate_in_flight/additionalProperties",
              keyword: "additionalProperties",
              params: { additionalProperty: key3 },
              message: "must NOT have additional properties",
            };
            if (vErrors === null) {
              vErrors = [err126];
            } else {
              vErrors.push(err126);
            }
            errors++;
          }
        }
        for (const key4 in data5) {
          if (pattern77.test(key4)) {
            if (
              !validate33(data5[key4], {
                instancePath:
                  instancePath +
                  "/pack.work_type.{id}.migrate_in_flight/" +
                  key4.replace(/~/g, "~0").replace(/\//g, "~1"),
                parentData: data5,
                parentDataProperty: key4,
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
              errors = vErrors.length;
            }
          }
        }
      } else {
        const err127 = {
          instancePath: instancePath + "/pack.work_type.{id}.migrate_in_flight",
          schemaPath: "#/properties/pack.work_type.%7Bid%7D.migrate_in_flight/type",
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
    if (data["promotion.strategy.{kind}"] !== undefined) {
      let data7 = data["promotion.strategy.{kind}"];
      if (data7 && typeof data7 == "object" && !Array.isArray(data7)) {
        for (const key5 in data7) {
          if (!pattern77.test(key5)) {
            const err128 = {
              instancePath: instancePath + "/promotion.strategy.{kind}",
              schemaPath: "#/properties/promotion.strategy.%7Bkind%7D/additionalProperties",
              keyword: "additionalProperties",
              params: { additionalProperty: key5 },
              message: "must NOT have additional properties",
            };
            if (vErrors === null) {
              vErrors = [err128];
            } else {
              vErrors.push(err128);
            }
            errors++;
          }
        }
        for (const key6 in data7) {
          if (pattern77.test(key6)) {
            if (
              !validate33(data7[key6], {
                instancePath:
                  instancePath + "/promotion.strategy.{kind}/" + key6.replace(/~/g, "~0").replace(/\//g, "~1"),
                parentData: data7,
                parentDataProperty: key6,
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
              errors = vErrors.length;
            }
          }
        }
      } else {
        const err129 = {
          instancePath: instancePath + "/promotion.strategy.{kind}",
          schemaPath: "#/properties/promotion.strategy.%7Bkind%7D/type",
          keyword: "type",
          params: { type: "object" },
          message: "must be object",
        };
        if (vErrors === null) {
          vErrors = [err129];
        } else {
          vErrors.push(err129);
        }
        errors++;
      }
    }
    if (data["machine.release.channel"] !== undefined) {
      if (
        !validate33(data["machine.release.channel"], {
          instancePath: instancePath + "/machine.release.channel",
          parentData: data,
          parentDataProperty: "machine.release.channel",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["project.release.allow_canary"] !== undefined) {
      if (
        !validate33(data["project.release.allow_canary"], {
          instancePath: instancePath + "/project.release.allow_canary",
          parentData: data,
          parentDataProperty: "project.release.allow_canary",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["user.release.canary_scope"] !== undefined) {
      if (
        !validate33(data["user.release.canary_scope"], {
          instancePath: instancePath + "/user.release.canary_scope",
          parentData: data,
          parentDataProperty: "user.release.canary_scope",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["user.release.promote_after"] !== undefined) {
      if (
        !validate33(data["user.release.promote_after"], {
          instancePath: instancePath + "/user.release.promote_after",
          parentData: data,
          parentDataProperty: "user.release.promote_after",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["user.release.rollback_on"] !== undefined) {
      if (
        !validate33(data["user.release.rollback_on"], {
          instancePath: instancePath + "/user.release.rollback_on",
          parentData: data,
          parentDataProperty: "user.release.rollback_on",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["user.release.auto_rollback"] !== undefined) {
      if (
        !validate33(data["user.release.auto_rollback"], {
          instancePath: instancePath + "/user.release.auto_rollback",
          parentData: data,
          parentDataProperty: "user.release.auto_rollback",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["user.release.max_live_builds"] !== undefined) {
      if (
        !validate33(data["user.release.max_live_builds"], {
          instancePath: instancePath + "/user.release.max_live_builds",
          parentData: data,
          parentDataProperty: "user.release.max_live_builds",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["user.evals.schedule"] !== undefined) {
      if (
        !validate33(data["user.evals.schedule"], {
          instancePath: instancePath + "/user.evals.schedule",
          parentData: data,
          parentDataProperty: "user.evals.schedule",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["providers.cli_update_cadence"] !== undefined) {
      if (
        !validate33(data["providers.cli_update_cadence"], {
          instancePath: instancePath + "/providers.cli_update_cadence",
          parentData: data,
          parentDataProperty: "providers.cli_update_cadence",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["contracts.supported_majors"] !== undefined) {
      if (
        !validate33(data["contracts.supported_majors"], {
          instancePath: instancePath + "/contracts.supported_majors",
          parentData: data,
          parentDataProperty: "contracts.supported_majors",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["machine.parallelism.max_sessions"] !== undefined) {
      if (
        !validate33(data["machine.parallelism.max_sessions"], {
          instancePath: instancePath + "/machine.parallelism.max_sessions",
          parentData: data,
          parentDataProperty: "machine.parallelism.max_sessions",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["machine.parallelism.provider.claude"] !== undefined) {
      if (
        !validate33(data["machine.parallelism.provider.claude"], {
          instancePath: instancePath + "/machine.parallelism.provider.claude",
          parentData: data,
          parentDataProperty: "machine.parallelism.provider.claude",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["machine.parallelism.provider.codex"] !== undefined) {
      if (
        !validate33(data["machine.parallelism.provider.codex"], {
          instancePath: instancePath + "/machine.parallelism.provider.codex",
          parentData: data,
          parentDataProperty: "machine.parallelism.provider.codex",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["machine.parallelism.provider.agy"] !== undefined) {
      if (
        !validate33(data["machine.parallelism.provider.agy"], {
          instancePath: instancePath + "/machine.parallelism.provider.agy",
          parentData: data,
          parentDataProperty: "machine.parallelism.provider.agy",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["machine.concurrency.communicator_reserve"] !== undefined) {
      if (
        !validate33(data["machine.concurrency.communicator_reserve"], {
          instancePath: instancePath + "/machine.concurrency.communicator_reserve",
          parentData: data,
          parentDataProperty: "machine.concurrency.communicator_reserve",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["user.parallelism.global_max"] !== undefined) {
      if (
        !validate33(data["user.parallelism.global_max"], {
          instancePath: instancePath + "/user.parallelism.global_max",
          parentData: data,
          parentDataProperty: "user.parallelism.global_max",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["project.parallelism.max_sessions"] !== undefined) {
      if (
        !validate33(data["project.parallelism.max_sessions"], {
          instancePath: instancePath + "/project.parallelism.max_sessions",
          parentData: data,
          parentDataProperty: "project.parallelism.max_sessions",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["project.parallelism.per_item"] !== undefined) {
      if (
        !validate33(data["project.parallelism.per_item"], {
          instancePath: instancePath + "/project.parallelism.per_item",
          parentData: data,
          parentDataProperty: "project.parallelism.per_item",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["leases.max_wait_hold"] !== undefined) {
      if (
        !validate33(data["leases.max_wait_hold"], {
          instancePath: instancePath + "/leases.max_wait_hold",
          parentData: data,
          parentDataProperty: "leases.max_wait_hold",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["items.max_lineage_depth"] !== undefined) {
      if (
        !validate33(data["items.max_lineage_depth"], {
          instancePath: instancePath + "/items.max_lineage_depth",
          parentData: data,
          parentDataProperty: "items.max_lineage_depth",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["work_type.{id}.loop_caps.{edge}"] !== undefined) {
      let data29 = data["work_type.{id}.loop_caps.{edge}"];
      if (data29 && typeof data29 == "object" && !Array.isArray(data29)) {
        for (const key7 in data29) {
          if (!pattern83.test(key7)) {
            const err130 = {
              instancePath: instancePath + "/work_type.{id}.loop_caps.{edge}",
              schemaPath: "#/properties/work_type.%7Bid%7D.loop_caps.%7Bedge%7D/additionalProperties",
              keyword: "additionalProperties",
              params: { additionalProperty: key7 },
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
        for (const key8 in data29) {
          if (pattern83.test(key8)) {
            if (
              !validate33(data29[key8], {
                instancePath:
                  instancePath + "/work_type.{id}.loop_caps.{edge}/" + key8.replace(/~/g, "~0").replace(/\//g, "~1"),
                parentData: data29,
                parentDataProperty: key8,
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
              errors = vErrors.length;
            }
          }
        }
      } else {
        const err131 = {
          instancePath: instancePath + "/work_type.{id}.loop_caps.{edge}",
          schemaPath: "#/properties/work_type.%7Bid%7D.loop_caps.%7Bedge%7D/type",
          keyword: "type",
          params: { type: "object" },
          message: "must be object",
        };
        if (vErrors === null) {
          vErrors = [err131];
        } else {
          vErrors.push(err131);
        }
        errors++;
      }
    }
    if (data["limits.max_transitions"] !== undefined) {
      if (
        !validate33(data["limits.max_transitions"], {
          instancePath: instancePath + "/limits.max_transitions",
          parentData: data,
          parentDataProperty: "limits.max_transitions",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["poc.box_action"] !== undefined) {
      if (
        !validate33(data["poc.box_action"], {
          instancePath: instancePath + "/poc.box_action",
          parentData: data,
          parentDataProperty: "poc.box_action",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["poc.time_box"] !== undefined) {
      if (
        !validate33(data["poc.time_box"], {
          instancePath: instancePath + "/poc.time_box",
          parentData: data,
          parentDataProperty: "poc.time_box",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["bug.needs_info.auto_close_after"] !== undefined) {
      if (
        !validate33(data["bug.needs_info.auto_close_after"], {
          instancePath: instancePath + "/bug.needs_info.auto_close_after",
          parentData: data,
          parentDataProperty: "bug.needs_info.auto_close_after",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["intake.self_improvement.enabled"] !== undefined) {
      if (
        !validate33(data["intake.self_improvement.enabled"], {
          instancePath: instancePath + "/intake.self_improvement.enabled",
          parentData: data,
          parentDataProperty: "intake.self_improvement.enabled",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["project.intake.untrusted_comments"] !== undefined) {
      if (
        !validate33(data["project.intake.untrusted_comments"], {
          instancePath: instancePath + "/project.intake.untrusted_comments",
          parentData: data,
          parentDataProperty: "project.intake.untrusted_comments",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["project.missing_credential.route"] !== undefined) {
      if (
        !validate33(data["project.missing_credential.route"], {
          instancePath: instancePath + "/project.missing_credential.route",
          parentData: data,
          parentDataProperty: "project.missing_credential.route",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["project.release.on_partial"] !== undefined) {
      if (
        !validate33(data["project.release.on_partial"], {
          instancePath: instancePath + "/project.release.on_partial",
          parentData: data,
          parentDataProperty: "project.release.on_partial",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["project.incident.auto_rollback"] !== undefined) {
      if (
        !validate33(data["project.incident.auto_rollback"], {
          instancePath: instancePath + "/project.incident.auto_rollback",
          parentData: data,
          parentDataProperty: "project.incident.auto_rollback",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["run.turns_per_history"] !== undefined) {
      if (
        !validate33(data["run.turns_per_history"], {
          instancePath: instancePath + "/run.turns_per_history",
          parentData: data,
          parentDataProperty: "run.turns_per_history",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["run.idle_sandbox_ttl"] !== undefined) {
      if (
        !validate33(data["run.idle_sandbox_ttl"], {
          instancePath: instancePath + "/run.idle_sandbox_ttl",
          parentData: data,
          parentDataProperty: "run.idle_sandbox_ttl",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["run.max_recoveries"] !== undefined) {
      if (
        !validate33(data["run.max_recoveries"], {
          instancePath: instancePath + "/run.max_recoveries",
          parentData: data,
          parentDataProperty: "run.max_recoveries",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["run.on_backbone_unavailable"] !== undefined) {
      if (
        !validate33(data["run.on_backbone_unavailable"], {
          instancePath: instancePath + "/run.on_backbone_unavailable",
          parentData: data,
          parentDataProperty: "run.on_backbone_unavailable",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["item.history_soft_limit"] !== undefined) {
      if (
        !validate33(data["item.history_soft_limit"], {
          instancePath: instancePath + "/item.history_soft_limit",
          parentData: data,
          parentDataProperty: "item.history_soft_limit",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["pack.runs.resume_policy"] !== undefined) {
      if (
        !validate33(data["pack.runs.resume_policy"], {
          instancePath: instancePath + "/pack.runs.resume_policy",
          parentData: data,
          parentDataProperty: "pack.runs.resume_policy",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["channel.delivery"] !== undefined) {
      if (
        !validate33(data["channel.delivery"], {
          instancePath: instancePath + "/channel.delivery",
          parentData: data,
          parentDataProperty: "channel.delivery",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data.redirect_on_dead_addressee !== undefined) {
      if (
        !validate33(data.redirect_on_dead_addressee, {
          instancePath: instancePath + "/redirect_on_dead_addressee",
          parentData: data,
          parentDataProperty: "redirect_on_dead_addressee",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["channel.ask_deadline"] !== undefined) {
      if (
        !validate33(data["channel.ask_deadline"], {
          instancePath: instancePath + "/channel.ask_deadline",
          parentData: data,
          parentDataProperty: "channel.ask_deadline",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["channel.spawn_on_ask"] !== undefined) {
      if (
        !validate33(data["channel.spawn_on_ask"], {
          instancePath: instancePath + "/channel.spawn_on_ask",
          parentData: data,
          parentDataProperty: "channel.spawn_on_ask",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["project.channel.steer_from_roles"] !== undefined) {
      if (
        !validate33(data["project.channel.steer_from_roles"], {
          instancePath: instancePath + "/project.channel.steer_from_roles",
          parentData: data,
          parentDataProperty: "project.channel.steer_from_roles",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["project.steer.verify"] !== undefined) {
      if (
        !validate33(data["project.steer.verify"], {
          instancePath: instancePath + "/project.steer.verify",
          parentData: data,
          parentDataProperty: "project.steer.verify",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["project.steer.on_violation"] !== undefined) {
      if (
        !validate33(data["project.steer.on_violation"], {
          instancePath: instancePath + "/project.steer.on_violation",
          parentData: data,
          parentDataProperty: "project.steer.on_violation",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["user.attach.default_mode"] !== undefined) {
      if (
        !validate33(data["user.attach.default_mode"], {
          instancePath: instancePath + "/user.attach.default_mode",
          parentData: data,
          parentDataProperty: "user.attach.default_mode",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["project.attach.interactive_allowed"] !== undefined) {
      if (
        !validate33(data["project.attach.interactive_allowed"], {
          instancePath: instancePath + "/project.attach.interactive_allowed",
          parentData: data,
          parentDataProperty: "project.attach.interactive_allowed",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["machine.attach.transport"] !== undefined) {
      if (
        !validate33(data["machine.attach.transport"], {
          instancePath: instancePath + "/machine.attach.transport",
          parentData: data,
          parentDataProperty: "machine.attach.transport",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["user.communication.steer_confirm"] !== undefined) {
      if (
        !validate33(data["user.communication.steer_confirm"], {
          instancePath: instancePath + "/user.communication.steer_confirm",
          parentData: data,
          parentDataProperty: "user.communication.steer_confirm",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["communicator.live_checkin"] !== undefined) {
      if (
        !validate33(data["communicator.live_checkin"], {
          instancePath: instancePath + "/communicator.live_checkin",
          parentData: data,
          parentDataProperty: "communicator.live_checkin",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["spend.warn_thresholds"] !== undefined) {
      if (
        !validate33(data["spend.warn_thresholds"], {
          instancePath: instancePath + "/spend.warn_thresholds",
          parentData: data,
          parentDataProperty: "spend.warn_thresholds",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["spend.hard_cap"] !== undefined) {
      if (
        !validate33(data["spend.hard_cap"], {
          instancePath: instancePath + "/spend.hard_cap",
          parentData: data,
          parentDataProperty: "spend.hard_cap",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["session.skills"] !== undefined) {
      if (
        !validate33(data["session.skills"], {
          instancePath: instancePath + "/session.skills",
          parentData: data,
          parentDataProperty: "session.skills",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["session.tools"] !== undefined) {
      if (
        !validate33(data["session.tools"], {
          instancePath: instancePath + "/session.tools",
          parentData: data,
          parentDataProperty: "session.tools",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["check_in.triggers"] !== undefined) {
      if (
        !validate33(data["check_in.triggers"], {
          instancePath: instancePath + "/check_in.triggers",
          parentData: data,
          parentDataProperty: "check_in.triggers",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["human_step.remind_schedule"] !== undefined) {
      if (
        !validate33(data["human_step.remind_schedule"], {
          instancePath: instancePath + "/human_step.remind_schedule",
          parentData: data,
          parentDataProperty: "human_step.remind_schedule",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["machine.providers.claude.cli_version"] !== undefined) {
      if (
        !validate33(data["machine.providers.claude.cli_version"], {
          instancePath: instancePath + "/machine.providers.claude.cli_version",
          parentData: data,
          parentDataProperty: "machine.providers.claude.cli_version",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["machine.providers.codex.cli_version"] !== undefined) {
      if (
        !validate33(data["machine.providers.codex.cli_version"], {
          instancePath: instancePath + "/machine.providers.codex.cli_version",
          parentData: data,
          parentDataProperty: "machine.providers.codex.cli_version",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["machine.providers.agy.cli_version"] !== undefined) {
      if (
        !validate33(data["machine.providers.agy.cli_version"], {
          instancePath: instancePath + "/machine.providers.agy.cli_version",
          parentData: data,
          parentDataProperty: "machine.providers.agy.cli_version",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["machine.providers.claude.self_test"] !== undefined) {
      if (
        !validate33(data["machine.providers.claude.self_test"], {
          instancePath: instancePath + "/machine.providers.claude.self_test",
          parentData: data,
          parentDataProperty: "machine.providers.claude.self_test",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["machine.providers.codex.self_test"] !== undefined) {
      if (
        !validate33(data["machine.providers.codex.self_test"], {
          instancePath: instancePath + "/machine.providers.codex.self_test",
          parentData: data,
          parentDataProperty: "machine.providers.codex.self_test",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["machine.providers.agy.self_test"] !== undefined) {
      if (
        !validate33(data["machine.providers.agy.self_test"], {
          instancePath: instancePath + "/machine.providers.agy.self_test",
          parentData: data,
          parentDataProperty: "machine.providers.agy.self_test",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["machine.providers.claude"] !== undefined) {
      if (
        !validate33(data["machine.providers.claude"], {
          instancePath: instancePath + "/machine.providers.claude",
          parentData: data,
          parentDataProperty: "machine.providers.claude",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["machine.providers.codex"] !== undefined) {
      if (
        !validate33(data["machine.providers.codex"], {
          instancePath: instancePath + "/machine.providers.codex",
          parentData: data,
          parentDataProperty: "machine.providers.codex",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["machine.providers.agy"] !== undefined) {
      if (
        !validate33(data["machine.providers.agy"], {
          instancePath: instancePath + "/machine.providers.agy",
          parentData: data,
          parentDataProperty: "machine.providers.agy",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["machine.capabilities"] !== undefined) {
      if (
        !validate33(data["machine.capabilities"], {
          instancePath: instancePath + "/machine.capabilities",
          parentData: data,
          parentDataProperty: "machine.capabilities",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["user.model_profiles.{id}"] !== undefined) {
      let data74 = data["user.model_profiles.{id}"];
      if (data74 && typeof data74 == "object" && !Array.isArray(data74)) {
        for (const key9 in data74) {
          if (!pattern77.test(key9)) {
            const err132 = {
              instancePath: instancePath + "/user.model_profiles.{id}",
              schemaPath: "#/properties/user.model_profiles.%7Bid%7D/additionalProperties",
              keyword: "additionalProperties",
              params: { additionalProperty: key9 },
              message: "must NOT have additional properties",
            };
            if (vErrors === null) {
              vErrors = [err132];
            } else {
              vErrors.push(err132);
            }
            errors++;
          }
        }
        for (const key10 in data74) {
          if (pattern77.test(key10)) {
            if (
              !validate33(data74[key10], {
                instancePath:
                  instancePath + "/user.model_profiles.{id}/" + key10.replace(/~/g, "~0").replace(/\//g, "~1"),
                parentData: data74,
                parentDataProperty: key10,
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
              errors = vErrors.length;
            }
          }
        }
      } else {
        const err133 = {
          instancePath: instancePath + "/user.model_profiles.{id}",
          schemaPath: "#/properties/user.model_profiles.%7Bid%7D/type",
          keyword: "type",
          params: { type: "object" },
          message: "must be object",
        };
        if (vErrors === null) {
          vErrors = [err133];
        } else {
          vErrors.push(err133);
        }
        errors++;
      }
    }
    if (data["project.bindings.{role}"] !== undefined) {
      let data76 = data["project.bindings.{role}"];
      if (data76 && typeof data76 == "object" && !Array.isArray(data76)) {
        for (const key11 in data76) {
          if (!pattern77.test(key11)) {
            const err134 = {
              instancePath: instancePath + "/project.bindings.{role}",
              schemaPath: "#/properties/project.bindings.%7Brole%7D/additionalProperties",
              keyword: "additionalProperties",
              params: { additionalProperty: key11 },
              message: "must NOT have additional properties",
            };
            if (vErrors === null) {
              vErrors = [err134];
            } else {
              vErrors.push(err134);
            }
            errors++;
          }
        }
        for (const key12 in data76) {
          if (pattern77.test(key12)) {
            if (
              !validate33(data76[key12], {
                instancePath:
                  instancePath + "/project.bindings.{role}/" + key12.replace(/~/g, "~0").replace(/\//g, "~1"),
                parentData: data76,
                parentDataProperty: key12,
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
              errors = vErrors.length;
            }
          }
        }
      } else {
        const err135 = {
          instancePath: instancePath + "/project.bindings.{role}",
          schemaPath: "#/properties/project.bindings.%7Brole%7D/type",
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
    }
    if (data["project.bindings.removal_mode"] !== undefined) {
      if (
        !validate33(data["project.bindings.removal_mode"], {
          instancePath: instancePath + "/project.bindings.removal_mode",
          parentData: data,
          parentDataProperty: "project.bindings.removal_mode",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["failover.wait_under"] !== undefined) {
      if (
        !validate33(data["failover.wait_under"], {
          instancePath: instancePath + "/failover.wait_under",
          parentData: data,
          parentDataProperty: "failover.wait_under",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["failover.on_exhausted"] !== undefined) {
      if (
        !validate33(data["failover.on_exhausted"], {
          instancePath: instancePath + "/failover.on_exhausted",
          parentData: data,
          parentDataProperty: "failover.on_exhausted",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["project.placement"] !== undefined) {
      if (
        !validate33(data["project.placement"], {
          instancePath: instancePath + "/project.placement",
          parentData: data,
          parentDataProperty: "project.placement",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["policy.preset"] !== undefined) {
      if (
        !validate33(data["policy.preset"], {
          instancePath: instancePath + "/policy.preset",
          parentData: data,
          parentDataProperty: "policy.preset",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["policy.hard_deny"] !== undefined) {
      if (
        !validate33(data["policy.hard_deny"], {
          instancePath: instancePath + "/policy.hard_deny",
          parentData: data,
          parentDataProperty: "policy.hard_deny",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["policy.protected_paths"] !== undefined) {
      if (
        !validate33(data["policy.protected_paths"], {
          instancePath: instancePath + "/policy.protected_paths",
          parentData: data,
          parentDataProperty: "policy.protected_paths",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["policy.approval.action_ttl"] !== undefined) {
      if (
        !validate33(data["policy.approval.action_ttl"], {
          instancePath: instancePath + "/policy.approval.action_ttl",
          parentData: data,
          parentDataProperty: "policy.approval.action_ttl",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["policy.cache_max_age"] !== undefined) {
      if (
        !validate33(data["policy.cache_max_age"], {
          instancePath: instancePath + "/policy.cache_max_age",
          parentData: data,
          parentDataProperty: "policy.cache_max_age",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["policy.approval.t2_quorum_allowed"] !== undefined) {
      if (
        !validate33(data["policy.approval.t2_quorum_allowed"], {
          instancePath: instancePath + "/policy.approval.t2_quorum_allowed",
          parentData: data,
          parentDataProperty: "policy.approval.t2_quorum_allowed",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["approvals.approver"] !== undefined) {
      if (
        !validate33(data["approvals.approver"], {
          instancePath: instancePath + "/approvals.approver",
          parentData: data,
          parentDataProperty: "approvals.approver",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["approvals.structured_facts_model"] !== undefined) {
      if (
        !validate33(data["approvals.structured_facts_model"], {
          instancePath: instancePath + "/approvals.structured_facts_model",
          parentData: data,
          parentDataProperty: "approvals.structured_facts_model",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["project.ship_gate.policy"] !== undefined) {
      if (
        !validate33(data["project.ship_gate.policy"], {
          instancePath: instancePath + "/project.ship_gate.policy",
          parentData: data,
          parentDataProperty: "project.ship_gate.policy",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["project.boundary"] !== undefined) {
      if (
        !validate33(data["project.boundary"], {
          instancePath: instancePath + "/project.boundary",
          parentData: data,
          parentDataProperty: "project.boundary",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["project.trust.sources"] !== undefined) {
      if (
        !validate33(data["project.trust.sources"], {
          instancePath: instancePath + "/project.trust.sources",
          parentData: data,
          parentDataProperty: "project.trust.sources",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["taint.pinned_dependencies"] !== undefined) {
      if (
        !validate33(data["taint.pinned_dependencies"], {
          instancePath: instancePath + "/taint.pinned_dependencies",
          parentData: data,
          parentDataProperty: "taint.pinned_dependencies",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["ci.tainted_mode"] !== undefined) {
      if (
        !validate33(data["ci.tainted_mode"], {
          instancePath: instancePath + "/ci.tainted_mode",
          parentData: data,
          parentDataProperty: "ci.tainted_mode",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["project.ci.runners"] !== undefined) {
      if (
        !validate33(data["project.ci.runners"], {
          instancePath: instancePath + "/project.ci.runners",
          parentData: data,
          parentDataProperty: "project.ci.runners",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["research.sensitive_web"] !== undefined) {
      if (
        !validate33(data["research.sensitive_web"], {
          instancePath: instancePath + "/research.sensitive_web",
          parentData: data,
          parentDataProperty: "research.sensitive_web",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["research.release.max_bytes"] !== undefined) {
      if (
        !validate33(data["research.release.max_bytes"], {
          instancePath: instancePath + "/research.release.max_bytes",
          parentData: data,
          parentDataProperty: "research.release.max_bytes",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["research.trusted_origins"] !== undefined) {
      if (
        !validate33(data["research.trusted_origins"], {
          instancePath: instancePath + "/research.trusted_origins",
          parentData: data,
          parentDataProperty: "research.trusted_origins",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["policy.research.mode"] !== undefined) {
      if (
        !validate33(data["policy.research.mode"], {
          instancePath: instancePath + "/policy.research.mode",
          parentData: data,
          parentDataProperty: "policy.research.mode",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["secrets.on_detect"] !== undefined) {
      if (
        !validate33(data["secrets.on_detect"], {
          instancePath: instancePath + "/secrets.on_detect",
          parentData: data,
          parentDataProperty: "secrets.on_detect",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["project.knowledge.shared_scopes"] !== undefined) {
      if (
        !validate33(data["project.knowledge.shared_scopes"], {
          instancePath: instancePath + "/project.knowledge.shared_scopes",
          parentData: data,
          parentDataProperty: "project.knowledge.shared_scopes",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["temporal.namespace_mode"] !== undefined) {
      if (
        !validate33(data["temporal.namespace_mode"], {
          instancePath: instancePath + "/temporal.namespace_mode",
          parentData: data,
          parentDataProperty: "temporal.namespace_mode",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["evidence.commit_timeout"] !== undefined) {
      if (
        !validate33(data["evidence.commit_timeout"], {
          instancePath: instancePath + "/evidence.commit_timeout",
          parentData: data,
          parentDataProperty: "evidence.commit_timeout",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["evidence.journal.max_bytes"] !== undefined) {
      if (
        !validate33(data["evidence.journal.max_bytes"], {
          instancePath: instancePath + "/evidence.journal.max_bytes",
          parentData: data,
          parentDataProperty: "evidence.journal.max_bytes",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["evidence.journal.ingest_interval"] !== undefined) {
      if (
        !validate33(data["evidence.journal.ingest_interval"], {
          instancePath: instancePath + "/evidence.journal.ingest_interval",
          parentData: data,
          parentDataProperty: "evidence.journal.ingest_interval",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["reconcile.interval"] !== undefined) {
      if (
        !validate33(data["reconcile.interval"], {
          instancePath: instancePath + "/reconcile.interval",
          parentData: data,
          parentDataProperty: "reconcile.interval",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["recovery.boot_deadline"] !== undefined) {
      if (
        !validate33(data["recovery.boot_deadline"], {
          instancePath: instancePath + "/recovery.boot_deadline",
          parentData: data,
          parentDataProperty: "recovery.boot_deadline",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["outbox.relay_interval"] !== undefined) {
      if (
        !validate33(data["outbox.relay_interval"], {
          instancePath: instancePath + "/outbox.relay_interval",
          parentData: data,
          parentDataProperty: "outbox.relay_interval",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["outbox.stale_after"] !== undefined) {
      if (
        !validate33(data["outbox.stale_after"], {
          instancePath: instancePath + "/outbox.stale_after",
          parentData: data,
          parentDataProperty: "outbox.stale_after",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["outbox.retention"] !== undefined) {
      if (
        !validate33(data["outbox.retention"], {
          instancePath: instancePath + "/outbox.retention",
          parentData: data,
          parentDataProperty: "outbox.retention",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["retention.transcripts"] !== undefined) {
      if (
        !validate33(data["retention.transcripts"], {
          instancePath: instancePath + "/retention.transcripts",
          parentData: data,
          parentDataProperty: "retention.transcripts",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["retention.summaries"] !== undefined) {
      if (
        !validate33(data["retention.summaries"], {
          instancePath: instancePath + "/retention.summaries",
          parentData: data,
          parentDataProperty: "retention.summaries",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["observability.capture_content"] !== undefined) {
      if (
        !validate33(data["observability.capture_content"], {
          instancePath: instancePath + "/observability.capture_content",
          parentData: data,
          parentDataProperty: "observability.capture_content",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["observability.trace_retention"] !== undefined) {
      if (
        !validate33(data["observability.trace_retention"], {
          instancePath: instancePath + "/observability.trace_retention",
          parentData: data,
          parentDataProperty: "observability.trace_retention",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["usage.quota.stale_after"] !== undefined) {
      if (
        !validate33(data["usage.quota.stale_after"], {
          instancePath: instancePath + "/usage.quota.stale_after",
          parentData: data,
          parentDataProperty: "usage.quota.stale_after",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["ledger.chain"] !== undefined) {
      if (
        !validate33(data["ledger.chain"], {
          instancePath: instancePath + "/ledger.chain",
          parentData: data,
          parentDataProperty: "ledger.chain",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["artifacts.root"] !== undefined) {
      if (
        !validate33(data["artifacts.root"], {
          instancePath: instancePath + "/artifacts.root",
          parentData: data,
          parentDataProperty: "artifacts.root",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["project.configuration"] !== undefined) {
      if (
        !validate33(data["project.configuration"], {
          instancePath: instancePath + "/project.configuration",
          parentData: data,
          parentDataProperty: "project.configuration",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["decide.local.endpoint"] !== undefined) {
      if (
        !validate33(data["decide.local.endpoint"], {
          instancePath: instancePath + "/decide.local.endpoint",
          parentData: data,
          parentDataProperty: "decide.local.endpoint",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["decide.local.model"] !== undefined) {
      if (
        !validate33(data["decide.local.model"], {
          instancePath: instancePath + "/decide.local.model",
          parentData: data,
          parentDataProperty: "decide.local.model",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["decide.chains.{kind}"] !== undefined) {
      let data121 = data["decide.chains.{kind}"];
      if (data121 && typeof data121 == "object" && !Array.isArray(data121)) {
        for (const key13 in data121) {
          if (!pattern77.test(key13)) {
            const err136 = {
              instancePath: instancePath + "/decide.chains.{kind}",
              schemaPath: "#/properties/decide.chains.%7Bkind%7D/additionalProperties",
              keyword: "additionalProperties",
              params: { additionalProperty: key13 },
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
        for (const key14 in data121) {
          if (pattern77.test(key14)) {
            if (
              !validate33(data121[key14], {
                instancePath: instancePath + "/decide.chains.{kind}/" + key14.replace(/~/g, "~0").replace(/\//g, "~1"),
                parentData: data121,
                parentDataProperty: key14,
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
              errors = vErrors.length;
            }
          }
        }
      } else {
        const err137 = {
          instancePath: instancePath + "/decide.chains.{kind}",
          schemaPath: "#/properties/decide.chains.%7Bkind%7D/type",
          keyword: "type",
          params: { type: "object" },
          message: "must be object",
        };
        if (vErrors === null) {
          vErrors = [err137];
        } else {
          vErrors.push(err137);
        }
        errors++;
      }
    }
    if (data["decide.thresholds.{kind}"] !== undefined) {
      let data123 = data["decide.thresholds.{kind}"];
      if (data123 && typeof data123 == "object" && !Array.isArray(data123)) {
        for (const key15 in data123) {
          if (!pattern77.test(key15)) {
            const err138 = {
              instancePath: instancePath + "/decide.thresholds.{kind}",
              schemaPath: "#/properties/decide.thresholds.%7Bkind%7D/additionalProperties",
              keyword: "additionalProperties",
              params: { additionalProperty: key15 },
              message: "must NOT have additional properties",
            };
            if (vErrors === null) {
              vErrors = [err138];
            } else {
              vErrors.push(err138);
            }
            errors++;
          }
        }
        for (const key16 in data123) {
          if (pattern77.test(key16)) {
            if (
              !validate33(data123[key16], {
                instancePath:
                  instancePath + "/decide.thresholds.{kind}/" + key16.replace(/~/g, "~0").replace(/\//g, "~1"),
                parentData: data123,
                parentDataProperty: key16,
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
              errors = vErrors.length;
            }
          }
        }
      } else {
        const err139 = {
          instancePath: instancePath + "/decide.thresholds.{kind}",
          schemaPath: "#/properties/decide.thresholds.%7Bkind%7D/type",
          keyword: "type",
          params: { type: "object" },
          message: "must be object",
        };
        if (vErrors === null) {
          vErrors = [err139];
        } else {
          vErrors.push(err139);
        }
        errors++;
      }
    }
    if (data["decide.ship_gate.quorum_voters"] !== undefined) {
      if (
        !validate33(data["decide.ship_gate.quorum_voters"], {
          instancePath: instancePath + "/decide.ship_gate.quorum_voters",
          parentData: data,
          parentDataProperty: "decide.ship_gate.quorum_voters",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["auth.allow_token_in_sandbox.claude"] !== undefined) {
      if (
        !validate33(data["auth.allow_token_in_sandbox.claude"], {
          instancePath: instancePath + "/auth.allow_token_in_sandbox.claude",
          parentData: data,
          parentDataProperty: "auth.allow_token_in_sandbox.claude",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["auth.allow_token_in_sandbox.codex"] !== undefined) {
      if (
        !validate33(data["auth.allow_token_in_sandbox.codex"], {
          instancePath: instancePath + "/auth.allow_token_in_sandbox.codex",
          parentData: data,
          parentDataProperty: "auth.allow_token_in_sandbox.codex",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["auth.allow_token_in_sandbox.agy"] !== undefined) {
      if (
        !validate33(data["auth.allow_token_in_sandbox.agy"], {
          instancePath: instancePath + "/auth.allow_token_in_sandbox.agy",
          parentData: data,
          parentDataProperty: "auth.allow_token_in_sandbox.agy",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["decide.hosted.enabled"] !== undefined) {
      if (
        !validate33(data["decide.hosted.enabled"], {
          instancePath: instancePath + "/decide.hosted.enabled",
          parentData: data,
          parentDataProperty: "decide.hosted.enabled",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
        errors = vErrors.length;
      }
    }
    if (data["policy.widen.{ruleId}"] !== undefined) {
      let data130 = data["policy.widen.{ruleId}"];
      if (data130 && typeof data130 == "object" && !Array.isArray(data130)) {
        for (const key17 in data130) {
          if (!pattern77.test(key17)) {
            const err140 = {
              instancePath: instancePath + "/policy.widen.{ruleId}",
              schemaPath: "#/properties/policy.widen.%7BruleId%7D/additionalProperties",
              keyword: "additionalProperties",
              params: { additionalProperty: key17 },
              message: "must NOT have additional properties",
            };
            if (vErrors === null) {
              vErrors = [err140];
            } else {
              vErrors.push(err140);
            }
            errors++;
          }
        }
        for (const key18 in data130) {
          if (pattern77.test(key18)) {
            if (
              !validate33(data130[key18], {
                instancePath: instancePath + "/policy.widen.{ruleId}/" + key18.replace(/~/g, "~0").replace(/\//g, "~1"),
                parentData: data130,
                parentDataProperty: key18,
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate33.errors : vErrors.concat(validate33.errors);
              errors = vErrors.length;
            }
          }
        }
      } else {
        const err141 = {
          instancePath: instancePath + "/policy.widen.{ruleId}",
          schemaPath: "#/properties/policy.widen.%7BruleId%7D/type",
          keyword: "type",
          params: { type: "object" },
          message: "must be object",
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
      instancePath,
      schemaPath: "#/type",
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
  validate35.errors = vErrors;
  return errors === 0;
}
validate35.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateSettingsSnapshot = validate159;
const schema118 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:settings:SettingsSnapshot:1",
  title: "SettingsSnapshot",
  description:
    "An immutable resolved settings snapshot, keyed (projectId, machineId, revision); revision is monotonic per (projectId, machineId). policyVersion and policyHash are machine-independent: policy keys are never set at the machine layer.",
  type: "object",
  additionalProperties: false,
  required: [
    "snapshotHash",
    "policyHash",
    "policyVersion",
    "projectId",
    "machineId",
    "revision",
    "resolvedAt",
    "values",
    "provenance",
  ],
  properties: {
    snapshotHash: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "canonical" },
    policyHash: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "canonical" },
    policyVersion: { type: "integer", minimum: 0, maximum: 9007199254740991 },
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    machineId: { $ref: "urn:factory:common:Id:1" },
    revision: { type: "integer", minimum: 0, maximum: 9007199254740991 },
    resolvedAt: { $ref: "urn:factory:common:Instant:1" },
    values: { $ref: "urn:factory:settings:SettingsValues:1" },
    provenance: { $ref: "urn:factory:settings:SettingsProvenance:1" },
  },
};
const schema124 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:settings:SettingsValues:1",
  title: "SettingsValues",
  description: "Every resolved settings value: each fixed key, and each template key as a map from its parameters.",
  type: "object",
  additionalProperties: false,
  required: [
    "project.skills.follow",
    "project.skills.source",
    "runtime.resolve_at",
    "project.work_types.{id}.pack_version",
    "pack.work_type.{id}.migrate_in_flight",
    "promotion.strategy.{kind}",
    "machine.release.channel",
    "project.release.allow_canary",
    "user.release.canary_scope",
    "user.release.promote_after",
    "user.release.rollback_on",
    "user.release.auto_rollback",
    "user.release.max_live_builds",
    "user.evals.schedule",
    "providers.cli_update_cadence",
    "contracts.supported_majors",
    "machine.parallelism.max_sessions",
    "machine.parallelism.provider.claude",
    "machine.parallelism.provider.codex",
    "machine.parallelism.provider.agy",
    "machine.concurrency.communicator_reserve",
    "user.parallelism.global_max",
    "project.parallelism.max_sessions",
    "project.parallelism.per_item",
    "leases.max_wait_hold",
    "items.max_lineage_depth",
    "work_type.{id}.loop_caps.{edge}",
    "limits.max_transitions",
    "poc.box_action",
    "poc.time_box",
    "bug.needs_info.auto_close_after",
    "intake.self_improvement.enabled",
    "project.intake.untrusted_comments",
    "project.missing_credential.route",
    "project.release.on_partial",
    "project.incident.auto_rollback",
    "run.turns_per_history",
    "run.idle_sandbox_ttl",
    "run.max_recoveries",
    "run.on_backbone_unavailable",
    "item.history_soft_limit",
    "pack.runs.resume_policy",
    "channel.delivery",
    "redirect_on_dead_addressee",
    "channel.ask_deadline",
    "channel.spawn_on_ask",
    "project.channel.steer_from_roles",
    "project.steer.verify",
    "project.steer.on_violation",
    "user.attach.default_mode",
    "project.attach.interactive_allowed",
    "machine.attach.transport",
    "user.communication.steer_confirm",
    "communicator.live_checkin",
    "spend.warn_thresholds",
    "spend.hard_cap",
    "session.skills",
    "session.tools",
    "check_in.triggers",
    "human_step.remind_schedule",
    "machine.providers.claude.cli_version",
    "machine.providers.codex.cli_version",
    "machine.providers.agy.cli_version",
    "machine.providers.claude.self_test",
    "machine.providers.codex.self_test",
    "machine.providers.agy.self_test",
    "machine.providers.claude",
    "machine.providers.codex",
    "machine.providers.agy",
    "machine.capabilities",
    "user.model_profiles.{id}",
    "project.bindings.{role}",
    "project.bindings.removal_mode",
    "failover.wait_under",
    "failover.on_exhausted",
    "project.placement",
    "policy.preset",
    "policy.hard_deny",
    "policy.protected_paths",
    "policy.approval.action_ttl",
    "policy.cache_max_age",
    "policy.approval.t2_quorum_allowed",
    "approvals.approver",
    "approvals.structured_facts_model",
    "project.ship_gate.policy",
    "project.boundary",
    "project.trust.sources",
    "taint.pinned_dependencies",
    "ci.tainted_mode",
    "project.ci.runners",
    "research.sensitive_web",
    "research.release.max_bytes",
    "research.trusted_origins",
    "policy.research.mode",
    "secrets.on_detect",
    "project.knowledge.shared_scopes",
    "temporal.namespace_mode",
    "evidence.commit_timeout",
    "evidence.journal.max_bytes",
    "evidence.journal.ingest_interval",
    "reconcile.interval",
    "recovery.boot_deadline",
    "outbox.relay_interval",
    "outbox.stale_after",
    "outbox.retention",
    "retention.transcripts",
    "retention.summaries",
    "observability.capture_content",
    "observability.trace_retention",
    "usage.quota.stale_after",
    "ledger.chain",
    "artifacts.root",
    "project.configuration",
    "decide.local.endpoint",
    "decide.local.model",
    "decide.chains.{kind}",
    "decide.thresholds.{kind}",
    "decide.ship_gate.quorum_voters",
    "auth.allow_token_in_sandbox.claude",
    "auth.allow_token_in_sandbox.codex",
    "auth.allow_token_in_sandbox.agy",
    "decide.hosted.enabled",
    "policy.widen.{ruleId}",
  ],
  properties: {
    "project.skills.follow": { type: "string", enum: ["promoted", "pinned"] },
    "project.skills.source": { $ref: "urn:factory:common:Id:1" },
    "runtime.resolve_at": { type: "string", enum: ["stage", "session"] },
    "project.work_types.{id}.pack_version": {
      type: "object",
      "x-factory-map": {
        key: "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
      },
      patternProperties: {
        "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$":
          { type: "string", pattern: "^(latest-promoted|[0-9]+\\.[0-9]+\\.[0-9]+(-[0-9A-Za-z.-]+)?)$" },
      },
      additionalProperties: false,
    },
    "pack.work_type.{id}.migrate_in_flight": {
      type: "object",
      "x-factory-map": {
        key: "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
      },
      patternProperties: {
        "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$":
          { type: "string", enum: ["never", "eligible_boundary"] },
      },
      additionalProperties: false,
    },
    "promotion.strategy.{kind}": {
      type: "object",
      "x-factory-map": {
        key: "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
      },
      patternProperties: {
        "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$":
          { type: "string", enum: ["all_at_once", "canary"] },
      },
      additionalProperties: false,
    },
    "machine.release.channel": { type: "string", enum: ["stable", "candidate"] },
    "project.release.allow_canary": { type: "boolean" },
    "user.release.canary_scope": {
      type: "object",
      additionalProperties: false,
      required: ["work_types", "share", "soak_runs", "reversible_only"],
      properties: {
        work_types: { type: "array", items: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" } },
        share: { type: "number", minimum: 0, maximum: 1 },
        soak_runs: { type: "integer", minimum: 1, maximum: 9007199254740991 },
        reversible_only: { type: "boolean" },
      },
    },
    "user.release.promote_after": {
      type: "object",
      additionalProperties: false,
      required: ["exposed_items", "max_failures", "required_capabilities_exercised"],
      properties: {
        exposed_items: { type: "integer", minimum: 1, maximum: 9007199254740991 },
        max_failures: { type: "integer", minimum: 0, maximum: 9007199254740991 },
        required_capabilities_exercised: { type: "boolean" },
      },
    },
    "user.release.rollback_on": {
      type: "object",
      additionalProperties: false,
      required: ["same_signature_occurrences"],
      properties: { same_signature_occurrences: { type: "integer", minimum: 1, maximum: 9007199254740991 } },
    },
    "user.release.auto_rollback": { type: "boolean" },
    "user.release.max_live_builds": { type: "integer", minimum: 1, maximum: 2 },
    "user.evals.schedule": {
      type: "object",
      additionalProperties: false,
      required: ["nightly", "on_candidate_change"],
      properties: { nightly: { type: "boolean" }, on_candidate_change: { type: "boolean" } },
    },
    "providers.cli_update_cadence": { $ref: "urn:factory:common:Duration:1" },
    "contracts.supported_majors": { type: "integer", minimum: 1, maximum: 9007199254740991 },
    "machine.parallelism.max_sessions": { type: "integer", minimum: 1, maximum: 9007199254740991 },
    "machine.parallelism.provider.claude": { type: "integer", minimum: 1, maximum: 9007199254740991 },
    "machine.parallelism.provider.codex": { type: "integer", minimum: 1, maximum: 9007199254740991 },
    "machine.parallelism.provider.agy": { type: "integer", minimum: 1, maximum: 9007199254740991 },
    "machine.concurrency.communicator_reserve": { type: "integer", minimum: 1, maximum: 9007199254740991 },
    "user.parallelism.global_max": { type: "integer", minimum: 1, maximum: 9007199254740991 },
    "project.parallelism.max_sessions": { type: "integer", minimum: 1, maximum: 9007199254740991 },
    "project.parallelism.per_item": { type: "integer", minimum: 1, maximum: 9007199254740991 },
    "leases.max_wait_hold": { $ref: "urn:factory:common:Duration:1" },
    "items.max_lineage_depth": { type: "integer", minimum: 1, maximum: 9007199254740991 },
    "work_type.{id}.loop_caps.{edge}": {
      type: "object",
      "x-factory-map": {
        key: "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})\\.(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
      },
      patternProperties: {
        "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})\\.(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$":
          { type: "integer", minimum: 1, maximum: 9007199254740991 },
      },
      additionalProperties: false,
    },
    "limits.max_transitions": { type: "integer", minimum: 1, maximum: 9007199254740991 },
    "poc.box_action": { type: "string", enum: ["checkin", "stop", "warn"] },
    "poc.time_box": { $ref: "urn:factory:common:Duration:1" },
    "bug.needs_info.auto_close_after": { type: "string", pattern: "^(off|[0-9]+(ms|s|m|h|d|mo))$" },
    "intake.self_improvement.enabled": { type: "boolean" },
    "project.intake.untrusted_comments": { type: "string", enum: ["quote_as_data", "ignore"] },
    "project.missing_credential.route": { type: "string", enum: ["human_step", "request_credential"] },
    "project.release.on_partial": { type: "string", enum: ["complete_forward", "compensate"] },
    "project.incident.auto_rollback": { type: "boolean" },
    "run.turns_per_history": { type: "integer", minimum: 1, maximum: 9007199254740991 },
    "run.idle_sandbox_ttl": { $ref: "urn:factory:common:Duration:1" },
    "run.max_recoveries": { type: "integer", minimum: 0, maximum: 9007199254740991 },
    "run.on_backbone_unavailable": { type: "string", enum: ["continue_turn", "pause_turn"] },
    "item.history_soft_limit": { type: "integer", minimum: 1, maximum: 9007199254740991 },
    "pack.runs.resume_policy": { type: "string", enum: ["resume_same_session", "fresh_from_ledger"] },
    "channel.delivery": { type: "string", enum: ["turn_boundary"] },
    redirect_on_dead_addressee: { type: "string", enum: ["role", "hold", "bounce"] },
    "channel.ask_deadline": { $ref: "urn:factory:common:Duration:1" },
    "channel.spawn_on_ask": {
      type: "array",
      uniqueItems: true,
      "x-factory-set": true,
      items: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
    },
    "project.channel.steer_from_roles": {
      type: "array",
      uniqueItems: true,
      "x-factory-set": true,
      items: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
    },
    "project.steer.verify": { type: "string", enum: ["off", "on"] },
    "project.steer.on_violation": { type: "string", enum: ["pause_and_ask", "urgent_stop"] },
    "user.attach.default_mode": { type: "string", enum: ["read_only", "interactive"] },
    "project.attach.interactive_allowed": { type: "boolean" },
    "machine.attach.transport": { type: "string", enum: ["local", "ssh_tailscale"] },
    "user.communication.steer_confirm": { type: "string", enum: ["always", "if_ambiguous"] },
    "communicator.live_checkin": { type: "string", enum: ["on", "off"] },
    "spend.warn_thresholds": { type: "array", items: { type: "number", minimum: 0 } },
    "spend.hard_cap": {
      type: "object",
      oneOf: [
        {
          type: "object",
          additionalProperties: false,
          required: ["variant"],
          properties: { variant: { const: "off" } },
        },
        {
          type: "object",
          additionalProperties: false,
          required: ["variant", "limit"],
          properties: { variant: { const: "money" }, limit: { $ref: "urn:factory:common:Money:1" } },
        },
        {
          type: "object",
          additionalProperties: false,
          required: ["variant", "limit"],
          properties: {
            variant: { const: "tokens" },
            limit: { type: "integer", minimum: 1, maximum: 9007199254740991 },
          },
        },
      ],
      discriminator: { propertyName: "variant" },
    },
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
    "check_in.triggers": {
      type: "object",
      additionalProperties: false,
      required: ["every_turns", "every_minutes", "same_failure_repeats", "spend_fraction"],
      properties: {
        every_turns: { type: "integer", minimum: 1, maximum: 9007199254740991 },
        every_minutes: { type: "integer", minimum: 1, maximum: 9007199254740991 },
        same_failure_repeats: { type: "integer", minimum: 1, maximum: 9007199254740991 },
        spend_fraction: { type: "number", minimum: 0 },
      },
    },
    "human_step.remind_schedule": { $ref: "urn:factory:human-desk:RemindSchedule:1" },
    "machine.providers.claude.cli_version": {
      type: "string",
      pattern: "^(managed|pinned:[0-9A-Za-z][0-9A-Za-z.+-]{0,63})$",
    },
    "machine.providers.codex.cli_version": {
      type: "string",
      pattern: "^(managed|pinned:[0-9A-Za-z][0-9A-Za-z.+-]{0,63})$",
    },
    "machine.providers.agy.cli_version": {
      type: "string",
      pattern: "^(managed|pinned:[0-9A-Za-z][0-9A-Za-z.+-]{0,63})$",
    },
    "machine.providers.claude.self_test": { type: "string", enum: ["on_start", "on_version_change"] },
    "machine.providers.codex.self_test": { type: "string", enum: ["on_start", "on_version_change"] },
    "machine.providers.agy.self_test": { type: "string", enum: ["on_start", "on_version_change"] },
    "machine.providers.claude": {
      type: "object",
      additionalProperties: false,
      required: ["adapter", "image"],
      properties: {
        adapter: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
        image: { type: "string", minLength: 1 },
      },
    },
    "machine.providers.codex": {
      type: "object",
      additionalProperties: false,
      required: ["adapter", "image"],
      properties: {
        adapter: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
        image: { type: "string", minLength: 1 },
      },
    },
    "machine.providers.agy": {
      type: "object",
      additionalProperties: false,
      required: ["adapter", "image"],
      properties: {
        adapter: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
        image: { type: "string", minLength: 1 },
      },
    },
    "machine.capabilities": {
      type: "array",
      uniqueItems: true,
      "x-factory-set": true,
      items: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
    },
    "user.model_profiles.{id}": {
      type: "object",
      "x-factory-map": {
        key: "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
      },
      patternProperties: {
        "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$":
          {
            type: "object",
            additionalProperties: false,
            required: ["provider", "model", "effort", "modelClass"],
            properties: {
              provider: { type: "string", enum: ["claude", "codex", "agy"] },
              model: { type: "string", minLength: 1 },
              effort: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
              modelClass: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
            },
          },
      },
      additionalProperties: false,
    },
    "project.bindings.{role}": {
      type: "object",
      "x-factory-map": {
        key: "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
      },
      patternProperties: {
        "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$":
          {
            type: "object",
            additionalProperties: false,
            required: ["chain"],
            properties: {
              chain: { type: "array", items: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" } },
              distinct_provider_from: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
            },
          },
      },
      additionalProperties: false,
    },
    "project.bindings.removal_mode": { type: "string", enum: ["drain", "stop_now"] },
    "failover.wait_under": { $ref: "urn:factory:common:Duration:1" },
    "failover.on_exhausted": { type: "string", enum: ["wait", "ask"] },
    "project.placement": {
      type: "object",
      additionalProperties: false,
      properties: {
        prefer: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
        require: {
          type: "array",
          uniqueItems: true,
          "x-factory-set": true,
          items: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
        },
      },
    },
    "policy.preset": { type: "string", enum: ["observe", "restricted", "supervised", "standard"] },
    "policy.hard_deny": {
      type: "array",
      uniqueItems: true,
      "x-factory-set": true,
      items: { $ref: "urn:factory:common:Id:1" },
    },
    "policy.protected_paths": {
      type: "array",
      uniqueItems: true,
      "x-factory-set": true,
      items: { type: "string", minLength: 1 },
    },
    "policy.approval.action_ttl": {
      type: "object",
      additionalProperties: false,
      required: ["t2", "t3"],
      properties: { t2: { $ref: "urn:factory:common:Duration:1" }, t3: { $ref: "urn:factory:common:Duration:1" } },
    },
    "policy.cache_max_age": { $ref: "urn:factory:common:Duration:1" },
    "policy.approval.t2_quorum_allowed": { type: "boolean" },
    "approvals.approver": { type: "string", enum: ["owner", "delegated_role"] },
    "approvals.structured_facts_model": { type: "string", enum: ["off", "local"] },
    "project.ship_gate.policy": { type: "string", enum: ["always_ask", "two_way_auto"] },
    "project.boundary": {
      type: "array",
      uniqueItems: true,
      "x-factory-set": true,
      items: { $ref: "urn:factory:common:Id:1" },
    },
    "project.trust.sources": {
      type: "array",
      uniqueItems: true,
      "x-factory-set": true,
      items: { $ref: "urn:factory:common:Id:1" },
    },
    "taint.pinned_dependencies": { type: "string", enum: ["untrusted", "trusted"] },
    "ci.tainted_mode": { type: "string", enum: ["deny", "after_approval", "restricted_runner"] },
    "project.ci.runners": {
      type: "array",
      uniqueItems: true,
      "x-factory-set": true,
      items: { $ref: "urn:factory:common:Id:1" },
    },
    "research.sensitive_web": { type: "string", enum: ["deny", "release", "trusted_origins", "deterministic_release"] },
    "research.release.max_bytes": { type: "integer", minimum: 1, maximum: 9007199254740991 },
    "research.trusted_origins": {
      type: "array",
      uniqueItems: true,
      "x-factory-set": true,
      items: { type: "string", pattern: "^https://[A-Za-z0-9*.-]+(:[0-9]{1,5})?$" },
    },
    "policy.research.mode": { type: "string", enum: ["code_only", "code_first", "web_only"] },
    "secrets.on_detect": { type: "string", enum: ["quarantine"] },
    "project.knowledge.shared_scopes": {
      type: "array",
      uniqueItems: true,
      "x-factory-set": true,
      items: { $ref: "urn:factory:common:Id:1" },
    },
    "temporal.namespace_mode": { type: "string", enum: ["per_project", "shared"] },
    "evidence.commit_timeout": { $ref: "urn:factory:common:Duration:1" },
    "evidence.journal.max_bytes": { type: "integer", minimum: 1, maximum: 9007199254740991 },
    "evidence.journal.ingest_interval": { $ref: "urn:factory:common:Duration:1" },
    "reconcile.interval": { $ref: "urn:factory:common:ScheduleDuration:1" },
    "recovery.boot_deadline": { $ref: "urn:factory:common:Duration:1" },
    "outbox.relay_interval": { $ref: "urn:factory:common:Duration:1" },
    "outbox.stale_after": { $ref: "urn:factory:common:Duration:1" },
    "outbox.retention": { $ref: "urn:factory:common:Duration:1" },
    "retention.transcripts": { $ref: "urn:factory:common:Duration:1" },
    "retention.summaries": { type: "string", pattern: "^(forever|[0-9]+(ms|s|m|h|d|mo))$" },
    "observability.capture_content": { type: "boolean" },
    "observability.trace_retention": { $ref: "urn:factory:common:Duration:1" },
    "usage.quota.stale_after": { $ref: "urn:factory:common:Duration:1" },
    "ledger.chain": { type: "string", enum: ["off", "on"] },
    "artifacts.root": { type: "string", minLength: 1 },
    "project.configuration": { $ref: "urn:factory:common:Id:1" },
    "decide.local.endpoint": { type: "string", pattern: "^https?://[^\\s]+$" },
    "decide.local.model": { type: "string", minLength: 1 },
    "decide.chains.{kind}": {
      type: "object",
      "x-factory-map": {
        key: "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
      },
      patternProperties: {
        "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$":
          { type: "array", items: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" } },
      },
      additionalProperties: false,
    },
    "decide.thresholds.{kind}": {
      type: "object",
      "x-factory-map": {
        key: "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
      },
      patternProperties: {
        "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$":
          { type: "number", minimum: 0, maximum: 1 },
      },
      additionalProperties: false,
    },
    "decide.ship_gate.quorum_voters": { type: "integer", minimum: 1, maximum: 9007199254740991 },
    "auth.allow_token_in_sandbox.claude": { type: "boolean" },
    "auth.allow_token_in_sandbox.codex": { type: "boolean" },
    "auth.allow_token_in_sandbox.agy": { type: "boolean" },
    "decide.hosted.enabled": { type: "boolean" },
    "policy.widen.{ruleId}": {
      type: "object",
      "x-factory-map": {
        key: "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$",
      },
      patternProperties: {
        "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$":
          { $ref: "urn:factory:settings:PolicyWidenDelta:1" },
      },
      additionalProperties: false,
    },
  },
};
const schema126 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:Duration:1",
  title: "Duration",
  description:
    "A duration in the compact settings form: a whole number and its unit (ms, s, m, h, d, mo). Wire fields that hold a duration otherwise use integer milliseconds in a field named ...Ms.",
  type: "string",
  pattern: "^[0-9]+(ms|s|m|h|d|mo)$",
};
const schema131 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:Money:1",
  title: "Money",
  description: "An exact decimal amount with its currency or unit; never a binary floating-point number.",
  type: "object",
  additionalProperties: false,
  required: ["amount", "currency"],
  properties: { amount: { type: "string", pattern: "^-?\\d+(\\.\\d+)?$" }, currency: { type: "string", minLength: 1 } },
};
const schema134 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:ScheduleDuration:1",
  title: "ScheduleDuration",
  description:
    "A positive compact settings duration of at least 1 millisecond and within safe integer milliseconds, used by schedule settings whose resolved millisecond values must stay within [1, MAX_SAFE_INTEGER].",
  type: "string",
  pattern:
    "^([1-9][0-9]{0,14}ms|[1-9][0-9]{0,11}s|[1-9][0-9]{0,9}m|[1-9][0-9]{0,7}h|[1-9][0-9]{0,6}d|[1-9][0-9]{0,5}mo)$",
};
const pattern103 = new RegExp("^(latest-promoted|[0-9]+\\.[0-9]+\\.[0-9]+(-[0-9A-Za-z.-]+)?)$", "u");
const pattern108 = new RegExp("^[a-z][a-z0-9_-]{0,63}$", "u");
const pattern109 = new RegExp("^[0-9]+(ms|s|m|h|d|mo)$", "u");
const pattern114 = new RegExp("^(off|[0-9]+(ms|s|m|h|d|mo))$", "u");
const pattern119 = new RegExp("^-?\\d+(\\.\\d+)?$", "u");
const pattern121 = new RegExp("^[a-z][a-z0-9_]{0,63}$", "u");
const pattern123 = new RegExp("^(managed|pinned:[0-9A-Za-z][0-9A-Za-z.+-]{0,63})$", "u");
const pattern122 = new RegExp(
  "^([1-9][0-9]{0,14}ms|[1-9][0-9]{0,11}s|[1-9][0-9]{0,9}m|[1-9][0-9]{0,7}h|[1-9][0-9]{0,6}d|[1-9][0-9]{0,5}mo)$",
  "u",
);
const pattern158 = new RegExp("^(forever|[0-9]+(ms|s|m|h|d|mo))$", "u");
const pattern162 = new RegExp("^https?://[^\\s]+$", "u");
const schema133 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:human-desk:RemindSchedule:1",
  title: "RemindSchedule",
  $comment: "lifecycle: draft. The owning feature sets the final fields before it moves to published.",
  description:
    "Reminder schedule for a human step: non-empty list of positive durations, matching the bounds of OpenStepResult.remindAfterMs.",
  type: "array",
  minItems: 1,
  items: { $ref: "urn:factory:common:ScheduleDuration:1" },
};
function validate161(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:human-desk:RemindSchedule:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate161.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (Array.isArray(data)) {
    if (data.length < 1) {
      const err0 = {
        instancePath,
        schemaPath: "#/minItems",
        keyword: "minItems",
        params: { limit: 1 },
        message: "must NOT have fewer than 1 items",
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
        if (!pattern122.test(data0)) {
          const err1 = {
            instancePath: instancePath + "/" + i0,
            schemaPath: "urn:factory:common:ScheduleDuration:1/pattern",
            keyword: "pattern",
            params: {
              pattern:
                "^([1-9][0-9]{0,14}ms|[1-9][0-9]{0,11}s|[1-9][0-9]{0,9}m|[1-9][0-9]{0,7}h|[1-9][0-9]{0,6}d|[1-9][0-9]{0,5}mo)$",
            },
            message:
              'must match pattern "' +
              "^([1-9][0-9]{0,14}ms|[1-9][0-9]{0,11}s|[1-9][0-9]{0,9}m|[1-9][0-9]{0,7}h|[1-9][0-9]{0,6}d|[1-9][0-9]{0,5}mo)$" +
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
          instancePath: instancePath + "/" + i0,
          schemaPath: "urn:factory:common:ScheduleDuration:1/type",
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
  } else {
    const err3 = {
      instancePath,
      schemaPath: "#/type",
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
  validate161.errors = vErrors;
  return errors === 0;
}
validate161.evaluated = { items: true, dynamicProps: false, dynamicItems: false };
function validate160(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:settings:SettingsValues:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate160.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (data && typeof data == "object" && !Array.isArray(data)) {
    if (data["project.skills.follow"] === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "project.skills.follow" },
        message: "must have required property '" + "project.skills.follow" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data["project.skills.source"] === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "project.skills.source" },
        message: "must have required property '" + "project.skills.source" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data["runtime.resolve_at"] === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "runtime.resolve_at" },
        message: "must have required property '" + "runtime.resolve_at" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data["project.work_types.{id}.pack_version"] === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "project.work_types.{id}.pack_version" },
        message: "must have required property '" + "project.work_types.{id}.pack_version" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data["pack.work_type.{id}.migrate_in_flight"] === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "pack.work_type.{id}.migrate_in_flight" },
        message: "must have required property '" + "pack.work_type.{id}.migrate_in_flight" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data["promotion.strategy.{kind}"] === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "promotion.strategy.{kind}" },
        message: "must have required property '" + "promotion.strategy.{kind}" + "'",
      };
      if (vErrors === null) {
        vErrors = [err5];
      } else {
        vErrors.push(err5);
      }
      errors++;
    }
    if (data["machine.release.channel"] === undefined) {
      const err6 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "machine.release.channel" },
        message: "must have required property '" + "machine.release.channel" + "'",
      };
      if (vErrors === null) {
        vErrors = [err6];
      } else {
        vErrors.push(err6);
      }
      errors++;
    }
    if (data["project.release.allow_canary"] === undefined) {
      const err7 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "project.release.allow_canary" },
        message: "must have required property '" + "project.release.allow_canary" + "'",
      };
      if (vErrors === null) {
        vErrors = [err7];
      } else {
        vErrors.push(err7);
      }
      errors++;
    }
    if (data["user.release.canary_scope"] === undefined) {
      const err8 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "user.release.canary_scope" },
        message: "must have required property '" + "user.release.canary_scope" + "'",
      };
      if (vErrors === null) {
        vErrors = [err8];
      } else {
        vErrors.push(err8);
      }
      errors++;
    }
    if (data["user.release.promote_after"] === undefined) {
      const err9 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "user.release.promote_after" },
        message: "must have required property '" + "user.release.promote_after" + "'",
      };
      if (vErrors === null) {
        vErrors = [err9];
      } else {
        vErrors.push(err9);
      }
      errors++;
    }
    if (data["user.release.rollback_on"] === undefined) {
      const err10 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "user.release.rollback_on" },
        message: "must have required property '" + "user.release.rollback_on" + "'",
      };
      if (vErrors === null) {
        vErrors = [err10];
      } else {
        vErrors.push(err10);
      }
      errors++;
    }
    if (data["user.release.auto_rollback"] === undefined) {
      const err11 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "user.release.auto_rollback" },
        message: "must have required property '" + "user.release.auto_rollback" + "'",
      };
      if (vErrors === null) {
        vErrors = [err11];
      } else {
        vErrors.push(err11);
      }
      errors++;
    }
    if (data["user.release.max_live_builds"] === undefined) {
      const err12 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "user.release.max_live_builds" },
        message: "must have required property '" + "user.release.max_live_builds" + "'",
      };
      if (vErrors === null) {
        vErrors = [err12];
      } else {
        vErrors.push(err12);
      }
      errors++;
    }
    if (data["user.evals.schedule"] === undefined) {
      const err13 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "user.evals.schedule" },
        message: "must have required property '" + "user.evals.schedule" + "'",
      };
      if (vErrors === null) {
        vErrors = [err13];
      } else {
        vErrors.push(err13);
      }
      errors++;
    }
    if (data["providers.cli_update_cadence"] === undefined) {
      const err14 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "providers.cli_update_cadence" },
        message: "must have required property '" + "providers.cli_update_cadence" + "'",
      };
      if (vErrors === null) {
        vErrors = [err14];
      } else {
        vErrors.push(err14);
      }
      errors++;
    }
    if (data["contracts.supported_majors"] === undefined) {
      const err15 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "contracts.supported_majors" },
        message: "must have required property '" + "contracts.supported_majors" + "'",
      };
      if (vErrors === null) {
        vErrors = [err15];
      } else {
        vErrors.push(err15);
      }
      errors++;
    }
    if (data["machine.parallelism.max_sessions"] === undefined) {
      const err16 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "machine.parallelism.max_sessions" },
        message: "must have required property '" + "machine.parallelism.max_sessions" + "'",
      };
      if (vErrors === null) {
        vErrors = [err16];
      } else {
        vErrors.push(err16);
      }
      errors++;
    }
    if (data["machine.parallelism.provider.claude"] === undefined) {
      const err17 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "machine.parallelism.provider.claude" },
        message: "must have required property '" + "machine.parallelism.provider.claude" + "'",
      };
      if (vErrors === null) {
        vErrors = [err17];
      } else {
        vErrors.push(err17);
      }
      errors++;
    }
    if (data["machine.parallelism.provider.codex"] === undefined) {
      const err18 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "machine.parallelism.provider.codex" },
        message: "must have required property '" + "machine.parallelism.provider.codex" + "'",
      };
      if (vErrors === null) {
        vErrors = [err18];
      } else {
        vErrors.push(err18);
      }
      errors++;
    }
    if (data["machine.parallelism.provider.agy"] === undefined) {
      const err19 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "machine.parallelism.provider.agy" },
        message: "must have required property '" + "machine.parallelism.provider.agy" + "'",
      };
      if (vErrors === null) {
        vErrors = [err19];
      } else {
        vErrors.push(err19);
      }
      errors++;
    }
    if (data["machine.concurrency.communicator_reserve"] === undefined) {
      const err20 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "machine.concurrency.communicator_reserve" },
        message: "must have required property '" + "machine.concurrency.communicator_reserve" + "'",
      };
      if (vErrors === null) {
        vErrors = [err20];
      } else {
        vErrors.push(err20);
      }
      errors++;
    }
    if (data["user.parallelism.global_max"] === undefined) {
      const err21 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "user.parallelism.global_max" },
        message: "must have required property '" + "user.parallelism.global_max" + "'",
      };
      if (vErrors === null) {
        vErrors = [err21];
      } else {
        vErrors.push(err21);
      }
      errors++;
    }
    if (data["project.parallelism.max_sessions"] === undefined) {
      const err22 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "project.parallelism.max_sessions" },
        message: "must have required property '" + "project.parallelism.max_sessions" + "'",
      };
      if (vErrors === null) {
        vErrors = [err22];
      } else {
        vErrors.push(err22);
      }
      errors++;
    }
    if (data["project.parallelism.per_item"] === undefined) {
      const err23 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "project.parallelism.per_item" },
        message: "must have required property '" + "project.parallelism.per_item" + "'",
      };
      if (vErrors === null) {
        vErrors = [err23];
      } else {
        vErrors.push(err23);
      }
      errors++;
    }
    if (data["leases.max_wait_hold"] === undefined) {
      const err24 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "leases.max_wait_hold" },
        message: "must have required property '" + "leases.max_wait_hold" + "'",
      };
      if (vErrors === null) {
        vErrors = [err24];
      } else {
        vErrors.push(err24);
      }
      errors++;
    }
    if (data["items.max_lineage_depth"] === undefined) {
      const err25 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "items.max_lineage_depth" },
        message: "must have required property '" + "items.max_lineage_depth" + "'",
      };
      if (vErrors === null) {
        vErrors = [err25];
      } else {
        vErrors.push(err25);
      }
      errors++;
    }
    if (data["work_type.{id}.loop_caps.{edge}"] === undefined) {
      const err26 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "work_type.{id}.loop_caps.{edge}" },
        message: "must have required property '" + "work_type.{id}.loop_caps.{edge}" + "'",
      };
      if (vErrors === null) {
        vErrors = [err26];
      } else {
        vErrors.push(err26);
      }
      errors++;
    }
    if (data["limits.max_transitions"] === undefined) {
      const err27 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "limits.max_transitions" },
        message: "must have required property '" + "limits.max_transitions" + "'",
      };
      if (vErrors === null) {
        vErrors = [err27];
      } else {
        vErrors.push(err27);
      }
      errors++;
    }
    if (data["poc.box_action"] === undefined) {
      const err28 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "poc.box_action" },
        message: "must have required property '" + "poc.box_action" + "'",
      };
      if (vErrors === null) {
        vErrors = [err28];
      } else {
        vErrors.push(err28);
      }
      errors++;
    }
    if (data["poc.time_box"] === undefined) {
      const err29 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "poc.time_box" },
        message: "must have required property '" + "poc.time_box" + "'",
      };
      if (vErrors === null) {
        vErrors = [err29];
      } else {
        vErrors.push(err29);
      }
      errors++;
    }
    if (data["bug.needs_info.auto_close_after"] === undefined) {
      const err30 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "bug.needs_info.auto_close_after" },
        message: "must have required property '" + "bug.needs_info.auto_close_after" + "'",
      };
      if (vErrors === null) {
        vErrors = [err30];
      } else {
        vErrors.push(err30);
      }
      errors++;
    }
    if (data["intake.self_improvement.enabled"] === undefined) {
      const err31 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "intake.self_improvement.enabled" },
        message: "must have required property '" + "intake.self_improvement.enabled" + "'",
      };
      if (vErrors === null) {
        vErrors = [err31];
      } else {
        vErrors.push(err31);
      }
      errors++;
    }
    if (data["project.intake.untrusted_comments"] === undefined) {
      const err32 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "project.intake.untrusted_comments" },
        message: "must have required property '" + "project.intake.untrusted_comments" + "'",
      };
      if (vErrors === null) {
        vErrors = [err32];
      } else {
        vErrors.push(err32);
      }
      errors++;
    }
    if (data["project.missing_credential.route"] === undefined) {
      const err33 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "project.missing_credential.route" },
        message: "must have required property '" + "project.missing_credential.route" + "'",
      };
      if (vErrors === null) {
        vErrors = [err33];
      } else {
        vErrors.push(err33);
      }
      errors++;
    }
    if (data["project.release.on_partial"] === undefined) {
      const err34 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "project.release.on_partial" },
        message: "must have required property '" + "project.release.on_partial" + "'",
      };
      if (vErrors === null) {
        vErrors = [err34];
      } else {
        vErrors.push(err34);
      }
      errors++;
    }
    if (data["project.incident.auto_rollback"] === undefined) {
      const err35 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "project.incident.auto_rollback" },
        message: "must have required property '" + "project.incident.auto_rollback" + "'",
      };
      if (vErrors === null) {
        vErrors = [err35];
      } else {
        vErrors.push(err35);
      }
      errors++;
    }
    if (data["run.turns_per_history"] === undefined) {
      const err36 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "run.turns_per_history" },
        message: "must have required property '" + "run.turns_per_history" + "'",
      };
      if (vErrors === null) {
        vErrors = [err36];
      } else {
        vErrors.push(err36);
      }
      errors++;
    }
    if (data["run.idle_sandbox_ttl"] === undefined) {
      const err37 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "run.idle_sandbox_ttl" },
        message: "must have required property '" + "run.idle_sandbox_ttl" + "'",
      };
      if (vErrors === null) {
        vErrors = [err37];
      } else {
        vErrors.push(err37);
      }
      errors++;
    }
    if (data["run.max_recoveries"] === undefined) {
      const err38 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "run.max_recoveries" },
        message: "must have required property '" + "run.max_recoveries" + "'",
      };
      if (vErrors === null) {
        vErrors = [err38];
      } else {
        vErrors.push(err38);
      }
      errors++;
    }
    if (data["run.on_backbone_unavailable"] === undefined) {
      const err39 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "run.on_backbone_unavailable" },
        message: "must have required property '" + "run.on_backbone_unavailable" + "'",
      };
      if (vErrors === null) {
        vErrors = [err39];
      } else {
        vErrors.push(err39);
      }
      errors++;
    }
    if (data["item.history_soft_limit"] === undefined) {
      const err40 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "item.history_soft_limit" },
        message: "must have required property '" + "item.history_soft_limit" + "'",
      };
      if (vErrors === null) {
        vErrors = [err40];
      } else {
        vErrors.push(err40);
      }
      errors++;
    }
    if (data["pack.runs.resume_policy"] === undefined) {
      const err41 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "pack.runs.resume_policy" },
        message: "must have required property '" + "pack.runs.resume_policy" + "'",
      };
      if (vErrors === null) {
        vErrors = [err41];
      } else {
        vErrors.push(err41);
      }
      errors++;
    }
    if (data["channel.delivery"] === undefined) {
      const err42 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "channel.delivery" },
        message: "must have required property '" + "channel.delivery" + "'",
      };
      if (vErrors === null) {
        vErrors = [err42];
      } else {
        vErrors.push(err42);
      }
      errors++;
    }
    if (data.redirect_on_dead_addressee === undefined) {
      const err43 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "redirect_on_dead_addressee" },
        message: "must have required property '" + "redirect_on_dead_addressee" + "'",
      };
      if (vErrors === null) {
        vErrors = [err43];
      } else {
        vErrors.push(err43);
      }
      errors++;
    }
    if (data["channel.ask_deadline"] === undefined) {
      const err44 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "channel.ask_deadline" },
        message: "must have required property '" + "channel.ask_deadline" + "'",
      };
      if (vErrors === null) {
        vErrors = [err44];
      } else {
        vErrors.push(err44);
      }
      errors++;
    }
    if (data["channel.spawn_on_ask"] === undefined) {
      const err45 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "channel.spawn_on_ask" },
        message: "must have required property '" + "channel.spawn_on_ask" + "'",
      };
      if (vErrors === null) {
        vErrors = [err45];
      } else {
        vErrors.push(err45);
      }
      errors++;
    }
    if (data["project.channel.steer_from_roles"] === undefined) {
      const err46 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "project.channel.steer_from_roles" },
        message: "must have required property '" + "project.channel.steer_from_roles" + "'",
      };
      if (vErrors === null) {
        vErrors = [err46];
      } else {
        vErrors.push(err46);
      }
      errors++;
    }
    if (data["project.steer.verify"] === undefined) {
      const err47 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "project.steer.verify" },
        message: "must have required property '" + "project.steer.verify" + "'",
      };
      if (vErrors === null) {
        vErrors = [err47];
      } else {
        vErrors.push(err47);
      }
      errors++;
    }
    if (data["project.steer.on_violation"] === undefined) {
      const err48 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "project.steer.on_violation" },
        message: "must have required property '" + "project.steer.on_violation" + "'",
      };
      if (vErrors === null) {
        vErrors = [err48];
      } else {
        vErrors.push(err48);
      }
      errors++;
    }
    if (data["user.attach.default_mode"] === undefined) {
      const err49 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "user.attach.default_mode" },
        message: "must have required property '" + "user.attach.default_mode" + "'",
      };
      if (vErrors === null) {
        vErrors = [err49];
      } else {
        vErrors.push(err49);
      }
      errors++;
    }
    if (data["project.attach.interactive_allowed"] === undefined) {
      const err50 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "project.attach.interactive_allowed" },
        message: "must have required property '" + "project.attach.interactive_allowed" + "'",
      };
      if (vErrors === null) {
        vErrors = [err50];
      } else {
        vErrors.push(err50);
      }
      errors++;
    }
    if (data["machine.attach.transport"] === undefined) {
      const err51 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "machine.attach.transport" },
        message: "must have required property '" + "machine.attach.transport" + "'",
      };
      if (vErrors === null) {
        vErrors = [err51];
      } else {
        vErrors.push(err51);
      }
      errors++;
    }
    if (data["user.communication.steer_confirm"] === undefined) {
      const err52 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "user.communication.steer_confirm" },
        message: "must have required property '" + "user.communication.steer_confirm" + "'",
      };
      if (vErrors === null) {
        vErrors = [err52];
      } else {
        vErrors.push(err52);
      }
      errors++;
    }
    if (data["communicator.live_checkin"] === undefined) {
      const err53 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "communicator.live_checkin" },
        message: "must have required property '" + "communicator.live_checkin" + "'",
      };
      if (vErrors === null) {
        vErrors = [err53];
      } else {
        vErrors.push(err53);
      }
      errors++;
    }
    if (data["spend.warn_thresholds"] === undefined) {
      const err54 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "spend.warn_thresholds" },
        message: "must have required property '" + "spend.warn_thresholds" + "'",
      };
      if (vErrors === null) {
        vErrors = [err54];
      } else {
        vErrors.push(err54);
      }
      errors++;
    }
    if (data["spend.hard_cap"] === undefined) {
      const err55 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "spend.hard_cap" },
        message: "must have required property '" + "spend.hard_cap" + "'",
      };
      if (vErrors === null) {
        vErrors = [err55];
      } else {
        vErrors.push(err55);
      }
      errors++;
    }
    if (data["session.skills"] === undefined) {
      const err56 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "session.skills" },
        message: "must have required property '" + "session.skills" + "'",
      };
      if (vErrors === null) {
        vErrors = [err56];
      } else {
        vErrors.push(err56);
      }
      errors++;
    }
    if (data["session.tools"] === undefined) {
      const err57 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "session.tools" },
        message: "must have required property '" + "session.tools" + "'",
      };
      if (vErrors === null) {
        vErrors = [err57];
      } else {
        vErrors.push(err57);
      }
      errors++;
    }
    if (data["check_in.triggers"] === undefined) {
      const err58 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "check_in.triggers" },
        message: "must have required property '" + "check_in.triggers" + "'",
      };
      if (vErrors === null) {
        vErrors = [err58];
      } else {
        vErrors.push(err58);
      }
      errors++;
    }
    if (data["human_step.remind_schedule"] === undefined) {
      const err59 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "human_step.remind_schedule" },
        message: "must have required property '" + "human_step.remind_schedule" + "'",
      };
      if (vErrors === null) {
        vErrors = [err59];
      } else {
        vErrors.push(err59);
      }
      errors++;
    }
    if (data["machine.providers.claude.cli_version"] === undefined) {
      const err60 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "machine.providers.claude.cli_version" },
        message: "must have required property '" + "machine.providers.claude.cli_version" + "'",
      };
      if (vErrors === null) {
        vErrors = [err60];
      } else {
        vErrors.push(err60);
      }
      errors++;
    }
    if (data["machine.providers.codex.cli_version"] === undefined) {
      const err61 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "machine.providers.codex.cli_version" },
        message: "must have required property '" + "machine.providers.codex.cli_version" + "'",
      };
      if (vErrors === null) {
        vErrors = [err61];
      } else {
        vErrors.push(err61);
      }
      errors++;
    }
    if (data["machine.providers.agy.cli_version"] === undefined) {
      const err62 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "machine.providers.agy.cli_version" },
        message: "must have required property '" + "machine.providers.agy.cli_version" + "'",
      };
      if (vErrors === null) {
        vErrors = [err62];
      } else {
        vErrors.push(err62);
      }
      errors++;
    }
    if (data["machine.providers.claude.self_test"] === undefined) {
      const err63 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "machine.providers.claude.self_test" },
        message: "must have required property '" + "machine.providers.claude.self_test" + "'",
      };
      if (vErrors === null) {
        vErrors = [err63];
      } else {
        vErrors.push(err63);
      }
      errors++;
    }
    if (data["machine.providers.codex.self_test"] === undefined) {
      const err64 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "machine.providers.codex.self_test" },
        message: "must have required property '" + "machine.providers.codex.self_test" + "'",
      };
      if (vErrors === null) {
        vErrors = [err64];
      } else {
        vErrors.push(err64);
      }
      errors++;
    }
    if (data["machine.providers.agy.self_test"] === undefined) {
      const err65 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "machine.providers.agy.self_test" },
        message: "must have required property '" + "machine.providers.agy.self_test" + "'",
      };
      if (vErrors === null) {
        vErrors = [err65];
      } else {
        vErrors.push(err65);
      }
      errors++;
    }
    if (data["machine.providers.claude"] === undefined) {
      const err66 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "machine.providers.claude" },
        message: "must have required property '" + "machine.providers.claude" + "'",
      };
      if (vErrors === null) {
        vErrors = [err66];
      } else {
        vErrors.push(err66);
      }
      errors++;
    }
    if (data["machine.providers.codex"] === undefined) {
      const err67 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "machine.providers.codex" },
        message: "must have required property '" + "machine.providers.codex" + "'",
      };
      if (vErrors === null) {
        vErrors = [err67];
      } else {
        vErrors.push(err67);
      }
      errors++;
    }
    if (data["machine.providers.agy"] === undefined) {
      const err68 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "machine.providers.agy" },
        message: "must have required property '" + "machine.providers.agy" + "'",
      };
      if (vErrors === null) {
        vErrors = [err68];
      } else {
        vErrors.push(err68);
      }
      errors++;
    }
    if (data["machine.capabilities"] === undefined) {
      const err69 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "machine.capabilities" },
        message: "must have required property '" + "machine.capabilities" + "'",
      };
      if (vErrors === null) {
        vErrors = [err69];
      } else {
        vErrors.push(err69);
      }
      errors++;
    }
    if (data["user.model_profiles.{id}"] === undefined) {
      const err70 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "user.model_profiles.{id}" },
        message: "must have required property '" + "user.model_profiles.{id}" + "'",
      };
      if (vErrors === null) {
        vErrors = [err70];
      } else {
        vErrors.push(err70);
      }
      errors++;
    }
    if (data["project.bindings.{role}"] === undefined) {
      const err71 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "project.bindings.{role}" },
        message: "must have required property '" + "project.bindings.{role}" + "'",
      };
      if (vErrors === null) {
        vErrors = [err71];
      } else {
        vErrors.push(err71);
      }
      errors++;
    }
    if (data["project.bindings.removal_mode"] === undefined) {
      const err72 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "project.bindings.removal_mode" },
        message: "must have required property '" + "project.bindings.removal_mode" + "'",
      };
      if (vErrors === null) {
        vErrors = [err72];
      } else {
        vErrors.push(err72);
      }
      errors++;
    }
    if (data["failover.wait_under"] === undefined) {
      const err73 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "failover.wait_under" },
        message: "must have required property '" + "failover.wait_under" + "'",
      };
      if (vErrors === null) {
        vErrors = [err73];
      } else {
        vErrors.push(err73);
      }
      errors++;
    }
    if (data["failover.on_exhausted"] === undefined) {
      const err74 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "failover.on_exhausted" },
        message: "must have required property '" + "failover.on_exhausted" + "'",
      };
      if (vErrors === null) {
        vErrors = [err74];
      } else {
        vErrors.push(err74);
      }
      errors++;
    }
    if (data["project.placement"] === undefined) {
      const err75 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "project.placement" },
        message: "must have required property '" + "project.placement" + "'",
      };
      if (vErrors === null) {
        vErrors = [err75];
      } else {
        vErrors.push(err75);
      }
      errors++;
    }
    if (data["policy.preset"] === undefined) {
      const err76 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "policy.preset" },
        message: "must have required property '" + "policy.preset" + "'",
      };
      if (vErrors === null) {
        vErrors = [err76];
      } else {
        vErrors.push(err76);
      }
      errors++;
    }
    if (data["policy.hard_deny"] === undefined) {
      const err77 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "policy.hard_deny" },
        message: "must have required property '" + "policy.hard_deny" + "'",
      };
      if (vErrors === null) {
        vErrors = [err77];
      } else {
        vErrors.push(err77);
      }
      errors++;
    }
    if (data["policy.protected_paths"] === undefined) {
      const err78 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "policy.protected_paths" },
        message: "must have required property '" + "policy.protected_paths" + "'",
      };
      if (vErrors === null) {
        vErrors = [err78];
      } else {
        vErrors.push(err78);
      }
      errors++;
    }
    if (data["policy.approval.action_ttl"] === undefined) {
      const err79 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "policy.approval.action_ttl" },
        message: "must have required property '" + "policy.approval.action_ttl" + "'",
      };
      if (vErrors === null) {
        vErrors = [err79];
      } else {
        vErrors.push(err79);
      }
      errors++;
    }
    if (data["policy.cache_max_age"] === undefined) {
      const err80 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "policy.cache_max_age" },
        message: "must have required property '" + "policy.cache_max_age" + "'",
      };
      if (vErrors === null) {
        vErrors = [err80];
      } else {
        vErrors.push(err80);
      }
      errors++;
    }
    if (data["policy.approval.t2_quorum_allowed"] === undefined) {
      const err81 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "policy.approval.t2_quorum_allowed" },
        message: "must have required property '" + "policy.approval.t2_quorum_allowed" + "'",
      };
      if (vErrors === null) {
        vErrors = [err81];
      } else {
        vErrors.push(err81);
      }
      errors++;
    }
    if (data["approvals.approver"] === undefined) {
      const err82 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "approvals.approver" },
        message: "must have required property '" + "approvals.approver" + "'",
      };
      if (vErrors === null) {
        vErrors = [err82];
      } else {
        vErrors.push(err82);
      }
      errors++;
    }
    if (data["approvals.structured_facts_model"] === undefined) {
      const err83 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "approvals.structured_facts_model" },
        message: "must have required property '" + "approvals.structured_facts_model" + "'",
      };
      if (vErrors === null) {
        vErrors = [err83];
      } else {
        vErrors.push(err83);
      }
      errors++;
    }
    if (data["project.ship_gate.policy"] === undefined) {
      const err84 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "project.ship_gate.policy" },
        message: "must have required property '" + "project.ship_gate.policy" + "'",
      };
      if (vErrors === null) {
        vErrors = [err84];
      } else {
        vErrors.push(err84);
      }
      errors++;
    }
    if (data["project.boundary"] === undefined) {
      const err85 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "project.boundary" },
        message: "must have required property '" + "project.boundary" + "'",
      };
      if (vErrors === null) {
        vErrors = [err85];
      } else {
        vErrors.push(err85);
      }
      errors++;
    }
    if (data["project.trust.sources"] === undefined) {
      const err86 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "project.trust.sources" },
        message: "must have required property '" + "project.trust.sources" + "'",
      };
      if (vErrors === null) {
        vErrors = [err86];
      } else {
        vErrors.push(err86);
      }
      errors++;
    }
    if (data["taint.pinned_dependencies"] === undefined) {
      const err87 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "taint.pinned_dependencies" },
        message: "must have required property '" + "taint.pinned_dependencies" + "'",
      };
      if (vErrors === null) {
        vErrors = [err87];
      } else {
        vErrors.push(err87);
      }
      errors++;
    }
    if (data["ci.tainted_mode"] === undefined) {
      const err88 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "ci.tainted_mode" },
        message: "must have required property '" + "ci.tainted_mode" + "'",
      };
      if (vErrors === null) {
        vErrors = [err88];
      } else {
        vErrors.push(err88);
      }
      errors++;
    }
    if (data["project.ci.runners"] === undefined) {
      const err89 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "project.ci.runners" },
        message: "must have required property '" + "project.ci.runners" + "'",
      };
      if (vErrors === null) {
        vErrors = [err89];
      } else {
        vErrors.push(err89);
      }
      errors++;
    }
    if (data["research.sensitive_web"] === undefined) {
      const err90 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "research.sensitive_web" },
        message: "must have required property '" + "research.sensitive_web" + "'",
      };
      if (vErrors === null) {
        vErrors = [err90];
      } else {
        vErrors.push(err90);
      }
      errors++;
    }
    if (data["research.release.max_bytes"] === undefined) {
      const err91 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "research.release.max_bytes" },
        message: "must have required property '" + "research.release.max_bytes" + "'",
      };
      if (vErrors === null) {
        vErrors = [err91];
      } else {
        vErrors.push(err91);
      }
      errors++;
    }
    if (data["research.trusted_origins"] === undefined) {
      const err92 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "research.trusted_origins" },
        message: "must have required property '" + "research.trusted_origins" + "'",
      };
      if (vErrors === null) {
        vErrors = [err92];
      } else {
        vErrors.push(err92);
      }
      errors++;
    }
    if (data["policy.research.mode"] === undefined) {
      const err93 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "policy.research.mode" },
        message: "must have required property '" + "policy.research.mode" + "'",
      };
      if (vErrors === null) {
        vErrors = [err93];
      } else {
        vErrors.push(err93);
      }
      errors++;
    }
    if (data["secrets.on_detect"] === undefined) {
      const err94 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "secrets.on_detect" },
        message: "must have required property '" + "secrets.on_detect" + "'",
      };
      if (vErrors === null) {
        vErrors = [err94];
      } else {
        vErrors.push(err94);
      }
      errors++;
    }
    if (data["project.knowledge.shared_scopes"] === undefined) {
      const err95 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "project.knowledge.shared_scopes" },
        message: "must have required property '" + "project.knowledge.shared_scopes" + "'",
      };
      if (vErrors === null) {
        vErrors = [err95];
      } else {
        vErrors.push(err95);
      }
      errors++;
    }
    if (data["temporal.namespace_mode"] === undefined) {
      const err96 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "temporal.namespace_mode" },
        message: "must have required property '" + "temporal.namespace_mode" + "'",
      };
      if (vErrors === null) {
        vErrors = [err96];
      } else {
        vErrors.push(err96);
      }
      errors++;
    }
    if (data["evidence.commit_timeout"] === undefined) {
      const err97 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "evidence.commit_timeout" },
        message: "must have required property '" + "evidence.commit_timeout" + "'",
      };
      if (vErrors === null) {
        vErrors = [err97];
      } else {
        vErrors.push(err97);
      }
      errors++;
    }
    if (data["evidence.journal.max_bytes"] === undefined) {
      const err98 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "evidence.journal.max_bytes" },
        message: "must have required property '" + "evidence.journal.max_bytes" + "'",
      };
      if (vErrors === null) {
        vErrors = [err98];
      } else {
        vErrors.push(err98);
      }
      errors++;
    }
    if (data["evidence.journal.ingest_interval"] === undefined) {
      const err99 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "evidence.journal.ingest_interval" },
        message: "must have required property '" + "evidence.journal.ingest_interval" + "'",
      };
      if (vErrors === null) {
        vErrors = [err99];
      } else {
        vErrors.push(err99);
      }
      errors++;
    }
    if (data["reconcile.interval"] === undefined) {
      const err100 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "reconcile.interval" },
        message: "must have required property '" + "reconcile.interval" + "'",
      };
      if (vErrors === null) {
        vErrors = [err100];
      } else {
        vErrors.push(err100);
      }
      errors++;
    }
    if (data["recovery.boot_deadline"] === undefined) {
      const err101 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "recovery.boot_deadline" },
        message: "must have required property '" + "recovery.boot_deadline" + "'",
      };
      if (vErrors === null) {
        vErrors = [err101];
      } else {
        vErrors.push(err101);
      }
      errors++;
    }
    if (data["outbox.relay_interval"] === undefined) {
      const err102 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "outbox.relay_interval" },
        message: "must have required property '" + "outbox.relay_interval" + "'",
      };
      if (vErrors === null) {
        vErrors = [err102];
      } else {
        vErrors.push(err102);
      }
      errors++;
    }
    if (data["outbox.stale_after"] === undefined) {
      const err103 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "outbox.stale_after" },
        message: "must have required property '" + "outbox.stale_after" + "'",
      };
      if (vErrors === null) {
        vErrors = [err103];
      } else {
        vErrors.push(err103);
      }
      errors++;
    }
    if (data["outbox.retention"] === undefined) {
      const err104 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "outbox.retention" },
        message: "must have required property '" + "outbox.retention" + "'",
      };
      if (vErrors === null) {
        vErrors = [err104];
      } else {
        vErrors.push(err104);
      }
      errors++;
    }
    if (data["retention.transcripts"] === undefined) {
      const err105 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "retention.transcripts" },
        message: "must have required property '" + "retention.transcripts" + "'",
      };
      if (vErrors === null) {
        vErrors = [err105];
      } else {
        vErrors.push(err105);
      }
      errors++;
    }
    if (data["retention.summaries"] === undefined) {
      const err106 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "retention.summaries" },
        message: "must have required property '" + "retention.summaries" + "'",
      };
      if (vErrors === null) {
        vErrors = [err106];
      } else {
        vErrors.push(err106);
      }
      errors++;
    }
    if (data["observability.capture_content"] === undefined) {
      const err107 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "observability.capture_content" },
        message: "must have required property '" + "observability.capture_content" + "'",
      };
      if (vErrors === null) {
        vErrors = [err107];
      } else {
        vErrors.push(err107);
      }
      errors++;
    }
    if (data["observability.trace_retention"] === undefined) {
      const err108 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "observability.trace_retention" },
        message: "must have required property '" + "observability.trace_retention" + "'",
      };
      if (vErrors === null) {
        vErrors = [err108];
      } else {
        vErrors.push(err108);
      }
      errors++;
    }
    if (data["usage.quota.stale_after"] === undefined) {
      const err109 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "usage.quota.stale_after" },
        message: "must have required property '" + "usage.quota.stale_after" + "'",
      };
      if (vErrors === null) {
        vErrors = [err109];
      } else {
        vErrors.push(err109);
      }
      errors++;
    }
    if (data["ledger.chain"] === undefined) {
      const err110 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "ledger.chain" },
        message: "must have required property '" + "ledger.chain" + "'",
      };
      if (vErrors === null) {
        vErrors = [err110];
      } else {
        vErrors.push(err110);
      }
      errors++;
    }
    if (data["artifacts.root"] === undefined) {
      const err111 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "artifacts.root" },
        message: "must have required property '" + "artifacts.root" + "'",
      };
      if (vErrors === null) {
        vErrors = [err111];
      } else {
        vErrors.push(err111);
      }
      errors++;
    }
    if (data["project.configuration"] === undefined) {
      const err112 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "project.configuration" },
        message: "must have required property '" + "project.configuration" + "'",
      };
      if (vErrors === null) {
        vErrors = [err112];
      } else {
        vErrors.push(err112);
      }
      errors++;
    }
    if (data["decide.local.endpoint"] === undefined) {
      const err113 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "decide.local.endpoint" },
        message: "must have required property '" + "decide.local.endpoint" + "'",
      };
      if (vErrors === null) {
        vErrors = [err113];
      } else {
        vErrors.push(err113);
      }
      errors++;
    }
    if (data["decide.local.model"] === undefined) {
      const err114 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "decide.local.model" },
        message: "must have required property '" + "decide.local.model" + "'",
      };
      if (vErrors === null) {
        vErrors = [err114];
      } else {
        vErrors.push(err114);
      }
      errors++;
    }
    if (data["decide.chains.{kind}"] === undefined) {
      const err115 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "decide.chains.{kind}" },
        message: "must have required property '" + "decide.chains.{kind}" + "'",
      };
      if (vErrors === null) {
        vErrors = [err115];
      } else {
        vErrors.push(err115);
      }
      errors++;
    }
    if (data["decide.thresholds.{kind}"] === undefined) {
      const err116 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "decide.thresholds.{kind}" },
        message: "must have required property '" + "decide.thresholds.{kind}" + "'",
      };
      if (vErrors === null) {
        vErrors = [err116];
      } else {
        vErrors.push(err116);
      }
      errors++;
    }
    if (data["decide.ship_gate.quorum_voters"] === undefined) {
      const err117 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "decide.ship_gate.quorum_voters" },
        message: "must have required property '" + "decide.ship_gate.quorum_voters" + "'",
      };
      if (vErrors === null) {
        vErrors = [err117];
      } else {
        vErrors.push(err117);
      }
      errors++;
    }
    if (data["auth.allow_token_in_sandbox.claude"] === undefined) {
      const err118 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "auth.allow_token_in_sandbox.claude" },
        message: "must have required property '" + "auth.allow_token_in_sandbox.claude" + "'",
      };
      if (vErrors === null) {
        vErrors = [err118];
      } else {
        vErrors.push(err118);
      }
      errors++;
    }
    if (data["auth.allow_token_in_sandbox.codex"] === undefined) {
      const err119 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "auth.allow_token_in_sandbox.codex" },
        message: "must have required property '" + "auth.allow_token_in_sandbox.codex" + "'",
      };
      if (vErrors === null) {
        vErrors = [err119];
      } else {
        vErrors.push(err119);
      }
      errors++;
    }
    if (data["auth.allow_token_in_sandbox.agy"] === undefined) {
      const err120 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "auth.allow_token_in_sandbox.agy" },
        message: "must have required property '" + "auth.allow_token_in_sandbox.agy" + "'",
      };
      if (vErrors === null) {
        vErrors = [err120];
      } else {
        vErrors.push(err120);
      }
      errors++;
    }
    if (data["decide.hosted.enabled"] === undefined) {
      const err121 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "decide.hosted.enabled" },
        message: "must have required property '" + "decide.hosted.enabled" + "'",
      };
      if (vErrors === null) {
        vErrors = [err121];
      } else {
        vErrors.push(err121);
      }
      errors++;
    }
    if (data["policy.widen.{ruleId}"] === undefined) {
      const err122 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "policy.widen.{ruleId}" },
        message: "must have required property '" + "policy.widen.{ruleId}" + "'",
      };
      if (vErrors === null) {
        vErrors = [err122];
      } else {
        vErrors.push(err122);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!func24.call(schema124.properties, key0)) {
        const err123 = {
          instancePath,
          schemaPath: "#/additionalProperties",
          keyword: "additionalProperties",
          params: { additionalProperty: key0 },
          message: "must NOT have additional properties",
        };
        if (vErrors === null) {
          vErrors = [err123];
        } else {
          vErrors.push(err123);
        }
        errors++;
      }
    }
    if (data["project.skills.follow"] !== undefined) {
      let data0 = data["project.skills.follow"];
      if (typeof data0 !== "string") {
        const err124 = {
          instancePath: instancePath + "/project.skills.follow",
          schemaPath: "#/properties/project.skills.follow/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err124];
        } else {
          vErrors.push(err124);
        }
        errors++;
      }
      if (!(data0 === "promoted" || data0 === "pinned")) {
        const err125 = {
          instancePath: instancePath + "/project.skills.follow",
          schemaPath: "#/properties/project.skills.follow/enum",
          keyword: "enum",
          params: { allowedValues: schema124.properties["project.skills.follow"].enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err125];
        } else {
          vErrors.push(err125);
        }
        errors++;
      }
    }
    if (data["project.skills.source"] !== undefined) {
      let data1 = data["project.skills.source"];
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
          const err126 = {
            instancePath: instancePath + "/project.skills.source",
            schemaPath: "urn:factory:common:Id:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
            message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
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
          instancePath: instancePath + "/project.skills.source",
          schemaPath: "urn:factory:common:Id:1/type",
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
    if (data["runtime.resolve_at"] !== undefined) {
      let data2 = data["runtime.resolve_at"];
      if (typeof data2 !== "string") {
        const err128 = {
          instancePath: instancePath + "/runtime.resolve_at",
          schemaPath: "#/properties/runtime.resolve_at/type",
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
      if (!(data2 === "stage" || data2 === "session")) {
        const err129 = {
          instancePath: instancePath + "/runtime.resolve_at",
          schemaPath: "#/properties/runtime.resolve_at/enum",
          keyword: "enum",
          params: { allowedValues: schema124.properties["runtime.resolve_at"].enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err129];
        } else {
          vErrors.push(err129);
        }
        errors++;
      }
    }
    if (data["project.work_types.{id}.pack_version"] !== undefined) {
      let data3 = data["project.work_types.{id}.pack_version"];
      if (data3 && typeof data3 == "object" && !Array.isArray(data3)) {
        for (const key1 in data3) {
          if (!pattern77.test(key1)) {
            const err130 = {
              instancePath: instancePath + "/project.work_types.{id}.pack_version",
              schemaPath: "#/properties/project.work_types.%7Bid%7D.pack_version/additionalProperties",
              keyword: "additionalProperties",
              params: { additionalProperty: key1 },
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
        for (const key2 in data3) {
          if (pattern77.test(key2)) {
            let data4 = data3[key2];
            if (typeof data4 === "string") {
              if (!pattern103.test(data4)) {
                const err131 = {
                  instancePath:
                    instancePath +
                    "/project.work_types.{id}.pack_version/" +
                    key2.replace(/~/g, "~0").replace(/\//g, "~1"),
                  schemaPath:
                    "#/properties/project.work_types.%7Bid%7D.pack_version/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/pattern",
                  keyword: "pattern",
                  params: { pattern: "^(latest-promoted|[0-9]+\\.[0-9]+\\.[0-9]+(-[0-9A-Za-z.-]+)?)$" },
                  message:
                    'must match pattern "' + "^(latest-promoted|[0-9]+\\.[0-9]+\\.[0-9]+(-[0-9A-Za-z.-]+)?)$" + '"',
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
                instancePath:
                  instancePath +
                  "/project.work_types.{id}.pack_version/" +
                  key2.replace(/~/g, "~0").replace(/\//g, "~1"),
                schemaPath:
                  "#/properties/project.work_types.%7Bid%7D.pack_version/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/type",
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
        }
      } else {
        const err133 = {
          instancePath: instancePath + "/project.work_types.{id}.pack_version",
          schemaPath: "#/properties/project.work_types.%7Bid%7D.pack_version/type",
          keyword: "type",
          params: { type: "object" },
          message: "must be object",
        };
        if (vErrors === null) {
          vErrors = [err133];
        } else {
          vErrors.push(err133);
        }
        errors++;
      }
    }
    if (data["pack.work_type.{id}.migrate_in_flight"] !== undefined) {
      let data5 = data["pack.work_type.{id}.migrate_in_flight"];
      if (data5 && typeof data5 == "object" && !Array.isArray(data5)) {
        for (const key3 in data5) {
          if (!pattern77.test(key3)) {
            const err134 = {
              instancePath: instancePath + "/pack.work_type.{id}.migrate_in_flight",
              schemaPath: "#/properties/pack.work_type.%7Bid%7D.migrate_in_flight/additionalProperties",
              keyword: "additionalProperties",
              params: { additionalProperty: key3 },
              message: "must NOT have additional properties",
            };
            if (vErrors === null) {
              vErrors = [err134];
            } else {
              vErrors.push(err134);
            }
            errors++;
          }
        }
        for (const key4 in data5) {
          if (pattern77.test(key4)) {
            let data6 = data5[key4];
            if (typeof data6 !== "string") {
              const err135 = {
                instancePath:
                  instancePath +
                  "/pack.work_type.{id}.migrate_in_flight/" +
                  key4.replace(/~/g, "~0").replace(/\//g, "~1"),
                schemaPath:
                  "#/properties/pack.work_type.%7Bid%7D.migrate_in_flight/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err135];
              } else {
                vErrors.push(err135);
              }
              errors++;
            }
            if (!(data6 === "never" || data6 === "eligible_boundary")) {
              const err136 = {
                instancePath:
                  instancePath +
                  "/pack.work_type.{id}.migrate_in_flight/" +
                  key4.replace(/~/g, "~0").replace(/\//g, "~1"),
                schemaPath:
                  "#/properties/pack.work_type.%7Bid%7D.migrate_in_flight/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/enum",
                keyword: "enum",
                params: {
                  allowedValues:
                    schema124.properties["pack.work_type.{id}.migrate_in_flight"].patternProperties[
                      "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$"
                    ].enum,
                },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err136];
              } else {
                vErrors.push(err136);
              }
              errors++;
            }
          }
        }
      } else {
        const err137 = {
          instancePath: instancePath + "/pack.work_type.{id}.migrate_in_flight",
          schemaPath: "#/properties/pack.work_type.%7Bid%7D.migrate_in_flight/type",
          keyword: "type",
          params: { type: "object" },
          message: "must be object",
        };
        if (vErrors === null) {
          vErrors = [err137];
        } else {
          vErrors.push(err137);
        }
        errors++;
      }
    }
    if (data["promotion.strategy.{kind}"] !== undefined) {
      let data7 = data["promotion.strategy.{kind}"];
      if (data7 && typeof data7 == "object" && !Array.isArray(data7)) {
        for (const key5 in data7) {
          if (!pattern77.test(key5)) {
            const err138 = {
              instancePath: instancePath + "/promotion.strategy.{kind}",
              schemaPath: "#/properties/promotion.strategy.%7Bkind%7D/additionalProperties",
              keyword: "additionalProperties",
              params: { additionalProperty: key5 },
              message: "must NOT have additional properties",
            };
            if (vErrors === null) {
              vErrors = [err138];
            } else {
              vErrors.push(err138);
            }
            errors++;
          }
        }
        for (const key6 in data7) {
          if (pattern77.test(key6)) {
            let data8 = data7[key6];
            if (typeof data8 !== "string") {
              const err139 = {
                instancePath:
                  instancePath + "/promotion.strategy.{kind}/" + key6.replace(/~/g, "~0").replace(/\//g, "~1"),
                schemaPath:
                  "#/properties/promotion.strategy.%7Bkind%7D/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/type",
                keyword: "type",
                params: { type: "string" },
                message: "must be string",
              };
              if (vErrors === null) {
                vErrors = [err139];
              } else {
                vErrors.push(err139);
              }
              errors++;
            }
            if (!(data8 === "all_at_once" || data8 === "canary")) {
              const err140 = {
                instancePath:
                  instancePath + "/promotion.strategy.{kind}/" + key6.replace(/~/g, "~0").replace(/\//g, "~1"),
                schemaPath:
                  "#/properties/promotion.strategy.%7Bkind%7D/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/enum",
                keyword: "enum",
                params: {
                  allowedValues:
                    schema124.properties["promotion.strategy.{kind}"].patternProperties[
                      "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$"
                    ].enum,
                },
                message: "must be equal to one of the allowed values",
              };
              if (vErrors === null) {
                vErrors = [err140];
              } else {
                vErrors.push(err140);
              }
              errors++;
            }
          }
        }
      } else {
        const err141 = {
          instancePath: instancePath + "/promotion.strategy.{kind}",
          schemaPath: "#/properties/promotion.strategy.%7Bkind%7D/type",
          keyword: "type",
          params: { type: "object" },
          message: "must be object",
        };
        if (vErrors === null) {
          vErrors = [err141];
        } else {
          vErrors.push(err141);
        }
        errors++;
      }
    }
    if (data["machine.release.channel"] !== undefined) {
      let data9 = data["machine.release.channel"];
      if (typeof data9 !== "string") {
        const err142 = {
          instancePath: instancePath + "/machine.release.channel",
          schemaPath: "#/properties/machine.release.channel/type",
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
      if (!(data9 === "stable" || data9 === "candidate")) {
        const err143 = {
          instancePath: instancePath + "/machine.release.channel",
          schemaPath: "#/properties/machine.release.channel/enum",
          keyword: "enum",
          params: { allowedValues: schema124.properties["machine.release.channel"].enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err143];
        } else {
          vErrors.push(err143);
        }
        errors++;
      }
    }
    if (data["project.release.allow_canary"] !== undefined) {
      if (typeof data["project.release.allow_canary"] !== "boolean") {
        const err144 = {
          instancePath: instancePath + "/project.release.allow_canary",
          schemaPath: "#/properties/project.release.allow_canary/type",
          keyword: "type",
          params: { type: "boolean" },
          message: "must be boolean",
        };
        if (vErrors === null) {
          vErrors = [err144];
        } else {
          vErrors.push(err144);
        }
        errors++;
      }
    }
    if (data["user.release.canary_scope"] !== undefined) {
      let data11 = data["user.release.canary_scope"];
      if (data11 && typeof data11 == "object" && !Array.isArray(data11)) {
        if (data11.work_types === undefined) {
          const err145 = {
            instancePath: instancePath + "/user.release.canary_scope",
            schemaPath: "#/properties/user.release.canary_scope/required",
            keyword: "required",
            params: { missingProperty: "work_types" },
            message: "must have required property '" + "work_types" + "'",
          };
          if (vErrors === null) {
            vErrors = [err145];
          } else {
            vErrors.push(err145);
          }
          errors++;
        }
        if (data11.share === undefined) {
          const err146 = {
            instancePath: instancePath + "/user.release.canary_scope",
            schemaPath: "#/properties/user.release.canary_scope/required",
            keyword: "required",
            params: { missingProperty: "share" },
            message: "must have required property '" + "share" + "'",
          };
          if (vErrors === null) {
            vErrors = [err146];
          } else {
            vErrors.push(err146);
          }
          errors++;
        }
        if (data11.soak_runs === undefined) {
          const err147 = {
            instancePath: instancePath + "/user.release.canary_scope",
            schemaPath: "#/properties/user.release.canary_scope/required",
            keyword: "required",
            params: { missingProperty: "soak_runs" },
            message: "must have required property '" + "soak_runs" + "'",
          };
          if (vErrors === null) {
            vErrors = [err147];
          } else {
            vErrors.push(err147);
          }
          errors++;
        }
        if (data11.reversible_only === undefined) {
          const err148 = {
            instancePath: instancePath + "/user.release.canary_scope",
            schemaPath: "#/properties/user.release.canary_scope/required",
            keyword: "required",
            params: { missingProperty: "reversible_only" },
            message: "must have required property '" + "reversible_only" + "'",
          };
          if (vErrors === null) {
            vErrors = [err148];
          } else {
            vErrors.push(err148);
          }
          errors++;
        }
        for (const key7 in data11) {
          if (!(key7 === "work_types" || key7 === "share" || key7 === "soak_runs" || key7 === "reversible_only")) {
            const err149 = {
              instancePath: instancePath + "/user.release.canary_scope",
              schemaPath: "#/properties/user.release.canary_scope/additionalProperties",
              keyword: "additionalProperties",
              params: { additionalProperty: key7 },
              message: "must NOT have additional properties",
            };
            if (vErrors === null) {
              vErrors = [err149];
            } else {
              vErrors.push(err149);
            }
            errors++;
          }
        }
        if (data11.work_types !== undefined) {
          let data12 = data11.work_types;
          if (Array.isArray(data12)) {
            const len0 = data12.length;
            for (let i0 = 0; i0 < len0; i0++) {
              let data13 = data12[i0];
              if (typeof data13 === "string") {
                if (!pattern108.test(data13)) {
                  const err150 = {
                    instancePath: instancePath + "/user.release.canary_scope/work_types/" + i0,
                    schemaPath: "#/properties/user.release.canary_scope/properties/work_types/items/pattern",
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
                  instancePath: instancePath + "/user.release.canary_scope/work_types/" + i0,
                  schemaPath: "#/properties/user.release.canary_scope/properties/work_types/items/type",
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
              instancePath: instancePath + "/user.release.canary_scope/work_types",
              schemaPath: "#/properties/user.release.canary_scope/properties/work_types/type",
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
        if (data11.share !== undefined) {
          let data14 = data11.share;
          if (typeof data14 == "number" && isFinite(data14)) {
            if (data14 > 1 || isNaN(data14)) {
              const err153 = {
                instancePath: instancePath + "/user.release.canary_scope/share",
                schemaPath: "#/properties/user.release.canary_scope/properties/share/maximum",
                keyword: "maximum",
                params: { comparison: "<=", limit: 1 },
                message: "must be <= 1",
              };
              if (vErrors === null) {
                vErrors = [err153];
              } else {
                vErrors.push(err153);
              }
              errors++;
            }
            if (data14 < 0 || isNaN(data14)) {
              const err154 = {
                instancePath: instancePath + "/user.release.canary_scope/share",
                schemaPath: "#/properties/user.release.canary_scope/properties/share/minimum",
                keyword: "minimum",
                params: { comparison: ">=", limit: 0 },
                message: "must be >= 0",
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
              instancePath: instancePath + "/user.release.canary_scope/share",
              schemaPath: "#/properties/user.release.canary_scope/properties/share/type",
              keyword: "type",
              params: { type: "number" },
              message: "must be number",
            };
            if (vErrors === null) {
              vErrors = [err155];
            } else {
              vErrors.push(err155);
            }
            errors++;
          }
        }
        if (data11.soak_runs !== undefined) {
          let data15 = data11.soak_runs;
          if (!(typeof data15 == "number" && !(data15 % 1) && !isNaN(data15) && isFinite(data15))) {
            const err156 = {
              instancePath: instancePath + "/user.release.canary_scope/soak_runs",
              schemaPath: "#/properties/user.release.canary_scope/properties/soak_runs/type",
              keyword: "type",
              params: { type: "integer" },
              message: "must be integer",
            };
            if (vErrors === null) {
              vErrors = [err156];
            } else {
              vErrors.push(err156);
            }
            errors++;
          }
          if (typeof data15 == "number" && isFinite(data15)) {
            if (data15 > 9007199254740991 || isNaN(data15)) {
              const err157 = {
                instancePath: instancePath + "/user.release.canary_scope/soak_runs",
                schemaPath: "#/properties/user.release.canary_scope/properties/soak_runs/maximum",
                keyword: "maximum",
                params: { comparison: "<=", limit: 9007199254740991 },
                message: "must be <= 9007199254740991",
              };
              if (vErrors === null) {
                vErrors = [err157];
              } else {
                vErrors.push(err157);
              }
              errors++;
            }
            if (data15 < 1 || isNaN(data15)) {
              const err158 = {
                instancePath: instancePath + "/user.release.canary_scope/soak_runs",
                schemaPath: "#/properties/user.release.canary_scope/properties/soak_runs/minimum",
                keyword: "minimum",
                params: { comparison: ">=", limit: 1 },
                message: "must be >= 1",
              };
              if (vErrors === null) {
                vErrors = [err158];
              } else {
                vErrors.push(err158);
              }
              errors++;
            }
          }
        }
        if (data11.reversible_only !== undefined) {
          if (typeof data11.reversible_only !== "boolean") {
            const err159 = {
              instancePath: instancePath + "/user.release.canary_scope/reversible_only",
              schemaPath: "#/properties/user.release.canary_scope/properties/reversible_only/type",
              keyword: "type",
              params: { type: "boolean" },
              message: "must be boolean",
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
          instancePath: instancePath + "/user.release.canary_scope",
          schemaPath: "#/properties/user.release.canary_scope/type",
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
    if (data["user.release.promote_after"] !== undefined) {
      let data17 = data["user.release.promote_after"];
      if (data17 && typeof data17 == "object" && !Array.isArray(data17)) {
        if (data17.exposed_items === undefined) {
          const err161 = {
            instancePath: instancePath + "/user.release.promote_after",
            schemaPath: "#/properties/user.release.promote_after/required",
            keyword: "required",
            params: { missingProperty: "exposed_items" },
            message: "must have required property '" + "exposed_items" + "'",
          };
          if (vErrors === null) {
            vErrors = [err161];
          } else {
            vErrors.push(err161);
          }
          errors++;
        }
        if (data17.max_failures === undefined) {
          const err162 = {
            instancePath: instancePath + "/user.release.promote_after",
            schemaPath: "#/properties/user.release.promote_after/required",
            keyword: "required",
            params: { missingProperty: "max_failures" },
            message: "must have required property '" + "max_failures" + "'",
          };
          if (vErrors === null) {
            vErrors = [err162];
          } else {
            vErrors.push(err162);
          }
          errors++;
        }
        if (data17.required_capabilities_exercised === undefined) {
          const err163 = {
            instancePath: instancePath + "/user.release.promote_after",
            schemaPath: "#/properties/user.release.promote_after/required",
            keyword: "required",
            params: { missingProperty: "required_capabilities_exercised" },
            message: "must have required property '" + "required_capabilities_exercised" + "'",
          };
          if (vErrors === null) {
            vErrors = [err163];
          } else {
            vErrors.push(err163);
          }
          errors++;
        }
        for (const key8 in data17) {
          if (!(key8 === "exposed_items" || key8 === "max_failures" || key8 === "required_capabilities_exercised")) {
            const err164 = {
              instancePath: instancePath + "/user.release.promote_after",
              schemaPath: "#/properties/user.release.promote_after/additionalProperties",
              keyword: "additionalProperties",
              params: { additionalProperty: key8 },
              message: "must NOT have additional properties",
            };
            if (vErrors === null) {
              vErrors = [err164];
            } else {
              vErrors.push(err164);
            }
            errors++;
          }
        }
        if (data17.exposed_items !== undefined) {
          let data18 = data17.exposed_items;
          if (!(typeof data18 == "number" && !(data18 % 1) && !isNaN(data18) && isFinite(data18))) {
            const err165 = {
              instancePath: instancePath + "/user.release.promote_after/exposed_items",
              schemaPath: "#/properties/user.release.promote_after/properties/exposed_items/type",
              keyword: "type",
              params: { type: "integer" },
              message: "must be integer",
            };
            if (vErrors === null) {
              vErrors = [err165];
            } else {
              vErrors.push(err165);
            }
            errors++;
          }
          if (typeof data18 == "number" && isFinite(data18)) {
            if (data18 > 9007199254740991 || isNaN(data18)) {
              const err166 = {
                instancePath: instancePath + "/user.release.promote_after/exposed_items",
                schemaPath: "#/properties/user.release.promote_after/properties/exposed_items/maximum",
                keyword: "maximum",
                params: { comparison: "<=", limit: 9007199254740991 },
                message: "must be <= 9007199254740991",
              };
              if (vErrors === null) {
                vErrors = [err166];
              } else {
                vErrors.push(err166);
              }
              errors++;
            }
            if (data18 < 1 || isNaN(data18)) {
              const err167 = {
                instancePath: instancePath + "/user.release.promote_after/exposed_items",
                schemaPath: "#/properties/user.release.promote_after/properties/exposed_items/minimum",
                keyword: "minimum",
                params: { comparison: ">=", limit: 1 },
                message: "must be >= 1",
              };
              if (vErrors === null) {
                vErrors = [err167];
              } else {
                vErrors.push(err167);
              }
              errors++;
            }
          }
        }
        if (data17.max_failures !== undefined) {
          let data19 = data17.max_failures;
          if (!(typeof data19 == "number" && !(data19 % 1) && !isNaN(data19) && isFinite(data19))) {
            const err168 = {
              instancePath: instancePath + "/user.release.promote_after/max_failures",
              schemaPath: "#/properties/user.release.promote_after/properties/max_failures/type",
              keyword: "type",
              params: { type: "integer" },
              message: "must be integer",
            };
            if (vErrors === null) {
              vErrors = [err168];
            } else {
              vErrors.push(err168);
            }
            errors++;
          }
          if (typeof data19 == "number" && isFinite(data19)) {
            if (data19 > 9007199254740991 || isNaN(data19)) {
              const err169 = {
                instancePath: instancePath + "/user.release.promote_after/max_failures",
                schemaPath: "#/properties/user.release.promote_after/properties/max_failures/maximum",
                keyword: "maximum",
                params: { comparison: "<=", limit: 9007199254740991 },
                message: "must be <= 9007199254740991",
              };
              if (vErrors === null) {
                vErrors = [err169];
              } else {
                vErrors.push(err169);
              }
              errors++;
            }
            if (data19 < 0 || isNaN(data19)) {
              const err170 = {
                instancePath: instancePath + "/user.release.promote_after/max_failures",
                schemaPath: "#/properties/user.release.promote_after/properties/max_failures/minimum",
                keyword: "minimum",
                params: { comparison: ">=", limit: 0 },
                message: "must be >= 0",
              };
              if (vErrors === null) {
                vErrors = [err170];
              } else {
                vErrors.push(err170);
              }
              errors++;
            }
          }
        }
        if (data17.required_capabilities_exercised !== undefined) {
          if (typeof data17.required_capabilities_exercised !== "boolean") {
            const err171 = {
              instancePath: instancePath + "/user.release.promote_after/required_capabilities_exercised",
              schemaPath: "#/properties/user.release.promote_after/properties/required_capabilities_exercised/type",
              keyword: "type",
              params: { type: "boolean" },
              message: "must be boolean",
            };
            if (vErrors === null) {
              vErrors = [err171];
            } else {
              vErrors.push(err171);
            }
            errors++;
          }
        }
      } else {
        const err172 = {
          instancePath: instancePath + "/user.release.promote_after",
          schemaPath: "#/properties/user.release.promote_after/type",
          keyword: "type",
          params: { type: "object" },
          message: "must be object",
        };
        if (vErrors === null) {
          vErrors = [err172];
        } else {
          vErrors.push(err172);
        }
        errors++;
      }
    }
    if (data["user.release.rollback_on"] !== undefined) {
      let data21 = data["user.release.rollback_on"];
      if (data21 && typeof data21 == "object" && !Array.isArray(data21)) {
        if (data21.same_signature_occurrences === undefined) {
          const err173 = {
            instancePath: instancePath + "/user.release.rollback_on",
            schemaPath: "#/properties/user.release.rollback_on/required",
            keyword: "required",
            params: { missingProperty: "same_signature_occurrences" },
            message: "must have required property '" + "same_signature_occurrences" + "'",
          };
          if (vErrors === null) {
            vErrors = [err173];
          } else {
            vErrors.push(err173);
          }
          errors++;
        }
        for (const key9 in data21) {
          if (!(key9 === "same_signature_occurrences")) {
            const err174 = {
              instancePath: instancePath + "/user.release.rollback_on",
              schemaPath: "#/properties/user.release.rollback_on/additionalProperties",
              keyword: "additionalProperties",
              params: { additionalProperty: key9 },
              message: "must NOT have additional properties",
            };
            if (vErrors === null) {
              vErrors = [err174];
            } else {
              vErrors.push(err174);
            }
            errors++;
          }
        }
        if (data21.same_signature_occurrences !== undefined) {
          let data22 = data21.same_signature_occurrences;
          if (!(typeof data22 == "number" && !(data22 % 1) && !isNaN(data22) && isFinite(data22))) {
            const err175 = {
              instancePath: instancePath + "/user.release.rollback_on/same_signature_occurrences",
              schemaPath: "#/properties/user.release.rollback_on/properties/same_signature_occurrences/type",
              keyword: "type",
              params: { type: "integer" },
              message: "must be integer",
            };
            if (vErrors === null) {
              vErrors = [err175];
            } else {
              vErrors.push(err175);
            }
            errors++;
          }
          if (typeof data22 == "number" && isFinite(data22)) {
            if (data22 > 9007199254740991 || isNaN(data22)) {
              const err176 = {
                instancePath: instancePath + "/user.release.rollback_on/same_signature_occurrences",
                schemaPath: "#/properties/user.release.rollback_on/properties/same_signature_occurrences/maximum",
                keyword: "maximum",
                params: { comparison: "<=", limit: 9007199254740991 },
                message: "must be <= 9007199254740991",
              };
              if (vErrors === null) {
                vErrors = [err176];
              } else {
                vErrors.push(err176);
              }
              errors++;
            }
            if (data22 < 1 || isNaN(data22)) {
              const err177 = {
                instancePath: instancePath + "/user.release.rollback_on/same_signature_occurrences",
                schemaPath: "#/properties/user.release.rollback_on/properties/same_signature_occurrences/minimum",
                keyword: "minimum",
                params: { comparison: ">=", limit: 1 },
                message: "must be >= 1",
              };
              if (vErrors === null) {
                vErrors = [err177];
              } else {
                vErrors.push(err177);
              }
              errors++;
            }
          }
        }
      } else {
        const err178 = {
          instancePath: instancePath + "/user.release.rollback_on",
          schemaPath: "#/properties/user.release.rollback_on/type",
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
    }
    if (data["user.release.auto_rollback"] !== undefined) {
      if (typeof data["user.release.auto_rollback"] !== "boolean") {
        const err179 = {
          instancePath: instancePath + "/user.release.auto_rollback",
          schemaPath: "#/properties/user.release.auto_rollback/type",
          keyword: "type",
          params: { type: "boolean" },
          message: "must be boolean",
        };
        if (vErrors === null) {
          vErrors = [err179];
        } else {
          vErrors.push(err179);
        }
        errors++;
      }
    }
    if (data["user.release.max_live_builds"] !== undefined) {
      let data24 = data["user.release.max_live_builds"];
      if (!(typeof data24 == "number" && !(data24 % 1) && !isNaN(data24) && isFinite(data24))) {
        const err180 = {
          instancePath: instancePath + "/user.release.max_live_builds",
          schemaPath: "#/properties/user.release.max_live_builds/type",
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
      if (typeof data24 == "number" && isFinite(data24)) {
        if (data24 > 2 || isNaN(data24)) {
          const err181 = {
            instancePath: instancePath + "/user.release.max_live_builds",
            schemaPath: "#/properties/user.release.max_live_builds/maximum",
            keyword: "maximum",
            params: { comparison: "<=", limit: 2 },
            message: "must be <= 2",
          };
          if (vErrors === null) {
            vErrors = [err181];
          } else {
            vErrors.push(err181);
          }
          errors++;
        }
        if (data24 < 1 || isNaN(data24)) {
          const err182 = {
            instancePath: instancePath + "/user.release.max_live_builds",
            schemaPath: "#/properties/user.release.max_live_builds/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 1 },
            message: "must be >= 1",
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
    if (data["user.evals.schedule"] !== undefined) {
      let data25 = data["user.evals.schedule"];
      if (data25 && typeof data25 == "object" && !Array.isArray(data25)) {
        if (data25.nightly === undefined) {
          const err183 = {
            instancePath: instancePath + "/user.evals.schedule",
            schemaPath: "#/properties/user.evals.schedule/required",
            keyword: "required",
            params: { missingProperty: "nightly" },
            message: "must have required property '" + "nightly" + "'",
          };
          if (vErrors === null) {
            vErrors = [err183];
          } else {
            vErrors.push(err183);
          }
          errors++;
        }
        if (data25.on_candidate_change === undefined) {
          const err184 = {
            instancePath: instancePath + "/user.evals.schedule",
            schemaPath: "#/properties/user.evals.schedule/required",
            keyword: "required",
            params: { missingProperty: "on_candidate_change" },
            message: "must have required property '" + "on_candidate_change" + "'",
          };
          if (vErrors === null) {
            vErrors = [err184];
          } else {
            vErrors.push(err184);
          }
          errors++;
        }
        for (const key10 in data25) {
          if (!(key10 === "nightly" || key10 === "on_candidate_change")) {
            const err185 = {
              instancePath: instancePath + "/user.evals.schedule",
              schemaPath: "#/properties/user.evals.schedule/additionalProperties",
              keyword: "additionalProperties",
              params: { additionalProperty: key10 },
              message: "must NOT have additional properties",
            };
            if (vErrors === null) {
              vErrors = [err185];
            } else {
              vErrors.push(err185);
            }
            errors++;
          }
        }
        if (data25.nightly !== undefined) {
          if (typeof data25.nightly !== "boolean") {
            const err186 = {
              instancePath: instancePath + "/user.evals.schedule/nightly",
              schemaPath: "#/properties/user.evals.schedule/properties/nightly/type",
              keyword: "type",
              params: { type: "boolean" },
              message: "must be boolean",
            };
            if (vErrors === null) {
              vErrors = [err186];
            } else {
              vErrors.push(err186);
            }
            errors++;
          }
        }
        if (data25.on_candidate_change !== undefined) {
          if (typeof data25.on_candidate_change !== "boolean") {
            const err187 = {
              instancePath: instancePath + "/user.evals.schedule/on_candidate_change",
              schemaPath: "#/properties/user.evals.schedule/properties/on_candidate_change/type",
              keyword: "type",
              params: { type: "boolean" },
              message: "must be boolean",
            };
            if (vErrors === null) {
              vErrors = [err187];
            } else {
              vErrors.push(err187);
            }
            errors++;
          }
        }
      } else {
        const err188 = {
          instancePath: instancePath + "/user.evals.schedule",
          schemaPath: "#/properties/user.evals.schedule/type",
          keyword: "type",
          params: { type: "object" },
          message: "must be object",
        };
        if (vErrors === null) {
          vErrors = [err188];
        } else {
          vErrors.push(err188);
        }
        errors++;
      }
    }
    if (data["providers.cli_update_cadence"] !== undefined) {
      let data28 = data["providers.cli_update_cadence"];
      if (typeof data28 === "string") {
        if (!pattern109.test(data28)) {
          const err189 = {
            instancePath: instancePath + "/providers.cli_update_cadence",
            schemaPath: "urn:factory:common:Duration:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[0-9]+(ms|s|m|h|d|mo)$" },
            message: 'must match pattern "' + "^[0-9]+(ms|s|m|h|d|mo)$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err189];
          } else {
            vErrors.push(err189);
          }
          errors++;
        }
      } else {
        const err190 = {
          instancePath: instancePath + "/providers.cli_update_cadence",
          schemaPath: "urn:factory:common:Duration:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err190];
        } else {
          vErrors.push(err190);
        }
        errors++;
      }
    }
    if (data["contracts.supported_majors"] !== undefined) {
      let data29 = data["contracts.supported_majors"];
      if (!(typeof data29 == "number" && !(data29 % 1) && !isNaN(data29) && isFinite(data29))) {
        const err191 = {
          instancePath: instancePath + "/contracts.supported_majors",
          schemaPath: "#/properties/contracts.supported_majors/type",
          keyword: "type",
          params: { type: "integer" },
          message: "must be integer",
        };
        if (vErrors === null) {
          vErrors = [err191];
        } else {
          vErrors.push(err191);
        }
        errors++;
      }
      if (typeof data29 == "number" && isFinite(data29)) {
        if (data29 > 9007199254740991 || isNaN(data29)) {
          const err192 = {
            instancePath: instancePath + "/contracts.supported_majors",
            schemaPath: "#/properties/contracts.supported_majors/maximum",
            keyword: "maximum",
            params: { comparison: "<=", limit: 9007199254740991 },
            message: "must be <= 9007199254740991",
          };
          if (vErrors === null) {
            vErrors = [err192];
          } else {
            vErrors.push(err192);
          }
          errors++;
        }
        if (data29 < 1 || isNaN(data29)) {
          const err193 = {
            instancePath: instancePath + "/contracts.supported_majors",
            schemaPath: "#/properties/contracts.supported_majors/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 1 },
            message: "must be >= 1",
          };
          if (vErrors === null) {
            vErrors = [err193];
          } else {
            vErrors.push(err193);
          }
          errors++;
        }
      }
    }
    if (data["machine.parallelism.max_sessions"] !== undefined) {
      let data30 = data["machine.parallelism.max_sessions"];
      if (!(typeof data30 == "number" && !(data30 % 1) && !isNaN(data30) && isFinite(data30))) {
        const err194 = {
          instancePath: instancePath + "/machine.parallelism.max_sessions",
          schemaPath: "#/properties/machine.parallelism.max_sessions/type",
          keyword: "type",
          params: { type: "integer" },
          message: "must be integer",
        };
        if (vErrors === null) {
          vErrors = [err194];
        } else {
          vErrors.push(err194);
        }
        errors++;
      }
      if (typeof data30 == "number" && isFinite(data30)) {
        if (data30 > 9007199254740991 || isNaN(data30)) {
          const err195 = {
            instancePath: instancePath + "/machine.parallelism.max_sessions",
            schemaPath: "#/properties/machine.parallelism.max_sessions/maximum",
            keyword: "maximum",
            params: { comparison: "<=", limit: 9007199254740991 },
            message: "must be <= 9007199254740991",
          };
          if (vErrors === null) {
            vErrors = [err195];
          } else {
            vErrors.push(err195);
          }
          errors++;
        }
        if (data30 < 1 || isNaN(data30)) {
          const err196 = {
            instancePath: instancePath + "/machine.parallelism.max_sessions",
            schemaPath: "#/properties/machine.parallelism.max_sessions/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 1 },
            message: "must be >= 1",
          };
          if (vErrors === null) {
            vErrors = [err196];
          } else {
            vErrors.push(err196);
          }
          errors++;
        }
      }
    }
    if (data["machine.parallelism.provider.claude"] !== undefined) {
      let data31 = data["machine.parallelism.provider.claude"];
      if (!(typeof data31 == "number" && !(data31 % 1) && !isNaN(data31) && isFinite(data31))) {
        const err197 = {
          instancePath: instancePath + "/machine.parallelism.provider.claude",
          schemaPath: "#/properties/machine.parallelism.provider.claude/type",
          keyword: "type",
          params: { type: "integer" },
          message: "must be integer",
        };
        if (vErrors === null) {
          vErrors = [err197];
        } else {
          vErrors.push(err197);
        }
        errors++;
      }
      if (typeof data31 == "number" && isFinite(data31)) {
        if (data31 > 9007199254740991 || isNaN(data31)) {
          const err198 = {
            instancePath: instancePath + "/machine.parallelism.provider.claude",
            schemaPath: "#/properties/machine.parallelism.provider.claude/maximum",
            keyword: "maximum",
            params: { comparison: "<=", limit: 9007199254740991 },
            message: "must be <= 9007199254740991",
          };
          if (vErrors === null) {
            vErrors = [err198];
          } else {
            vErrors.push(err198);
          }
          errors++;
        }
        if (data31 < 1 || isNaN(data31)) {
          const err199 = {
            instancePath: instancePath + "/machine.parallelism.provider.claude",
            schemaPath: "#/properties/machine.parallelism.provider.claude/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 1 },
            message: "must be >= 1",
          };
          if (vErrors === null) {
            vErrors = [err199];
          } else {
            vErrors.push(err199);
          }
          errors++;
        }
      }
    }
    if (data["machine.parallelism.provider.codex"] !== undefined) {
      let data32 = data["machine.parallelism.provider.codex"];
      if (!(typeof data32 == "number" && !(data32 % 1) && !isNaN(data32) && isFinite(data32))) {
        const err200 = {
          instancePath: instancePath + "/machine.parallelism.provider.codex",
          schemaPath: "#/properties/machine.parallelism.provider.codex/type",
          keyword: "type",
          params: { type: "integer" },
          message: "must be integer",
        };
        if (vErrors === null) {
          vErrors = [err200];
        } else {
          vErrors.push(err200);
        }
        errors++;
      }
      if (typeof data32 == "number" && isFinite(data32)) {
        if (data32 > 9007199254740991 || isNaN(data32)) {
          const err201 = {
            instancePath: instancePath + "/machine.parallelism.provider.codex",
            schemaPath: "#/properties/machine.parallelism.provider.codex/maximum",
            keyword: "maximum",
            params: { comparison: "<=", limit: 9007199254740991 },
            message: "must be <= 9007199254740991",
          };
          if (vErrors === null) {
            vErrors = [err201];
          } else {
            vErrors.push(err201);
          }
          errors++;
        }
        if (data32 < 1 || isNaN(data32)) {
          const err202 = {
            instancePath: instancePath + "/machine.parallelism.provider.codex",
            schemaPath: "#/properties/machine.parallelism.provider.codex/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 1 },
            message: "must be >= 1",
          };
          if (vErrors === null) {
            vErrors = [err202];
          } else {
            vErrors.push(err202);
          }
          errors++;
        }
      }
    }
    if (data["machine.parallelism.provider.agy"] !== undefined) {
      let data33 = data["machine.parallelism.provider.agy"];
      if (!(typeof data33 == "number" && !(data33 % 1) && !isNaN(data33) && isFinite(data33))) {
        const err203 = {
          instancePath: instancePath + "/machine.parallelism.provider.agy",
          schemaPath: "#/properties/machine.parallelism.provider.agy/type",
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
      if (typeof data33 == "number" && isFinite(data33)) {
        if (data33 > 9007199254740991 || isNaN(data33)) {
          const err204 = {
            instancePath: instancePath + "/machine.parallelism.provider.agy",
            schemaPath: "#/properties/machine.parallelism.provider.agy/maximum",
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
        if (data33 < 1 || isNaN(data33)) {
          const err205 = {
            instancePath: instancePath + "/machine.parallelism.provider.agy",
            schemaPath: "#/properties/machine.parallelism.provider.agy/minimum",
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
    if (data["machine.concurrency.communicator_reserve"] !== undefined) {
      let data34 = data["machine.concurrency.communicator_reserve"];
      if (!(typeof data34 == "number" && !(data34 % 1) && !isNaN(data34) && isFinite(data34))) {
        const err206 = {
          instancePath: instancePath + "/machine.concurrency.communicator_reserve",
          schemaPath: "#/properties/machine.concurrency.communicator_reserve/type",
          keyword: "type",
          params: { type: "integer" },
          message: "must be integer",
        };
        if (vErrors === null) {
          vErrors = [err206];
        } else {
          vErrors.push(err206);
        }
        errors++;
      }
      if (typeof data34 == "number" && isFinite(data34)) {
        if (data34 > 9007199254740991 || isNaN(data34)) {
          const err207 = {
            instancePath: instancePath + "/machine.concurrency.communicator_reserve",
            schemaPath: "#/properties/machine.concurrency.communicator_reserve/maximum",
            keyword: "maximum",
            params: { comparison: "<=", limit: 9007199254740991 },
            message: "must be <= 9007199254740991",
          };
          if (vErrors === null) {
            vErrors = [err207];
          } else {
            vErrors.push(err207);
          }
          errors++;
        }
        if (data34 < 1 || isNaN(data34)) {
          const err208 = {
            instancePath: instancePath + "/machine.concurrency.communicator_reserve",
            schemaPath: "#/properties/machine.concurrency.communicator_reserve/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 1 },
            message: "must be >= 1",
          };
          if (vErrors === null) {
            vErrors = [err208];
          } else {
            vErrors.push(err208);
          }
          errors++;
        }
      }
    }
    if (data["user.parallelism.global_max"] !== undefined) {
      let data35 = data["user.parallelism.global_max"];
      if (!(typeof data35 == "number" && !(data35 % 1) && !isNaN(data35) && isFinite(data35))) {
        const err209 = {
          instancePath: instancePath + "/user.parallelism.global_max",
          schemaPath: "#/properties/user.parallelism.global_max/type",
          keyword: "type",
          params: { type: "integer" },
          message: "must be integer",
        };
        if (vErrors === null) {
          vErrors = [err209];
        } else {
          vErrors.push(err209);
        }
        errors++;
      }
      if (typeof data35 == "number" && isFinite(data35)) {
        if (data35 > 9007199254740991 || isNaN(data35)) {
          const err210 = {
            instancePath: instancePath + "/user.parallelism.global_max",
            schemaPath: "#/properties/user.parallelism.global_max/maximum",
            keyword: "maximum",
            params: { comparison: "<=", limit: 9007199254740991 },
            message: "must be <= 9007199254740991",
          };
          if (vErrors === null) {
            vErrors = [err210];
          } else {
            vErrors.push(err210);
          }
          errors++;
        }
        if (data35 < 1 || isNaN(data35)) {
          const err211 = {
            instancePath: instancePath + "/user.parallelism.global_max",
            schemaPath: "#/properties/user.parallelism.global_max/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 1 },
            message: "must be >= 1",
          };
          if (vErrors === null) {
            vErrors = [err211];
          } else {
            vErrors.push(err211);
          }
          errors++;
        }
      }
    }
    if (data["project.parallelism.max_sessions"] !== undefined) {
      let data36 = data["project.parallelism.max_sessions"];
      if (!(typeof data36 == "number" && !(data36 % 1) && !isNaN(data36) && isFinite(data36))) {
        const err212 = {
          instancePath: instancePath + "/project.parallelism.max_sessions",
          schemaPath: "#/properties/project.parallelism.max_sessions/type",
          keyword: "type",
          params: { type: "integer" },
          message: "must be integer",
        };
        if (vErrors === null) {
          vErrors = [err212];
        } else {
          vErrors.push(err212);
        }
        errors++;
      }
      if (typeof data36 == "number" && isFinite(data36)) {
        if (data36 > 9007199254740991 || isNaN(data36)) {
          const err213 = {
            instancePath: instancePath + "/project.parallelism.max_sessions",
            schemaPath: "#/properties/project.parallelism.max_sessions/maximum",
            keyword: "maximum",
            params: { comparison: "<=", limit: 9007199254740991 },
            message: "must be <= 9007199254740991",
          };
          if (vErrors === null) {
            vErrors = [err213];
          } else {
            vErrors.push(err213);
          }
          errors++;
        }
        if (data36 < 1 || isNaN(data36)) {
          const err214 = {
            instancePath: instancePath + "/project.parallelism.max_sessions",
            schemaPath: "#/properties/project.parallelism.max_sessions/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 1 },
            message: "must be >= 1",
          };
          if (vErrors === null) {
            vErrors = [err214];
          } else {
            vErrors.push(err214);
          }
          errors++;
        }
      }
    }
    if (data["project.parallelism.per_item"] !== undefined) {
      let data37 = data["project.parallelism.per_item"];
      if (!(typeof data37 == "number" && !(data37 % 1) && !isNaN(data37) && isFinite(data37))) {
        const err215 = {
          instancePath: instancePath + "/project.parallelism.per_item",
          schemaPath: "#/properties/project.parallelism.per_item/type",
          keyword: "type",
          params: { type: "integer" },
          message: "must be integer",
        };
        if (vErrors === null) {
          vErrors = [err215];
        } else {
          vErrors.push(err215);
        }
        errors++;
      }
      if (typeof data37 == "number" && isFinite(data37)) {
        if (data37 > 9007199254740991 || isNaN(data37)) {
          const err216 = {
            instancePath: instancePath + "/project.parallelism.per_item",
            schemaPath: "#/properties/project.parallelism.per_item/maximum",
            keyword: "maximum",
            params: { comparison: "<=", limit: 9007199254740991 },
            message: "must be <= 9007199254740991",
          };
          if (vErrors === null) {
            vErrors = [err216];
          } else {
            vErrors.push(err216);
          }
          errors++;
        }
        if (data37 < 1 || isNaN(data37)) {
          const err217 = {
            instancePath: instancePath + "/project.parallelism.per_item",
            schemaPath: "#/properties/project.parallelism.per_item/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 1 },
            message: "must be >= 1",
          };
          if (vErrors === null) {
            vErrors = [err217];
          } else {
            vErrors.push(err217);
          }
          errors++;
        }
      }
    }
    if (data["leases.max_wait_hold"] !== undefined) {
      let data38 = data["leases.max_wait_hold"];
      if (typeof data38 === "string") {
        if (!pattern109.test(data38)) {
          const err218 = {
            instancePath: instancePath + "/leases.max_wait_hold",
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
          instancePath: instancePath + "/leases.max_wait_hold",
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
    if (data["items.max_lineage_depth"] !== undefined) {
      let data39 = data["items.max_lineage_depth"];
      if (!(typeof data39 == "number" && !(data39 % 1) && !isNaN(data39) && isFinite(data39))) {
        const err220 = {
          instancePath: instancePath + "/items.max_lineage_depth",
          schemaPath: "#/properties/items.max_lineage_depth/type",
          keyword: "type",
          params: { type: "integer" },
          message: "must be integer",
        };
        if (vErrors === null) {
          vErrors = [err220];
        } else {
          vErrors.push(err220);
        }
        errors++;
      }
      if (typeof data39 == "number" && isFinite(data39)) {
        if (data39 > 9007199254740991 || isNaN(data39)) {
          const err221 = {
            instancePath: instancePath + "/items.max_lineage_depth",
            schemaPath: "#/properties/items.max_lineage_depth/maximum",
            keyword: "maximum",
            params: { comparison: "<=", limit: 9007199254740991 },
            message: "must be <= 9007199254740991",
          };
          if (vErrors === null) {
            vErrors = [err221];
          } else {
            vErrors.push(err221);
          }
          errors++;
        }
        if (data39 < 1 || isNaN(data39)) {
          const err222 = {
            instancePath: instancePath + "/items.max_lineage_depth",
            schemaPath: "#/properties/items.max_lineage_depth/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 1 },
            message: "must be >= 1",
          };
          if (vErrors === null) {
            vErrors = [err222];
          } else {
            vErrors.push(err222);
          }
          errors++;
        }
      }
    }
    if (data["work_type.{id}.loop_caps.{edge}"] !== undefined) {
      let data40 = data["work_type.{id}.loop_caps.{edge}"];
      if (data40 && typeof data40 == "object" && !Array.isArray(data40)) {
        for (const key11 in data40) {
          if (!pattern83.test(key11)) {
            const err223 = {
              instancePath: instancePath + "/work_type.{id}.loop_caps.{edge}",
              schemaPath: "#/properties/work_type.%7Bid%7D.loop_caps.%7Bedge%7D/additionalProperties",
              keyword: "additionalProperties",
              params: { additionalProperty: key11 },
              message: "must NOT have additional properties",
            };
            if (vErrors === null) {
              vErrors = [err223];
            } else {
              vErrors.push(err223);
            }
            errors++;
          }
        }
        for (const key12 in data40) {
          if (pattern83.test(key12)) {
            let data41 = data40[key12];
            if (!(typeof data41 == "number" && !(data41 % 1) && !isNaN(data41) && isFinite(data41))) {
              const err224 = {
                instancePath:
                  instancePath + "/work_type.{id}.loop_caps.{edge}/" + key12.replace(/~/g, "~0").replace(/\//g, "~1"),
                schemaPath:
                  "#/properties/work_type.%7Bid%7D.loop_caps.%7Bedge%7D/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%5C.(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/type",
                keyword: "type",
                params: { type: "integer" },
                message: "must be integer",
              };
              if (vErrors === null) {
                vErrors = [err224];
              } else {
                vErrors.push(err224);
              }
              errors++;
            }
            if (typeof data41 == "number" && isFinite(data41)) {
              if (data41 > 9007199254740991 || isNaN(data41)) {
                const err225 = {
                  instancePath:
                    instancePath + "/work_type.{id}.loop_caps.{edge}/" + key12.replace(/~/g, "~0").replace(/\//g, "~1"),
                  schemaPath:
                    "#/properties/work_type.%7Bid%7D.loop_caps.%7Bedge%7D/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%5C.(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/maximum",
                  keyword: "maximum",
                  params: { comparison: "<=", limit: 9007199254740991 },
                  message: "must be <= 9007199254740991",
                };
                if (vErrors === null) {
                  vErrors = [err225];
                } else {
                  vErrors.push(err225);
                }
                errors++;
              }
              if (data41 < 1 || isNaN(data41)) {
                const err226 = {
                  instancePath:
                    instancePath + "/work_type.{id}.loop_caps.{edge}/" + key12.replace(/~/g, "~0").replace(/\//g, "~1"),
                  schemaPath:
                    "#/properties/work_type.%7Bid%7D.loop_caps.%7Bedge%7D/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%5C.(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/minimum",
                  keyword: "minimum",
                  params: { comparison: ">=", limit: 1 },
                  message: "must be >= 1",
                };
                if (vErrors === null) {
                  vErrors = [err226];
                } else {
                  vErrors.push(err226);
                }
                errors++;
              }
            }
          }
        }
      } else {
        const err227 = {
          instancePath: instancePath + "/work_type.{id}.loop_caps.{edge}",
          schemaPath: "#/properties/work_type.%7Bid%7D.loop_caps.%7Bedge%7D/type",
          keyword: "type",
          params: { type: "object" },
          message: "must be object",
        };
        if (vErrors === null) {
          vErrors = [err227];
        } else {
          vErrors.push(err227);
        }
        errors++;
      }
    }
    if (data["limits.max_transitions"] !== undefined) {
      let data42 = data["limits.max_transitions"];
      if (!(typeof data42 == "number" && !(data42 % 1) && !isNaN(data42) && isFinite(data42))) {
        const err228 = {
          instancePath: instancePath + "/limits.max_transitions",
          schemaPath: "#/properties/limits.max_transitions/type",
          keyword: "type",
          params: { type: "integer" },
          message: "must be integer",
        };
        if (vErrors === null) {
          vErrors = [err228];
        } else {
          vErrors.push(err228);
        }
        errors++;
      }
      if (typeof data42 == "number" && isFinite(data42)) {
        if (data42 > 9007199254740991 || isNaN(data42)) {
          const err229 = {
            instancePath: instancePath + "/limits.max_transitions",
            schemaPath: "#/properties/limits.max_transitions/maximum",
            keyword: "maximum",
            params: { comparison: "<=", limit: 9007199254740991 },
            message: "must be <= 9007199254740991",
          };
          if (vErrors === null) {
            vErrors = [err229];
          } else {
            vErrors.push(err229);
          }
          errors++;
        }
        if (data42 < 1 || isNaN(data42)) {
          const err230 = {
            instancePath: instancePath + "/limits.max_transitions",
            schemaPath: "#/properties/limits.max_transitions/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 1 },
            message: "must be >= 1",
          };
          if (vErrors === null) {
            vErrors = [err230];
          } else {
            vErrors.push(err230);
          }
          errors++;
        }
      }
    }
    if (data["poc.box_action"] !== undefined) {
      let data43 = data["poc.box_action"];
      if (typeof data43 !== "string") {
        const err231 = {
          instancePath: instancePath + "/poc.box_action",
          schemaPath: "#/properties/poc.box_action/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err231];
        } else {
          vErrors.push(err231);
        }
        errors++;
      }
      if (!(data43 === "checkin" || data43 === "stop" || data43 === "warn")) {
        const err232 = {
          instancePath: instancePath + "/poc.box_action",
          schemaPath: "#/properties/poc.box_action/enum",
          keyword: "enum",
          params: { allowedValues: schema124.properties["poc.box_action"].enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err232];
        } else {
          vErrors.push(err232);
        }
        errors++;
      }
    }
    if (data["poc.time_box"] !== undefined) {
      let data44 = data["poc.time_box"];
      if (typeof data44 === "string") {
        if (!pattern109.test(data44)) {
          const err233 = {
            instancePath: instancePath + "/poc.time_box",
            schemaPath: "urn:factory:common:Duration:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[0-9]+(ms|s|m|h|d|mo)$" },
            message: 'must match pattern "' + "^[0-9]+(ms|s|m|h|d|mo)$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err233];
          } else {
            vErrors.push(err233);
          }
          errors++;
        }
      } else {
        const err234 = {
          instancePath: instancePath + "/poc.time_box",
          schemaPath: "urn:factory:common:Duration:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err234];
        } else {
          vErrors.push(err234);
        }
        errors++;
      }
    }
    if (data["bug.needs_info.auto_close_after"] !== undefined) {
      let data45 = data["bug.needs_info.auto_close_after"];
      if (typeof data45 === "string") {
        if (!pattern114.test(data45)) {
          const err235 = {
            instancePath: instancePath + "/bug.needs_info.auto_close_after",
            schemaPath: "#/properties/bug.needs_info.auto_close_after/pattern",
            keyword: "pattern",
            params: { pattern: "^(off|[0-9]+(ms|s|m|h|d|mo))$" },
            message: 'must match pattern "' + "^(off|[0-9]+(ms|s|m|h|d|mo))$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err235];
          } else {
            vErrors.push(err235);
          }
          errors++;
        }
      } else {
        const err236 = {
          instancePath: instancePath + "/bug.needs_info.auto_close_after",
          schemaPath: "#/properties/bug.needs_info.auto_close_after/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err236];
        } else {
          vErrors.push(err236);
        }
        errors++;
      }
    }
    if (data["intake.self_improvement.enabled"] !== undefined) {
      if (typeof data["intake.self_improvement.enabled"] !== "boolean") {
        const err237 = {
          instancePath: instancePath + "/intake.self_improvement.enabled",
          schemaPath: "#/properties/intake.self_improvement.enabled/type",
          keyword: "type",
          params: { type: "boolean" },
          message: "must be boolean",
        };
        if (vErrors === null) {
          vErrors = [err237];
        } else {
          vErrors.push(err237);
        }
        errors++;
      }
    }
    if (data["project.intake.untrusted_comments"] !== undefined) {
      let data47 = data["project.intake.untrusted_comments"];
      if (typeof data47 !== "string") {
        const err238 = {
          instancePath: instancePath + "/project.intake.untrusted_comments",
          schemaPath: "#/properties/project.intake.untrusted_comments/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err238];
        } else {
          vErrors.push(err238);
        }
        errors++;
      }
      if (!(data47 === "quote_as_data" || data47 === "ignore")) {
        const err239 = {
          instancePath: instancePath + "/project.intake.untrusted_comments",
          schemaPath: "#/properties/project.intake.untrusted_comments/enum",
          keyword: "enum",
          params: { allowedValues: schema124.properties["project.intake.untrusted_comments"].enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err239];
        } else {
          vErrors.push(err239);
        }
        errors++;
      }
    }
    if (data["project.missing_credential.route"] !== undefined) {
      let data48 = data["project.missing_credential.route"];
      if (typeof data48 !== "string") {
        const err240 = {
          instancePath: instancePath + "/project.missing_credential.route",
          schemaPath: "#/properties/project.missing_credential.route/type",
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
      if (!(data48 === "human_step" || data48 === "request_credential")) {
        const err241 = {
          instancePath: instancePath + "/project.missing_credential.route",
          schemaPath: "#/properties/project.missing_credential.route/enum",
          keyword: "enum",
          params: { allowedValues: schema124.properties["project.missing_credential.route"].enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err241];
        } else {
          vErrors.push(err241);
        }
        errors++;
      }
    }
    if (data["project.release.on_partial"] !== undefined) {
      let data49 = data["project.release.on_partial"];
      if (typeof data49 !== "string") {
        const err242 = {
          instancePath: instancePath + "/project.release.on_partial",
          schemaPath: "#/properties/project.release.on_partial/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err242];
        } else {
          vErrors.push(err242);
        }
        errors++;
      }
      if (!(data49 === "complete_forward" || data49 === "compensate")) {
        const err243 = {
          instancePath: instancePath + "/project.release.on_partial",
          schemaPath: "#/properties/project.release.on_partial/enum",
          keyword: "enum",
          params: { allowedValues: schema124.properties["project.release.on_partial"].enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err243];
        } else {
          vErrors.push(err243);
        }
        errors++;
      }
    }
    if (data["project.incident.auto_rollback"] !== undefined) {
      if (typeof data["project.incident.auto_rollback"] !== "boolean") {
        const err244 = {
          instancePath: instancePath + "/project.incident.auto_rollback",
          schemaPath: "#/properties/project.incident.auto_rollback/type",
          keyword: "type",
          params: { type: "boolean" },
          message: "must be boolean",
        };
        if (vErrors === null) {
          vErrors = [err244];
        } else {
          vErrors.push(err244);
        }
        errors++;
      }
    }
    if (data["run.turns_per_history"] !== undefined) {
      let data51 = data["run.turns_per_history"];
      if (!(typeof data51 == "number" && !(data51 % 1) && !isNaN(data51) && isFinite(data51))) {
        const err245 = {
          instancePath: instancePath + "/run.turns_per_history",
          schemaPath: "#/properties/run.turns_per_history/type",
          keyword: "type",
          params: { type: "integer" },
          message: "must be integer",
        };
        if (vErrors === null) {
          vErrors = [err245];
        } else {
          vErrors.push(err245);
        }
        errors++;
      }
      if (typeof data51 == "number" && isFinite(data51)) {
        if (data51 > 9007199254740991 || isNaN(data51)) {
          const err246 = {
            instancePath: instancePath + "/run.turns_per_history",
            schemaPath: "#/properties/run.turns_per_history/maximum",
            keyword: "maximum",
            params: { comparison: "<=", limit: 9007199254740991 },
            message: "must be <= 9007199254740991",
          };
          if (vErrors === null) {
            vErrors = [err246];
          } else {
            vErrors.push(err246);
          }
          errors++;
        }
        if (data51 < 1 || isNaN(data51)) {
          const err247 = {
            instancePath: instancePath + "/run.turns_per_history",
            schemaPath: "#/properties/run.turns_per_history/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 1 },
            message: "must be >= 1",
          };
          if (vErrors === null) {
            vErrors = [err247];
          } else {
            vErrors.push(err247);
          }
          errors++;
        }
      }
    }
    if (data["run.idle_sandbox_ttl"] !== undefined) {
      let data52 = data["run.idle_sandbox_ttl"];
      if (typeof data52 === "string") {
        if (!pattern109.test(data52)) {
          const err248 = {
            instancePath: instancePath + "/run.idle_sandbox_ttl",
            schemaPath: "urn:factory:common:Duration:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[0-9]+(ms|s|m|h|d|mo)$" },
            message: 'must match pattern "' + "^[0-9]+(ms|s|m|h|d|mo)$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err248];
          } else {
            vErrors.push(err248);
          }
          errors++;
        }
      } else {
        const err249 = {
          instancePath: instancePath + "/run.idle_sandbox_ttl",
          schemaPath: "urn:factory:common:Duration:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err249];
        } else {
          vErrors.push(err249);
        }
        errors++;
      }
    }
    if (data["run.max_recoveries"] !== undefined) {
      let data53 = data["run.max_recoveries"];
      if (!(typeof data53 == "number" && !(data53 % 1) && !isNaN(data53) && isFinite(data53))) {
        const err250 = {
          instancePath: instancePath + "/run.max_recoveries",
          schemaPath: "#/properties/run.max_recoveries/type",
          keyword: "type",
          params: { type: "integer" },
          message: "must be integer",
        };
        if (vErrors === null) {
          vErrors = [err250];
        } else {
          vErrors.push(err250);
        }
        errors++;
      }
      if (typeof data53 == "number" && isFinite(data53)) {
        if (data53 > 9007199254740991 || isNaN(data53)) {
          const err251 = {
            instancePath: instancePath + "/run.max_recoveries",
            schemaPath: "#/properties/run.max_recoveries/maximum",
            keyword: "maximum",
            params: { comparison: "<=", limit: 9007199254740991 },
            message: "must be <= 9007199254740991",
          };
          if (vErrors === null) {
            vErrors = [err251];
          } else {
            vErrors.push(err251);
          }
          errors++;
        }
        if (data53 < 0 || isNaN(data53)) {
          const err252 = {
            instancePath: instancePath + "/run.max_recoveries",
            schemaPath: "#/properties/run.max_recoveries/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 0 },
            message: "must be >= 0",
          };
          if (vErrors === null) {
            vErrors = [err252];
          } else {
            vErrors.push(err252);
          }
          errors++;
        }
      }
    }
    if (data["run.on_backbone_unavailable"] !== undefined) {
      let data54 = data["run.on_backbone_unavailable"];
      if (typeof data54 !== "string") {
        const err253 = {
          instancePath: instancePath + "/run.on_backbone_unavailable",
          schemaPath: "#/properties/run.on_backbone_unavailable/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err253];
        } else {
          vErrors.push(err253);
        }
        errors++;
      }
      if (!(data54 === "continue_turn" || data54 === "pause_turn")) {
        const err254 = {
          instancePath: instancePath + "/run.on_backbone_unavailable",
          schemaPath: "#/properties/run.on_backbone_unavailable/enum",
          keyword: "enum",
          params: { allowedValues: schema124.properties["run.on_backbone_unavailable"].enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err254];
        } else {
          vErrors.push(err254);
        }
        errors++;
      }
    }
    if (data["item.history_soft_limit"] !== undefined) {
      let data55 = data["item.history_soft_limit"];
      if (!(typeof data55 == "number" && !(data55 % 1) && !isNaN(data55) && isFinite(data55))) {
        const err255 = {
          instancePath: instancePath + "/item.history_soft_limit",
          schemaPath: "#/properties/item.history_soft_limit/type",
          keyword: "type",
          params: { type: "integer" },
          message: "must be integer",
        };
        if (vErrors === null) {
          vErrors = [err255];
        } else {
          vErrors.push(err255);
        }
        errors++;
      }
      if (typeof data55 == "number" && isFinite(data55)) {
        if (data55 > 9007199254740991 || isNaN(data55)) {
          const err256 = {
            instancePath: instancePath + "/item.history_soft_limit",
            schemaPath: "#/properties/item.history_soft_limit/maximum",
            keyword: "maximum",
            params: { comparison: "<=", limit: 9007199254740991 },
            message: "must be <= 9007199254740991",
          };
          if (vErrors === null) {
            vErrors = [err256];
          } else {
            vErrors.push(err256);
          }
          errors++;
        }
        if (data55 < 1 || isNaN(data55)) {
          const err257 = {
            instancePath: instancePath + "/item.history_soft_limit",
            schemaPath: "#/properties/item.history_soft_limit/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 1 },
            message: "must be >= 1",
          };
          if (vErrors === null) {
            vErrors = [err257];
          } else {
            vErrors.push(err257);
          }
          errors++;
        }
      }
    }
    if (data["pack.runs.resume_policy"] !== undefined) {
      let data56 = data["pack.runs.resume_policy"];
      if (typeof data56 !== "string") {
        const err258 = {
          instancePath: instancePath + "/pack.runs.resume_policy",
          schemaPath: "#/properties/pack.runs.resume_policy/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err258];
        } else {
          vErrors.push(err258);
        }
        errors++;
      }
      if (!(data56 === "resume_same_session" || data56 === "fresh_from_ledger")) {
        const err259 = {
          instancePath: instancePath + "/pack.runs.resume_policy",
          schemaPath: "#/properties/pack.runs.resume_policy/enum",
          keyword: "enum",
          params: { allowedValues: schema124.properties["pack.runs.resume_policy"].enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err259];
        } else {
          vErrors.push(err259);
        }
        errors++;
      }
    }
    if (data["channel.delivery"] !== undefined) {
      let data57 = data["channel.delivery"];
      if (typeof data57 !== "string") {
        const err260 = {
          instancePath: instancePath + "/channel.delivery",
          schemaPath: "#/properties/channel.delivery/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err260];
        } else {
          vErrors.push(err260);
        }
        errors++;
      }
      if (!(data57 === "turn_boundary")) {
        const err261 = {
          instancePath: instancePath + "/channel.delivery",
          schemaPath: "#/properties/channel.delivery/enum",
          keyword: "enum",
          params: { allowedValues: schema124.properties["channel.delivery"].enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err261];
        } else {
          vErrors.push(err261);
        }
        errors++;
      }
    }
    if (data.redirect_on_dead_addressee !== undefined) {
      let data58 = data.redirect_on_dead_addressee;
      if (typeof data58 !== "string") {
        const err262 = {
          instancePath: instancePath + "/redirect_on_dead_addressee",
          schemaPath: "#/properties/redirect_on_dead_addressee/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err262];
        } else {
          vErrors.push(err262);
        }
        errors++;
      }
      if (!(data58 === "role" || data58 === "hold" || data58 === "bounce")) {
        const err263 = {
          instancePath: instancePath + "/redirect_on_dead_addressee",
          schemaPath: "#/properties/redirect_on_dead_addressee/enum",
          keyword: "enum",
          params: { allowedValues: schema124.properties.redirect_on_dead_addressee.enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err263];
        } else {
          vErrors.push(err263);
        }
        errors++;
      }
    }
    if (data["channel.ask_deadline"] !== undefined) {
      let data59 = data["channel.ask_deadline"];
      if (typeof data59 === "string") {
        if (!pattern109.test(data59)) {
          const err264 = {
            instancePath: instancePath + "/channel.ask_deadline",
            schemaPath: "urn:factory:common:Duration:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[0-9]+(ms|s|m|h|d|mo)$" },
            message: 'must match pattern "' + "^[0-9]+(ms|s|m|h|d|mo)$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err264];
          } else {
            vErrors.push(err264);
          }
          errors++;
        }
      } else {
        const err265 = {
          instancePath: instancePath + "/channel.ask_deadline",
          schemaPath: "urn:factory:common:Duration:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err265];
        } else {
          vErrors.push(err265);
        }
        errors++;
      }
    }
    if (data["channel.spawn_on_ask"] !== undefined) {
      let data60 = data["channel.spawn_on_ask"];
      if (Array.isArray(data60)) {
        const len1 = data60.length;
        for (let i1 = 0; i1 < len1; i1++) {
          let data61 = data60[i1];
          if (typeof data61 === "string") {
            if (!pattern108.test(data61)) {
              const err266 = {
                instancePath: instancePath + "/channel.spawn_on_ask/" + i1,
                schemaPath: "#/properties/channel.spawn_on_ask/items/pattern",
                keyword: "pattern",
                params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
              };
              if (vErrors === null) {
                vErrors = [err266];
              } else {
                vErrors.push(err266);
              }
              errors++;
            }
          } else {
            const err267 = {
              instancePath: instancePath + "/channel.spawn_on_ask/" + i1,
              schemaPath: "#/properties/channel.spawn_on_ask/items/type",
              keyword: "type",
              params: { type: "string" },
              message: "must be string",
            };
            if (vErrors === null) {
              vErrors = [err267];
            } else {
              vErrors.push(err267);
            }
            errors++;
          }
        }
        let i2 = data60.length;
        let j0;
        if (i2 > 1) {
          const indices0 = {};
          for (; i2--; ) {
            let item0 = data60[i2];
            if (typeof item0 !== "string") {
              continue;
            }
            if (typeof indices0[item0] == "number") {
              j0 = indices0[item0];
              const err268 = {
                instancePath: instancePath + "/channel.spawn_on_ask",
                schemaPath: "#/properties/channel.spawn_on_ask/uniqueItems",
                keyword: "uniqueItems",
                params: { i: i2, j: j0 },
                message: "must NOT have duplicate items (items ## " + j0 + " and " + i2 + " are identical)",
              };
              if (vErrors === null) {
                vErrors = [err268];
              } else {
                vErrors.push(err268);
              }
              errors++;
              break;
            }
            indices0[item0] = i2;
          }
        }
      } else {
        const err269 = {
          instancePath: instancePath + "/channel.spawn_on_ask",
          schemaPath: "#/properties/channel.spawn_on_ask/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err269];
        } else {
          vErrors.push(err269);
        }
        errors++;
      }
    }
    if (data["project.channel.steer_from_roles"] !== undefined) {
      let data62 = data["project.channel.steer_from_roles"];
      if (Array.isArray(data62)) {
        const len2 = data62.length;
        for (let i3 = 0; i3 < len2; i3++) {
          let data63 = data62[i3];
          if (typeof data63 === "string") {
            if (!pattern108.test(data63)) {
              const err270 = {
                instancePath: instancePath + "/project.channel.steer_from_roles/" + i3,
                schemaPath: "#/properties/project.channel.steer_from_roles/items/pattern",
                keyword: "pattern",
                params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
              };
              if (vErrors === null) {
                vErrors = [err270];
              } else {
                vErrors.push(err270);
              }
              errors++;
            }
          } else {
            const err271 = {
              instancePath: instancePath + "/project.channel.steer_from_roles/" + i3,
              schemaPath: "#/properties/project.channel.steer_from_roles/items/type",
              keyword: "type",
              params: { type: "string" },
              message: "must be string",
            };
            if (vErrors === null) {
              vErrors = [err271];
            } else {
              vErrors.push(err271);
            }
            errors++;
          }
        }
        let i4 = data62.length;
        let j1;
        if (i4 > 1) {
          const indices1 = {};
          for (; i4--; ) {
            let item1 = data62[i4];
            if (typeof item1 !== "string") {
              continue;
            }
            if (typeof indices1[item1] == "number") {
              j1 = indices1[item1];
              const err272 = {
                instancePath: instancePath + "/project.channel.steer_from_roles",
                schemaPath: "#/properties/project.channel.steer_from_roles/uniqueItems",
                keyword: "uniqueItems",
                params: { i: i4, j: j1 },
                message: "must NOT have duplicate items (items ## " + j1 + " and " + i4 + " are identical)",
              };
              if (vErrors === null) {
                vErrors = [err272];
              } else {
                vErrors.push(err272);
              }
              errors++;
              break;
            }
            indices1[item1] = i4;
          }
        }
      } else {
        const err273 = {
          instancePath: instancePath + "/project.channel.steer_from_roles",
          schemaPath: "#/properties/project.channel.steer_from_roles/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err273];
        } else {
          vErrors.push(err273);
        }
        errors++;
      }
    }
    if (data["project.steer.verify"] !== undefined) {
      let data64 = data["project.steer.verify"];
      if (typeof data64 !== "string") {
        const err274 = {
          instancePath: instancePath + "/project.steer.verify",
          schemaPath: "#/properties/project.steer.verify/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err274];
        } else {
          vErrors.push(err274);
        }
        errors++;
      }
      if (!(data64 === "off" || data64 === "on")) {
        const err275 = {
          instancePath: instancePath + "/project.steer.verify",
          schemaPath: "#/properties/project.steer.verify/enum",
          keyword: "enum",
          params: { allowedValues: schema124.properties["project.steer.verify"].enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err275];
        } else {
          vErrors.push(err275);
        }
        errors++;
      }
    }
    if (data["project.steer.on_violation"] !== undefined) {
      let data65 = data["project.steer.on_violation"];
      if (typeof data65 !== "string") {
        const err276 = {
          instancePath: instancePath + "/project.steer.on_violation",
          schemaPath: "#/properties/project.steer.on_violation/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err276];
        } else {
          vErrors.push(err276);
        }
        errors++;
      }
      if (!(data65 === "pause_and_ask" || data65 === "urgent_stop")) {
        const err277 = {
          instancePath: instancePath + "/project.steer.on_violation",
          schemaPath: "#/properties/project.steer.on_violation/enum",
          keyword: "enum",
          params: { allowedValues: schema124.properties["project.steer.on_violation"].enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err277];
        } else {
          vErrors.push(err277);
        }
        errors++;
      }
    }
    if (data["user.attach.default_mode"] !== undefined) {
      let data66 = data["user.attach.default_mode"];
      if (typeof data66 !== "string") {
        const err278 = {
          instancePath: instancePath + "/user.attach.default_mode",
          schemaPath: "#/properties/user.attach.default_mode/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err278];
        } else {
          vErrors.push(err278);
        }
        errors++;
      }
      if (!(data66 === "read_only" || data66 === "interactive")) {
        const err279 = {
          instancePath: instancePath + "/user.attach.default_mode",
          schemaPath: "#/properties/user.attach.default_mode/enum",
          keyword: "enum",
          params: { allowedValues: schema124.properties["user.attach.default_mode"].enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err279];
        } else {
          vErrors.push(err279);
        }
        errors++;
      }
    }
    if (data["project.attach.interactive_allowed"] !== undefined) {
      if (typeof data["project.attach.interactive_allowed"] !== "boolean") {
        const err280 = {
          instancePath: instancePath + "/project.attach.interactive_allowed",
          schemaPath: "#/properties/project.attach.interactive_allowed/type",
          keyword: "type",
          params: { type: "boolean" },
          message: "must be boolean",
        };
        if (vErrors === null) {
          vErrors = [err280];
        } else {
          vErrors.push(err280);
        }
        errors++;
      }
    }
    if (data["machine.attach.transport"] !== undefined) {
      let data68 = data["machine.attach.transport"];
      if (typeof data68 !== "string") {
        const err281 = {
          instancePath: instancePath + "/machine.attach.transport",
          schemaPath: "#/properties/machine.attach.transport/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err281];
        } else {
          vErrors.push(err281);
        }
        errors++;
      }
      if (!(data68 === "local" || data68 === "ssh_tailscale")) {
        const err282 = {
          instancePath: instancePath + "/machine.attach.transport",
          schemaPath: "#/properties/machine.attach.transport/enum",
          keyword: "enum",
          params: { allowedValues: schema124.properties["machine.attach.transport"].enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err282];
        } else {
          vErrors.push(err282);
        }
        errors++;
      }
    }
    if (data["user.communication.steer_confirm"] !== undefined) {
      let data69 = data["user.communication.steer_confirm"];
      if (typeof data69 !== "string") {
        const err283 = {
          instancePath: instancePath + "/user.communication.steer_confirm",
          schemaPath: "#/properties/user.communication.steer_confirm/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err283];
        } else {
          vErrors.push(err283);
        }
        errors++;
      }
      if (!(data69 === "always" || data69 === "if_ambiguous")) {
        const err284 = {
          instancePath: instancePath + "/user.communication.steer_confirm",
          schemaPath: "#/properties/user.communication.steer_confirm/enum",
          keyword: "enum",
          params: { allowedValues: schema124.properties["user.communication.steer_confirm"].enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err284];
        } else {
          vErrors.push(err284);
        }
        errors++;
      }
    }
    if (data["communicator.live_checkin"] !== undefined) {
      let data70 = data["communicator.live_checkin"];
      if (typeof data70 !== "string") {
        const err285 = {
          instancePath: instancePath + "/communicator.live_checkin",
          schemaPath: "#/properties/communicator.live_checkin/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err285];
        } else {
          vErrors.push(err285);
        }
        errors++;
      }
      if (!(data70 === "on" || data70 === "off")) {
        const err286 = {
          instancePath: instancePath + "/communicator.live_checkin",
          schemaPath: "#/properties/communicator.live_checkin/enum",
          keyword: "enum",
          params: { allowedValues: schema124.properties["communicator.live_checkin"].enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err286];
        } else {
          vErrors.push(err286);
        }
        errors++;
      }
    }
    if (data["spend.warn_thresholds"] !== undefined) {
      let data71 = data["spend.warn_thresholds"];
      if (Array.isArray(data71)) {
        const len3 = data71.length;
        for (let i5 = 0; i5 < len3; i5++) {
          let data72 = data71[i5];
          if (typeof data72 == "number" && isFinite(data72)) {
            if (data72 < 0 || isNaN(data72)) {
              const err287 = {
                instancePath: instancePath + "/spend.warn_thresholds/" + i5,
                schemaPath: "#/properties/spend.warn_thresholds/items/minimum",
                keyword: "minimum",
                params: { comparison: ">=", limit: 0 },
                message: "must be >= 0",
              };
              if (vErrors === null) {
                vErrors = [err287];
              } else {
                vErrors.push(err287);
              }
              errors++;
            }
          } else {
            const err288 = {
              instancePath: instancePath + "/spend.warn_thresholds/" + i5,
              schemaPath: "#/properties/spend.warn_thresholds/items/type",
              keyword: "type",
              params: { type: "number" },
              message: "must be number",
            };
            if (vErrors === null) {
              vErrors = [err288];
            } else {
              vErrors.push(err288);
            }
            errors++;
          }
        }
      } else {
        const err289 = {
          instancePath: instancePath + "/spend.warn_thresholds",
          schemaPath: "#/properties/spend.warn_thresholds/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err289];
        } else {
          vErrors.push(err289);
        }
        errors++;
      }
    }
    if (data["spend.hard_cap"] !== undefined) {
      let data73 = data["spend.hard_cap"];
      if (data73 && typeof data73 == "object" && !Array.isArray(data73)) {
        const tag0 = data73.variant;
        if (typeof tag0 == "string") {
          if (tag0 === "off") {
            if (data73 && typeof data73 == "object" && !Array.isArray(data73)) {
              if (data73.variant === undefined) {
                const err290 = {
                  instancePath: instancePath + "/spend.hard_cap",
                  schemaPath: "#/properties/spend.hard_cap/oneOf/0/required",
                  keyword: "required",
                  params: { missingProperty: "variant" },
                  message: "must have required property '" + "variant" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err290];
                } else {
                  vErrors.push(err290);
                }
                errors++;
              }
              for (const key13 in data73) {
                if (!(key13 === "variant")) {
                  const err291 = {
                    instancePath: instancePath + "/spend.hard_cap",
                    schemaPath: "#/properties/spend.hard_cap/oneOf/0/additionalProperties",
                    keyword: "additionalProperties",
                    params: { additionalProperty: key13 },
                    message: "must NOT have additional properties",
                  };
                  if (vErrors === null) {
                    vErrors = [err291];
                  } else {
                    vErrors.push(err291);
                  }
                  errors++;
                }
              }
              if (data73.variant !== undefined) {
                if ("off" !== data73.variant) {
                  const err292 = {
                    instancePath: instancePath + "/spend.hard_cap/variant",
                    schemaPath: "#/properties/spend.hard_cap/oneOf/0/properties/variant/const",
                    keyword: "const",
                    params: { allowedValue: "off" },
                    message: "must be equal to constant",
                  };
                  if (vErrors === null) {
                    vErrors = [err292];
                  } else {
                    vErrors.push(err292);
                  }
                  errors++;
                }
              }
            } else {
              const err293 = {
                instancePath: instancePath + "/spend.hard_cap",
                schemaPath: "#/properties/spend.hard_cap/oneOf/0/type",
                keyword: "type",
                params: { type: "object" },
                message: "must be object",
              };
              if (vErrors === null) {
                vErrors = [err293];
              } else {
                vErrors.push(err293);
              }
              errors++;
            }
            var props0 = true;
          } else if (tag0 === "money") {
            if (data73 && typeof data73 == "object" && !Array.isArray(data73)) {
              if (data73.variant === undefined) {
                const err294 = {
                  instancePath: instancePath + "/spend.hard_cap",
                  schemaPath: "#/properties/spend.hard_cap/oneOf/1/required",
                  keyword: "required",
                  params: { missingProperty: "variant" },
                  message: "must have required property '" + "variant" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err294];
                } else {
                  vErrors.push(err294);
                }
                errors++;
              }
              if (data73.limit === undefined) {
                const err295 = {
                  instancePath: instancePath + "/spend.hard_cap",
                  schemaPath: "#/properties/spend.hard_cap/oneOf/1/required",
                  keyword: "required",
                  params: { missingProperty: "limit" },
                  message: "must have required property '" + "limit" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err295];
                } else {
                  vErrors.push(err295);
                }
                errors++;
              }
              for (const key14 in data73) {
                if (!(key14 === "variant" || key14 === "limit")) {
                  const err296 = {
                    instancePath: instancePath + "/spend.hard_cap",
                    schemaPath: "#/properties/spend.hard_cap/oneOf/1/additionalProperties",
                    keyword: "additionalProperties",
                    params: { additionalProperty: key14 },
                    message: "must NOT have additional properties",
                  };
                  if (vErrors === null) {
                    vErrors = [err296];
                  } else {
                    vErrors.push(err296);
                  }
                  errors++;
                }
              }
              if (data73.variant !== undefined) {
                if ("money" !== data73.variant) {
                  const err297 = {
                    instancePath: instancePath + "/spend.hard_cap/variant",
                    schemaPath: "#/properties/spend.hard_cap/oneOf/1/properties/variant/const",
                    keyword: "const",
                    params: { allowedValue: "money" },
                    message: "must be equal to constant",
                  };
                  if (vErrors === null) {
                    vErrors = [err297];
                  } else {
                    vErrors.push(err297);
                  }
                  errors++;
                }
              }
              if (data73.limit !== undefined) {
                let data76 = data73.limit;
                if (data76 && typeof data76 == "object" && !Array.isArray(data76)) {
                  if (data76.amount === undefined) {
                    const err298 = {
                      instancePath: instancePath + "/spend.hard_cap/limit",
                      schemaPath: "urn:factory:common:Money:1/required",
                      keyword: "required",
                      params: { missingProperty: "amount" },
                      message: "must have required property '" + "amount" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err298];
                    } else {
                      vErrors.push(err298);
                    }
                    errors++;
                  }
                  if (data76.currency === undefined) {
                    const err299 = {
                      instancePath: instancePath + "/spend.hard_cap/limit",
                      schemaPath: "urn:factory:common:Money:1/required",
                      keyword: "required",
                      params: { missingProperty: "currency" },
                      message: "must have required property '" + "currency" + "'",
                    };
                    if (vErrors === null) {
                      vErrors = [err299];
                    } else {
                      vErrors.push(err299);
                    }
                    errors++;
                  }
                  for (const key15 in data76) {
                    if (!(key15 === "amount" || key15 === "currency")) {
                      const err300 = {
                        instancePath: instancePath + "/spend.hard_cap/limit",
                        schemaPath: "urn:factory:common:Money:1/additionalProperties",
                        keyword: "additionalProperties",
                        params: { additionalProperty: key15 },
                        message: "must NOT have additional properties",
                      };
                      if (vErrors === null) {
                        vErrors = [err300];
                      } else {
                        vErrors.push(err300);
                      }
                      errors++;
                    }
                  }
                  if (data76.amount !== undefined) {
                    let data77 = data76.amount;
                    if (typeof data77 === "string") {
                      if (!pattern119.test(data77)) {
                        const err301 = {
                          instancePath: instancePath + "/spend.hard_cap/limit/amount",
                          schemaPath: "urn:factory:common:Money:1/properties/amount/pattern",
                          keyword: "pattern",
                          params: { pattern: "^-?\\d+(\\.\\d+)?$" },
                          message: 'must match pattern "' + "^-?\\d+(\\.\\d+)?$" + '"',
                        };
                        if (vErrors === null) {
                          vErrors = [err301];
                        } else {
                          vErrors.push(err301);
                        }
                        errors++;
                      }
                    } else {
                      const err302 = {
                        instancePath: instancePath + "/spend.hard_cap/limit/amount",
                        schemaPath: "urn:factory:common:Money:1/properties/amount/type",
                        keyword: "type",
                        params: { type: "string" },
                        message: "must be string",
                      };
                      if (vErrors === null) {
                        vErrors = [err302];
                      } else {
                        vErrors.push(err302);
                      }
                      errors++;
                    }
                  }
                  if (data76.currency !== undefined) {
                    let data78 = data76.currency;
                    if (typeof data78 === "string") {
                      if (func2(data78) < 1) {
                        const err303 = {
                          instancePath: instancePath + "/spend.hard_cap/limit/currency",
                          schemaPath: "urn:factory:common:Money:1/properties/currency/minLength",
                          keyword: "minLength",
                          params: { limit: 1 },
                          message: "must NOT have fewer than 1 characters",
                        };
                        if (vErrors === null) {
                          vErrors = [err303];
                        } else {
                          vErrors.push(err303);
                        }
                        errors++;
                      }
                    } else {
                      const err304 = {
                        instancePath: instancePath + "/spend.hard_cap/limit/currency",
                        schemaPath: "urn:factory:common:Money:1/properties/currency/type",
                        keyword: "type",
                        params: { type: "string" },
                        message: "must be string",
                      };
                      if (vErrors === null) {
                        vErrors = [err304];
                      } else {
                        vErrors.push(err304);
                      }
                      errors++;
                    }
                  }
                } else {
                  const err305 = {
                    instancePath: instancePath + "/spend.hard_cap/limit",
                    schemaPath: "urn:factory:common:Money:1/type",
                    keyword: "type",
                    params: { type: "object" },
                    message: "must be object",
                  };
                  if (vErrors === null) {
                    vErrors = [err305];
                  } else {
                    vErrors.push(err305);
                  }
                  errors++;
                }
              }
            } else {
              const err306 = {
                instancePath: instancePath + "/spend.hard_cap",
                schemaPath: "#/properties/spend.hard_cap/oneOf/1/type",
                keyword: "type",
                params: { type: "object" },
                message: "must be object",
              };
              if (vErrors === null) {
                vErrors = [err306];
              } else {
                vErrors.push(err306);
              }
              errors++;
            }
            if (props0 !== true) {
              props0 = true;
            }
          } else if (tag0 === "tokens") {
            if (data73 && typeof data73 == "object" && !Array.isArray(data73)) {
              if (data73.variant === undefined) {
                const err307 = {
                  instancePath: instancePath + "/spend.hard_cap",
                  schemaPath: "#/properties/spend.hard_cap/oneOf/2/required",
                  keyword: "required",
                  params: { missingProperty: "variant" },
                  message: "must have required property '" + "variant" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err307];
                } else {
                  vErrors.push(err307);
                }
                errors++;
              }
              if (data73.limit === undefined) {
                const err308 = {
                  instancePath: instancePath + "/spend.hard_cap",
                  schemaPath: "#/properties/spend.hard_cap/oneOf/2/required",
                  keyword: "required",
                  params: { missingProperty: "limit" },
                  message: "must have required property '" + "limit" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err308];
                } else {
                  vErrors.push(err308);
                }
                errors++;
              }
              for (const key16 in data73) {
                if (!(key16 === "variant" || key16 === "limit")) {
                  const err309 = {
                    instancePath: instancePath + "/spend.hard_cap",
                    schemaPath: "#/properties/spend.hard_cap/oneOf/2/additionalProperties",
                    keyword: "additionalProperties",
                    params: { additionalProperty: key16 },
                    message: "must NOT have additional properties",
                  };
                  if (vErrors === null) {
                    vErrors = [err309];
                  } else {
                    vErrors.push(err309);
                  }
                  errors++;
                }
              }
              if (data73.variant !== undefined) {
                if ("tokens" !== data73.variant) {
                  const err310 = {
                    instancePath: instancePath + "/spend.hard_cap/variant",
                    schemaPath: "#/properties/spend.hard_cap/oneOf/2/properties/variant/const",
                    keyword: "const",
                    params: { allowedValue: "tokens" },
                    message: "must be equal to constant",
                  };
                  if (vErrors === null) {
                    vErrors = [err310];
                  } else {
                    vErrors.push(err310);
                  }
                  errors++;
                }
              }
              if (data73.limit !== undefined) {
                let data80 = data73.limit;
                if (!(typeof data80 == "number" && !(data80 % 1) && !isNaN(data80) && isFinite(data80))) {
                  const err311 = {
                    instancePath: instancePath + "/spend.hard_cap/limit",
                    schemaPath: "#/properties/spend.hard_cap/oneOf/2/properties/limit/type",
                    keyword: "type",
                    params: { type: "integer" },
                    message: "must be integer",
                  };
                  if (vErrors === null) {
                    vErrors = [err311];
                  } else {
                    vErrors.push(err311);
                  }
                  errors++;
                }
                if (typeof data80 == "number" && isFinite(data80)) {
                  if (data80 > 9007199254740991 || isNaN(data80)) {
                    const err312 = {
                      instancePath: instancePath + "/spend.hard_cap/limit",
                      schemaPath: "#/properties/spend.hard_cap/oneOf/2/properties/limit/maximum",
                      keyword: "maximum",
                      params: { comparison: "<=", limit: 9007199254740991 },
                      message: "must be <= 9007199254740991",
                    };
                    if (vErrors === null) {
                      vErrors = [err312];
                    } else {
                      vErrors.push(err312);
                    }
                    errors++;
                  }
                  if (data80 < 1 || isNaN(data80)) {
                    const err313 = {
                      instancePath: instancePath + "/spend.hard_cap/limit",
                      schemaPath: "#/properties/spend.hard_cap/oneOf/2/properties/limit/minimum",
                      keyword: "minimum",
                      params: { comparison: ">=", limit: 1 },
                      message: "must be >= 1",
                    };
                    if (vErrors === null) {
                      vErrors = [err313];
                    } else {
                      vErrors.push(err313);
                    }
                    errors++;
                  }
                }
              }
            } else {
              const err314 = {
                instancePath: instancePath + "/spend.hard_cap",
                schemaPath: "#/properties/spend.hard_cap/oneOf/2/type",
                keyword: "type",
                params: { type: "object" },
                message: "must be object",
              };
              if (vErrors === null) {
                vErrors = [err314];
              } else {
                vErrors.push(err314);
              }
              errors++;
            }
            if (props0 !== true) {
              props0 = true;
            }
          } else {
            const err315 = {
              instancePath: instancePath + "/spend.hard_cap",
              schemaPath: "#/properties/spend.hard_cap/discriminator",
              keyword: "discriminator",
              params: { error: "mapping", tag: "variant", tagValue: tag0 },
              message: 'value of tag "variant" must be in oneOf',
            };
            if (vErrors === null) {
              vErrors = [err315];
            } else {
              vErrors.push(err315);
            }
            errors++;
          }
        } else {
          const err316 = {
            instancePath: instancePath + "/spend.hard_cap",
            schemaPath: "#/properties/spend.hard_cap/discriminator",
            keyword: "discriminator",
            params: { error: "tag", tag: "variant", tagValue: tag0 },
            message: 'tag "variant" must be string',
          };
          if (vErrors === null) {
            vErrors = [err316];
          } else {
            vErrors.push(err316);
          }
          errors++;
        }
      } else {
        const err317 = {
          instancePath: instancePath + "/spend.hard_cap",
          schemaPath: "#/properties/spend.hard_cap/type",
          keyword: "type",
          params: { type: "object" },
          message: "must be object",
        };
        if (vErrors === null) {
          vErrors = [err317];
        } else {
          vErrors.push(err317);
        }
        errors++;
      }
    }
    if (data["session.skills"] !== undefined) {
      let data81 = data["session.skills"];
      if (Array.isArray(data81)) {
        const len4 = data81.length;
        for (let i6 = 0; i6 < len4; i6++) {
          let data82 = data81[i6];
          if (typeof data82 === "string") {
            if (!pattern4.test(data82)) {
              const err318 = {
                instancePath: instancePath + "/session.skills/" + i6,
                schemaPath: "urn:factory:common:Id:1/pattern",
                keyword: "pattern",
                params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
              };
              if (vErrors === null) {
                vErrors = [err318];
              } else {
                vErrors.push(err318);
              }
              errors++;
            }
          } else {
            const err319 = {
              instancePath: instancePath + "/session.skills/" + i6,
              schemaPath: "urn:factory:common:Id:1/type",
              keyword: "type",
              params: { type: "string" },
              message: "must be string",
            };
            if (vErrors === null) {
              vErrors = [err319];
            } else {
              vErrors.push(err319);
            }
            errors++;
          }
        }
        let i7 = data81.length;
        let j2;
        if (i7 > 1) {
          outer0: for (; i7--; ) {
            for (j2 = i7; j2--; ) {
              if (func0(data81[i7], data81[j2])) {
                const err320 = {
                  instancePath: instancePath + "/session.skills",
                  schemaPath: "#/properties/session.skills/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i7, j: j2 },
                  message: "must NOT have duplicate items (items ## " + j2 + " and " + i7 + " are identical)",
                };
                if (vErrors === null) {
                  vErrors = [err320];
                } else {
                  vErrors.push(err320);
                }
                errors++;
                break outer0;
              }
            }
          }
        }
      } else {
        const err321 = {
          instancePath: instancePath + "/session.skills",
          schemaPath: "#/properties/session.skills/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err321];
        } else {
          vErrors.push(err321);
        }
        errors++;
      }
    }
    if (data["session.tools"] !== undefined) {
      let data83 = data["session.tools"];
      if (Array.isArray(data83)) {
        const len5 = data83.length;
        for (let i8 = 0; i8 < len5; i8++) {
          let data84 = data83[i8];
          if (typeof data84 === "string") {
            if (!pattern121.test(data84)) {
              const err322 = {
                instancePath: instancePath + "/session.tools/" + i8,
                schemaPath: "#/properties/session.tools/items/pattern",
                keyword: "pattern",
                params: { pattern: "^[a-z][a-z0-9_]{0,63}$" },
                message: 'must match pattern "' + "^[a-z][a-z0-9_]{0,63}$" + '"',
              };
              if (vErrors === null) {
                vErrors = [err322];
              } else {
                vErrors.push(err322);
              }
              errors++;
            }
          } else {
            const err323 = {
              instancePath: instancePath + "/session.tools/" + i8,
              schemaPath: "#/properties/session.tools/items/type",
              keyword: "type",
              params: { type: "string" },
              message: "must be string",
            };
            if (vErrors === null) {
              vErrors = [err323];
            } else {
              vErrors.push(err323);
            }
            errors++;
          }
        }
        let i9 = data83.length;
        let j3;
        if (i9 > 1) {
          const indices2 = {};
          for (; i9--; ) {
            let item2 = data83[i9];
            if (typeof item2 !== "string") {
              continue;
            }
            if (typeof indices2[item2] == "number") {
              j3 = indices2[item2];
              const err324 = {
                instancePath: instancePath + "/session.tools",
                schemaPath: "#/properties/session.tools/uniqueItems",
                keyword: "uniqueItems",
                params: { i: i9, j: j3 },
                message: "must NOT have duplicate items (items ## " + j3 + " and " + i9 + " are identical)",
              };
              if (vErrors === null) {
                vErrors = [err324];
              } else {
                vErrors.push(err324);
              }
              errors++;
              break;
            }
            indices2[item2] = i9;
          }
        }
      } else {
        const err325 = {
          instancePath: instancePath + "/session.tools",
          schemaPath: "#/properties/session.tools/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err325];
        } else {
          vErrors.push(err325);
        }
        errors++;
      }
    }
    if (data["check_in.triggers"] !== undefined) {
      let data85 = data["check_in.triggers"];
      if (data85 && typeof data85 == "object" && !Array.isArray(data85)) {
        if (data85.every_turns === undefined) {
          const err326 = {
            instancePath: instancePath + "/check_in.triggers",
            schemaPath: "#/properties/check_in.triggers/required",
            keyword: "required",
            params: { missingProperty: "every_turns" },
            message: "must have required property '" + "every_turns" + "'",
          };
          if (vErrors === null) {
            vErrors = [err326];
          } else {
            vErrors.push(err326);
          }
          errors++;
        }
        if (data85.every_minutes === undefined) {
          const err327 = {
            instancePath: instancePath + "/check_in.triggers",
            schemaPath: "#/properties/check_in.triggers/required",
            keyword: "required",
            params: { missingProperty: "every_minutes" },
            message: "must have required property '" + "every_minutes" + "'",
          };
          if (vErrors === null) {
            vErrors = [err327];
          } else {
            vErrors.push(err327);
          }
          errors++;
        }
        if (data85.same_failure_repeats === undefined) {
          const err328 = {
            instancePath: instancePath + "/check_in.triggers",
            schemaPath: "#/properties/check_in.triggers/required",
            keyword: "required",
            params: { missingProperty: "same_failure_repeats" },
            message: "must have required property '" + "same_failure_repeats" + "'",
          };
          if (vErrors === null) {
            vErrors = [err328];
          } else {
            vErrors.push(err328);
          }
          errors++;
        }
        if (data85.spend_fraction === undefined) {
          const err329 = {
            instancePath: instancePath + "/check_in.triggers",
            schemaPath: "#/properties/check_in.triggers/required",
            keyword: "required",
            params: { missingProperty: "spend_fraction" },
            message: "must have required property '" + "spend_fraction" + "'",
          };
          if (vErrors === null) {
            vErrors = [err329];
          } else {
            vErrors.push(err329);
          }
          errors++;
        }
        for (const key17 in data85) {
          if (
            !(
              key17 === "every_turns" ||
              key17 === "every_minutes" ||
              key17 === "same_failure_repeats" ||
              key17 === "spend_fraction"
            )
          ) {
            const err330 = {
              instancePath: instancePath + "/check_in.triggers",
              schemaPath: "#/properties/check_in.triggers/additionalProperties",
              keyword: "additionalProperties",
              params: { additionalProperty: key17 },
              message: "must NOT have additional properties",
            };
            if (vErrors === null) {
              vErrors = [err330];
            } else {
              vErrors.push(err330);
            }
            errors++;
          }
        }
        if (data85.every_turns !== undefined) {
          let data86 = data85.every_turns;
          if (!(typeof data86 == "number" && !(data86 % 1) && !isNaN(data86) && isFinite(data86))) {
            const err331 = {
              instancePath: instancePath + "/check_in.triggers/every_turns",
              schemaPath: "#/properties/check_in.triggers/properties/every_turns/type",
              keyword: "type",
              params: { type: "integer" },
              message: "must be integer",
            };
            if (vErrors === null) {
              vErrors = [err331];
            } else {
              vErrors.push(err331);
            }
            errors++;
          }
          if (typeof data86 == "number" && isFinite(data86)) {
            if (data86 > 9007199254740991 || isNaN(data86)) {
              const err332 = {
                instancePath: instancePath + "/check_in.triggers/every_turns",
                schemaPath: "#/properties/check_in.triggers/properties/every_turns/maximum",
                keyword: "maximum",
                params: { comparison: "<=", limit: 9007199254740991 },
                message: "must be <= 9007199254740991",
              };
              if (vErrors === null) {
                vErrors = [err332];
              } else {
                vErrors.push(err332);
              }
              errors++;
            }
            if (data86 < 1 || isNaN(data86)) {
              const err333 = {
                instancePath: instancePath + "/check_in.triggers/every_turns",
                schemaPath: "#/properties/check_in.triggers/properties/every_turns/minimum",
                keyword: "minimum",
                params: { comparison: ">=", limit: 1 },
                message: "must be >= 1",
              };
              if (vErrors === null) {
                vErrors = [err333];
              } else {
                vErrors.push(err333);
              }
              errors++;
            }
          }
        }
        if (data85.every_minutes !== undefined) {
          let data87 = data85.every_minutes;
          if (!(typeof data87 == "number" && !(data87 % 1) && !isNaN(data87) && isFinite(data87))) {
            const err334 = {
              instancePath: instancePath + "/check_in.triggers/every_minutes",
              schemaPath: "#/properties/check_in.triggers/properties/every_minutes/type",
              keyword: "type",
              params: { type: "integer" },
              message: "must be integer",
            };
            if (vErrors === null) {
              vErrors = [err334];
            } else {
              vErrors.push(err334);
            }
            errors++;
          }
          if (typeof data87 == "number" && isFinite(data87)) {
            if (data87 > 9007199254740991 || isNaN(data87)) {
              const err335 = {
                instancePath: instancePath + "/check_in.triggers/every_minutes",
                schemaPath: "#/properties/check_in.triggers/properties/every_minutes/maximum",
                keyword: "maximum",
                params: { comparison: "<=", limit: 9007199254740991 },
                message: "must be <= 9007199254740991",
              };
              if (vErrors === null) {
                vErrors = [err335];
              } else {
                vErrors.push(err335);
              }
              errors++;
            }
            if (data87 < 1 || isNaN(data87)) {
              const err336 = {
                instancePath: instancePath + "/check_in.triggers/every_minutes",
                schemaPath: "#/properties/check_in.triggers/properties/every_minutes/minimum",
                keyword: "minimum",
                params: { comparison: ">=", limit: 1 },
                message: "must be >= 1",
              };
              if (vErrors === null) {
                vErrors = [err336];
              } else {
                vErrors.push(err336);
              }
              errors++;
            }
          }
        }
        if (data85.same_failure_repeats !== undefined) {
          let data88 = data85.same_failure_repeats;
          if (!(typeof data88 == "number" && !(data88 % 1) && !isNaN(data88) && isFinite(data88))) {
            const err337 = {
              instancePath: instancePath + "/check_in.triggers/same_failure_repeats",
              schemaPath: "#/properties/check_in.triggers/properties/same_failure_repeats/type",
              keyword: "type",
              params: { type: "integer" },
              message: "must be integer",
            };
            if (vErrors === null) {
              vErrors = [err337];
            } else {
              vErrors.push(err337);
            }
            errors++;
          }
          if (typeof data88 == "number" && isFinite(data88)) {
            if (data88 > 9007199254740991 || isNaN(data88)) {
              const err338 = {
                instancePath: instancePath + "/check_in.triggers/same_failure_repeats",
                schemaPath: "#/properties/check_in.triggers/properties/same_failure_repeats/maximum",
                keyword: "maximum",
                params: { comparison: "<=", limit: 9007199254740991 },
                message: "must be <= 9007199254740991",
              };
              if (vErrors === null) {
                vErrors = [err338];
              } else {
                vErrors.push(err338);
              }
              errors++;
            }
            if (data88 < 1 || isNaN(data88)) {
              const err339 = {
                instancePath: instancePath + "/check_in.triggers/same_failure_repeats",
                schemaPath: "#/properties/check_in.triggers/properties/same_failure_repeats/minimum",
                keyword: "minimum",
                params: { comparison: ">=", limit: 1 },
                message: "must be >= 1",
              };
              if (vErrors === null) {
                vErrors = [err339];
              } else {
                vErrors.push(err339);
              }
              errors++;
            }
          }
        }
        if (data85.spend_fraction !== undefined) {
          let data89 = data85.spend_fraction;
          if (typeof data89 == "number" && isFinite(data89)) {
            if (data89 < 0 || isNaN(data89)) {
              const err340 = {
                instancePath: instancePath + "/check_in.triggers/spend_fraction",
                schemaPath: "#/properties/check_in.triggers/properties/spend_fraction/minimum",
                keyword: "minimum",
                params: { comparison: ">=", limit: 0 },
                message: "must be >= 0",
              };
              if (vErrors === null) {
                vErrors = [err340];
              } else {
                vErrors.push(err340);
              }
              errors++;
            }
          } else {
            const err341 = {
              instancePath: instancePath + "/check_in.triggers/spend_fraction",
              schemaPath: "#/properties/check_in.triggers/properties/spend_fraction/type",
              keyword: "type",
              params: { type: "number" },
              message: "must be number",
            };
            if (vErrors === null) {
              vErrors = [err341];
            } else {
              vErrors.push(err341);
            }
            errors++;
          }
        }
      } else {
        const err342 = {
          instancePath: instancePath + "/check_in.triggers",
          schemaPath: "#/properties/check_in.triggers/type",
          keyword: "type",
          params: { type: "object" },
          message: "must be object",
        };
        if (vErrors === null) {
          vErrors = [err342];
        } else {
          vErrors.push(err342);
        }
        errors++;
      }
    }
    if (data["human_step.remind_schedule"] !== undefined) {
      if (
        !validate161(data["human_step.remind_schedule"], {
          instancePath: instancePath + "/human_step.remind_schedule",
          parentData: data,
          parentDataProperty: "human_step.remind_schedule",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate161.errors : vErrors.concat(validate161.errors);
        errors = vErrors.length;
      }
    }
    if (data["machine.providers.claude.cli_version"] !== undefined) {
      let data91 = data["machine.providers.claude.cli_version"];
      if (typeof data91 === "string") {
        if (!pattern123.test(data91)) {
          const err343 = {
            instancePath: instancePath + "/machine.providers.claude.cli_version",
            schemaPath: "#/properties/machine.providers.claude.cli_version/pattern",
            keyword: "pattern",
            params: { pattern: "^(managed|pinned:[0-9A-Za-z][0-9A-Za-z.+-]{0,63})$" },
            message: 'must match pattern "' + "^(managed|pinned:[0-9A-Za-z][0-9A-Za-z.+-]{0,63})$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err343];
          } else {
            vErrors.push(err343);
          }
          errors++;
        }
      } else {
        const err344 = {
          instancePath: instancePath + "/machine.providers.claude.cli_version",
          schemaPath: "#/properties/machine.providers.claude.cli_version/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err344];
        } else {
          vErrors.push(err344);
        }
        errors++;
      }
    }
    if (data["machine.providers.codex.cli_version"] !== undefined) {
      let data92 = data["machine.providers.codex.cli_version"];
      if (typeof data92 === "string") {
        if (!pattern123.test(data92)) {
          const err345 = {
            instancePath: instancePath + "/machine.providers.codex.cli_version",
            schemaPath: "#/properties/machine.providers.codex.cli_version/pattern",
            keyword: "pattern",
            params: { pattern: "^(managed|pinned:[0-9A-Za-z][0-9A-Za-z.+-]{0,63})$" },
            message: 'must match pattern "' + "^(managed|pinned:[0-9A-Za-z][0-9A-Za-z.+-]{0,63})$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err345];
          } else {
            vErrors.push(err345);
          }
          errors++;
        }
      } else {
        const err346 = {
          instancePath: instancePath + "/machine.providers.codex.cli_version",
          schemaPath: "#/properties/machine.providers.codex.cli_version/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err346];
        } else {
          vErrors.push(err346);
        }
        errors++;
      }
    }
    if (data["machine.providers.agy.cli_version"] !== undefined) {
      let data93 = data["machine.providers.agy.cli_version"];
      if (typeof data93 === "string") {
        if (!pattern123.test(data93)) {
          const err347 = {
            instancePath: instancePath + "/machine.providers.agy.cli_version",
            schemaPath: "#/properties/machine.providers.agy.cli_version/pattern",
            keyword: "pattern",
            params: { pattern: "^(managed|pinned:[0-9A-Za-z][0-9A-Za-z.+-]{0,63})$" },
            message: 'must match pattern "' + "^(managed|pinned:[0-9A-Za-z][0-9A-Za-z.+-]{0,63})$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err347];
          } else {
            vErrors.push(err347);
          }
          errors++;
        }
      } else {
        const err348 = {
          instancePath: instancePath + "/machine.providers.agy.cli_version",
          schemaPath: "#/properties/machine.providers.agy.cli_version/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err348];
        } else {
          vErrors.push(err348);
        }
        errors++;
      }
    }
    if (data["machine.providers.claude.self_test"] !== undefined) {
      let data94 = data["machine.providers.claude.self_test"];
      if (typeof data94 !== "string") {
        const err349 = {
          instancePath: instancePath + "/machine.providers.claude.self_test",
          schemaPath: "#/properties/machine.providers.claude.self_test/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err349];
        } else {
          vErrors.push(err349);
        }
        errors++;
      }
      if (!(data94 === "on_start" || data94 === "on_version_change")) {
        const err350 = {
          instancePath: instancePath + "/machine.providers.claude.self_test",
          schemaPath: "#/properties/machine.providers.claude.self_test/enum",
          keyword: "enum",
          params: { allowedValues: schema124.properties["machine.providers.claude.self_test"].enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err350];
        } else {
          vErrors.push(err350);
        }
        errors++;
      }
    }
    if (data["machine.providers.codex.self_test"] !== undefined) {
      let data95 = data["machine.providers.codex.self_test"];
      if (typeof data95 !== "string") {
        const err351 = {
          instancePath: instancePath + "/machine.providers.codex.self_test",
          schemaPath: "#/properties/machine.providers.codex.self_test/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err351];
        } else {
          vErrors.push(err351);
        }
        errors++;
      }
      if (!(data95 === "on_start" || data95 === "on_version_change")) {
        const err352 = {
          instancePath: instancePath + "/machine.providers.codex.self_test",
          schemaPath: "#/properties/machine.providers.codex.self_test/enum",
          keyword: "enum",
          params: { allowedValues: schema124.properties["machine.providers.codex.self_test"].enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err352];
        } else {
          vErrors.push(err352);
        }
        errors++;
      }
    }
    if (data["machine.providers.agy.self_test"] !== undefined) {
      let data96 = data["machine.providers.agy.self_test"];
      if (typeof data96 !== "string") {
        const err353 = {
          instancePath: instancePath + "/machine.providers.agy.self_test",
          schemaPath: "#/properties/machine.providers.agy.self_test/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err353];
        } else {
          vErrors.push(err353);
        }
        errors++;
      }
      if (!(data96 === "on_start" || data96 === "on_version_change")) {
        const err354 = {
          instancePath: instancePath + "/machine.providers.agy.self_test",
          schemaPath: "#/properties/machine.providers.agy.self_test/enum",
          keyword: "enum",
          params: { allowedValues: schema124.properties["machine.providers.agy.self_test"].enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err354];
        } else {
          vErrors.push(err354);
        }
        errors++;
      }
    }
    if (data["machine.providers.claude"] !== undefined) {
      let data97 = data["machine.providers.claude"];
      if (data97 && typeof data97 == "object" && !Array.isArray(data97)) {
        if (data97.adapter === undefined) {
          const err355 = {
            instancePath: instancePath + "/machine.providers.claude",
            schemaPath: "#/properties/machine.providers.claude/required",
            keyword: "required",
            params: { missingProperty: "adapter" },
            message: "must have required property '" + "adapter" + "'",
          };
          if (vErrors === null) {
            vErrors = [err355];
          } else {
            vErrors.push(err355);
          }
          errors++;
        }
        if (data97.image === undefined) {
          const err356 = {
            instancePath: instancePath + "/machine.providers.claude",
            schemaPath: "#/properties/machine.providers.claude/required",
            keyword: "required",
            params: { missingProperty: "image" },
            message: "must have required property '" + "image" + "'",
          };
          if (vErrors === null) {
            vErrors = [err356];
          } else {
            vErrors.push(err356);
          }
          errors++;
        }
        for (const key18 in data97) {
          if (!(key18 === "adapter" || key18 === "image")) {
            const err357 = {
              instancePath: instancePath + "/machine.providers.claude",
              schemaPath: "#/properties/machine.providers.claude/additionalProperties",
              keyword: "additionalProperties",
              params: { additionalProperty: key18 },
              message: "must NOT have additional properties",
            };
            if (vErrors === null) {
              vErrors = [err357];
            } else {
              vErrors.push(err357);
            }
            errors++;
          }
        }
        if (data97.adapter !== undefined) {
          let data98 = data97.adapter;
          if (typeof data98 === "string") {
            if (!pattern108.test(data98)) {
              const err358 = {
                instancePath: instancePath + "/machine.providers.claude/adapter",
                schemaPath: "#/properties/machine.providers.claude/properties/adapter/pattern",
                keyword: "pattern",
                params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
              };
              if (vErrors === null) {
                vErrors = [err358];
              } else {
                vErrors.push(err358);
              }
              errors++;
            }
          } else {
            const err359 = {
              instancePath: instancePath + "/machine.providers.claude/adapter",
              schemaPath: "#/properties/machine.providers.claude/properties/adapter/type",
              keyword: "type",
              params: { type: "string" },
              message: "must be string",
            };
            if (vErrors === null) {
              vErrors = [err359];
            } else {
              vErrors.push(err359);
            }
            errors++;
          }
        }
        if (data97.image !== undefined) {
          let data99 = data97.image;
          if (typeof data99 === "string") {
            if (func2(data99) < 1) {
              const err360 = {
                instancePath: instancePath + "/machine.providers.claude/image",
                schemaPath: "#/properties/machine.providers.claude/properties/image/minLength",
                keyword: "minLength",
                params: { limit: 1 },
                message: "must NOT have fewer than 1 characters",
              };
              if (vErrors === null) {
                vErrors = [err360];
              } else {
                vErrors.push(err360);
              }
              errors++;
            }
          } else {
            const err361 = {
              instancePath: instancePath + "/machine.providers.claude/image",
              schemaPath: "#/properties/machine.providers.claude/properties/image/type",
              keyword: "type",
              params: { type: "string" },
              message: "must be string",
            };
            if (vErrors === null) {
              vErrors = [err361];
            } else {
              vErrors.push(err361);
            }
            errors++;
          }
        }
      } else {
        const err362 = {
          instancePath: instancePath + "/machine.providers.claude",
          schemaPath: "#/properties/machine.providers.claude/type",
          keyword: "type",
          params: { type: "object" },
          message: "must be object",
        };
        if (vErrors === null) {
          vErrors = [err362];
        } else {
          vErrors.push(err362);
        }
        errors++;
      }
    }
    if (data["machine.providers.codex"] !== undefined) {
      let data100 = data["machine.providers.codex"];
      if (data100 && typeof data100 == "object" && !Array.isArray(data100)) {
        if (data100.adapter === undefined) {
          const err363 = {
            instancePath: instancePath + "/machine.providers.codex",
            schemaPath: "#/properties/machine.providers.codex/required",
            keyword: "required",
            params: { missingProperty: "adapter" },
            message: "must have required property '" + "adapter" + "'",
          };
          if (vErrors === null) {
            vErrors = [err363];
          } else {
            vErrors.push(err363);
          }
          errors++;
        }
        if (data100.image === undefined) {
          const err364 = {
            instancePath: instancePath + "/machine.providers.codex",
            schemaPath: "#/properties/machine.providers.codex/required",
            keyword: "required",
            params: { missingProperty: "image" },
            message: "must have required property '" + "image" + "'",
          };
          if (vErrors === null) {
            vErrors = [err364];
          } else {
            vErrors.push(err364);
          }
          errors++;
        }
        for (const key19 in data100) {
          if (!(key19 === "adapter" || key19 === "image")) {
            const err365 = {
              instancePath: instancePath + "/machine.providers.codex",
              schemaPath: "#/properties/machine.providers.codex/additionalProperties",
              keyword: "additionalProperties",
              params: { additionalProperty: key19 },
              message: "must NOT have additional properties",
            };
            if (vErrors === null) {
              vErrors = [err365];
            } else {
              vErrors.push(err365);
            }
            errors++;
          }
        }
        if (data100.adapter !== undefined) {
          let data101 = data100.adapter;
          if (typeof data101 === "string") {
            if (!pattern108.test(data101)) {
              const err366 = {
                instancePath: instancePath + "/machine.providers.codex/adapter",
                schemaPath: "#/properties/machine.providers.codex/properties/adapter/pattern",
                keyword: "pattern",
                params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
              };
              if (vErrors === null) {
                vErrors = [err366];
              } else {
                vErrors.push(err366);
              }
              errors++;
            }
          } else {
            const err367 = {
              instancePath: instancePath + "/machine.providers.codex/adapter",
              schemaPath: "#/properties/machine.providers.codex/properties/adapter/type",
              keyword: "type",
              params: { type: "string" },
              message: "must be string",
            };
            if (vErrors === null) {
              vErrors = [err367];
            } else {
              vErrors.push(err367);
            }
            errors++;
          }
        }
        if (data100.image !== undefined) {
          let data102 = data100.image;
          if (typeof data102 === "string") {
            if (func2(data102) < 1) {
              const err368 = {
                instancePath: instancePath + "/machine.providers.codex/image",
                schemaPath: "#/properties/machine.providers.codex/properties/image/minLength",
                keyword: "minLength",
                params: { limit: 1 },
                message: "must NOT have fewer than 1 characters",
              };
              if (vErrors === null) {
                vErrors = [err368];
              } else {
                vErrors.push(err368);
              }
              errors++;
            }
          } else {
            const err369 = {
              instancePath: instancePath + "/machine.providers.codex/image",
              schemaPath: "#/properties/machine.providers.codex/properties/image/type",
              keyword: "type",
              params: { type: "string" },
              message: "must be string",
            };
            if (vErrors === null) {
              vErrors = [err369];
            } else {
              vErrors.push(err369);
            }
            errors++;
          }
        }
      } else {
        const err370 = {
          instancePath: instancePath + "/machine.providers.codex",
          schemaPath: "#/properties/machine.providers.codex/type",
          keyword: "type",
          params: { type: "object" },
          message: "must be object",
        };
        if (vErrors === null) {
          vErrors = [err370];
        } else {
          vErrors.push(err370);
        }
        errors++;
      }
    }
    if (data["machine.providers.agy"] !== undefined) {
      let data103 = data["machine.providers.agy"];
      if (data103 && typeof data103 == "object" && !Array.isArray(data103)) {
        if (data103.adapter === undefined) {
          const err371 = {
            instancePath: instancePath + "/machine.providers.agy",
            schemaPath: "#/properties/machine.providers.agy/required",
            keyword: "required",
            params: { missingProperty: "adapter" },
            message: "must have required property '" + "adapter" + "'",
          };
          if (vErrors === null) {
            vErrors = [err371];
          } else {
            vErrors.push(err371);
          }
          errors++;
        }
        if (data103.image === undefined) {
          const err372 = {
            instancePath: instancePath + "/machine.providers.agy",
            schemaPath: "#/properties/machine.providers.agy/required",
            keyword: "required",
            params: { missingProperty: "image" },
            message: "must have required property '" + "image" + "'",
          };
          if (vErrors === null) {
            vErrors = [err372];
          } else {
            vErrors.push(err372);
          }
          errors++;
        }
        for (const key20 in data103) {
          if (!(key20 === "adapter" || key20 === "image")) {
            const err373 = {
              instancePath: instancePath + "/machine.providers.agy",
              schemaPath: "#/properties/machine.providers.agy/additionalProperties",
              keyword: "additionalProperties",
              params: { additionalProperty: key20 },
              message: "must NOT have additional properties",
            };
            if (vErrors === null) {
              vErrors = [err373];
            } else {
              vErrors.push(err373);
            }
            errors++;
          }
        }
        if (data103.adapter !== undefined) {
          let data104 = data103.adapter;
          if (typeof data104 === "string") {
            if (!pattern108.test(data104)) {
              const err374 = {
                instancePath: instancePath + "/machine.providers.agy/adapter",
                schemaPath: "#/properties/machine.providers.agy/properties/adapter/pattern",
                keyword: "pattern",
                params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
              };
              if (vErrors === null) {
                vErrors = [err374];
              } else {
                vErrors.push(err374);
              }
              errors++;
            }
          } else {
            const err375 = {
              instancePath: instancePath + "/machine.providers.agy/adapter",
              schemaPath: "#/properties/machine.providers.agy/properties/adapter/type",
              keyword: "type",
              params: { type: "string" },
              message: "must be string",
            };
            if (vErrors === null) {
              vErrors = [err375];
            } else {
              vErrors.push(err375);
            }
            errors++;
          }
        }
        if (data103.image !== undefined) {
          let data105 = data103.image;
          if (typeof data105 === "string") {
            if (func2(data105) < 1) {
              const err376 = {
                instancePath: instancePath + "/machine.providers.agy/image",
                schemaPath: "#/properties/machine.providers.agy/properties/image/minLength",
                keyword: "minLength",
                params: { limit: 1 },
                message: "must NOT have fewer than 1 characters",
              };
              if (vErrors === null) {
                vErrors = [err376];
              } else {
                vErrors.push(err376);
              }
              errors++;
            }
          } else {
            const err377 = {
              instancePath: instancePath + "/machine.providers.agy/image",
              schemaPath: "#/properties/machine.providers.agy/properties/image/type",
              keyword: "type",
              params: { type: "string" },
              message: "must be string",
            };
            if (vErrors === null) {
              vErrors = [err377];
            } else {
              vErrors.push(err377);
            }
            errors++;
          }
        }
      } else {
        const err378 = {
          instancePath: instancePath + "/machine.providers.agy",
          schemaPath: "#/properties/machine.providers.agy/type",
          keyword: "type",
          params: { type: "object" },
          message: "must be object",
        };
        if (vErrors === null) {
          vErrors = [err378];
        } else {
          vErrors.push(err378);
        }
        errors++;
      }
    }
    if (data["machine.capabilities"] !== undefined) {
      let data106 = data["machine.capabilities"];
      if (Array.isArray(data106)) {
        const len6 = data106.length;
        for (let i10 = 0; i10 < len6; i10++) {
          let data107 = data106[i10];
          if (typeof data107 === "string") {
            if (!pattern108.test(data107)) {
              const err379 = {
                instancePath: instancePath + "/machine.capabilities/" + i10,
                schemaPath: "#/properties/machine.capabilities/items/pattern",
                keyword: "pattern",
                params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
              };
              if (vErrors === null) {
                vErrors = [err379];
              } else {
                vErrors.push(err379);
              }
              errors++;
            }
          } else {
            const err380 = {
              instancePath: instancePath + "/machine.capabilities/" + i10,
              schemaPath: "#/properties/machine.capabilities/items/type",
              keyword: "type",
              params: { type: "string" },
              message: "must be string",
            };
            if (vErrors === null) {
              vErrors = [err380];
            } else {
              vErrors.push(err380);
            }
            errors++;
          }
        }
        let i11 = data106.length;
        let j4;
        if (i11 > 1) {
          const indices3 = {};
          for (; i11--; ) {
            let item3 = data106[i11];
            if (typeof item3 !== "string") {
              continue;
            }
            if (typeof indices3[item3] == "number") {
              j4 = indices3[item3];
              const err381 = {
                instancePath: instancePath + "/machine.capabilities",
                schemaPath: "#/properties/machine.capabilities/uniqueItems",
                keyword: "uniqueItems",
                params: { i: i11, j: j4 },
                message: "must NOT have duplicate items (items ## " + j4 + " and " + i11 + " are identical)",
              };
              if (vErrors === null) {
                vErrors = [err381];
              } else {
                vErrors.push(err381);
              }
              errors++;
              break;
            }
            indices3[item3] = i11;
          }
        }
      } else {
        const err382 = {
          instancePath: instancePath + "/machine.capabilities",
          schemaPath: "#/properties/machine.capabilities/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err382];
        } else {
          vErrors.push(err382);
        }
        errors++;
      }
    }
    if (data["user.model_profiles.{id}"] !== undefined) {
      let data108 = data["user.model_profiles.{id}"];
      if (data108 && typeof data108 == "object" && !Array.isArray(data108)) {
        for (const key21 in data108) {
          if (!pattern77.test(key21)) {
            const err383 = {
              instancePath: instancePath + "/user.model_profiles.{id}",
              schemaPath: "#/properties/user.model_profiles.%7Bid%7D/additionalProperties",
              keyword: "additionalProperties",
              params: { additionalProperty: key21 },
              message: "must NOT have additional properties",
            };
            if (vErrors === null) {
              vErrors = [err383];
            } else {
              vErrors.push(err383);
            }
            errors++;
          }
        }
        for (const key22 in data108) {
          if (pattern77.test(key22)) {
            let data109 = data108[key22];
            if (data109 && typeof data109 == "object" && !Array.isArray(data109)) {
              if (data109.provider === undefined) {
                const err384 = {
                  instancePath:
                    instancePath + "/user.model_profiles.{id}/" + key22.replace(/~/g, "~0").replace(/\//g, "~1"),
                  schemaPath:
                    "#/properties/user.model_profiles.%7Bid%7D/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/required",
                  keyword: "required",
                  params: { missingProperty: "provider" },
                  message: "must have required property '" + "provider" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err384];
                } else {
                  vErrors.push(err384);
                }
                errors++;
              }
              if (data109.model === undefined) {
                const err385 = {
                  instancePath:
                    instancePath + "/user.model_profiles.{id}/" + key22.replace(/~/g, "~0").replace(/\//g, "~1"),
                  schemaPath:
                    "#/properties/user.model_profiles.%7Bid%7D/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/required",
                  keyword: "required",
                  params: { missingProperty: "model" },
                  message: "must have required property '" + "model" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err385];
                } else {
                  vErrors.push(err385);
                }
                errors++;
              }
              if (data109.effort === undefined) {
                const err386 = {
                  instancePath:
                    instancePath + "/user.model_profiles.{id}/" + key22.replace(/~/g, "~0").replace(/\//g, "~1"),
                  schemaPath:
                    "#/properties/user.model_profiles.%7Bid%7D/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/required",
                  keyword: "required",
                  params: { missingProperty: "effort" },
                  message: "must have required property '" + "effort" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err386];
                } else {
                  vErrors.push(err386);
                }
                errors++;
              }
              if (data109.modelClass === undefined) {
                const err387 = {
                  instancePath:
                    instancePath + "/user.model_profiles.{id}/" + key22.replace(/~/g, "~0").replace(/\//g, "~1"),
                  schemaPath:
                    "#/properties/user.model_profiles.%7Bid%7D/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/required",
                  keyword: "required",
                  params: { missingProperty: "modelClass" },
                  message: "must have required property '" + "modelClass" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err387];
                } else {
                  vErrors.push(err387);
                }
                errors++;
              }
              for (const key23 in data109) {
                if (!(key23 === "provider" || key23 === "model" || key23 === "effort" || key23 === "modelClass")) {
                  const err388 = {
                    instancePath:
                      instancePath + "/user.model_profiles.{id}/" + key22.replace(/~/g, "~0").replace(/\//g, "~1"),
                    schemaPath:
                      "#/properties/user.model_profiles.%7Bid%7D/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/additionalProperties",
                    keyword: "additionalProperties",
                    params: { additionalProperty: key23 },
                    message: "must NOT have additional properties",
                  };
                  if (vErrors === null) {
                    vErrors = [err388];
                  } else {
                    vErrors.push(err388);
                  }
                  errors++;
                }
              }
              if (data109.provider !== undefined) {
                let data110 = data109.provider;
                if (typeof data110 !== "string") {
                  const err389 = {
                    instancePath:
                      instancePath +
                      "/user.model_profiles.{id}/" +
                      key22.replace(/~/g, "~0").replace(/\//g, "~1") +
                      "/provider",
                    schemaPath:
                      "#/properties/user.model_profiles.%7Bid%7D/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/properties/provider/type",
                    keyword: "type",
                    params: { type: "string" },
                    message: "must be string",
                  };
                  if (vErrors === null) {
                    vErrors = [err389];
                  } else {
                    vErrors.push(err389);
                  }
                  errors++;
                }
                if (!(data110 === "claude" || data110 === "codex" || data110 === "agy")) {
                  const err390 = {
                    instancePath:
                      instancePath +
                      "/user.model_profiles.{id}/" +
                      key22.replace(/~/g, "~0").replace(/\//g, "~1") +
                      "/provider",
                    schemaPath:
                      "#/properties/user.model_profiles.%7Bid%7D/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/properties/provider/enum",
                    keyword: "enum",
                    params: {
                      allowedValues:
                        schema124.properties["user.model_profiles.{id}"].patternProperties[
                          "^(?!(?:actor|actorRef|projectId|generation|fence|labels|approvalRef|approvalId|approvals)$)(?:(?!(?:constructor|prototype)(?![a-z0-9_-]))[a-z][a-z0-9_-]{0,63})$"
                        ].properties.provider.enum,
                    },
                    message: "must be equal to one of the allowed values",
                  };
                  if (vErrors === null) {
                    vErrors = [err390];
                  } else {
                    vErrors.push(err390);
                  }
                  errors++;
                }
              }
              if (data109.model !== undefined) {
                let data111 = data109.model;
                if (typeof data111 === "string") {
                  if (func2(data111) < 1) {
                    const err391 = {
                      instancePath:
                        instancePath +
                        "/user.model_profiles.{id}/" +
                        key22.replace(/~/g, "~0").replace(/\//g, "~1") +
                        "/model",
                      schemaPath:
                        "#/properties/user.model_profiles.%7Bid%7D/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/properties/model/minLength",
                      keyword: "minLength",
                      params: { limit: 1 },
                      message: "must NOT have fewer than 1 characters",
                    };
                    if (vErrors === null) {
                      vErrors = [err391];
                    } else {
                      vErrors.push(err391);
                    }
                    errors++;
                  }
                } else {
                  const err392 = {
                    instancePath:
                      instancePath +
                      "/user.model_profiles.{id}/" +
                      key22.replace(/~/g, "~0").replace(/\//g, "~1") +
                      "/model",
                    schemaPath:
                      "#/properties/user.model_profiles.%7Bid%7D/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/properties/model/type",
                    keyword: "type",
                    params: { type: "string" },
                    message: "must be string",
                  };
                  if (vErrors === null) {
                    vErrors = [err392];
                  } else {
                    vErrors.push(err392);
                  }
                  errors++;
                }
              }
              if (data109.effort !== undefined) {
                let data112 = data109.effort;
                if (typeof data112 === "string") {
                  if (!pattern108.test(data112)) {
                    const err393 = {
                      instancePath:
                        instancePath +
                        "/user.model_profiles.{id}/" +
                        key22.replace(/~/g, "~0").replace(/\//g, "~1") +
                        "/effort",
                      schemaPath:
                        "#/properties/user.model_profiles.%7Bid%7D/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/properties/effort/pattern",
                      keyword: "pattern",
                      params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                      message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
                    };
                    if (vErrors === null) {
                      vErrors = [err393];
                    } else {
                      vErrors.push(err393);
                    }
                    errors++;
                  }
                } else {
                  const err394 = {
                    instancePath:
                      instancePath +
                      "/user.model_profiles.{id}/" +
                      key22.replace(/~/g, "~0").replace(/\//g, "~1") +
                      "/effort",
                    schemaPath:
                      "#/properties/user.model_profiles.%7Bid%7D/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/properties/effort/type",
                    keyword: "type",
                    params: { type: "string" },
                    message: "must be string",
                  };
                  if (vErrors === null) {
                    vErrors = [err394];
                  } else {
                    vErrors.push(err394);
                  }
                  errors++;
                }
              }
              if (data109.modelClass !== undefined) {
                let data113 = data109.modelClass;
                if (typeof data113 === "string") {
                  if (!pattern108.test(data113)) {
                    const err395 = {
                      instancePath:
                        instancePath +
                        "/user.model_profiles.{id}/" +
                        key22.replace(/~/g, "~0").replace(/\//g, "~1") +
                        "/modelClass",
                      schemaPath:
                        "#/properties/user.model_profiles.%7Bid%7D/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/properties/modelClass/pattern",
                      keyword: "pattern",
                      params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                      message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
                    };
                    if (vErrors === null) {
                      vErrors = [err395];
                    } else {
                      vErrors.push(err395);
                    }
                    errors++;
                  }
                } else {
                  const err396 = {
                    instancePath:
                      instancePath +
                      "/user.model_profiles.{id}/" +
                      key22.replace(/~/g, "~0").replace(/\//g, "~1") +
                      "/modelClass",
                    schemaPath:
                      "#/properties/user.model_profiles.%7Bid%7D/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/properties/modelClass/type",
                    keyword: "type",
                    params: { type: "string" },
                    message: "must be string",
                  };
                  if (vErrors === null) {
                    vErrors = [err396];
                  } else {
                    vErrors.push(err396);
                  }
                  errors++;
                }
              }
            } else {
              const err397 = {
                instancePath:
                  instancePath + "/user.model_profiles.{id}/" + key22.replace(/~/g, "~0").replace(/\//g, "~1"),
                schemaPath:
                  "#/properties/user.model_profiles.%7Bid%7D/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/type",
                keyword: "type",
                params: { type: "object" },
                message: "must be object",
              };
              if (vErrors === null) {
                vErrors = [err397];
              } else {
                vErrors.push(err397);
              }
              errors++;
            }
          }
        }
      } else {
        const err398 = {
          instancePath: instancePath + "/user.model_profiles.{id}",
          schemaPath: "#/properties/user.model_profiles.%7Bid%7D/type",
          keyword: "type",
          params: { type: "object" },
          message: "must be object",
        };
        if (vErrors === null) {
          vErrors = [err398];
        } else {
          vErrors.push(err398);
        }
        errors++;
      }
    }
    if (data["project.bindings.{role}"] !== undefined) {
      let data114 = data["project.bindings.{role}"];
      if (data114 && typeof data114 == "object" && !Array.isArray(data114)) {
        for (const key24 in data114) {
          if (!pattern77.test(key24)) {
            const err399 = {
              instancePath: instancePath + "/project.bindings.{role}",
              schemaPath: "#/properties/project.bindings.%7Brole%7D/additionalProperties",
              keyword: "additionalProperties",
              params: { additionalProperty: key24 },
              message: "must NOT have additional properties",
            };
            if (vErrors === null) {
              vErrors = [err399];
            } else {
              vErrors.push(err399);
            }
            errors++;
          }
        }
        for (const key25 in data114) {
          if (pattern77.test(key25)) {
            let data115 = data114[key25];
            if (data115 && typeof data115 == "object" && !Array.isArray(data115)) {
              if (data115.chain === undefined) {
                const err400 = {
                  instancePath:
                    instancePath + "/project.bindings.{role}/" + key25.replace(/~/g, "~0").replace(/\//g, "~1"),
                  schemaPath:
                    "#/properties/project.bindings.%7Brole%7D/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/required",
                  keyword: "required",
                  params: { missingProperty: "chain" },
                  message: "must have required property '" + "chain" + "'",
                };
                if (vErrors === null) {
                  vErrors = [err400];
                } else {
                  vErrors.push(err400);
                }
                errors++;
              }
              for (const key26 in data115) {
                if (!(key26 === "chain" || key26 === "distinct_provider_from")) {
                  const err401 = {
                    instancePath:
                      instancePath + "/project.bindings.{role}/" + key25.replace(/~/g, "~0").replace(/\//g, "~1"),
                    schemaPath:
                      "#/properties/project.bindings.%7Brole%7D/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/additionalProperties",
                    keyword: "additionalProperties",
                    params: { additionalProperty: key26 },
                    message: "must NOT have additional properties",
                  };
                  if (vErrors === null) {
                    vErrors = [err401];
                  } else {
                    vErrors.push(err401);
                  }
                  errors++;
                }
              }
              if (data115.chain !== undefined) {
                let data116 = data115.chain;
                if (Array.isArray(data116)) {
                  const len7 = data116.length;
                  for (let i12 = 0; i12 < len7; i12++) {
                    let data117 = data116[i12];
                    if (typeof data117 === "string") {
                      if (!pattern108.test(data117)) {
                        const err402 = {
                          instancePath:
                            instancePath +
                            "/project.bindings.{role}/" +
                            key25.replace(/~/g, "~0").replace(/\//g, "~1") +
                            "/chain/" +
                            i12,
                          schemaPath:
                            "#/properties/project.bindings.%7Brole%7D/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/properties/chain/items/pattern",
                          keyword: "pattern",
                          params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                          message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
                        };
                        if (vErrors === null) {
                          vErrors = [err402];
                        } else {
                          vErrors.push(err402);
                        }
                        errors++;
                      }
                    } else {
                      const err403 = {
                        instancePath:
                          instancePath +
                          "/project.bindings.{role}/" +
                          key25.replace(/~/g, "~0").replace(/\//g, "~1") +
                          "/chain/" +
                          i12,
                        schemaPath:
                          "#/properties/project.bindings.%7Brole%7D/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/properties/chain/items/type",
                        keyword: "type",
                        params: { type: "string" },
                        message: "must be string",
                      };
                      if (vErrors === null) {
                        vErrors = [err403];
                      } else {
                        vErrors.push(err403);
                      }
                      errors++;
                    }
                  }
                } else {
                  const err404 = {
                    instancePath:
                      instancePath +
                      "/project.bindings.{role}/" +
                      key25.replace(/~/g, "~0").replace(/\//g, "~1") +
                      "/chain",
                    schemaPath:
                      "#/properties/project.bindings.%7Brole%7D/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/properties/chain/type",
                    keyword: "type",
                    params: { type: "array" },
                    message: "must be array",
                  };
                  if (vErrors === null) {
                    vErrors = [err404];
                  } else {
                    vErrors.push(err404);
                  }
                  errors++;
                }
              }
              if (data115.distinct_provider_from !== undefined) {
                let data118 = data115.distinct_provider_from;
                if (typeof data118 === "string") {
                  if (!pattern108.test(data118)) {
                    const err405 = {
                      instancePath:
                        instancePath +
                        "/project.bindings.{role}/" +
                        key25.replace(/~/g, "~0").replace(/\//g, "~1") +
                        "/distinct_provider_from",
                      schemaPath:
                        "#/properties/project.bindings.%7Brole%7D/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/properties/distinct_provider_from/pattern",
                      keyword: "pattern",
                      params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                      message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
                    };
                    if (vErrors === null) {
                      vErrors = [err405];
                    } else {
                      vErrors.push(err405);
                    }
                    errors++;
                  }
                } else {
                  const err406 = {
                    instancePath:
                      instancePath +
                      "/project.bindings.{role}/" +
                      key25.replace(/~/g, "~0").replace(/\//g, "~1") +
                      "/distinct_provider_from",
                    schemaPath:
                      "#/properties/project.bindings.%7Brole%7D/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/properties/distinct_provider_from/type",
                    keyword: "type",
                    params: { type: "string" },
                    message: "must be string",
                  };
                  if (vErrors === null) {
                    vErrors = [err406];
                  } else {
                    vErrors.push(err406);
                  }
                  errors++;
                }
              }
            } else {
              const err407 = {
                instancePath:
                  instancePath + "/project.bindings.{role}/" + key25.replace(/~/g, "~0").replace(/\//g, "~1"),
                schemaPath:
                  "#/properties/project.bindings.%7Brole%7D/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/type",
                keyword: "type",
                params: { type: "object" },
                message: "must be object",
              };
              if (vErrors === null) {
                vErrors = [err407];
              } else {
                vErrors.push(err407);
              }
              errors++;
            }
          }
        }
      } else {
        const err408 = {
          instancePath: instancePath + "/project.bindings.{role}",
          schemaPath: "#/properties/project.bindings.%7Brole%7D/type",
          keyword: "type",
          params: { type: "object" },
          message: "must be object",
        };
        if (vErrors === null) {
          vErrors = [err408];
        } else {
          vErrors.push(err408);
        }
        errors++;
      }
    }
    if (data["project.bindings.removal_mode"] !== undefined) {
      let data119 = data["project.bindings.removal_mode"];
      if (typeof data119 !== "string") {
        const err409 = {
          instancePath: instancePath + "/project.bindings.removal_mode",
          schemaPath: "#/properties/project.bindings.removal_mode/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err409];
        } else {
          vErrors.push(err409);
        }
        errors++;
      }
      if (!(data119 === "drain" || data119 === "stop_now")) {
        const err410 = {
          instancePath: instancePath + "/project.bindings.removal_mode",
          schemaPath: "#/properties/project.bindings.removal_mode/enum",
          keyword: "enum",
          params: { allowedValues: schema124.properties["project.bindings.removal_mode"].enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err410];
        } else {
          vErrors.push(err410);
        }
        errors++;
      }
    }
    if (data["failover.wait_under"] !== undefined) {
      let data120 = data["failover.wait_under"];
      if (typeof data120 === "string") {
        if (!pattern109.test(data120)) {
          const err411 = {
            instancePath: instancePath + "/failover.wait_under",
            schemaPath: "urn:factory:common:Duration:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[0-9]+(ms|s|m|h|d|mo)$" },
            message: 'must match pattern "' + "^[0-9]+(ms|s|m|h|d|mo)$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err411];
          } else {
            vErrors.push(err411);
          }
          errors++;
        }
      } else {
        const err412 = {
          instancePath: instancePath + "/failover.wait_under",
          schemaPath: "urn:factory:common:Duration:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err412];
        } else {
          vErrors.push(err412);
        }
        errors++;
      }
    }
    if (data["failover.on_exhausted"] !== undefined) {
      let data121 = data["failover.on_exhausted"];
      if (typeof data121 !== "string") {
        const err413 = {
          instancePath: instancePath + "/failover.on_exhausted",
          schemaPath: "#/properties/failover.on_exhausted/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err413];
        } else {
          vErrors.push(err413);
        }
        errors++;
      }
      if (!(data121 === "wait" || data121 === "ask")) {
        const err414 = {
          instancePath: instancePath + "/failover.on_exhausted",
          schemaPath: "#/properties/failover.on_exhausted/enum",
          keyword: "enum",
          params: { allowedValues: schema124.properties["failover.on_exhausted"].enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err414];
        } else {
          vErrors.push(err414);
        }
        errors++;
      }
    }
    if (data["project.placement"] !== undefined) {
      let data122 = data["project.placement"];
      if (data122 && typeof data122 == "object" && !Array.isArray(data122)) {
        for (const key27 in data122) {
          if (!(key27 === "prefer" || key27 === "require")) {
            const err415 = {
              instancePath: instancePath + "/project.placement",
              schemaPath: "#/properties/project.placement/additionalProperties",
              keyword: "additionalProperties",
              params: { additionalProperty: key27 },
              message: "must NOT have additional properties",
            };
            if (vErrors === null) {
              vErrors = [err415];
            } else {
              vErrors.push(err415);
            }
            errors++;
          }
        }
        if (data122.prefer !== undefined) {
          let data123 = data122.prefer;
          if (typeof data123 === "string") {
            if (!pattern108.test(data123)) {
              const err416 = {
                instancePath: instancePath + "/project.placement/prefer",
                schemaPath: "#/properties/project.placement/properties/prefer/pattern",
                keyword: "pattern",
                params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
              };
              if (vErrors === null) {
                vErrors = [err416];
              } else {
                vErrors.push(err416);
              }
              errors++;
            }
          } else {
            const err417 = {
              instancePath: instancePath + "/project.placement/prefer",
              schemaPath: "#/properties/project.placement/properties/prefer/type",
              keyword: "type",
              params: { type: "string" },
              message: "must be string",
            };
            if (vErrors === null) {
              vErrors = [err417];
            } else {
              vErrors.push(err417);
            }
            errors++;
          }
        }
        if (data122.require !== undefined) {
          let data124 = data122.require;
          if (Array.isArray(data124)) {
            const len8 = data124.length;
            for (let i13 = 0; i13 < len8; i13++) {
              let data125 = data124[i13];
              if (typeof data125 === "string") {
                if (!pattern108.test(data125)) {
                  const err418 = {
                    instancePath: instancePath + "/project.placement/require/" + i13,
                    schemaPath: "#/properties/project.placement/properties/require/items/pattern",
                    keyword: "pattern",
                    params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                    message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
                  };
                  if (vErrors === null) {
                    vErrors = [err418];
                  } else {
                    vErrors.push(err418);
                  }
                  errors++;
                }
              } else {
                const err419 = {
                  instancePath: instancePath + "/project.placement/require/" + i13,
                  schemaPath: "#/properties/project.placement/properties/require/items/type",
                  keyword: "type",
                  params: { type: "string" },
                  message: "must be string",
                };
                if (vErrors === null) {
                  vErrors = [err419];
                } else {
                  vErrors.push(err419);
                }
                errors++;
              }
            }
            let i14 = data124.length;
            let j5;
            if (i14 > 1) {
              const indices4 = {};
              for (; i14--; ) {
                let item4 = data124[i14];
                if (typeof item4 !== "string") {
                  continue;
                }
                if (typeof indices4[item4] == "number") {
                  j5 = indices4[item4];
                  const err420 = {
                    instancePath: instancePath + "/project.placement/require",
                    schemaPath: "#/properties/project.placement/properties/require/uniqueItems",
                    keyword: "uniqueItems",
                    params: { i: i14, j: j5 },
                    message: "must NOT have duplicate items (items ## " + j5 + " and " + i14 + " are identical)",
                  };
                  if (vErrors === null) {
                    vErrors = [err420];
                  } else {
                    vErrors.push(err420);
                  }
                  errors++;
                  break;
                }
                indices4[item4] = i14;
              }
            }
          } else {
            const err421 = {
              instancePath: instancePath + "/project.placement/require",
              schemaPath: "#/properties/project.placement/properties/require/type",
              keyword: "type",
              params: { type: "array" },
              message: "must be array",
            };
            if (vErrors === null) {
              vErrors = [err421];
            } else {
              vErrors.push(err421);
            }
            errors++;
          }
        }
      } else {
        const err422 = {
          instancePath: instancePath + "/project.placement",
          schemaPath: "#/properties/project.placement/type",
          keyword: "type",
          params: { type: "object" },
          message: "must be object",
        };
        if (vErrors === null) {
          vErrors = [err422];
        } else {
          vErrors.push(err422);
        }
        errors++;
      }
    }
    if (data["policy.preset"] !== undefined) {
      let data126 = data["policy.preset"];
      if (typeof data126 !== "string") {
        const err423 = {
          instancePath: instancePath + "/policy.preset",
          schemaPath: "#/properties/policy.preset/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err423];
        } else {
          vErrors.push(err423);
        }
        errors++;
      }
      if (!(data126 === "observe" || data126 === "restricted" || data126 === "supervised" || data126 === "standard")) {
        const err424 = {
          instancePath: instancePath + "/policy.preset",
          schemaPath: "#/properties/policy.preset/enum",
          keyword: "enum",
          params: { allowedValues: schema124.properties["policy.preset"].enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err424];
        } else {
          vErrors.push(err424);
        }
        errors++;
      }
    }
    if (data["policy.hard_deny"] !== undefined) {
      let data127 = data["policy.hard_deny"];
      if (Array.isArray(data127)) {
        const len9 = data127.length;
        for (let i15 = 0; i15 < len9; i15++) {
          let data128 = data127[i15];
          if (typeof data128 === "string") {
            if (!pattern4.test(data128)) {
              const err425 = {
                instancePath: instancePath + "/policy.hard_deny/" + i15,
                schemaPath: "urn:factory:common:Id:1/pattern",
                keyword: "pattern",
                params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
              };
              if (vErrors === null) {
                vErrors = [err425];
              } else {
                vErrors.push(err425);
              }
              errors++;
            }
          } else {
            const err426 = {
              instancePath: instancePath + "/policy.hard_deny/" + i15,
              schemaPath: "urn:factory:common:Id:1/type",
              keyword: "type",
              params: { type: "string" },
              message: "must be string",
            };
            if (vErrors === null) {
              vErrors = [err426];
            } else {
              vErrors.push(err426);
            }
            errors++;
          }
        }
        let i16 = data127.length;
        let j6;
        if (i16 > 1) {
          outer1: for (; i16--; ) {
            for (j6 = i16; j6--; ) {
              if (func0(data127[i16], data127[j6])) {
                const err427 = {
                  instancePath: instancePath + "/policy.hard_deny",
                  schemaPath: "#/properties/policy.hard_deny/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i16, j: j6 },
                  message: "must NOT have duplicate items (items ## " + j6 + " and " + i16 + " are identical)",
                };
                if (vErrors === null) {
                  vErrors = [err427];
                } else {
                  vErrors.push(err427);
                }
                errors++;
                break outer1;
              }
            }
          }
        }
      } else {
        const err428 = {
          instancePath: instancePath + "/policy.hard_deny",
          schemaPath: "#/properties/policy.hard_deny/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err428];
        } else {
          vErrors.push(err428);
        }
        errors++;
      }
    }
    if (data["policy.protected_paths"] !== undefined) {
      let data129 = data["policy.protected_paths"];
      if (Array.isArray(data129)) {
        const len10 = data129.length;
        for (let i17 = 0; i17 < len10; i17++) {
          let data130 = data129[i17];
          if (typeof data130 === "string") {
            if (func2(data130) < 1) {
              const err429 = {
                instancePath: instancePath + "/policy.protected_paths/" + i17,
                schemaPath: "#/properties/policy.protected_paths/items/minLength",
                keyword: "minLength",
                params: { limit: 1 },
                message: "must NOT have fewer than 1 characters",
              };
              if (vErrors === null) {
                vErrors = [err429];
              } else {
                vErrors.push(err429);
              }
              errors++;
            }
          } else {
            const err430 = {
              instancePath: instancePath + "/policy.protected_paths/" + i17,
              schemaPath: "#/properties/policy.protected_paths/items/type",
              keyword: "type",
              params: { type: "string" },
              message: "must be string",
            };
            if (vErrors === null) {
              vErrors = [err430];
            } else {
              vErrors.push(err430);
            }
            errors++;
          }
        }
        let i18 = data129.length;
        let j7;
        if (i18 > 1) {
          const indices5 = {};
          for (; i18--; ) {
            let item5 = data129[i18];
            if (typeof item5 !== "string") {
              continue;
            }
            if (typeof indices5[item5] == "number") {
              j7 = indices5[item5];
              const err431 = {
                instancePath: instancePath + "/policy.protected_paths",
                schemaPath: "#/properties/policy.protected_paths/uniqueItems",
                keyword: "uniqueItems",
                params: { i: i18, j: j7 },
                message: "must NOT have duplicate items (items ## " + j7 + " and " + i18 + " are identical)",
              };
              if (vErrors === null) {
                vErrors = [err431];
              } else {
                vErrors.push(err431);
              }
              errors++;
              break;
            }
            indices5[item5] = i18;
          }
        }
      } else {
        const err432 = {
          instancePath: instancePath + "/policy.protected_paths",
          schemaPath: "#/properties/policy.protected_paths/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err432];
        } else {
          vErrors.push(err432);
        }
        errors++;
      }
    }
    if (data["policy.approval.action_ttl"] !== undefined) {
      let data131 = data["policy.approval.action_ttl"];
      if (data131 && typeof data131 == "object" && !Array.isArray(data131)) {
        if (data131.t2 === undefined) {
          const err433 = {
            instancePath: instancePath + "/policy.approval.action_ttl",
            schemaPath: "#/properties/policy.approval.action_ttl/required",
            keyword: "required",
            params: { missingProperty: "t2" },
            message: "must have required property '" + "t2" + "'",
          };
          if (vErrors === null) {
            vErrors = [err433];
          } else {
            vErrors.push(err433);
          }
          errors++;
        }
        if (data131.t3 === undefined) {
          const err434 = {
            instancePath: instancePath + "/policy.approval.action_ttl",
            schemaPath: "#/properties/policy.approval.action_ttl/required",
            keyword: "required",
            params: { missingProperty: "t3" },
            message: "must have required property '" + "t3" + "'",
          };
          if (vErrors === null) {
            vErrors = [err434];
          } else {
            vErrors.push(err434);
          }
          errors++;
        }
        for (const key28 in data131) {
          if (!(key28 === "t2" || key28 === "t3")) {
            const err435 = {
              instancePath: instancePath + "/policy.approval.action_ttl",
              schemaPath: "#/properties/policy.approval.action_ttl/additionalProperties",
              keyword: "additionalProperties",
              params: { additionalProperty: key28 },
              message: "must NOT have additional properties",
            };
            if (vErrors === null) {
              vErrors = [err435];
            } else {
              vErrors.push(err435);
            }
            errors++;
          }
        }
        if (data131.t2 !== undefined) {
          let data132 = data131.t2;
          if (typeof data132 === "string") {
            if (!pattern109.test(data132)) {
              const err436 = {
                instancePath: instancePath + "/policy.approval.action_ttl/t2",
                schemaPath: "urn:factory:common:Duration:1/pattern",
                keyword: "pattern",
                params: { pattern: "^[0-9]+(ms|s|m|h|d|mo)$" },
                message: 'must match pattern "' + "^[0-9]+(ms|s|m|h|d|mo)$" + '"',
              };
              if (vErrors === null) {
                vErrors = [err436];
              } else {
                vErrors.push(err436);
              }
              errors++;
            }
          } else {
            const err437 = {
              instancePath: instancePath + "/policy.approval.action_ttl/t2",
              schemaPath: "urn:factory:common:Duration:1/type",
              keyword: "type",
              params: { type: "string" },
              message: "must be string",
            };
            if (vErrors === null) {
              vErrors = [err437];
            } else {
              vErrors.push(err437);
            }
            errors++;
          }
        }
        if (data131.t3 !== undefined) {
          let data133 = data131.t3;
          if (typeof data133 === "string") {
            if (!pattern109.test(data133)) {
              const err438 = {
                instancePath: instancePath + "/policy.approval.action_ttl/t3",
                schemaPath: "urn:factory:common:Duration:1/pattern",
                keyword: "pattern",
                params: { pattern: "^[0-9]+(ms|s|m|h|d|mo)$" },
                message: 'must match pattern "' + "^[0-9]+(ms|s|m|h|d|mo)$" + '"',
              };
              if (vErrors === null) {
                vErrors = [err438];
              } else {
                vErrors.push(err438);
              }
              errors++;
            }
          } else {
            const err439 = {
              instancePath: instancePath + "/policy.approval.action_ttl/t3",
              schemaPath: "urn:factory:common:Duration:1/type",
              keyword: "type",
              params: { type: "string" },
              message: "must be string",
            };
            if (vErrors === null) {
              vErrors = [err439];
            } else {
              vErrors.push(err439);
            }
            errors++;
          }
        }
      } else {
        const err440 = {
          instancePath: instancePath + "/policy.approval.action_ttl",
          schemaPath: "#/properties/policy.approval.action_ttl/type",
          keyword: "type",
          params: { type: "object" },
          message: "must be object",
        };
        if (vErrors === null) {
          vErrors = [err440];
        } else {
          vErrors.push(err440);
        }
        errors++;
      }
    }
    if (data["policy.cache_max_age"] !== undefined) {
      let data134 = data["policy.cache_max_age"];
      if (typeof data134 === "string") {
        if (!pattern109.test(data134)) {
          const err441 = {
            instancePath: instancePath + "/policy.cache_max_age",
            schemaPath: "urn:factory:common:Duration:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[0-9]+(ms|s|m|h|d|mo)$" },
            message: 'must match pattern "' + "^[0-9]+(ms|s|m|h|d|mo)$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err441];
          } else {
            vErrors.push(err441);
          }
          errors++;
        }
      } else {
        const err442 = {
          instancePath: instancePath + "/policy.cache_max_age",
          schemaPath: "urn:factory:common:Duration:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err442];
        } else {
          vErrors.push(err442);
        }
        errors++;
      }
    }
    if (data["policy.approval.t2_quorum_allowed"] !== undefined) {
      if (typeof data["policy.approval.t2_quorum_allowed"] !== "boolean") {
        const err443 = {
          instancePath: instancePath + "/policy.approval.t2_quorum_allowed",
          schemaPath: "#/properties/policy.approval.t2_quorum_allowed/type",
          keyword: "type",
          params: { type: "boolean" },
          message: "must be boolean",
        };
        if (vErrors === null) {
          vErrors = [err443];
        } else {
          vErrors.push(err443);
        }
        errors++;
      }
    }
    if (data["approvals.approver"] !== undefined) {
      let data136 = data["approvals.approver"];
      if (typeof data136 !== "string") {
        const err444 = {
          instancePath: instancePath + "/approvals.approver",
          schemaPath: "#/properties/approvals.approver/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err444];
        } else {
          vErrors.push(err444);
        }
        errors++;
      }
      if (!(data136 === "owner" || data136 === "delegated_role")) {
        const err445 = {
          instancePath: instancePath + "/approvals.approver",
          schemaPath: "#/properties/approvals.approver/enum",
          keyword: "enum",
          params: { allowedValues: schema124.properties["approvals.approver"].enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err445];
        } else {
          vErrors.push(err445);
        }
        errors++;
      }
    }
    if (data["approvals.structured_facts_model"] !== undefined) {
      let data137 = data["approvals.structured_facts_model"];
      if (typeof data137 !== "string") {
        const err446 = {
          instancePath: instancePath + "/approvals.structured_facts_model",
          schemaPath: "#/properties/approvals.structured_facts_model/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err446];
        } else {
          vErrors.push(err446);
        }
        errors++;
      }
      if (!(data137 === "off" || data137 === "local")) {
        const err447 = {
          instancePath: instancePath + "/approvals.structured_facts_model",
          schemaPath: "#/properties/approvals.structured_facts_model/enum",
          keyword: "enum",
          params: { allowedValues: schema124.properties["approvals.structured_facts_model"].enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err447];
        } else {
          vErrors.push(err447);
        }
        errors++;
      }
    }
    if (data["project.ship_gate.policy"] !== undefined) {
      let data138 = data["project.ship_gate.policy"];
      if (typeof data138 !== "string") {
        const err448 = {
          instancePath: instancePath + "/project.ship_gate.policy",
          schemaPath: "#/properties/project.ship_gate.policy/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err448];
        } else {
          vErrors.push(err448);
        }
        errors++;
      }
      if (!(data138 === "always_ask" || data138 === "two_way_auto")) {
        const err449 = {
          instancePath: instancePath + "/project.ship_gate.policy",
          schemaPath: "#/properties/project.ship_gate.policy/enum",
          keyword: "enum",
          params: { allowedValues: schema124.properties["project.ship_gate.policy"].enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err449];
        } else {
          vErrors.push(err449);
        }
        errors++;
      }
    }
    if (data["project.boundary"] !== undefined) {
      let data139 = data["project.boundary"];
      if (Array.isArray(data139)) {
        const len11 = data139.length;
        for (let i19 = 0; i19 < len11; i19++) {
          let data140 = data139[i19];
          if (typeof data140 === "string") {
            if (!pattern4.test(data140)) {
              const err450 = {
                instancePath: instancePath + "/project.boundary/" + i19,
                schemaPath: "urn:factory:common:Id:1/pattern",
                keyword: "pattern",
                params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
              };
              if (vErrors === null) {
                vErrors = [err450];
              } else {
                vErrors.push(err450);
              }
              errors++;
            }
          } else {
            const err451 = {
              instancePath: instancePath + "/project.boundary/" + i19,
              schemaPath: "urn:factory:common:Id:1/type",
              keyword: "type",
              params: { type: "string" },
              message: "must be string",
            };
            if (vErrors === null) {
              vErrors = [err451];
            } else {
              vErrors.push(err451);
            }
            errors++;
          }
        }
        let i20 = data139.length;
        let j8;
        if (i20 > 1) {
          outer2: for (; i20--; ) {
            for (j8 = i20; j8--; ) {
              if (func0(data139[i20], data139[j8])) {
                const err452 = {
                  instancePath: instancePath + "/project.boundary",
                  schemaPath: "#/properties/project.boundary/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i20, j: j8 },
                  message: "must NOT have duplicate items (items ## " + j8 + " and " + i20 + " are identical)",
                };
                if (vErrors === null) {
                  vErrors = [err452];
                } else {
                  vErrors.push(err452);
                }
                errors++;
                break outer2;
              }
            }
          }
        }
      } else {
        const err453 = {
          instancePath: instancePath + "/project.boundary",
          schemaPath: "#/properties/project.boundary/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err453];
        } else {
          vErrors.push(err453);
        }
        errors++;
      }
    }
    if (data["project.trust.sources"] !== undefined) {
      let data141 = data["project.trust.sources"];
      if (Array.isArray(data141)) {
        const len12 = data141.length;
        for (let i21 = 0; i21 < len12; i21++) {
          let data142 = data141[i21];
          if (typeof data142 === "string") {
            if (!pattern4.test(data142)) {
              const err454 = {
                instancePath: instancePath + "/project.trust.sources/" + i21,
                schemaPath: "urn:factory:common:Id:1/pattern",
                keyword: "pattern",
                params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
              };
              if (vErrors === null) {
                vErrors = [err454];
              } else {
                vErrors.push(err454);
              }
              errors++;
            }
          } else {
            const err455 = {
              instancePath: instancePath + "/project.trust.sources/" + i21,
              schemaPath: "urn:factory:common:Id:1/type",
              keyword: "type",
              params: { type: "string" },
              message: "must be string",
            };
            if (vErrors === null) {
              vErrors = [err455];
            } else {
              vErrors.push(err455);
            }
            errors++;
          }
        }
        let i22 = data141.length;
        let j9;
        if (i22 > 1) {
          outer3: for (; i22--; ) {
            for (j9 = i22; j9--; ) {
              if (func0(data141[i22], data141[j9])) {
                const err456 = {
                  instancePath: instancePath + "/project.trust.sources",
                  schemaPath: "#/properties/project.trust.sources/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i22, j: j9 },
                  message: "must NOT have duplicate items (items ## " + j9 + " and " + i22 + " are identical)",
                };
                if (vErrors === null) {
                  vErrors = [err456];
                } else {
                  vErrors.push(err456);
                }
                errors++;
                break outer3;
              }
            }
          }
        }
      } else {
        const err457 = {
          instancePath: instancePath + "/project.trust.sources",
          schemaPath: "#/properties/project.trust.sources/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err457];
        } else {
          vErrors.push(err457);
        }
        errors++;
      }
    }
    if (data["taint.pinned_dependencies"] !== undefined) {
      let data143 = data["taint.pinned_dependencies"];
      if (typeof data143 !== "string") {
        const err458 = {
          instancePath: instancePath + "/taint.pinned_dependencies",
          schemaPath: "#/properties/taint.pinned_dependencies/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err458];
        } else {
          vErrors.push(err458);
        }
        errors++;
      }
      if (!(data143 === "untrusted" || data143 === "trusted")) {
        const err459 = {
          instancePath: instancePath + "/taint.pinned_dependencies",
          schemaPath: "#/properties/taint.pinned_dependencies/enum",
          keyword: "enum",
          params: { allowedValues: schema124.properties["taint.pinned_dependencies"].enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err459];
        } else {
          vErrors.push(err459);
        }
        errors++;
      }
    }
    if (data["ci.tainted_mode"] !== undefined) {
      let data144 = data["ci.tainted_mode"];
      if (typeof data144 !== "string") {
        const err460 = {
          instancePath: instancePath + "/ci.tainted_mode",
          schemaPath: "#/properties/ci.tainted_mode/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err460];
        } else {
          vErrors.push(err460);
        }
        errors++;
      }
      if (!(data144 === "deny" || data144 === "after_approval" || data144 === "restricted_runner")) {
        const err461 = {
          instancePath: instancePath + "/ci.tainted_mode",
          schemaPath: "#/properties/ci.tainted_mode/enum",
          keyword: "enum",
          params: { allowedValues: schema124.properties["ci.tainted_mode"].enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err461];
        } else {
          vErrors.push(err461);
        }
        errors++;
      }
    }
    if (data["project.ci.runners"] !== undefined) {
      let data145 = data["project.ci.runners"];
      if (Array.isArray(data145)) {
        const len13 = data145.length;
        for (let i23 = 0; i23 < len13; i23++) {
          let data146 = data145[i23];
          if (typeof data146 === "string") {
            if (!pattern4.test(data146)) {
              const err462 = {
                instancePath: instancePath + "/project.ci.runners/" + i23,
                schemaPath: "urn:factory:common:Id:1/pattern",
                keyword: "pattern",
                params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
              };
              if (vErrors === null) {
                vErrors = [err462];
              } else {
                vErrors.push(err462);
              }
              errors++;
            }
          } else {
            const err463 = {
              instancePath: instancePath + "/project.ci.runners/" + i23,
              schemaPath: "urn:factory:common:Id:1/type",
              keyword: "type",
              params: { type: "string" },
              message: "must be string",
            };
            if (vErrors === null) {
              vErrors = [err463];
            } else {
              vErrors.push(err463);
            }
            errors++;
          }
        }
        let i24 = data145.length;
        let j10;
        if (i24 > 1) {
          outer4: for (; i24--; ) {
            for (j10 = i24; j10--; ) {
              if (func0(data145[i24], data145[j10])) {
                const err464 = {
                  instancePath: instancePath + "/project.ci.runners",
                  schemaPath: "#/properties/project.ci.runners/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i24, j: j10 },
                  message: "must NOT have duplicate items (items ## " + j10 + " and " + i24 + " are identical)",
                };
                if (vErrors === null) {
                  vErrors = [err464];
                } else {
                  vErrors.push(err464);
                }
                errors++;
                break outer4;
              }
            }
          }
        }
      } else {
        const err465 = {
          instancePath: instancePath + "/project.ci.runners",
          schemaPath: "#/properties/project.ci.runners/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err465];
        } else {
          vErrors.push(err465);
        }
        errors++;
      }
    }
    if (data["research.sensitive_web"] !== undefined) {
      let data147 = data["research.sensitive_web"];
      if (typeof data147 !== "string") {
        const err466 = {
          instancePath: instancePath + "/research.sensitive_web",
          schemaPath: "#/properties/research.sensitive_web/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err466];
        } else {
          vErrors.push(err466);
        }
        errors++;
      }
      if (
        !(
          data147 === "deny" ||
          data147 === "release" ||
          data147 === "trusted_origins" ||
          data147 === "deterministic_release"
        )
      ) {
        const err467 = {
          instancePath: instancePath + "/research.sensitive_web",
          schemaPath: "#/properties/research.sensitive_web/enum",
          keyword: "enum",
          params: { allowedValues: schema124.properties["research.sensitive_web"].enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err467];
        } else {
          vErrors.push(err467);
        }
        errors++;
      }
    }
    if (data["research.release.max_bytes"] !== undefined) {
      let data148 = data["research.release.max_bytes"];
      if (!(typeof data148 == "number" && !(data148 % 1) && !isNaN(data148) && isFinite(data148))) {
        const err468 = {
          instancePath: instancePath + "/research.release.max_bytes",
          schemaPath: "#/properties/research.release.max_bytes/type",
          keyword: "type",
          params: { type: "integer" },
          message: "must be integer",
        };
        if (vErrors === null) {
          vErrors = [err468];
        } else {
          vErrors.push(err468);
        }
        errors++;
      }
      if (typeof data148 == "number" && isFinite(data148)) {
        if (data148 > 9007199254740991 || isNaN(data148)) {
          const err469 = {
            instancePath: instancePath + "/research.release.max_bytes",
            schemaPath: "#/properties/research.release.max_bytes/maximum",
            keyword: "maximum",
            params: { comparison: "<=", limit: 9007199254740991 },
            message: "must be <= 9007199254740991",
          };
          if (vErrors === null) {
            vErrors = [err469];
          } else {
            vErrors.push(err469);
          }
          errors++;
        }
        if (data148 < 1 || isNaN(data148)) {
          const err470 = {
            instancePath: instancePath + "/research.release.max_bytes",
            schemaPath: "#/properties/research.release.max_bytes/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 1 },
            message: "must be >= 1",
          };
          if (vErrors === null) {
            vErrors = [err470];
          } else {
            vErrors.push(err470);
          }
          errors++;
        }
      }
    }
    if (data["research.trusted_origins"] !== undefined) {
      let data149 = data["research.trusted_origins"];
      if (Array.isArray(data149)) {
        const len14 = data149.length;
        for (let i25 = 0; i25 < len14; i25++) {
          let data150 = data149[i25];
          if (typeof data150 === "string") {
            if (!pattern60.test(data150)) {
              const err471 = {
                instancePath: instancePath + "/research.trusted_origins/" + i25,
                schemaPath: "#/properties/research.trusted_origins/items/pattern",
                keyword: "pattern",
                params: { pattern: "^https://[A-Za-z0-9*.-]+(:[0-9]{1,5})?$" },
                message: 'must match pattern "' + "^https://[A-Za-z0-9*.-]+(:[0-9]{1,5})?$" + '"',
              };
              if (vErrors === null) {
                vErrors = [err471];
              } else {
                vErrors.push(err471);
              }
              errors++;
            }
          } else {
            const err472 = {
              instancePath: instancePath + "/research.trusted_origins/" + i25,
              schemaPath: "#/properties/research.trusted_origins/items/type",
              keyword: "type",
              params: { type: "string" },
              message: "must be string",
            };
            if (vErrors === null) {
              vErrors = [err472];
            } else {
              vErrors.push(err472);
            }
            errors++;
          }
        }
        let i26 = data149.length;
        let j11;
        if (i26 > 1) {
          const indices6 = {};
          for (; i26--; ) {
            let item6 = data149[i26];
            if (typeof item6 !== "string") {
              continue;
            }
            if (typeof indices6[item6] == "number") {
              j11 = indices6[item6];
              const err473 = {
                instancePath: instancePath + "/research.trusted_origins",
                schemaPath: "#/properties/research.trusted_origins/uniqueItems",
                keyword: "uniqueItems",
                params: { i: i26, j: j11 },
                message: "must NOT have duplicate items (items ## " + j11 + " and " + i26 + " are identical)",
              };
              if (vErrors === null) {
                vErrors = [err473];
              } else {
                vErrors.push(err473);
              }
              errors++;
              break;
            }
            indices6[item6] = i26;
          }
        }
      } else {
        const err474 = {
          instancePath: instancePath + "/research.trusted_origins",
          schemaPath: "#/properties/research.trusted_origins/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err474];
        } else {
          vErrors.push(err474);
        }
        errors++;
      }
    }
    if (data["policy.research.mode"] !== undefined) {
      let data151 = data["policy.research.mode"];
      if (typeof data151 !== "string") {
        const err475 = {
          instancePath: instancePath + "/policy.research.mode",
          schemaPath: "#/properties/policy.research.mode/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err475];
        } else {
          vErrors.push(err475);
        }
        errors++;
      }
      if (!(data151 === "code_only" || data151 === "code_first" || data151 === "web_only")) {
        const err476 = {
          instancePath: instancePath + "/policy.research.mode",
          schemaPath: "#/properties/policy.research.mode/enum",
          keyword: "enum",
          params: { allowedValues: schema124.properties["policy.research.mode"].enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err476];
        } else {
          vErrors.push(err476);
        }
        errors++;
      }
    }
    if (data["secrets.on_detect"] !== undefined) {
      let data152 = data["secrets.on_detect"];
      if (typeof data152 !== "string") {
        const err477 = {
          instancePath: instancePath + "/secrets.on_detect",
          schemaPath: "#/properties/secrets.on_detect/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err477];
        } else {
          vErrors.push(err477);
        }
        errors++;
      }
      if (!(data152 === "quarantine")) {
        const err478 = {
          instancePath: instancePath + "/secrets.on_detect",
          schemaPath: "#/properties/secrets.on_detect/enum",
          keyword: "enum",
          params: { allowedValues: schema124.properties["secrets.on_detect"].enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err478];
        } else {
          vErrors.push(err478);
        }
        errors++;
      }
    }
    if (data["project.knowledge.shared_scopes"] !== undefined) {
      let data153 = data["project.knowledge.shared_scopes"];
      if (Array.isArray(data153)) {
        const len15 = data153.length;
        for (let i27 = 0; i27 < len15; i27++) {
          let data154 = data153[i27];
          if (typeof data154 === "string") {
            if (!pattern4.test(data154)) {
              const err479 = {
                instancePath: instancePath + "/project.knowledge.shared_scopes/" + i27,
                schemaPath: "urn:factory:common:Id:1/pattern",
                keyword: "pattern",
                params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
                message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
              };
              if (vErrors === null) {
                vErrors = [err479];
              } else {
                vErrors.push(err479);
              }
              errors++;
            }
          } else {
            const err480 = {
              instancePath: instancePath + "/project.knowledge.shared_scopes/" + i27,
              schemaPath: "urn:factory:common:Id:1/type",
              keyword: "type",
              params: { type: "string" },
              message: "must be string",
            };
            if (vErrors === null) {
              vErrors = [err480];
            } else {
              vErrors.push(err480);
            }
            errors++;
          }
        }
        let i28 = data153.length;
        let j12;
        if (i28 > 1) {
          outer5: for (; i28--; ) {
            for (j12 = i28; j12--; ) {
              if (func0(data153[i28], data153[j12])) {
                const err481 = {
                  instancePath: instancePath + "/project.knowledge.shared_scopes",
                  schemaPath: "#/properties/project.knowledge.shared_scopes/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i28, j: j12 },
                  message: "must NOT have duplicate items (items ## " + j12 + " and " + i28 + " are identical)",
                };
                if (vErrors === null) {
                  vErrors = [err481];
                } else {
                  vErrors.push(err481);
                }
                errors++;
                break outer5;
              }
            }
          }
        }
      } else {
        const err482 = {
          instancePath: instancePath + "/project.knowledge.shared_scopes",
          schemaPath: "#/properties/project.knowledge.shared_scopes/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err482];
        } else {
          vErrors.push(err482);
        }
        errors++;
      }
    }
    if (data["temporal.namespace_mode"] !== undefined) {
      let data155 = data["temporal.namespace_mode"];
      if (typeof data155 !== "string") {
        const err483 = {
          instancePath: instancePath + "/temporal.namespace_mode",
          schemaPath: "#/properties/temporal.namespace_mode/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err483];
        } else {
          vErrors.push(err483);
        }
        errors++;
      }
      if (!(data155 === "per_project" || data155 === "shared")) {
        const err484 = {
          instancePath: instancePath + "/temporal.namespace_mode",
          schemaPath: "#/properties/temporal.namespace_mode/enum",
          keyword: "enum",
          params: { allowedValues: schema124.properties["temporal.namespace_mode"].enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err484];
        } else {
          vErrors.push(err484);
        }
        errors++;
      }
    }
    if (data["evidence.commit_timeout"] !== undefined) {
      let data156 = data["evidence.commit_timeout"];
      if (typeof data156 === "string") {
        if (!pattern109.test(data156)) {
          const err485 = {
            instancePath: instancePath + "/evidence.commit_timeout",
            schemaPath: "urn:factory:common:Duration:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[0-9]+(ms|s|m|h|d|mo)$" },
            message: 'must match pattern "' + "^[0-9]+(ms|s|m|h|d|mo)$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err485];
          } else {
            vErrors.push(err485);
          }
          errors++;
        }
      } else {
        const err486 = {
          instancePath: instancePath + "/evidence.commit_timeout",
          schemaPath: "urn:factory:common:Duration:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err486];
        } else {
          vErrors.push(err486);
        }
        errors++;
      }
    }
    if (data["evidence.journal.max_bytes"] !== undefined) {
      let data157 = data["evidence.journal.max_bytes"];
      if (!(typeof data157 == "number" && !(data157 % 1) && !isNaN(data157) && isFinite(data157))) {
        const err487 = {
          instancePath: instancePath + "/evidence.journal.max_bytes",
          schemaPath: "#/properties/evidence.journal.max_bytes/type",
          keyword: "type",
          params: { type: "integer" },
          message: "must be integer",
        };
        if (vErrors === null) {
          vErrors = [err487];
        } else {
          vErrors.push(err487);
        }
        errors++;
      }
      if (typeof data157 == "number" && isFinite(data157)) {
        if (data157 > 9007199254740991 || isNaN(data157)) {
          const err488 = {
            instancePath: instancePath + "/evidence.journal.max_bytes",
            schemaPath: "#/properties/evidence.journal.max_bytes/maximum",
            keyword: "maximum",
            params: { comparison: "<=", limit: 9007199254740991 },
            message: "must be <= 9007199254740991",
          };
          if (vErrors === null) {
            vErrors = [err488];
          } else {
            vErrors.push(err488);
          }
          errors++;
        }
        if (data157 < 1 || isNaN(data157)) {
          const err489 = {
            instancePath: instancePath + "/evidence.journal.max_bytes",
            schemaPath: "#/properties/evidence.journal.max_bytes/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 1 },
            message: "must be >= 1",
          };
          if (vErrors === null) {
            vErrors = [err489];
          } else {
            vErrors.push(err489);
          }
          errors++;
        }
      }
    }
    if (data["evidence.journal.ingest_interval"] !== undefined) {
      let data158 = data["evidence.journal.ingest_interval"];
      if (typeof data158 === "string") {
        if (!pattern109.test(data158)) {
          const err490 = {
            instancePath: instancePath + "/evidence.journal.ingest_interval",
            schemaPath: "urn:factory:common:Duration:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[0-9]+(ms|s|m|h|d|mo)$" },
            message: 'must match pattern "' + "^[0-9]+(ms|s|m|h|d|mo)$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err490];
          } else {
            vErrors.push(err490);
          }
          errors++;
        }
      } else {
        const err491 = {
          instancePath: instancePath + "/evidence.journal.ingest_interval",
          schemaPath: "urn:factory:common:Duration:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err491];
        } else {
          vErrors.push(err491);
        }
        errors++;
      }
    }
    if (data["reconcile.interval"] !== undefined) {
      let data159 = data["reconcile.interval"];
      if (typeof data159 === "string") {
        if (!pattern122.test(data159)) {
          const err492 = {
            instancePath: instancePath + "/reconcile.interval",
            schemaPath: "urn:factory:common:ScheduleDuration:1/pattern",
            keyword: "pattern",
            params: {
              pattern:
                "^([1-9][0-9]{0,14}ms|[1-9][0-9]{0,11}s|[1-9][0-9]{0,9}m|[1-9][0-9]{0,7}h|[1-9][0-9]{0,6}d|[1-9][0-9]{0,5}mo)$",
            },
            message:
              'must match pattern "' +
              "^([1-9][0-9]{0,14}ms|[1-9][0-9]{0,11}s|[1-9][0-9]{0,9}m|[1-9][0-9]{0,7}h|[1-9][0-9]{0,6}d|[1-9][0-9]{0,5}mo)$" +
              '"',
          };
          if (vErrors === null) {
            vErrors = [err492];
          } else {
            vErrors.push(err492);
          }
          errors++;
        }
      } else {
        const err493 = {
          instancePath: instancePath + "/reconcile.interval",
          schemaPath: "urn:factory:common:ScheduleDuration:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err493];
        } else {
          vErrors.push(err493);
        }
        errors++;
      }
    }
    if (data["recovery.boot_deadline"] !== undefined) {
      let data160 = data["recovery.boot_deadline"];
      if (typeof data160 === "string") {
        if (!pattern109.test(data160)) {
          const err494 = {
            instancePath: instancePath + "/recovery.boot_deadline",
            schemaPath: "urn:factory:common:Duration:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[0-9]+(ms|s|m|h|d|mo)$" },
            message: 'must match pattern "' + "^[0-9]+(ms|s|m|h|d|mo)$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err494];
          } else {
            vErrors.push(err494);
          }
          errors++;
        }
      } else {
        const err495 = {
          instancePath: instancePath + "/recovery.boot_deadline",
          schemaPath: "urn:factory:common:Duration:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err495];
        } else {
          vErrors.push(err495);
        }
        errors++;
      }
    }
    if (data["outbox.relay_interval"] !== undefined) {
      let data161 = data["outbox.relay_interval"];
      if (typeof data161 === "string") {
        if (!pattern109.test(data161)) {
          const err496 = {
            instancePath: instancePath + "/outbox.relay_interval",
            schemaPath: "urn:factory:common:Duration:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[0-9]+(ms|s|m|h|d|mo)$" },
            message: 'must match pattern "' + "^[0-9]+(ms|s|m|h|d|mo)$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err496];
          } else {
            vErrors.push(err496);
          }
          errors++;
        }
      } else {
        const err497 = {
          instancePath: instancePath + "/outbox.relay_interval",
          schemaPath: "urn:factory:common:Duration:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err497];
        } else {
          vErrors.push(err497);
        }
        errors++;
      }
    }
    if (data["outbox.stale_after"] !== undefined) {
      let data162 = data["outbox.stale_after"];
      if (typeof data162 === "string") {
        if (!pattern109.test(data162)) {
          const err498 = {
            instancePath: instancePath + "/outbox.stale_after",
            schemaPath: "urn:factory:common:Duration:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[0-9]+(ms|s|m|h|d|mo)$" },
            message: 'must match pattern "' + "^[0-9]+(ms|s|m|h|d|mo)$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err498];
          } else {
            vErrors.push(err498);
          }
          errors++;
        }
      } else {
        const err499 = {
          instancePath: instancePath + "/outbox.stale_after",
          schemaPath: "urn:factory:common:Duration:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err499];
        } else {
          vErrors.push(err499);
        }
        errors++;
      }
    }
    if (data["outbox.retention"] !== undefined) {
      let data163 = data["outbox.retention"];
      if (typeof data163 === "string") {
        if (!pattern109.test(data163)) {
          const err500 = {
            instancePath: instancePath + "/outbox.retention",
            schemaPath: "urn:factory:common:Duration:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[0-9]+(ms|s|m|h|d|mo)$" },
            message: 'must match pattern "' + "^[0-9]+(ms|s|m|h|d|mo)$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err500];
          } else {
            vErrors.push(err500);
          }
          errors++;
        }
      } else {
        const err501 = {
          instancePath: instancePath + "/outbox.retention",
          schemaPath: "urn:factory:common:Duration:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err501];
        } else {
          vErrors.push(err501);
        }
        errors++;
      }
    }
    if (data["retention.transcripts"] !== undefined) {
      let data164 = data["retention.transcripts"];
      if (typeof data164 === "string") {
        if (!pattern109.test(data164)) {
          const err502 = {
            instancePath: instancePath + "/retention.transcripts",
            schemaPath: "urn:factory:common:Duration:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[0-9]+(ms|s|m|h|d|mo)$" },
            message: 'must match pattern "' + "^[0-9]+(ms|s|m|h|d|mo)$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err502];
          } else {
            vErrors.push(err502);
          }
          errors++;
        }
      } else {
        const err503 = {
          instancePath: instancePath + "/retention.transcripts",
          schemaPath: "urn:factory:common:Duration:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err503];
        } else {
          vErrors.push(err503);
        }
        errors++;
      }
    }
    if (data["retention.summaries"] !== undefined) {
      let data165 = data["retention.summaries"];
      if (typeof data165 === "string") {
        if (!pattern158.test(data165)) {
          const err504 = {
            instancePath: instancePath + "/retention.summaries",
            schemaPath: "#/properties/retention.summaries/pattern",
            keyword: "pattern",
            params: { pattern: "^(forever|[0-9]+(ms|s|m|h|d|mo))$" },
            message: 'must match pattern "' + "^(forever|[0-9]+(ms|s|m|h|d|mo))$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err504];
          } else {
            vErrors.push(err504);
          }
          errors++;
        }
      } else {
        const err505 = {
          instancePath: instancePath + "/retention.summaries",
          schemaPath: "#/properties/retention.summaries/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err505];
        } else {
          vErrors.push(err505);
        }
        errors++;
      }
    }
    if (data["observability.capture_content"] !== undefined) {
      if (typeof data["observability.capture_content"] !== "boolean") {
        const err506 = {
          instancePath: instancePath + "/observability.capture_content",
          schemaPath: "#/properties/observability.capture_content/type",
          keyword: "type",
          params: { type: "boolean" },
          message: "must be boolean",
        };
        if (vErrors === null) {
          vErrors = [err506];
        } else {
          vErrors.push(err506);
        }
        errors++;
      }
    }
    if (data["observability.trace_retention"] !== undefined) {
      let data167 = data["observability.trace_retention"];
      if (typeof data167 === "string") {
        if (!pattern109.test(data167)) {
          const err507 = {
            instancePath: instancePath + "/observability.trace_retention",
            schemaPath: "urn:factory:common:Duration:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[0-9]+(ms|s|m|h|d|mo)$" },
            message: 'must match pattern "' + "^[0-9]+(ms|s|m|h|d|mo)$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err507];
          } else {
            vErrors.push(err507);
          }
          errors++;
        }
      } else {
        const err508 = {
          instancePath: instancePath + "/observability.trace_retention",
          schemaPath: "urn:factory:common:Duration:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err508];
        } else {
          vErrors.push(err508);
        }
        errors++;
      }
    }
    if (data["usage.quota.stale_after"] !== undefined) {
      let data168 = data["usage.quota.stale_after"];
      if (typeof data168 === "string") {
        if (!pattern109.test(data168)) {
          const err509 = {
            instancePath: instancePath + "/usage.quota.stale_after",
            schemaPath: "urn:factory:common:Duration:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[0-9]+(ms|s|m|h|d|mo)$" },
            message: 'must match pattern "' + "^[0-9]+(ms|s|m|h|d|mo)$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err509];
          } else {
            vErrors.push(err509);
          }
          errors++;
        }
      } else {
        const err510 = {
          instancePath: instancePath + "/usage.quota.stale_after",
          schemaPath: "urn:factory:common:Duration:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err510];
        } else {
          vErrors.push(err510);
        }
        errors++;
      }
    }
    if (data["ledger.chain"] !== undefined) {
      let data169 = data["ledger.chain"];
      if (typeof data169 !== "string") {
        const err511 = {
          instancePath: instancePath + "/ledger.chain",
          schemaPath: "#/properties/ledger.chain/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err511];
        } else {
          vErrors.push(err511);
        }
        errors++;
      }
      if (!(data169 === "off" || data169 === "on")) {
        const err512 = {
          instancePath: instancePath + "/ledger.chain",
          schemaPath: "#/properties/ledger.chain/enum",
          keyword: "enum",
          params: { allowedValues: schema124.properties["ledger.chain"].enum },
          message: "must be equal to one of the allowed values",
        };
        if (vErrors === null) {
          vErrors = [err512];
        } else {
          vErrors.push(err512);
        }
        errors++;
      }
    }
    if (data["artifacts.root"] !== undefined) {
      let data170 = data["artifacts.root"];
      if (typeof data170 === "string") {
        if (func2(data170) < 1) {
          const err513 = {
            instancePath: instancePath + "/artifacts.root",
            schemaPath: "#/properties/artifacts.root/minLength",
            keyword: "minLength",
            params: { limit: 1 },
            message: "must NOT have fewer than 1 characters",
          };
          if (vErrors === null) {
            vErrors = [err513];
          } else {
            vErrors.push(err513);
          }
          errors++;
        }
      } else {
        const err514 = {
          instancePath: instancePath + "/artifacts.root",
          schemaPath: "#/properties/artifacts.root/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err514];
        } else {
          vErrors.push(err514);
        }
        errors++;
      }
    }
    if (data["project.configuration"] !== undefined) {
      let data171 = data["project.configuration"];
      if (typeof data171 === "string") {
        if (!pattern4.test(data171)) {
          const err515 = {
            instancePath: instancePath + "/project.configuration",
            schemaPath: "urn:factory:common:Id:1/pattern",
            keyword: "pattern",
            params: { pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" },
            message: 'must match pattern "' + "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err515];
          } else {
            vErrors.push(err515);
          }
          errors++;
        }
      } else {
        const err516 = {
          instancePath: instancePath + "/project.configuration",
          schemaPath: "urn:factory:common:Id:1/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err516];
        } else {
          vErrors.push(err516);
        }
        errors++;
      }
    }
    if (data["decide.local.endpoint"] !== undefined) {
      let data172 = data["decide.local.endpoint"];
      if (typeof data172 === "string") {
        if (!pattern162.test(data172)) {
          const err517 = {
            instancePath: instancePath + "/decide.local.endpoint",
            schemaPath: "#/properties/decide.local.endpoint/pattern",
            keyword: "pattern",
            params: { pattern: "^https?://[^\\s]+$" },
            message: 'must match pattern "' + "^https?://[^\\s]+$" + '"',
          };
          if (vErrors === null) {
            vErrors = [err517];
          } else {
            vErrors.push(err517);
          }
          errors++;
        }
      } else {
        const err518 = {
          instancePath: instancePath + "/decide.local.endpoint",
          schemaPath: "#/properties/decide.local.endpoint/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err518];
        } else {
          vErrors.push(err518);
        }
        errors++;
      }
    }
    if (data["decide.local.model"] !== undefined) {
      let data173 = data["decide.local.model"];
      if (typeof data173 === "string") {
        if (func2(data173) < 1) {
          const err519 = {
            instancePath: instancePath + "/decide.local.model",
            schemaPath: "#/properties/decide.local.model/minLength",
            keyword: "minLength",
            params: { limit: 1 },
            message: "must NOT have fewer than 1 characters",
          };
          if (vErrors === null) {
            vErrors = [err519];
          } else {
            vErrors.push(err519);
          }
          errors++;
        }
      } else {
        const err520 = {
          instancePath: instancePath + "/decide.local.model",
          schemaPath: "#/properties/decide.local.model/type",
          keyword: "type",
          params: { type: "string" },
          message: "must be string",
        };
        if (vErrors === null) {
          vErrors = [err520];
        } else {
          vErrors.push(err520);
        }
        errors++;
      }
    }
    if (data["decide.chains.{kind}"] !== undefined) {
      let data174 = data["decide.chains.{kind}"];
      if (data174 && typeof data174 == "object" && !Array.isArray(data174)) {
        for (const key29 in data174) {
          if (!pattern77.test(key29)) {
            const err521 = {
              instancePath: instancePath + "/decide.chains.{kind}",
              schemaPath: "#/properties/decide.chains.%7Bkind%7D/additionalProperties",
              keyword: "additionalProperties",
              params: { additionalProperty: key29 },
              message: "must NOT have additional properties",
            };
            if (vErrors === null) {
              vErrors = [err521];
            } else {
              vErrors.push(err521);
            }
            errors++;
          }
        }
        for (const key30 in data174) {
          if (pattern77.test(key30)) {
            let data175 = data174[key30];
            if (Array.isArray(data175)) {
              const len16 = data175.length;
              for (let i29 = 0; i29 < len16; i29++) {
                let data176 = data175[i29];
                if (typeof data176 === "string") {
                  if (!pattern108.test(data176)) {
                    const err522 = {
                      instancePath:
                        instancePath +
                        "/decide.chains.{kind}/" +
                        key30.replace(/~/g, "~0").replace(/\//g, "~1") +
                        "/" +
                        i29,
                      schemaPath:
                        "#/properties/decide.chains.%7Bkind%7D/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/items/pattern",
                      keyword: "pattern",
                      params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                      message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
                    };
                    if (vErrors === null) {
                      vErrors = [err522];
                    } else {
                      vErrors.push(err522);
                    }
                    errors++;
                  }
                } else {
                  const err523 = {
                    instancePath:
                      instancePath +
                      "/decide.chains.{kind}/" +
                      key30.replace(/~/g, "~0").replace(/\//g, "~1") +
                      "/" +
                      i29,
                    schemaPath:
                      "#/properties/decide.chains.%7Bkind%7D/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/items/type",
                    keyword: "type",
                    params: { type: "string" },
                    message: "must be string",
                  };
                  if (vErrors === null) {
                    vErrors = [err523];
                  } else {
                    vErrors.push(err523);
                  }
                  errors++;
                }
              }
            } else {
              const err524 = {
                instancePath: instancePath + "/decide.chains.{kind}/" + key30.replace(/~/g, "~0").replace(/\//g, "~1"),
                schemaPath:
                  "#/properties/decide.chains.%7Bkind%7D/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/type",
                keyword: "type",
                params: { type: "array" },
                message: "must be array",
              };
              if (vErrors === null) {
                vErrors = [err524];
              } else {
                vErrors.push(err524);
              }
              errors++;
            }
          }
        }
      } else {
        const err525 = {
          instancePath: instancePath + "/decide.chains.{kind}",
          schemaPath: "#/properties/decide.chains.%7Bkind%7D/type",
          keyword: "type",
          params: { type: "object" },
          message: "must be object",
        };
        if (vErrors === null) {
          vErrors = [err525];
        } else {
          vErrors.push(err525);
        }
        errors++;
      }
    }
    if (data["decide.thresholds.{kind}"] !== undefined) {
      let data177 = data["decide.thresholds.{kind}"];
      if (data177 && typeof data177 == "object" && !Array.isArray(data177)) {
        for (const key31 in data177) {
          if (!pattern77.test(key31)) {
            const err526 = {
              instancePath: instancePath + "/decide.thresholds.{kind}",
              schemaPath: "#/properties/decide.thresholds.%7Bkind%7D/additionalProperties",
              keyword: "additionalProperties",
              params: { additionalProperty: key31 },
              message: "must NOT have additional properties",
            };
            if (vErrors === null) {
              vErrors = [err526];
            } else {
              vErrors.push(err526);
            }
            errors++;
          }
        }
        for (const key32 in data177) {
          if (pattern77.test(key32)) {
            let data178 = data177[key32];
            if (typeof data178 == "number" && isFinite(data178)) {
              if (data178 > 1 || isNaN(data178)) {
                const err527 = {
                  instancePath:
                    instancePath + "/decide.thresholds.{kind}/" + key32.replace(/~/g, "~0").replace(/\//g, "~1"),
                  schemaPath:
                    "#/properties/decide.thresholds.%7Bkind%7D/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/maximum",
                  keyword: "maximum",
                  params: { comparison: "<=", limit: 1 },
                  message: "must be <= 1",
                };
                if (vErrors === null) {
                  vErrors = [err527];
                } else {
                  vErrors.push(err527);
                }
                errors++;
              }
              if (data178 < 0 || isNaN(data178)) {
                const err528 = {
                  instancePath:
                    instancePath + "/decide.thresholds.{kind}/" + key32.replace(/~/g, "~0").replace(/\//g, "~1"),
                  schemaPath:
                    "#/properties/decide.thresholds.%7Bkind%7D/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/minimum",
                  keyword: "minimum",
                  params: { comparison: ">=", limit: 0 },
                  message: "must be >= 0",
                };
                if (vErrors === null) {
                  vErrors = [err528];
                } else {
                  vErrors.push(err528);
                }
                errors++;
              }
            } else {
              const err529 = {
                instancePath:
                  instancePath + "/decide.thresholds.{kind}/" + key32.replace(/~/g, "~0").replace(/\//g, "~1"),
                schemaPath:
                  "#/properties/decide.thresholds.%7Bkind%7D/patternProperties/%5E(%3F!(%3F%3Aactor%7CactorRef%7CprojectId%7Cgeneration%7Cfence%7Clabels%7CapprovalRef%7CapprovalId%7Capprovals)%24)(%3F%3A(%3F!(%3F%3Aconstructor%7Cprototype)(%3F!%5Ba-z0-9_-%5D))%5Ba-z%5D%5Ba-z0-9_-%5D%7B0%2C63%7D)%24/type",
                keyword: "type",
                params: { type: "number" },
                message: "must be number",
              };
              if (vErrors === null) {
                vErrors = [err529];
              } else {
                vErrors.push(err529);
              }
              errors++;
            }
          }
        }
      } else {
        const err530 = {
          instancePath: instancePath + "/decide.thresholds.{kind}",
          schemaPath: "#/properties/decide.thresholds.%7Bkind%7D/type",
          keyword: "type",
          params: { type: "object" },
          message: "must be object",
        };
        if (vErrors === null) {
          vErrors = [err530];
        } else {
          vErrors.push(err530);
        }
        errors++;
      }
    }
    if (data["decide.ship_gate.quorum_voters"] !== undefined) {
      let data179 = data["decide.ship_gate.quorum_voters"];
      if (!(typeof data179 == "number" && !(data179 % 1) && !isNaN(data179) && isFinite(data179))) {
        const err531 = {
          instancePath: instancePath + "/decide.ship_gate.quorum_voters",
          schemaPath: "#/properties/decide.ship_gate.quorum_voters/type",
          keyword: "type",
          params: { type: "integer" },
          message: "must be integer",
        };
        if (vErrors === null) {
          vErrors = [err531];
        } else {
          vErrors.push(err531);
        }
        errors++;
      }
      if (typeof data179 == "number" && isFinite(data179)) {
        if (data179 > 9007199254740991 || isNaN(data179)) {
          const err532 = {
            instancePath: instancePath + "/decide.ship_gate.quorum_voters",
            schemaPath: "#/properties/decide.ship_gate.quorum_voters/maximum",
            keyword: "maximum",
            params: { comparison: "<=", limit: 9007199254740991 },
            message: "must be <= 9007199254740991",
          };
          if (vErrors === null) {
            vErrors = [err532];
          } else {
            vErrors.push(err532);
          }
          errors++;
        }
        if (data179 < 1 || isNaN(data179)) {
          const err533 = {
            instancePath: instancePath + "/decide.ship_gate.quorum_voters",
            schemaPath: "#/properties/decide.ship_gate.quorum_voters/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 1 },
            message: "must be >= 1",
          };
          if (vErrors === null) {
            vErrors = [err533];
          } else {
            vErrors.push(err533);
          }
          errors++;
        }
      }
    }
    if (data["auth.allow_token_in_sandbox.claude"] !== undefined) {
      if (typeof data["auth.allow_token_in_sandbox.claude"] !== "boolean") {
        const err534 = {
          instancePath: instancePath + "/auth.allow_token_in_sandbox.claude",
          schemaPath: "#/properties/auth.allow_token_in_sandbox.claude/type",
          keyword: "type",
          params: { type: "boolean" },
          message: "must be boolean",
        };
        if (vErrors === null) {
          vErrors = [err534];
        } else {
          vErrors.push(err534);
        }
        errors++;
      }
    }
    if (data["auth.allow_token_in_sandbox.codex"] !== undefined) {
      if (typeof data["auth.allow_token_in_sandbox.codex"] !== "boolean") {
        const err535 = {
          instancePath: instancePath + "/auth.allow_token_in_sandbox.codex",
          schemaPath: "#/properties/auth.allow_token_in_sandbox.codex/type",
          keyword: "type",
          params: { type: "boolean" },
          message: "must be boolean",
        };
        if (vErrors === null) {
          vErrors = [err535];
        } else {
          vErrors.push(err535);
        }
        errors++;
      }
    }
    if (data["auth.allow_token_in_sandbox.agy"] !== undefined) {
      if (typeof data["auth.allow_token_in_sandbox.agy"] !== "boolean") {
        const err536 = {
          instancePath: instancePath + "/auth.allow_token_in_sandbox.agy",
          schemaPath: "#/properties/auth.allow_token_in_sandbox.agy/type",
          keyword: "type",
          params: { type: "boolean" },
          message: "must be boolean",
        };
        if (vErrors === null) {
          vErrors = [err536];
        } else {
          vErrors.push(err536);
        }
        errors++;
      }
    }
    if (data["decide.hosted.enabled"] !== undefined) {
      if (typeof data["decide.hosted.enabled"] !== "boolean") {
        const err537 = {
          instancePath: instancePath + "/decide.hosted.enabled",
          schemaPath: "#/properties/decide.hosted.enabled/type",
          keyword: "type",
          params: { type: "boolean" },
          message: "must be boolean",
        };
        if (vErrors === null) {
          vErrors = [err537];
        } else {
          vErrors.push(err537);
        }
        errors++;
      }
    }
    if (data["policy.widen.{ruleId}"] !== undefined) {
      let data184 = data["policy.widen.{ruleId}"];
      if (data184 && typeof data184 == "object" && !Array.isArray(data184)) {
        for (const key33 in data184) {
          if (!pattern77.test(key33)) {
            const err538 = {
              instancePath: instancePath + "/policy.widen.{ruleId}",
              schemaPath: "#/properties/policy.widen.%7BruleId%7D/additionalProperties",
              keyword: "additionalProperties",
              params: { additionalProperty: key33 },
              message: "must NOT have additional properties",
            };
            if (vErrors === null) {
              vErrors = [err538];
            } else {
              vErrors.push(err538);
            }
            errors++;
          }
        }
        for (const key34 in data184) {
          if (pattern77.test(key34)) {
            if (
              !validate28(data184[key34], {
                instancePath: instancePath + "/policy.widen.{ruleId}/" + key34.replace(/~/g, "~0").replace(/\//g, "~1"),
                parentData: data184,
                parentDataProperty: key34,
                rootData,
                dynamicAnchors,
              })
            ) {
              vErrors = vErrors === null ? validate28.errors : vErrors.concat(validate28.errors);
              errors = vErrors.length;
            }
          }
        }
      } else {
        const err539 = {
          instancePath: instancePath + "/policy.widen.{ruleId}",
          schemaPath: "#/properties/policy.widen.%7BruleId%7D/type",
          keyword: "type",
          params: { type: "object" },
          message: "must be object",
        };
        if (vErrors === null) {
          vErrors = [err539];
        } else {
          vErrors.push(err539);
        }
        errors++;
      }
    }
  } else {
    const err540 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "object" },
      message: "must be object",
    };
    if (vErrors === null) {
      vErrors = [err540];
    } else {
      vErrors.push(err540);
    }
    errors++;
  }
  validate160.errors = vErrors;
  return errors === 0;
}
validate160.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
function validate159(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:settings:SettingsSnapshot:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate159.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (data && typeof data == "object" && !Array.isArray(data)) {
    if (data.snapshotHash === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "snapshotHash" },
        message: "must have required property '" + "snapshotHash" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.policyHash === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "policyHash" },
        message: "must have required property '" + "policyHash" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.policyVersion === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "policyVersion" },
        message: "must have required property '" + "policyVersion" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.projectId === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "projectId" },
        message: "must have required property '" + "projectId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.machineId === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "machineId" },
        message: "must have required property '" + "machineId" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.revision === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "revision" },
        message: "must have required property '" + "revision" + "'",
      };
      if (vErrors === null) {
        vErrors = [err5];
      } else {
        vErrors.push(err5);
      }
      errors++;
    }
    if (data.resolvedAt === undefined) {
      const err6 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "resolvedAt" },
        message: "must have required property '" + "resolvedAt" + "'",
      };
      if (vErrors === null) {
        vErrors = [err6];
      } else {
        vErrors.push(err6);
      }
      errors++;
    }
    if (data.values === undefined) {
      const err7 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "values" },
        message: "must have required property '" + "values" + "'",
      };
      if (vErrors === null) {
        vErrors = [err7];
      } else {
        vErrors.push(err7);
      }
      errors++;
    }
    if (data.provenance === undefined) {
      const err8 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "provenance" },
        message: "must have required property '" + "provenance" + "'",
      };
      if (vErrors === null) {
        vErrors = [err8];
      } else {
        vErrors.push(err8);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!func24.call(schema118.properties, key0)) {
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
    if (data.snapshotHash !== undefined) {
      let data0 = data.snapshotHash;
      if (typeof data0 === "string") {
        if (!pattern6.test(data0)) {
          const err10 = {
            instancePath: instancePath + "/snapshotHash",
            schemaPath: "urn:factory:common:Digest:1/pattern",
            keyword: "pattern",
            params: { pattern: "^sha256:[0-9a-f]{64}$" },
            message: 'must match pattern "' + "^sha256:[0-9a-f]{64}$" + '"',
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
          instancePath: instancePath + "/snapshotHash",
          schemaPath: "urn:factory:common:Digest:1/type",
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
    if (data.policyHash !== undefined) {
      let data1 = data.policyHash;
      if (typeof data1 === "string") {
        if (!pattern6.test(data1)) {
          const err12 = {
            instancePath: instancePath + "/policyHash",
            schemaPath: "urn:factory:common:Digest:1/pattern",
            keyword: "pattern",
            params: { pattern: "^sha256:[0-9a-f]{64}$" },
            message: 'must match pattern "' + "^sha256:[0-9a-f]{64}$" + '"',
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
          instancePath: instancePath + "/policyHash",
          schemaPath: "urn:factory:common:Digest:1/type",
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
    if (data.policyVersion !== undefined) {
      let data2 = data.policyVersion;
      if (!(typeof data2 == "number" && !(data2 % 1) && !isNaN(data2) && isFinite(data2))) {
        const err14 = {
          instancePath: instancePath + "/policyVersion",
          schemaPath: "#/properties/policyVersion/type",
          keyword: "type",
          params: { type: "integer" },
          message: "must be integer",
        };
        if (vErrors === null) {
          vErrors = [err14];
        } else {
          vErrors.push(err14);
        }
        errors++;
      }
      if (typeof data2 == "number" && isFinite(data2)) {
        if (data2 > 9007199254740991 || isNaN(data2)) {
          const err15 = {
            instancePath: instancePath + "/policyVersion",
            schemaPath: "#/properties/policyVersion/maximum",
            keyword: "maximum",
            params: { comparison: "<=", limit: 9007199254740991 },
            message: "must be <= 9007199254740991",
          };
          if (vErrors === null) {
            vErrors = [err15];
          } else {
            vErrors.push(err15);
          }
          errors++;
        }
        if (data2 < 0 || isNaN(data2)) {
          const err16 = {
            instancePath: instancePath + "/policyVersion",
            schemaPath: "#/properties/policyVersion/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 0 },
            message: "must be >= 0",
          };
          if (vErrors === null) {
            vErrors = [err16];
          } else {
            vErrors.push(err16);
          }
          errors++;
        }
      }
    }
    if (data.projectId !== undefined) {
      let data3 = data.projectId;
      if (typeof data3 === "string") {
        if (!pattern4.test(data3)) {
          const err17 = {
            instancePath: instancePath + "/projectId",
            schemaPath: "urn:factory:common:ProjectId:1/pattern",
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
          instancePath: instancePath + "/projectId",
          schemaPath: "urn:factory:common:ProjectId:1/type",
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
    if (data.machineId !== undefined) {
      let data4 = data.machineId;
      if (typeof data4 === "string") {
        if (!pattern4.test(data4)) {
          const err19 = {
            instancePath: instancePath + "/machineId",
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
          instancePath: instancePath + "/machineId",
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
    if (data.revision !== undefined) {
      let data5 = data.revision;
      if (!(typeof data5 == "number" && !(data5 % 1) && !isNaN(data5) && isFinite(data5))) {
        const err21 = {
          instancePath: instancePath + "/revision",
          schemaPath: "#/properties/revision/type",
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
      if (typeof data5 == "number" && isFinite(data5)) {
        if (data5 > 9007199254740991 || isNaN(data5)) {
          const err22 = {
            instancePath: instancePath + "/revision",
            schemaPath: "#/properties/revision/maximum",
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
        if (data5 < 0 || isNaN(data5)) {
          const err23 = {
            instancePath: instancePath + "/revision",
            schemaPath: "#/properties/revision/minimum",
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
    if (data.resolvedAt !== undefined) {
      let data6 = data.resolvedAt;
      if (typeof data6 === "string") {
        if (!pattern8.test(data6)) {
          const err24 = {
            instancePath: instancePath + "/resolvedAt",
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
        if (!formats0(data6)) {
          const err25 = {
            instancePath: instancePath + "/resolvedAt",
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
          instancePath: instancePath + "/resolvedAt",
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
    if (data.values !== undefined) {
      if (
        !validate160(data.values, {
          instancePath: instancePath + "/values",
          parentData: data,
          parentDataProperty: "values",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate160.errors : vErrors.concat(validate160.errors);
        errors = vErrors.length;
      }
    }
    if (data.provenance !== undefined) {
      if (
        !validate35(data.provenance, {
          instancePath: instancePath + "/provenance",
          parentData: data,
          parentDataProperty: "provenance",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate35.errors : vErrors.concat(validate35.errors);
        errors = vErrors.length;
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
  validate159.errors = vErrors;
  return errors === 0;
}
validate159.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateSettingsSnapshotActivatedEvent = validate166;
const schema155 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:settings:SettingsSnapshotActivatedEvent:1",
  title: "SettingsSnapshotActivatedEvent",
  description:
    "The payload of the settings.snapshot_activated.v1 event: a committed settings revision, with the keys it tightened (live at the next check), loosened (at their declared apply point) and applied immediately, and any binding removals.",
  type: "object",
  additionalProperties: false,
  required: [
    "eventId",
    "projectId",
    "prevSnapshotHash",
    "nextSnapshotHash",
    "policyHash",
    "policyVersion",
    "tightenedKeys",
    "loosenedKeys",
    "immediateKeys",
    "bindingRemovals",
  ],
  properties: {
    eventId: { $ref: "urn:factory:common:Id:1" },
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    machineId: { $ref: "urn:factory:common:Id:1" },
    prevSnapshotHash: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "canonical" },
    nextSnapshotHash: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "canonical" },
    policyHash: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "canonical" },
    policyVersion: { type: "integer", minimum: 0, maximum: 9007199254740991 },
    tightenedKeys: {
      type: "array",
      uniqueItems: true,
      "x-factory-set": true,
      items: { $ref: "urn:factory:settings:SettingsKey:1" },
    },
    loosenedKeys: {
      type: "array",
      uniqueItems: true,
      "x-factory-set": true,
      items: { $ref: "urn:factory:settings:SettingsKey:1" },
    },
    immediateKeys: {
      type: "array",
      uniqueItems: true,
      "x-factory-set": true,
      items: { $ref: "urn:factory:settings:SettingsKey:1" },
    },
    bindingRemovals: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["role", "removedProviders", "mode"],
        properties: {
          role: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
          removedProviders: {
            type: "array",
            minItems: 1,
            uniqueItems: true,
            "x-factory-set": true,
            items: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
          },
          mode: { type: "string", enum: ["drain", "stop_now"] },
        },
      },
    },
  },
};
function validate166(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:settings:SettingsSnapshotActivatedEvent:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate166.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (data && typeof data == "object" && !Array.isArray(data)) {
    if (data.eventId === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "eventId" },
        message: "must have required property '" + "eventId" + "'",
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
    if (data.prevSnapshotHash === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "prevSnapshotHash" },
        message: "must have required property '" + "prevSnapshotHash" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.nextSnapshotHash === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "nextSnapshotHash" },
        message: "must have required property '" + "nextSnapshotHash" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.policyHash === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "policyHash" },
        message: "must have required property '" + "policyHash" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.policyVersion === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "policyVersion" },
        message: "must have required property '" + "policyVersion" + "'",
      };
      if (vErrors === null) {
        vErrors = [err5];
      } else {
        vErrors.push(err5);
      }
      errors++;
    }
    if (data.tightenedKeys === undefined) {
      const err6 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "tightenedKeys" },
        message: "must have required property '" + "tightenedKeys" + "'",
      };
      if (vErrors === null) {
        vErrors = [err6];
      } else {
        vErrors.push(err6);
      }
      errors++;
    }
    if (data.loosenedKeys === undefined) {
      const err7 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "loosenedKeys" },
        message: "must have required property '" + "loosenedKeys" + "'",
      };
      if (vErrors === null) {
        vErrors = [err7];
      } else {
        vErrors.push(err7);
      }
      errors++;
    }
    if (data.immediateKeys === undefined) {
      const err8 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "immediateKeys" },
        message: "must have required property '" + "immediateKeys" + "'",
      };
      if (vErrors === null) {
        vErrors = [err8];
      } else {
        vErrors.push(err8);
      }
      errors++;
    }
    if (data.bindingRemovals === undefined) {
      const err9 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "bindingRemovals" },
        message: "must have required property '" + "bindingRemovals" + "'",
      };
      if (vErrors === null) {
        vErrors = [err9];
      } else {
        vErrors.push(err9);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!func24.call(schema155.properties, key0)) {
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
    if (data.eventId !== undefined) {
      let data0 = data.eventId;
      if (typeof data0 === "string") {
        if (!pattern4.test(data0)) {
          const err11 = {
            instancePath: instancePath + "/eventId",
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
          instancePath: instancePath + "/eventId",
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
        if (!pattern4.test(data1)) {
          const err13 = {
            instancePath: instancePath + "/projectId",
            schemaPath: "urn:factory:common:ProjectId:1/pattern",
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
          instancePath: instancePath + "/projectId",
          schemaPath: "urn:factory:common:ProjectId:1/type",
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
    if (data.machineId !== undefined) {
      let data2 = data.machineId;
      if (typeof data2 === "string") {
        if (!pattern4.test(data2)) {
          const err15 = {
            instancePath: instancePath + "/machineId",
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
          instancePath: instancePath + "/machineId",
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
    if (data.prevSnapshotHash !== undefined) {
      let data3 = data.prevSnapshotHash;
      if (typeof data3 === "string") {
        if (!pattern6.test(data3)) {
          const err17 = {
            instancePath: instancePath + "/prevSnapshotHash",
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
          instancePath: instancePath + "/prevSnapshotHash",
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
    if (data.nextSnapshotHash !== undefined) {
      let data4 = data.nextSnapshotHash;
      if (typeof data4 === "string") {
        if (!pattern6.test(data4)) {
          const err19 = {
            instancePath: instancePath + "/nextSnapshotHash",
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
          instancePath: instancePath + "/nextSnapshotHash",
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
    if (data.policyHash !== undefined) {
      let data5 = data.policyHash;
      if (typeof data5 === "string") {
        if (!pattern6.test(data5)) {
          const err21 = {
            instancePath: instancePath + "/policyHash",
            schemaPath: "urn:factory:common:Digest:1/pattern",
            keyword: "pattern",
            params: { pattern: "^sha256:[0-9a-f]{64}$" },
            message: 'must match pattern "' + "^sha256:[0-9a-f]{64}$" + '"',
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
          instancePath: instancePath + "/policyHash",
          schemaPath: "urn:factory:common:Digest:1/type",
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
    if (data.policyVersion !== undefined) {
      let data6 = data.policyVersion;
      if (!(typeof data6 == "number" && !(data6 % 1) && !isNaN(data6) && isFinite(data6))) {
        const err23 = {
          instancePath: instancePath + "/policyVersion",
          schemaPath: "#/properties/policyVersion/type",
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
      if (typeof data6 == "number" && isFinite(data6)) {
        if (data6 > 9007199254740991 || isNaN(data6)) {
          const err24 = {
            instancePath: instancePath + "/policyVersion",
            schemaPath: "#/properties/policyVersion/maximum",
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
        if (data6 < 0 || isNaN(data6)) {
          const err25 = {
            instancePath: instancePath + "/policyVersion",
            schemaPath: "#/properties/policyVersion/minimum",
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
    if (data.tightenedKeys !== undefined) {
      let data7 = data.tightenedKeys;
      if (Array.isArray(data7)) {
        const len0 = data7.length;
        for (let i0 = 0; i0 < len0; i0++) {
          let data8 = data7[i0];
          if (typeof data8 !== "string") {
            const err26 = {
              instancePath: instancePath + "/tightenedKeys/" + i0,
              schemaPath: "urn:factory:settings:SettingsKey:1/type",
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
          if (
            !(
              data8 === "project.skills.follow" ||
              data8 === "project.skills.source" ||
              data8 === "runtime.resolve_at" ||
              data8 === "project.work_types.{id}.pack_version" ||
              data8 === "pack.work_type.{id}.migrate_in_flight" ||
              data8 === "promotion.strategy.{kind}" ||
              data8 === "machine.release.channel" ||
              data8 === "project.release.allow_canary" ||
              data8 === "user.release.canary_scope" ||
              data8 === "user.release.promote_after" ||
              data8 === "user.release.rollback_on" ||
              data8 === "user.release.auto_rollback" ||
              data8 === "user.release.max_live_builds" ||
              data8 === "user.evals.schedule" ||
              data8 === "providers.cli_update_cadence" ||
              data8 === "contracts.supported_majors" ||
              data8 === "machine.parallelism.max_sessions" ||
              data8 === "machine.parallelism.provider.claude" ||
              data8 === "machine.parallelism.provider.codex" ||
              data8 === "machine.parallelism.provider.agy" ||
              data8 === "machine.concurrency.communicator_reserve" ||
              data8 === "user.parallelism.global_max" ||
              data8 === "project.parallelism.max_sessions" ||
              data8 === "project.parallelism.per_item" ||
              data8 === "leases.max_wait_hold" ||
              data8 === "items.max_lineage_depth" ||
              data8 === "work_type.{id}.loop_caps.{edge}" ||
              data8 === "limits.max_transitions" ||
              data8 === "poc.box_action" ||
              data8 === "poc.time_box" ||
              data8 === "bug.needs_info.auto_close_after" ||
              data8 === "intake.self_improvement.enabled" ||
              data8 === "project.intake.untrusted_comments" ||
              data8 === "project.missing_credential.route" ||
              data8 === "project.release.on_partial" ||
              data8 === "project.incident.auto_rollback" ||
              data8 === "run.turns_per_history" ||
              data8 === "run.idle_sandbox_ttl" ||
              data8 === "run.max_recoveries" ||
              data8 === "run.on_backbone_unavailable" ||
              data8 === "item.history_soft_limit" ||
              data8 === "pack.runs.resume_policy" ||
              data8 === "channel.delivery" ||
              data8 === "redirect_on_dead_addressee" ||
              data8 === "channel.ask_deadline" ||
              data8 === "channel.spawn_on_ask" ||
              data8 === "project.channel.steer_from_roles" ||
              data8 === "project.steer.verify" ||
              data8 === "project.steer.on_violation" ||
              data8 === "user.attach.default_mode" ||
              data8 === "project.attach.interactive_allowed" ||
              data8 === "machine.attach.transport" ||
              data8 === "user.communication.steer_confirm" ||
              data8 === "communicator.live_checkin" ||
              data8 === "spend.warn_thresholds" ||
              data8 === "spend.hard_cap" ||
              data8 === "session.skills" ||
              data8 === "session.tools" ||
              data8 === "check_in.triggers" ||
              data8 === "human_step.remind_schedule" ||
              data8 === "machine.providers.claude.cli_version" ||
              data8 === "machine.providers.codex.cli_version" ||
              data8 === "machine.providers.agy.cli_version" ||
              data8 === "machine.providers.claude.self_test" ||
              data8 === "machine.providers.codex.self_test" ||
              data8 === "machine.providers.agy.self_test" ||
              data8 === "machine.providers.claude" ||
              data8 === "machine.providers.codex" ||
              data8 === "machine.providers.agy" ||
              data8 === "machine.capabilities" ||
              data8 === "user.model_profiles.{id}" ||
              data8 === "project.bindings.{role}" ||
              data8 === "project.bindings.removal_mode" ||
              data8 === "failover.wait_under" ||
              data8 === "failover.on_exhausted" ||
              data8 === "project.placement" ||
              data8 === "policy.preset" ||
              data8 === "policy.hard_deny" ||
              data8 === "policy.protected_paths" ||
              data8 === "policy.approval.action_ttl" ||
              data8 === "policy.cache_max_age" ||
              data8 === "policy.approval.t2_quorum_allowed" ||
              data8 === "approvals.approver" ||
              data8 === "approvals.structured_facts_model" ||
              data8 === "project.ship_gate.policy" ||
              data8 === "project.boundary" ||
              data8 === "project.trust.sources" ||
              data8 === "taint.pinned_dependencies" ||
              data8 === "ci.tainted_mode" ||
              data8 === "project.ci.runners" ||
              data8 === "research.sensitive_web" ||
              data8 === "research.release.max_bytes" ||
              data8 === "research.trusted_origins" ||
              data8 === "policy.research.mode" ||
              data8 === "secrets.on_detect" ||
              data8 === "project.knowledge.shared_scopes" ||
              data8 === "temporal.namespace_mode" ||
              data8 === "evidence.commit_timeout" ||
              data8 === "evidence.journal.max_bytes" ||
              data8 === "evidence.journal.ingest_interval" ||
              data8 === "reconcile.interval" ||
              data8 === "recovery.boot_deadline" ||
              data8 === "outbox.relay_interval" ||
              data8 === "outbox.stale_after" ||
              data8 === "outbox.retention" ||
              data8 === "retention.transcripts" ||
              data8 === "retention.summaries" ||
              data8 === "observability.capture_content" ||
              data8 === "observability.trace_retention" ||
              data8 === "usage.quota.stale_after" ||
              data8 === "ledger.chain" ||
              data8 === "artifacts.root" ||
              data8 === "project.configuration" ||
              data8 === "decide.local.endpoint" ||
              data8 === "decide.local.model" ||
              data8 === "decide.chains.{kind}" ||
              data8 === "decide.thresholds.{kind}" ||
              data8 === "decide.ship_gate.quorum_voters" ||
              data8 === "auth.allow_token_in_sandbox.claude" ||
              data8 === "auth.allow_token_in_sandbox.codex" ||
              data8 === "auth.allow_token_in_sandbox.agy" ||
              data8 === "decide.hosted.enabled" ||
              data8 === "policy.widen.{ruleId}"
            )
          ) {
            const err27 = {
              instancePath: instancePath + "/tightenedKeys/" + i0,
              schemaPath: "urn:factory:settings:SettingsKey:1/enum",
              keyword: "enum",
              params: { allowedValues: schema64.enum },
              message: "must be equal to one of the allowed values",
            };
            if (vErrors === null) {
              vErrors = [err27];
            } else {
              vErrors.push(err27);
            }
            errors++;
          }
        }
        let i1 = data7.length;
        let j0;
        if (i1 > 1) {
          outer0: for (; i1--; ) {
            for (j0 = i1; j0--; ) {
              if (func0(data7[i1], data7[j0])) {
                const err28 = {
                  instancePath: instancePath + "/tightenedKeys",
                  schemaPath: "#/properties/tightenedKeys/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i1, j: j0 },
                  message: "must NOT have duplicate items (items ## " + j0 + " and " + i1 + " are identical)",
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
          instancePath: instancePath + "/tightenedKeys",
          schemaPath: "#/properties/tightenedKeys/type",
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
    if (data.loosenedKeys !== undefined) {
      let data9 = data.loosenedKeys;
      if (Array.isArray(data9)) {
        const len1 = data9.length;
        for (let i2 = 0; i2 < len1; i2++) {
          let data10 = data9[i2];
          if (typeof data10 !== "string") {
            const err30 = {
              instancePath: instancePath + "/loosenedKeys/" + i2,
              schemaPath: "urn:factory:settings:SettingsKey:1/type",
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
          if (
            !(
              data10 === "project.skills.follow" ||
              data10 === "project.skills.source" ||
              data10 === "runtime.resolve_at" ||
              data10 === "project.work_types.{id}.pack_version" ||
              data10 === "pack.work_type.{id}.migrate_in_flight" ||
              data10 === "promotion.strategy.{kind}" ||
              data10 === "machine.release.channel" ||
              data10 === "project.release.allow_canary" ||
              data10 === "user.release.canary_scope" ||
              data10 === "user.release.promote_after" ||
              data10 === "user.release.rollback_on" ||
              data10 === "user.release.auto_rollback" ||
              data10 === "user.release.max_live_builds" ||
              data10 === "user.evals.schedule" ||
              data10 === "providers.cli_update_cadence" ||
              data10 === "contracts.supported_majors" ||
              data10 === "machine.parallelism.max_sessions" ||
              data10 === "machine.parallelism.provider.claude" ||
              data10 === "machine.parallelism.provider.codex" ||
              data10 === "machine.parallelism.provider.agy" ||
              data10 === "machine.concurrency.communicator_reserve" ||
              data10 === "user.parallelism.global_max" ||
              data10 === "project.parallelism.max_sessions" ||
              data10 === "project.parallelism.per_item" ||
              data10 === "leases.max_wait_hold" ||
              data10 === "items.max_lineage_depth" ||
              data10 === "work_type.{id}.loop_caps.{edge}" ||
              data10 === "limits.max_transitions" ||
              data10 === "poc.box_action" ||
              data10 === "poc.time_box" ||
              data10 === "bug.needs_info.auto_close_after" ||
              data10 === "intake.self_improvement.enabled" ||
              data10 === "project.intake.untrusted_comments" ||
              data10 === "project.missing_credential.route" ||
              data10 === "project.release.on_partial" ||
              data10 === "project.incident.auto_rollback" ||
              data10 === "run.turns_per_history" ||
              data10 === "run.idle_sandbox_ttl" ||
              data10 === "run.max_recoveries" ||
              data10 === "run.on_backbone_unavailable" ||
              data10 === "item.history_soft_limit" ||
              data10 === "pack.runs.resume_policy" ||
              data10 === "channel.delivery" ||
              data10 === "redirect_on_dead_addressee" ||
              data10 === "channel.ask_deadline" ||
              data10 === "channel.spawn_on_ask" ||
              data10 === "project.channel.steer_from_roles" ||
              data10 === "project.steer.verify" ||
              data10 === "project.steer.on_violation" ||
              data10 === "user.attach.default_mode" ||
              data10 === "project.attach.interactive_allowed" ||
              data10 === "machine.attach.transport" ||
              data10 === "user.communication.steer_confirm" ||
              data10 === "communicator.live_checkin" ||
              data10 === "spend.warn_thresholds" ||
              data10 === "spend.hard_cap" ||
              data10 === "session.skills" ||
              data10 === "session.tools" ||
              data10 === "check_in.triggers" ||
              data10 === "human_step.remind_schedule" ||
              data10 === "machine.providers.claude.cli_version" ||
              data10 === "machine.providers.codex.cli_version" ||
              data10 === "machine.providers.agy.cli_version" ||
              data10 === "machine.providers.claude.self_test" ||
              data10 === "machine.providers.codex.self_test" ||
              data10 === "machine.providers.agy.self_test" ||
              data10 === "machine.providers.claude" ||
              data10 === "machine.providers.codex" ||
              data10 === "machine.providers.agy" ||
              data10 === "machine.capabilities" ||
              data10 === "user.model_profiles.{id}" ||
              data10 === "project.bindings.{role}" ||
              data10 === "project.bindings.removal_mode" ||
              data10 === "failover.wait_under" ||
              data10 === "failover.on_exhausted" ||
              data10 === "project.placement" ||
              data10 === "policy.preset" ||
              data10 === "policy.hard_deny" ||
              data10 === "policy.protected_paths" ||
              data10 === "policy.approval.action_ttl" ||
              data10 === "policy.cache_max_age" ||
              data10 === "policy.approval.t2_quorum_allowed" ||
              data10 === "approvals.approver" ||
              data10 === "approvals.structured_facts_model" ||
              data10 === "project.ship_gate.policy" ||
              data10 === "project.boundary" ||
              data10 === "project.trust.sources" ||
              data10 === "taint.pinned_dependencies" ||
              data10 === "ci.tainted_mode" ||
              data10 === "project.ci.runners" ||
              data10 === "research.sensitive_web" ||
              data10 === "research.release.max_bytes" ||
              data10 === "research.trusted_origins" ||
              data10 === "policy.research.mode" ||
              data10 === "secrets.on_detect" ||
              data10 === "project.knowledge.shared_scopes" ||
              data10 === "temporal.namespace_mode" ||
              data10 === "evidence.commit_timeout" ||
              data10 === "evidence.journal.max_bytes" ||
              data10 === "evidence.journal.ingest_interval" ||
              data10 === "reconcile.interval" ||
              data10 === "recovery.boot_deadline" ||
              data10 === "outbox.relay_interval" ||
              data10 === "outbox.stale_after" ||
              data10 === "outbox.retention" ||
              data10 === "retention.transcripts" ||
              data10 === "retention.summaries" ||
              data10 === "observability.capture_content" ||
              data10 === "observability.trace_retention" ||
              data10 === "usage.quota.stale_after" ||
              data10 === "ledger.chain" ||
              data10 === "artifacts.root" ||
              data10 === "project.configuration" ||
              data10 === "decide.local.endpoint" ||
              data10 === "decide.local.model" ||
              data10 === "decide.chains.{kind}" ||
              data10 === "decide.thresholds.{kind}" ||
              data10 === "decide.ship_gate.quorum_voters" ||
              data10 === "auth.allow_token_in_sandbox.claude" ||
              data10 === "auth.allow_token_in_sandbox.codex" ||
              data10 === "auth.allow_token_in_sandbox.agy" ||
              data10 === "decide.hosted.enabled" ||
              data10 === "policy.widen.{ruleId}"
            )
          ) {
            const err31 = {
              instancePath: instancePath + "/loosenedKeys/" + i2,
              schemaPath: "urn:factory:settings:SettingsKey:1/enum",
              keyword: "enum",
              params: { allowedValues: schema64.enum },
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
        let i3 = data9.length;
        let j1;
        if (i3 > 1) {
          outer1: for (; i3--; ) {
            for (j1 = i3; j1--; ) {
              if (func0(data9[i3], data9[j1])) {
                const err32 = {
                  instancePath: instancePath + "/loosenedKeys",
                  schemaPath: "#/properties/loosenedKeys/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i3, j: j1 },
                  message: "must NOT have duplicate items (items ## " + j1 + " and " + i3 + " are identical)",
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
          instancePath: instancePath + "/loosenedKeys",
          schemaPath: "#/properties/loosenedKeys/type",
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
    if (data.immediateKeys !== undefined) {
      let data11 = data.immediateKeys;
      if (Array.isArray(data11)) {
        const len2 = data11.length;
        for (let i4 = 0; i4 < len2; i4++) {
          let data12 = data11[i4];
          if (typeof data12 !== "string") {
            const err34 = {
              instancePath: instancePath + "/immediateKeys/" + i4,
              schemaPath: "urn:factory:settings:SettingsKey:1/type",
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
          if (
            !(
              data12 === "project.skills.follow" ||
              data12 === "project.skills.source" ||
              data12 === "runtime.resolve_at" ||
              data12 === "project.work_types.{id}.pack_version" ||
              data12 === "pack.work_type.{id}.migrate_in_flight" ||
              data12 === "promotion.strategy.{kind}" ||
              data12 === "machine.release.channel" ||
              data12 === "project.release.allow_canary" ||
              data12 === "user.release.canary_scope" ||
              data12 === "user.release.promote_after" ||
              data12 === "user.release.rollback_on" ||
              data12 === "user.release.auto_rollback" ||
              data12 === "user.release.max_live_builds" ||
              data12 === "user.evals.schedule" ||
              data12 === "providers.cli_update_cadence" ||
              data12 === "contracts.supported_majors" ||
              data12 === "machine.parallelism.max_sessions" ||
              data12 === "machine.parallelism.provider.claude" ||
              data12 === "machine.parallelism.provider.codex" ||
              data12 === "machine.parallelism.provider.agy" ||
              data12 === "machine.concurrency.communicator_reserve" ||
              data12 === "user.parallelism.global_max" ||
              data12 === "project.parallelism.max_sessions" ||
              data12 === "project.parallelism.per_item" ||
              data12 === "leases.max_wait_hold" ||
              data12 === "items.max_lineage_depth" ||
              data12 === "work_type.{id}.loop_caps.{edge}" ||
              data12 === "limits.max_transitions" ||
              data12 === "poc.box_action" ||
              data12 === "poc.time_box" ||
              data12 === "bug.needs_info.auto_close_after" ||
              data12 === "intake.self_improvement.enabled" ||
              data12 === "project.intake.untrusted_comments" ||
              data12 === "project.missing_credential.route" ||
              data12 === "project.release.on_partial" ||
              data12 === "project.incident.auto_rollback" ||
              data12 === "run.turns_per_history" ||
              data12 === "run.idle_sandbox_ttl" ||
              data12 === "run.max_recoveries" ||
              data12 === "run.on_backbone_unavailable" ||
              data12 === "item.history_soft_limit" ||
              data12 === "pack.runs.resume_policy" ||
              data12 === "channel.delivery" ||
              data12 === "redirect_on_dead_addressee" ||
              data12 === "channel.ask_deadline" ||
              data12 === "channel.spawn_on_ask" ||
              data12 === "project.channel.steer_from_roles" ||
              data12 === "project.steer.verify" ||
              data12 === "project.steer.on_violation" ||
              data12 === "user.attach.default_mode" ||
              data12 === "project.attach.interactive_allowed" ||
              data12 === "machine.attach.transport" ||
              data12 === "user.communication.steer_confirm" ||
              data12 === "communicator.live_checkin" ||
              data12 === "spend.warn_thresholds" ||
              data12 === "spend.hard_cap" ||
              data12 === "session.skills" ||
              data12 === "session.tools" ||
              data12 === "check_in.triggers" ||
              data12 === "human_step.remind_schedule" ||
              data12 === "machine.providers.claude.cli_version" ||
              data12 === "machine.providers.codex.cli_version" ||
              data12 === "machine.providers.agy.cli_version" ||
              data12 === "machine.providers.claude.self_test" ||
              data12 === "machine.providers.codex.self_test" ||
              data12 === "machine.providers.agy.self_test" ||
              data12 === "machine.providers.claude" ||
              data12 === "machine.providers.codex" ||
              data12 === "machine.providers.agy" ||
              data12 === "machine.capabilities" ||
              data12 === "user.model_profiles.{id}" ||
              data12 === "project.bindings.{role}" ||
              data12 === "project.bindings.removal_mode" ||
              data12 === "failover.wait_under" ||
              data12 === "failover.on_exhausted" ||
              data12 === "project.placement" ||
              data12 === "policy.preset" ||
              data12 === "policy.hard_deny" ||
              data12 === "policy.protected_paths" ||
              data12 === "policy.approval.action_ttl" ||
              data12 === "policy.cache_max_age" ||
              data12 === "policy.approval.t2_quorum_allowed" ||
              data12 === "approvals.approver" ||
              data12 === "approvals.structured_facts_model" ||
              data12 === "project.ship_gate.policy" ||
              data12 === "project.boundary" ||
              data12 === "project.trust.sources" ||
              data12 === "taint.pinned_dependencies" ||
              data12 === "ci.tainted_mode" ||
              data12 === "project.ci.runners" ||
              data12 === "research.sensitive_web" ||
              data12 === "research.release.max_bytes" ||
              data12 === "research.trusted_origins" ||
              data12 === "policy.research.mode" ||
              data12 === "secrets.on_detect" ||
              data12 === "project.knowledge.shared_scopes" ||
              data12 === "temporal.namespace_mode" ||
              data12 === "evidence.commit_timeout" ||
              data12 === "evidence.journal.max_bytes" ||
              data12 === "evidence.journal.ingest_interval" ||
              data12 === "reconcile.interval" ||
              data12 === "recovery.boot_deadline" ||
              data12 === "outbox.relay_interval" ||
              data12 === "outbox.stale_after" ||
              data12 === "outbox.retention" ||
              data12 === "retention.transcripts" ||
              data12 === "retention.summaries" ||
              data12 === "observability.capture_content" ||
              data12 === "observability.trace_retention" ||
              data12 === "usage.quota.stale_after" ||
              data12 === "ledger.chain" ||
              data12 === "artifacts.root" ||
              data12 === "project.configuration" ||
              data12 === "decide.local.endpoint" ||
              data12 === "decide.local.model" ||
              data12 === "decide.chains.{kind}" ||
              data12 === "decide.thresholds.{kind}" ||
              data12 === "decide.ship_gate.quorum_voters" ||
              data12 === "auth.allow_token_in_sandbox.claude" ||
              data12 === "auth.allow_token_in_sandbox.codex" ||
              data12 === "auth.allow_token_in_sandbox.agy" ||
              data12 === "decide.hosted.enabled" ||
              data12 === "policy.widen.{ruleId}"
            )
          ) {
            const err35 = {
              instancePath: instancePath + "/immediateKeys/" + i4,
              schemaPath: "urn:factory:settings:SettingsKey:1/enum",
              keyword: "enum",
              params: { allowedValues: schema64.enum },
              message: "must be equal to one of the allowed values",
            };
            if (vErrors === null) {
              vErrors = [err35];
            } else {
              vErrors.push(err35);
            }
            errors++;
          }
        }
        let i5 = data11.length;
        let j2;
        if (i5 > 1) {
          outer2: for (; i5--; ) {
            for (j2 = i5; j2--; ) {
              if (func0(data11[i5], data11[j2])) {
                const err36 = {
                  instancePath: instancePath + "/immediateKeys",
                  schemaPath: "#/properties/immediateKeys/uniqueItems",
                  keyword: "uniqueItems",
                  params: { i: i5, j: j2 },
                  message: "must NOT have duplicate items (items ## " + j2 + " and " + i5 + " are identical)",
                };
                if (vErrors === null) {
                  vErrors = [err36];
                } else {
                  vErrors.push(err36);
                }
                errors++;
                break outer2;
              }
            }
          }
        }
      } else {
        const err37 = {
          instancePath: instancePath + "/immediateKeys",
          schemaPath: "#/properties/immediateKeys/type",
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
    if (data.bindingRemovals !== undefined) {
      let data13 = data.bindingRemovals;
      if (Array.isArray(data13)) {
        const len3 = data13.length;
        for (let i6 = 0; i6 < len3; i6++) {
          let data14 = data13[i6];
          if (data14 && typeof data14 == "object" && !Array.isArray(data14)) {
            if (data14.role === undefined) {
              const err38 = {
                instancePath: instancePath + "/bindingRemovals/" + i6,
                schemaPath: "#/properties/bindingRemovals/items/required",
                keyword: "required",
                params: { missingProperty: "role" },
                message: "must have required property '" + "role" + "'",
              };
              if (vErrors === null) {
                vErrors = [err38];
              } else {
                vErrors.push(err38);
              }
              errors++;
            }
            if (data14.removedProviders === undefined) {
              const err39 = {
                instancePath: instancePath + "/bindingRemovals/" + i6,
                schemaPath: "#/properties/bindingRemovals/items/required",
                keyword: "required",
                params: { missingProperty: "removedProviders" },
                message: "must have required property '" + "removedProviders" + "'",
              };
              if (vErrors === null) {
                vErrors = [err39];
              } else {
                vErrors.push(err39);
              }
              errors++;
            }
            if (data14.mode === undefined) {
              const err40 = {
                instancePath: instancePath + "/bindingRemovals/" + i6,
                schemaPath: "#/properties/bindingRemovals/items/required",
                keyword: "required",
                params: { missingProperty: "mode" },
                message: "must have required property '" + "mode" + "'",
              };
              if (vErrors === null) {
                vErrors = [err40];
              } else {
                vErrors.push(err40);
              }
              errors++;
            }
            for (const key1 in data14) {
              if (!(key1 === "role" || key1 === "removedProviders" || key1 === "mode")) {
                const err41 = {
                  instancePath: instancePath + "/bindingRemovals/" + i6,
                  schemaPath: "#/properties/bindingRemovals/items/additionalProperties",
                  keyword: "additionalProperties",
                  params: { additionalProperty: key1 },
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
            if (data14.role !== undefined) {
              let data15 = data14.role;
              if (typeof data15 === "string") {
                if (!pattern108.test(data15)) {
                  const err42 = {
                    instancePath: instancePath + "/bindingRemovals/" + i6 + "/role",
                    schemaPath: "#/properties/bindingRemovals/items/properties/role/pattern",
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
                  instancePath: instancePath + "/bindingRemovals/" + i6 + "/role",
                  schemaPath: "#/properties/bindingRemovals/items/properties/role/type",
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
            if (data14.removedProviders !== undefined) {
              let data16 = data14.removedProviders;
              if (Array.isArray(data16)) {
                if (data16.length < 1) {
                  const err44 = {
                    instancePath: instancePath + "/bindingRemovals/" + i6 + "/removedProviders",
                    schemaPath: "#/properties/bindingRemovals/items/properties/removedProviders/minItems",
                    keyword: "minItems",
                    params: { limit: 1 },
                    message: "must NOT have fewer than 1 items",
                  };
                  if (vErrors === null) {
                    vErrors = [err44];
                  } else {
                    vErrors.push(err44);
                  }
                  errors++;
                }
                const len4 = data16.length;
                for (let i7 = 0; i7 < len4; i7++) {
                  let data17 = data16[i7];
                  if (typeof data17 === "string") {
                    if (!pattern108.test(data17)) {
                      const err45 = {
                        instancePath: instancePath + "/bindingRemovals/" + i6 + "/removedProviders/" + i7,
                        schemaPath: "#/properties/bindingRemovals/items/properties/removedProviders/items/pattern",
                        keyword: "pattern",
                        params: { pattern: "^[a-z][a-z0-9_-]{0,63}$" },
                        message: 'must match pattern "' + "^[a-z][a-z0-9_-]{0,63}$" + '"',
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
                      instancePath: instancePath + "/bindingRemovals/" + i6 + "/removedProviders/" + i7,
                      schemaPath: "#/properties/bindingRemovals/items/properties/removedProviders/items/type",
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
                let i8 = data16.length;
                let j3;
                if (i8 > 1) {
                  const indices0 = {};
                  for (; i8--; ) {
                    let item0 = data16[i8];
                    if (typeof item0 !== "string") {
                      continue;
                    }
                    if (typeof indices0[item0] == "number") {
                      j3 = indices0[item0];
                      const err47 = {
                        instancePath: instancePath + "/bindingRemovals/" + i6 + "/removedProviders",
                        schemaPath: "#/properties/bindingRemovals/items/properties/removedProviders/uniqueItems",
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
                      break;
                    }
                    indices0[item0] = i8;
                  }
                }
              } else {
                const err48 = {
                  instancePath: instancePath + "/bindingRemovals/" + i6 + "/removedProviders",
                  schemaPath: "#/properties/bindingRemovals/items/properties/removedProviders/type",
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
            if (data14.mode !== undefined) {
              let data18 = data14.mode;
              if (typeof data18 !== "string") {
                const err49 = {
                  instancePath: instancePath + "/bindingRemovals/" + i6 + "/mode",
                  schemaPath: "#/properties/bindingRemovals/items/properties/mode/type",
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
              if (!(data18 === "drain" || data18 === "stop_now")) {
                const err50 = {
                  instancePath: instancePath + "/bindingRemovals/" + i6 + "/mode",
                  schemaPath: "#/properties/bindingRemovals/items/properties/mode/enum",
                  keyword: "enum",
                  params: { allowedValues: schema155.properties.bindingRemovals.items.properties.mode.enum },
                  message: "must be equal to one of the allowed values",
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
              instancePath: instancePath + "/bindingRemovals/" + i6,
              schemaPath: "#/properties/bindingRemovals/items/type",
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
        }
      } else {
        const err52 = {
          instancePath: instancePath + "/bindingRemovals",
          schemaPath: "#/properties/bindingRemovals/type",
          keyword: "type",
          params: { type: "array" },
          message: "must be array",
        };
        if (vErrors === null) {
          vErrors = [err52];
        } else {
          vErrors.push(err52);
        }
        errors++;
      }
    }
  } else {
    const err53 = {
      instancePath,
      schemaPath: "#/type",
      keyword: "type",
      params: { type: "object" },
      message: "must be object",
    };
    if (vErrors === null) {
      vErrors = [err53];
    } else {
      vErrors.push(err53);
    }
    errors++;
  }
  validate166.errors = vErrors;
  return errors === 0;
}
validate166.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateSettingsSnapshotRequest = validate167;
const schema165 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:settings:SettingsSnapshotRequest:1",
  title: "SettingsSnapshotRequest",
  description:
    "The input of settings.snapshot.v1: resolve the settings in force for a scope at an apply point. A machine ID asks for machine-specific resolution; an expected snapshot reference lets the caller detect a change.",
  type: "object",
  additionalProperties: false,
  required: ["scope", "applyPoint"],
  properties: {
    scope: { $ref: "urn:factory:common:Scope:1" },
    machineId: { $ref: "urn:factory:common:Id:1" },
    packRef: { $ref: "urn:factory:common:Ref:1" },
    applyPoint: { $ref: "urn:factory:settings:SettingsApplyPoint:1" },
    expectedSnapshotRef: { $ref: "urn:factory:common:Ref:1" },
  },
};
const schema166 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:Scope:1",
  title: "Scope",
  description: "The project scope of a record; the project is mandatory, the narrower levels are optional.",
  type: "object",
  additionalProperties: false,
  required: ["projectId"],
  properties: {
    projectId: { $ref: "urn:factory:common:ProjectId:1" },
    itemId: { $ref: "urn:factory:common:ItemId:1" },
    traversalId: { $ref: "urn:factory:common:Id:1" },
    assignmentId: { $ref: "urn:factory:common:AssignmentId:1" },
    runId: { $ref: "urn:factory:common:RunId:1" },
    sessionId: { $ref: "urn:factory:common:Id:1" },
  },
};
const schema170 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:AssignmentId:1",
  title: "AssignmentId",
  description: "An assignment of a work item to an agent (kernel AssignmentId).",
  type: "string",
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
  "x-factory-brand": "AssignmentId",
};
const schema171 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:common:RunId:1",
  title: "RunId",
  description: "One run of an assignment (kernel RunId).",
  type: "string",
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
  "x-factory-brand": "RunId",
};
function validate168(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:common:Scope:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate168.evaluated;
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
      if (
        !(
          key0 === "projectId" ||
          key0 === "itemId" ||
          key0 === "traversalId" ||
          key0 === "assignmentId" ||
          key0 === "runId" ||
          key0 === "sessionId"
        )
      ) {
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
    if (data.traversalId !== undefined) {
      let data2 = data.traversalId;
      if (typeof data2 === "string") {
        if (!pattern4.test(data2)) {
          const err6 = {
            instancePath: instancePath + "/traversalId",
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
          instancePath: instancePath + "/traversalId",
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
    if (data.assignmentId !== undefined) {
      let data3 = data.assignmentId;
      if (typeof data3 === "string") {
        if (!pattern4.test(data3)) {
          const err8 = {
            instancePath: instancePath + "/assignmentId",
            schemaPath: "urn:factory:common:AssignmentId:1/pattern",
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
          instancePath: instancePath + "/assignmentId",
          schemaPath: "urn:factory:common:AssignmentId:1/type",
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
    if (data.runId !== undefined) {
      let data4 = data.runId;
      if (typeof data4 === "string") {
        if (!pattern4.test(data4)) {
          const err10 = {
            instancePath: instancePath + "/runId",
            schemaPath: "urn:factory:common:RunId:1/pattern",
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
          instancePath: instancePath + "/runId",
          schemaPath: "urn:factory:common:RunId:1/type",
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
    if (data.sessionId !== undefined) {
      let data5 = data.sessionId;
      if (typeof data5 === "string") {
        if (!pattern4.test(data5)) {
          const err12 = {
            instancePath: instancePath + "/sessionId",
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
          instancePath: instancePath + "/sessionId",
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
  validate168.errors = vErrors;
  return errors === 0;
}
validate168.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
const schema174 = {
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
const pattern190 = new RegExp("^urn:factory:[a-z][a-z0-9-]*:[A-Z][A-Za-z0-9]*:[1-9][0-9]*$", "u");
const schema179 = {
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
function validate171(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:common:Labels:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate171.evaluated;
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
  validate171.errors = vErrors;
  return errors === 0;
}
validate171.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
function validate170(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:common:Ref:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate170.evaluated;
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
      if (!func24.call(schema174.properties, key0)) {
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
        if (!pattern121.test(data1)) {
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
        if (!pattern6.test(data4)) {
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
        if (!pattern190.test(data5)) {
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
        !validate171(data.labels, {
          instancePath: instancePath + "/labels",
          parentData: data,
          parentDataProperty: "labels",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate171.errors : vErrors.concat(validate171.errors);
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
  validate170.errors = vErrors;
  return errors === 0;
}
validate170.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
function validate167(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:settings:SettingsSnapshotRequest:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate167.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (data && typeof data == "object" && !Array.isArray(data)) {
    if (data.scope === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "scope" },
        message: "must have required property '" + "scope" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.applyPoint === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "applyPoint" },
        message: "must have required property '" + "applyPoint" + "'",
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
          key0 === "scope" ||
          key0 === "machineId" ||
          key0 === "packRef" ||
          key0 === "applyPoint" ||
          key0 === "expectedSnapshotRef"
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
    if (data.scope !== undefined) {
      if (
        !validate168(data.scope, {
          instancePath: instancePath + "/scope",
          parentData: data,
          parentDataProperty: "scope",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate168.errors : vErrors.concat(validate168.errors);
        errors = vErrors.length;
      }
    }
    if (data.machineId !== undefined) {
      let data1 = data.machineId;
      if (typeof data1 === "string") {
        if (!pattern4.test(data1)) {
          const err3 = {
            instancePath: instancePath + "/machineId",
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
          instancePath: instancePath + "/machineId",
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
    if (data.packRef !== undefined) {
      if (
        !validate170(data.packRef, {
          instancePath: instancePath + "/packRef",
          parentData: data,
          parentDataProperty: "packRef",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate170.errors : vErrors.concat(validate170.errors);
        errors = vErrors.length;
      }
    }
    if (data.applyPoint !== undefined) {
      let data3 = data.applyPoint;
      if (typeof data3 !== "string") {
        const err5 = {
          instancePath: instancePath + "/applyPoint",
          schemaPath: "urn:factory:settings:SettingsApplyPoint:1/type",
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
      if (
        !(
          data3 === "immediate" ||
          data3 === "next_tool_call" ||
          data3 === "next_egress" ||
          data3 === "next_dispatch" ||
          data3 === "next_turn" ||
          data3 === "next_session" ||
          data3 === "next_stage" ||
          data3 === "new_items"
        )
      ) {
        const err6 = {
          instancePath: instancePath + "/applyPoint",
          schemaPath: "urn:factory:settings:SettingsApplyPoint:1/enum",
          keyword: "enum",
          params: { allowedValues: schema104.enum },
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
    if (data.expectedSnapshotRef !== undefined) {
      if (
        !validate170(data.expectedSnapshotRef, {
          instancePath: instancePath + "/expectedSnapshotRef",
          parentData: data,
          parentDataProperty: "expectedSnapshotRef",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate170.errors : vErrors.concat(validate170.errors);
        errors = vErrors.length;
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
  validate167.errors = vErrors;
  return errors === 0;
}
validate167.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateSettingsSnapshotResult = validate175;
const schema185 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:settings:SettingsSnapshotResult:1",
  title: "SettingsSnapshotResult",
  description:
    "The result of settings.snapshot.v1: the immutable snapshot a workflow records, with the layer revisions it was resolved from and the effective scope (with the machine whenever machine-specific resolution applied). A recorded snapshot never exempts a live call from current policy.",
  type: "object",
  additionalProperties: false,
  required: [
    "snapshotRef",
    "snapshotHash",
    "policyVersion",
    "layerRevisionRefs",
    "effectiveScope",
    "values",
    "provenance",
  ],
  properties: {
    snapshotRef: { $ref: "urn:factory:common:Ref:1" },
    snapshotHash: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "canonical" },
    policyVersion: { type: "integer", minimum: 0, maximum: 9007199254740991 },
    layerRevisionRefs: { type: "array", items: { $ref: "urn:factory:common:Ref:1" } },
    effectiveScope: {
      description:
        "The scope the values were resolved for; machineId is present when machine-specific keys were resolved.",
      type: "object",
      additionalProperties: false,
      required: ["projectId"],
      properties: {
        projectId: { $ref: "urn:factory:common:ProjectId:1" },
        machineId: { $ref: "urn:factory:common:Id:1" },
      },
    },
    values: { $ref: "urn:factory:settings:SettingsValues:1" },
    provenance: { $ref: "urn:factory:settings:SettingsProvenance:1" },
  },
};
function validate175(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:settings:SettingsSnapshotResult:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate175.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (data && typeof data == "object" && !Array.isArray(data)) {
    if (data.snapshotRef === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "snapshotRef" },
        message: "must have required property '" + "snapshotRef" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    if (data.snapshotHash === undefined) {
      const err1 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "snapshotHash" },
        message: "must have required property '" + "snapshotHash" + "'",
      };
      if (vErrors === null) {
        vErrors = [err1];
      } else {
        vErrors.push(err1);
      }
      errors++;
    }
    if (data.policyVersion === undefined) {
      const err2 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "policyVersion" },
        message: "must have required property '" + "policyVersion" + "'",
      };
      if (vErrors === null) {
        vErrors = [err2];
      } else {
        vErrors.push(err2);
      }
      errors++;
    }
    if (data.layerRevisionRefs === undefined) {
      const err3 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "layerRevisionRefs" },
        message: "must have required property '" + "layerRevisionRefs" + "'",
      };
      if (vErrors === null) {
        vErrors = [err3];
      } else {
        vErrors.push(err3);
      }
      errors++;
    }
    if (data.effectiveScope === undefined) {
      const err4 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "effectiveScope" },
        message: "must have required property '" + "effectiveScope" + "'",
      };
      if (vErrors === null) {
        vErrors = [err4];
      } else {
        vErrors.push(err4);
      }
      errors++;
    }
    if (data.values === undefined) {
      const err5 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "values" },
        message: "must have required property '" + "values" + "'",
      };
      if (vErrors === null) {
        vErrors = [err5];
      } else {
        vErrors.push(err5);
      }
      errors++;
    }
    if (data.provenance === undefined) {
      const err6 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "provenance" },
        message: "must have required property '" + "provenance" + "'",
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
          key0 === "snapshotRef" ||
          key0 === "snapshotHash" ||
          key0 === "policyVersion" ||
          key0 === "layerRevisionRefs" ||
          key0 === "effectiveScope" ||
          key0 === "values" ||
          key0 === "provenance"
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
    if (data.snapshotRef !== undefined) {
      if (
        !validate170(data.snapshotRef, {
          instancePath: instancePath + "/snapshotRef",
          parentData: data,
          parentDataProperty: "snapshotRef",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate170.errors : vErrors.concat(validate170.errors);
        errors = vErrors.length;
      }
    }
    if (data.snapshotHash !== undefined) {
      let data1 = data.snapshotHash;
      if (typeof data1 === "string") {
        if (!pattern6.test(data1)) {
          const err8 = {
            instancePath: instancePath + "/snapshotHash",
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
          instancePath: instancePath + "/snapshotHash",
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
    if (data.policyVersion !== undefined) {
      let data2 = data.policyVersion;
      if (!(typeof data2 == "number" && !(data2 % 1) && !isNaN(data2) && isFinite(data2))) {
        const err10 = {
          instancePath: instancePath + "/policyVersion",
          schemaPath: "#/properties/policyVersion/type",
          keyword: "type",
          params: { type: "integer" },
          message: "must be integer",
        };
        if (vErrors === null) {
          vErrors = [err10];
        } else {
          vErrors.push(err10);
        }
        errors++;
      }
      if (typeof data2 == "number" && isFinite(data2)) {
        if (data2 > 9007199254740991 || isNaN(data2)) {
          const err11 = {
            instancePath: instancePath + "/policyVersion",
            schemaPath: "#/properties/policyVersion/maximum",
            keyword: "maximum",
            params: { comparison: "<=", limit: 9007199254740991 },
            message: "must be <= 9007199254740991",
          };
          if (vErrors === null) {
            vErrors = [err11];
          } else {
            vErrors.push(err11);
          }
          errors++;
        }
        if (data2 < 0 || isNaN(data2)) {
          const err12 = {
            instancePath: instancePath + "/policyVersion",
            schemaPath: "#/properties/policyVersion/minimum",
            keyword: "minimum",
            params: { comparison: ">=", limit: 0 },
            message: "must be >= 0",
          };
          if (vErrors === null) {
            vErrors = [err12];
          } else {
            vErrors.push(err12);
          }
          errors++;
        }
      }
    }
    if (data.layerRevisionRefs !== undefined) {
      let data3 = data.layerRevisionRefs;
      if (Array.isArray(data3)) {
        const len0 = data3.length;
        for (let i0 = 0; i0 < len0; i0++) {
          if (
            !validate170(data3[i0], {
              instancePath: instancePath + "/layerRevisionRefs/" + i0,
              parentData: data3,
              parentDataProperty: i0,
              rootData,
              dynamicAnchors,
            })
          ) {
            vErrors = vErrors === null ? validate170.errors : vErrors.concat(validate170.errors);
            errors = vErrors.length;
          }
        }
      } else {
        const err13 = {
          instancePath: instancePath + "/layerRevisionRefs",
          schemaPath: "#/properties/layerRevisionRefs/type",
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
    if (data.effectiveScope !== undefined) {
      let data5 = data.effectiveScope;
      if (data5 && typeof data5 == "object" && !Array.isArray(data5)) {
        if (data5.projectId === undefined) {
          const err14 = {
            instancePath: instancePath + "/effectiveScope",
            schemaPath: "#/properties/effectiveScope/required",
            keyword: "required",
            params: { missingProperty: "projectId" },
            message: "must have required property '" + "projectId" + "'",
          };
          if (vErrors === null) {
            vErrors = [err14];
          } else {
            vErrors.push(err14);
          }
          errors++;
        }
        for (const key1 in data5) {
          if (!(key1 === "projectId" || key1 === "machineId")) {
            const err15 = {
              instancePath: instancePath + "/effectiveScope",
              schemaPath: "#/properties/effectiveScope/additionalProperties",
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
        if (data5.projectId !== undefined) {
          let data6 = data5.projectId;
          if (typeof data6 === "string") {
            if (!pattern4.test(data6)) {
              const err16 = {
                instancePath: instancePath + "/effectiveScope/projectId",
                schemaPath: "urn:factory:common:ProjectId:1/pattern",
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
              instancePath: instancePath + "/effectiveScope/projectId",
              schemaPath: "urn:factory:common:ProjectId:1/type",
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
        if (data5.machineId !== undefined) {
          let data7 = data5.machineId;
          if (typeof data7 === "string") {
            if (!pattern4.test(data7)) {
              const err18 = {
                instancePath: instancePath + "/effectiveScope/machineId",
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
              instancePath: instancePath + "/effectiveScope/machineId",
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
      } else {
        const err20 = {
          instancePath: instancePath + "/effectiveScope",
          schemaPath: "#/properties/effectiveScope/type",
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
    if (data.values !== undefined) {
      if (
        !validate160(data.values, {
          instancePath: instancePath + "/values",
          parentData: data,
          parentDataProperty: "values",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate160.errors : vErrors.concat(validate160.errors);
        errors = vErrors.length;
      }
    }
    if (data.provenance !== undefined) {
      if (
        !validate35(data.provenance, {
          instancePath: instancePath + "/provenance",
          parentData: data,
          parentDataProperty: "provenance",
          rootData,
          dynamicAnchors,
        })
      ) {
        vErrors = vErrors === null ? validate35.errors : vErrors.concat(validate35.errors);
        errors = vErrors.length;
      }
    }
  } else {
    const err21 = {
      instancePath,
      schemaPath: "#/type",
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
  validate175.errors = vErrors;
  return errors === 0;
}
validate175.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
export const validateSettingsValues = validate160;
export const validateVerifySettingsChallenge = validate180;
const schema189 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:settings:VerifySettingsChallenge:1",
  title: "VerifySettingsChallenge",
  $comment: "lifecycle: draft.",
  description: "Verify the subject digest using the protected challenge and step-up headers.",
  type: "object",
  additionalProperties: false,
  required: ["expectedDigest"],
  properties: { expectedDigest: { $ref: "urn:factory:common:Digest:1", "x-factory-digest": "canonical" } },
};
function validate180(
  data,
  { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {},
) {
  /*# sourceURL="urn:factory:settings:VerifySettingsChallenge:1" */
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate180.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = undefined;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = undefined;
  }
  if (data && typeof data == "object" && !Array.isArray(data)) {
    if (data.expectedDigest === undefined) {
      const err0 = {
        instancePath,
        schemaPath: "#/required",
        keyword: "required",
        params: { missingProperty: "expectedDigest" },
        message: "must have required property '" + "expectedDigest" + "'",
      };
      if (vErrors === null) {
        vErrors = [err0];
      } else {
        vErrors.push(err0);
      }
      errors++;
    }
    for (const key0 in data) {
      if (!(key0 === "expectedDigest")) {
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
    if (data.expectedDigest !== undefined) {
      let data0 = data.expectedDigest;
      if (typeof data0 === "string") {
        if (!pattern6.test(data0)) {
          const err2 = {
            instancePath: instancePath + "/expectedDigest",
            schemaPath: "urn:factory:common:Digest:1/pattern",
            keyword: "pattern",
            params: { pattern: "^sha256:[0-9a-f]{64}$" },
            message: 'must match pattern "' + "^sha256:[0-9a-f]{64}$" + '"',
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
          instancePath: instancePath + "/expectedDigest",
          schemaPath: "urn:factory:common:Digest:1/type",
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
  validate180.errors = vErrors;
  return errors === 0;
}
validate180.evaluated = { props: true, dynamicProps: false, dynamicItems: false };
